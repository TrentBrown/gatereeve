from __future__ import annotations

import json
import unittest
from pathlib import Path

import test_pr_context as fixtures
from boundary_context import BoundaryContext, synthetic_review_identity
from pr_context import (
    PullRequestContext, PullRequestContextError, PullRequestSnapshot,
    GitHubPullRequestProvider,
    resolve_pull_request_context, verify_context_is_current,
    verify_boundary_context_is_current,
)
from pr_lifecycle import prepare_pull_request, require_merge_direction
from workflow_context import resolve_workflow_context, WorkflowContextError


class Provider:
    source = "github"

    def __init__(self, payload, *, listed=True, fail=None, checks=None):
        self.payload = payload.copy()
        self.listed = listed
        self.fail = fail
        self.calls = []
        self.checks = checks or []

    def snapshot(self, selector=None):
        return PullRequestSnapshot.from_dict(self.payload)

    def gh(self, *args):
        self.calls.append(args)
        command = args[1]
        if command == self.fail:
            raise PullRequestContextError(f"{command} failed")
        if command == "list":
            return json.dumps([self.payload] if self.listed else [])
        if command == "create":
            self.listed = True
            self.payload["state"] = "OPEN"
            return self.payload["url"]
        if command in {"close", "reopen", "merge"}:
            self.payload["state"] = {"close": "CLOSED", "reopen": "OPEN", "merge": "MERGED"}[command]
        if command == "ready":
            self.payload["isDraft"] = False
        if command == "view":
            return json.dumps({"statusCheckRollup": self.checks})
        return ""


class RetiredClosedPullRequestTests(fixtures.PullRequestContextTests):
    """Closed-PR delivery is retired (#209): PRs stay open, draft or ready."""

    def configure(self, **repository):
        self.config = {"schemaVersion": 1, "featureId": "tb-feature",
                       "repositories": {"product": {"path": ".", "integrationBranch": "main",
                                                       "featureBaseSha": self.base_sha, **repository}}}
        (self.root / ".agentic-workflow.json").write_text(json.dumps(self.config))
        exclude = self.root / ".git/info/exclude"
        exclude.write_text(exclude.read_text() + "\n.agentic-workflow.json\n")

    def test_github_closed_pr_snapshot_reads_no_live_branch_refs(self):
        payload = self.payload(state="CLOSED", headRefOid=self.base_sha)
        payload["headRepository"] = {"nameWithOwner": "example/product"}
        calls = []
        def runner(executable, args, cwd, environment):
            calls.append(args)
            if args[0] == "repo":
                return json.dumps({"nameWithOwner": "example/product"})
            return json.dumps(payload)
        snapshot = GitHubPullRequestProvider(self.root, runner=runner).snapshot("42")
        self.assertEqual(snapshot.head_sha, self.base_sha)
        self.assertFalse([args for args in calls if args[0] == "api"])

    def test_closed_pr_is_refused_at_resolution_and_verification(self):
        with self.assertRaisesRegex(PullRequestContextError, "is CLOSED, not OPEN"):
            resolve_pull_request_context(self.repository, Provider(self.payload(state="CLOSED")))
        provider = Provider(self.payload())
        context = resolve_pull_request_context(self.repository, provider)
        provider.payload["state"] = "CLOSED"
        with self.assertRaisesRegex(PullRequestContextError, "no longer OPEN"):
            verify_context_is_current(context, provider)

    def test_retained_contexts_accept_false_and_refuse_a_closed_policy(self):
        context = resolve_pull_request_context(self.repository, Provider(self.payload()))
        self.assertNotIn("keepPullRequestsClosed", context.to_dict())
        v2 = BoundaryContext.from_pull_request(context).to_dict()
        self.assertNotIn("keepPullRequestsClosed", v2)
        for retained, decode, error in [(context.to_dict(), PullRequestContext.from_dict, PullRequestContextError),
                                        (v2, BoundaryContext.from_dict, Exception)]:
            self.assertEqual(decode({**retained, "keepPullRequestsClosed": False}).to_dict(), decode(retained).to_dict())
            with self.assertRaisesRegex(error, "retired"):
                decode({**retained, "keepPullRequestsClosed": True})
            with self.assertRaisesRegex(error, "must be boolean"):
                decode({**retained, "keepPullRequestsClosed": "true"})

    def test_configuration_refuses_true_and_accepts_false_or_absent(self):
        self.configure(keepPullRequestsClosed=True)
        with self.assertRaisesRegex(WorkflowContextError, "retired: closed-PR delivery was removed"):
            resolve_workflow_context(self.root)
        for value in [False, None]:
            self.configure(**({} if value is None else {"keepPullRequestsClosed": value}))
            repository = resolve_workflow_context(self.root).repository
            self.assertFalse(hasattr(repository, "keep_pull_requests_closed"))
            self.assertNotIn("keepPullRequestsClosed", repository.to_dict())

    def test_prepare_never_closes_or_reopens(self):
        for listed in [False, True]:
            provider = Provider(self.payload(), listed=listed)
            with fixtures.tempfile.NamedTemporaryFile() as body:
                context = prepare_pull_request(self.repository, provider, title="Feature", body_file=body.name)
            self.assertEqual(context.pull_request.state, "OPEN")
            commands = [call[1] for call in provider.calls]
            self.assertEqual(commands.count("create"), int(not listed))
            self.assertNotIn("close", commands)
            self.assertNotIn("reopen", commands)

    def test_prepare_ambiguity_is_visible(self):
        with fixtures.tempfile.NamedTemporaryFile() as body:
            provider = Provider(self.payload())
            original = provider.gh
            provider.gh = lambda *args: json.dumps([provider.payload, provider.payload]) if args[1] == "list" else original(*args)
            with self.assertRaisesRegex(PullRequestContextError, "Multiple"):
                prepare_pull_request(self.repository, provider, title="Feature", body_file=body.name)

    def test_default_preparation_keeps_pr_open(self):
        provider = Provider(self.payload(), listed=False)
        with fixtures.tempfile.NamedTemporaryFile() as body:
            context = prepare_pull_request(self.repository, provider, title="Feature", body_file=body.name)
        self.assertEqual(context.pull_request.state, "OPEN")
        self.assertNotIn("close", [call[1] for call in provider.calls])

    def test_legacy_merge_api_is_not_distributed(self):
        import pr_lifecycle
        self.assertFalse(hasattr(pr_lifecycle, "merge_pull_request"))
        for source in ["development", "development-client"]:
            with self.assertRaisesRegex(PullRequestContextError, "Forbidden"):
                require_merge_direction(source, "main")
        require_merge_direction("tb-feature", "development-client")

    def test_archived_synthetic_context_remains_readable_but_cannot_be_used(self):
        review_id, review_ref = synthetic_review_identity("tb-feature", "product", self.head_sha)
        historical = BoundaryContext(
            repository_root=self.root.resolve(), repository_alias="product", remote="origin",
            source="github", transport="synthetic-commit", base_branch="main",
            base_sha=self.base_sha, head_branch="tb-feature-02-pr-context",
            head_sha=self.head_sha, merge_base_sha=self.base_sha,
            evaluated_source_sha=self.head_sha, feature_base_sha=self.base_sha,
            review={"mode": "synthetic-commit", "featureId": "tb-feature",
                    "reviewId": review_id, "reviewRef": review_ref,
                    "candidateSourceSha": self.head_sha},
        )
        decoded = BoundaryContext.from_dict(historical.to_dict())
        self.assertEqual(decoded.to_dict(), historical.to_dict())
        with self.assertRaisesRegex(PullRequestContextError, "retired"):
            verify_boundary_context_is_current(decoded.to_dict(), self.repository, self.provider())

    def test_boolean_validation_and_retired_configuration(self):
        for value in ["true", 1, None, []]:
            self.configure(keepPullRequestsClosed=value)
            with self.assertRaisesRegex(WorkflowContextError, "must be boolean"):
                resolve_workflow_context(self.root)
        self.configure(sliceBoundaryMode="pull-request")
        with self.assertRaisesRegex(WorkflowContextError, "retired"):
            resolve_workflow_context(self.root)


if __name__ == "__main__":
    unittest.main()
