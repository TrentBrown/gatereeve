# Workflow Workspace Context

The workflow separates the stable identity of a feature from the Git branch
used to deliver one PR. A configured feature workspace contains
`.agentic-workflow.json` at its root:

```json
{
  "schemaVersion": 1,
  "featureId": "tb-1234-my-important-feature",
  "externalTask": {
    "id": "1234",
    "url": "https://tracker.example/tasks/1234"
  },
  "repositories": {
    "product": {
      "path": ".",
      "remote": "origin",
      "integrationBranch": "tb-1234-my-important-feature",
      "releaseBranch": "main",
      "featureBaseSha": "1111111111111111111111111111111111111111"
    }
  }
}
```

`externalTask` is optional. Preserve an original task number in `featureId`
when one exists, but store task identity and URL structurally rather than
recovering them by parsing the slug.

`featureBaseSha` is optional during ordinary slice delivery but required for a
configured `feature-final` boundary. Capture the selected repository's
integration-branch commit before the first delivery slice begins. Each
repository has its own original base in a multi-repository feature. The pinned
PR context preserves this value so later configuration drift cannot silently
change the complete-feature evaluation range.

## Integration and release branches

New runs default to recorded `sliceDelivery: local`. Local slices accumulate
as accepted exact commit checkpoints on the feature or distinct integration
branch, without hosted PRs. Set `sliceDelivery: hosted` at run start to retain
the prior slice PR path; an existing run preserves its recorded mode. The
local slice baseline is `featureBaseSha` for each repository and then its last
accepted checkpoint; the release target remains separate. See
`PROTOCOL.md`, Local slice checkpoints. The branch definitions below describe
the hosted path and final feature delivery.

- **Release branch** (`releaseBranch`): the branch the finished feature ships to,
  usually `main`. Defaults to the integration branch when omitted.
- **Integration branch** (`integrationBranch`): where slices of this feature
  accumulate. Use a distinct feature branch (for example the feature ID) when the
  feature is delivered as several slices.
- **Slice PR**: a `SLICE` candidate from a delivery branch into the integration
  branch.
- **Final PR**: the `FEATURE` candidate whose head is the integration branch and
  whose base is the release branch, reviewed from `featureBaseSha`.

When the two branches differ, the protocol binds scope to target: a slice PR must
target the integration branch, and only the final PR may target the release
branch. When they are the same (the single-PR shape), every PR targets the release
branch and no standing merge authority exists.

Every merge into the release branch, in any rigor, needs a per-PR human
instruction recorded as `authorize-merge` for that PR's number, head and base; the
agent then executes it through the protected merge. Standing grants may name only
a distinct integration branch.

## Configuration for delivery (written at run start)

Merge preparation and execution use this configuration; there is no
configuration-free delivery path. The Git fallback names no branches, so:

- **Absent, GitHub remote.** `run.start` writes a minimal configuration at the
  repository root: the current branch as `featureId` (the same feature home the
  fallback uses), alias `repository`, `path: "."`, the GitHub remote (`origin`, or
  the only GitHub remote when origin is not one), and the repository's default
  branch as both `integrationBranch` and `releaseBranch`. Integration equal to
  release means only per-PR
  human merges exist. The default branch is observed with non-admin access
  (`gh api --method GET repos/{owner}/{repo}`, field `default_branch`). The file is
  written atomically and never over an existing file, and `/.agentic-workflow.json`
  is added to the repository's local excludes
  (`$(git rev-parse --git-common-dir)/info/exclude`). The run's `STARTED` event
  records what was observed and written (and retains the bytes); `status` reports it
  under `workspace`.
- **Not written.** With no GitHub remote, when the default branch cannot be
  observed, when the current branch is the default branch, or when `run.start`
  delegates (delegation needs an existing configuration with a protected release
  branch), the run starts without a configuration. The reason is recorded and
  `status` says that delivery needs one.
- **Existing, same feature.** Used unchanged. The current branch belongs to the
  configured feature when it is the feature branch, one of its sequential delivery
  branches (`<featureId>-NN-<description>`) or its distinct integration branch.
- **Existing, different feature.** `run.start` stops and writes nothing; a stale
  file never silently points a new run at another feature's records. Only an
  explicit human instruction continues: `workspace: {confirmFeature: "<featureId>",
  authority}` when this run belongs to the configured feature after all (used
  unchanged), or `workspace: {replace: true, authority}` to replace a
  single-repository configuration at the repository root with a minimal one for the
  current branch. The replacement is recorded with the previous bytes retained.
- **Fresh resumption.** `run.resume-current` that finds nothing to resume (no
  current run and no retained activation) starts a fresh run, so every rule above
  applies to it, including the different-feature stop. Resuming an existing run
  writes nothing.
- **Existing run without configuration.** `workspace.configure` (CLI
  `gatereeve workspace configure`) writes it under the same rules and records
  `WORKSPACE_CONFIGURED` in that run. `merge.prepare` fails with a message naming
  it through an entry point present in the installation.

Delegated merges still need a distinct integration branch, which a person
configures explicitly (with `featureBaseSha` for a feature-final review).

Delegated autonomy needs a configured release branch for every repository, observed
as protected through GitHub's non-admin branches API, and delegated merges exist
only for `SLICE` PRs into a distinct integration branch. The Git fallback cannot
delegate.

## Repository tripwire configuration

Light-run tripwires are configured per repository, not in this workspace file: a
committed `.gatereeve/tripwires.json` at the repository root extends or narrows the
built-in categories (see PROTOCOL.md, Tripwires). It is read from each candidate's
pinned base commit, and changing it is itself a tripwire hit.

## Resolution

Run the portable resolver from the installed plugin resource root:

```bash
python3 "<plugin-root>/resources/scripts/workflow_context.py" resolve \
  --cwd "$PWD" \
  --json
```

The resolver walks upward from the invocation path and uses the nearest
`.agentic-workflow.json`. Its containing directory is the workspace root, and
the cumulative feature record is:

```text
<workspace-root>/docs/issues/<featureId>/
```

Repository paths must be relative to the workspace root and may not escape it.
With one repository, commands infer it automatically. With multiple
repositories, invocation from inside a configured repository selects the most
specific matching path; otherwise pass `--repository <alias>`.

If no configuration exists, the resolver uses the Git fallback: the current Git
repository is the workspace, the current branch is the feature identity, and
documents live under `docs/issues/<current-branch>/`. Starting a run there writes
the configuration described above when the repository has a GitHub remote; the
feature identity and home stay the same.

## Sequential delivery branches

For local slice delivery, keep the feature/integration branch and use the last
accepted checkpoint as the next base. For hosted slice delivery, the first
delivery branch may use the exact feature ID. Later PRs use a fresh
branch containing the stable feature ID, an ordinal, and a slice description:

```bash
python3 "<plugin-root>/resources/scripts/workflow_context.py" delivery-branch \
  --feature-id tb-1234-my-important-feature \
  --ordinal 2 \
  --description application-shell
```

This prints `tb-1234-my-important-feature-02-application-shell`. In hosted mode, begin every
later slice from the updated integration branch after the preceding PR merges.
After the last slice, the final PR runs from the integration branch into the
release branch.

## Tracking policy

The workspace configuration is local and untracked by default. A client-level
repository may deliberately track it. Workflow tools must not silently edit a
repository `.gitignore`, global ignore file, or other Git policy to hide the
configuration. The one exception is explicit and recorded: when `run.start` or
`workspace.configure` writes the configuration, it adds that file alone to the
repository's local `info/exclude` and records the change with the run.

## Current source and review context

Use current `candidate.prepare` with explicitly selected repository aliases and
full base/head SHAs. The resolver supplies repository paths and delivery policy;
caller-supplied external paths are not authoritative. Requirements and evidence
remain in the parent feature home with Git tracking optional. Candidate capture
binds raw requirements, application source and repository policy separately.

Keep application source clean and exact. Protected merge resolves actual remote
refs, checks the prepared source/target on an open PR (draft or ready), and
requires explicit authority before merging. Closed-PR delivery is retired: a
`keepPullRequestsClosed: true` setting is refused and a retained `false` is
ignored. Never reopen a closed PR merely to help a review. Development branches are integration sinks
unless the user's explicit policy says otherwise; never merge/rebase one into
another branch under the default policy.

No evidence commit/push is required. Local retained reference closure establishes
proof. Read `<plugin-root>/resources/PROTOCOL.md` and `EVIDENCE-PACKETS.md` for current operations,
resumption, accepted exceptions and completion. Old locks/events remain historical
files, not another runtime mode.
