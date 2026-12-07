# Plan - tb-coordinator-transient-retry

**Feature:** `tb-coordinator-transient-retry`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-07

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

The branch was created from the current `origin/main` (`91cecdcf`, after
#250, #252 and #256 merged); that commit is the feature base and the
red-before-fix baseline. If `main` moves before acceptance, the target is
re-pinned (or `main` merged when there are conflicts) and the base updated.

One FEATURE candidate. A new module `github-read.js` holds the classifier,
the marked error, the in-place retry and the `AsyncLocalStorage` window. The
three GitHub read transports switch to it, the finalization adapter routes
its read-only branches through it, and the coordinator opens the window. Its
catches stay unchanged. The delivered-PR fixture moves into a test helper so
the new test file can drive the coordinator. One local Verification covers
the new suite, every Warren suite, plugin lint, plugin build, stage-protocol,
the staging diff, code health and the red-before-fix receipt. The final `ci`
Verification adds exact-head hosted CI and the PR-state receipt. The PR is
opened before boundary round 1.

## Steps

- **P1. Read transport and retry module.** Add
  `protocol/current/github-read.js` (`transientGitHubFailure`,
  `TransientGitHubReadError`, `markTransient`, `readGitHubJson`,
  `readGitHubLines`, `retriedRead`, `withTransientReadRetry`). List it in
  `plugin-src/contracts/workflow-inventory.json`. **Advances:** R1, R2.
- **P2. Transports.** `githubIssueTracker`'s default `api` uses
  `readGitHubJson`; `fetchValidationRun` and `paginatedItems` use
  `readGitHubJson` / `readGitHubLines` (with an injectable transport for
  tests); `warrenPublicationGithub` routes its read-only branches through
  `retriedRead`. **Advances:** R3.
- **P3. Coordinator window.** `coordinateWarrenOperator` runs its body in
  `withTransientReadRetry` with its current deadline (updated where the
  deadline is extended), `wait` and `onObserved`. **Advances:** R3, R4, R5,
  R6, R7.
- **P4. Tests.** Move the delivered-PR fixture into
  `cli/test/helpers/warren-delivered-fixture.js` and the `gh` fakes into
  `cli/test/helpers/fake-gh.js`; add `cli/test/warren-transient-retry.test.js`
  (classifier, reads, budget, deadline, finalization adapter, Verification
  reads) and `cli/test/warren-transient-coordinator.test.js` (both live
  failures, the persistent park, preserved fail-closed behaviour, a
  coordinator finalization after a write, the extended deadline) and
  `cli/test/warren-transient-writes.test.js` (a failed Warren dispatch, the
  blocked-draft PR-body `PATCH`, `gh pr ready --undo` and `gh issue create`,
  each failing with an error marked transient, each issued once, with the
  fail-closed outcome asserted); the finalization adapter's failed PR-body `PATCH` is
  covered in `warren-transient-retry.test.js`.
  Each new file stays within 200 lines.
  **Advances:** R1-R7.
- **P5. Documents and generated files.** Add the transient-read paragraph to
  `USER-GUIDE.md` after "Coordinator bound and handoff"; run the staging
  script so the Desktop bundled protocol matches. **Advances:** R9.
- **P6. Evidence scripts.** A red-before-fix script (temporary worktree of
  `91cecdcf` with the new test files and helpers copied in: both must fail to
  load; with `github-read.js` also copied in, the changed-behaviour tests must
  still fail, the preserved-behaviour tests must pass, and the live-failure-1
  base result must be the #255 park; HEAD:
  every test must pass), a staging diff check and a PR-state receipt, kept under
  `docs/issues/tb-coordinator-transient-retry/verification/` and run as
  Verification checks whose stdout carries the evidence. **Advances:** R8,
  R9, R10.
- **P7. PR and boundary.** Commit, push, open the PR (ready, closes #255)
  before boundary round 1, then the paired boundary review rounds, the `ci`
  Verification, acceptance, follow-up defaults and `review.publish`. If the
  boundary review reaches round 6, stop: the installed GateReeve needs a
  human `continue` there, so park (`goal.park` with the open PR and every
  blocker) and ask Trent, with the PR link and recommended options.
  **Advances:** R10.
- **P8. Endpoint notifications (after acceptance, outside the rubric).**
  Comment the PR link on #255, post a short status on #219, and report the PR
  URL, head SHA, CI state and any decision Trent needs to make.

## Verification

- **Local Verification checks (fixed from round 1):** plugin lint, plugin
  build, stage-protocol tests, the staging diff check,
  `warren-transient-retry.test.js`, `warren-transient-coordinator.test.js`,
  `warren-transient-writes.test.js`,
  `warren-lifecycle.test.js`, the other Warren suites (`warren-operator`,
  `warren-ci-host`, `warren-handoff`, `warren-answer-path`,
  `warren-lease-files`, `warren-admission`, `warren-policy`, `warren-sweep`,
  `warren-sweep-robustness`), the suites that exercise the switched
  transports (`github-issues`, `ci-plan-coverage`, `ci-after-convergence`,
  `superseded-coverage`, `performance`), `test-shards.test.js`, code health, the red-before-fix receipt and the
  PR-state receipt.
- **Final step:** Run full rubric evaluation and produce the completion report.
