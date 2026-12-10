# GateReeve CLI

Commander.js tooling for observing and enforcing the GateReeve
workflow protocol. The same executable retains plugin composition, validation,
and release operations under the `plugin` namespace. It is optional: installed
native plugins invoke their packaged copy of the same protocol core directly.

Use [`../DEVELOPMENT.md`](../DEVELOPMENT.md) for the complete development
lifecycle and [`../RELEASING.md`](../RELEASING.md) for the guarded publication
runbook. This file is the concise CLI setup and command reference.

## Setup

```bash
cd cli
npm install
```

Node 22.13 or newer is required.

From the repository root, use `npm start --prefix cli -- <arguments>`. A local
or global installation of this package exposes `gatereeve <arguments>`. The
package stages an exact projection of the canonical plugin resources during
packing; do not edit the generated `cli/resources/` directory.

The command tree uses pinned `commander` plus a repository-local recursive help
renderer. It has no exact non-LTS engine dependency and installs without an
expected `EBADENGINE` advisory.

## Temporary storage

`gatereeve cleanup` previews registered temporary runs under the host temporary
directory's `gatereeve/runs/`. Add `--apply` to recheck and remove eligible runs,
plus obsolete registered local DMGs under `~/.local/share/gatereeve/installers`.
The latest successful installer, active consumers, mounted/open files and
unexpired holds are protected. Use `--run <id>` to limit scope to one scratch run
(it never cleans installers). `gatereeve doctor` reports a quick read-only
storage inventory; the installed workflow Doctor includes the same advisory.

Use `gatereeve scratch run --purpose test -- /absolute/tool args` for disposable
commands. The command starts inside a new scratch directory; use `--cwd /absolute/project`
to keep a project working directory. Child `TMPDIR`, `TMP`, and `TEMP` are managed,
including nested GateReeve operations. Export required results outside scratch. `--keep-hours 24` sets a diagnostic hold. Unknown activity,
mounts, malformed records and unregistered legacy folders are protected.
See [storage policy](../plugin-src/shared/resources/STORAGE.md) for lifecycle,
diagnostic retention, interrupted-run limits and desktop package verification.

Default local desktop packaging and verification register their successful DMG
and clean older eligible copies on completion. If cleanup is deferred, the same
policy runs during `gatereeve cleanup --apply`. Only DMG payloads are deleted;
checksums, verification records, installed apps, rollback copies and recovery
packets are preserved. Explicit output paths, signed release outputs and legacy
downloads remain outside automatic cleanup.

```sh
gatereeve installer add /absolute/successful.dmg --version 0.1.0-rc.22
gatereeve installer hold <id> --until 2027-01-01T00:00:00Z --reason investigation
gatereeve installer use <id> /absolute/tool '{installer}'
gatereeve installer release-hold <id>
```

`add` copies an explicitly selected successful installer and preserves its
original. It does not import a directory or authorize deleting legacy files.
`use` holds a process lease until the supervised consumer finishes; `{installer}`
is replaced when it is an entire argument, and `GATEREEVE_INSTALLER_PATH` is also
available to the child. Do not detach consumers. Set `GATEREEVE_INSTALLER_ROOT`
to use a different private cache; an existing unowned directory is never adopted.

## Workflow commands

```bash
gatereeve status --json
gatereeve run start --implementer <context>
gatereeve run start --implementer <context> --slice-delivery hosted
gatereeve run resume-current --implementer <context> --planning approvals.json
gatereeve workspace configure
gatereeve validate-spec
gatereeve candidate --pin app=<base-sha>..<head-sha> --criterion R1 --scope SLICE
gatereeve ready
gatereeve slice integrate --candidate <hash>
gatereeve slice show --checkpoint <hash>
gatereeve slice tag --checkpoint <hash> --source-repository <alias>
gatereeve slice backup <authority.json>
gatereeve evaluate verification --configuration verification.json
gatereeve evaluate code spec --provider claude-code --model opus
gatereeve evaluate judge --provider claude-code --model opus
gatereeve milestone check acceptance --json
gatereeve decide --help
gatereeve merge prepare --help
gatereeve publish-review --help
gatereeve review-planning --help
gatereeve decide-delegated --help
gatereeve apply-delegation --help
gatereeve follow-ups --json
gatereeve follow-ups decide decide.json
gatereeve follow-ups render
```

Delivery always uses a workspace configuration (`.agentic-workflow.json`).
`run start` in a repository with a GitHub remote and none writes a minimal one:
the current branch as the feature and the GitHub default branch (observed through
`gh api repos/{owner}/{repo}`) as both the integration and the release branch, so
only per-PR human merges exist. It is added to the repository's local excludes
(`.git/info/exclude`), never committed, and recorded with the run start. When the
default branch cannot be observed, or there is no GitHub remote, the run starts
without it and `status` says why. A configuration naming another feature stops
`run start`: pass `--confirm-feature <featureId>` (the run belongs to it) or
`--replace-workspace`, each with the human's `--instruction` and
`--instruction-context`. For an existing run without a configuration,
`workspace configure` writes it under the same rules; `merge prepare` names it
when the configuration is missing.

The planning backbone remains interview, approved design, validated spec,
plan/issues, and explicit implementation authority. The model chooses work order
inside that phase. Ready declares intent; evaluation runs only when requested.
Required proof, accepted exceptions and authority govern milestone passage.
No fixed remediation limit or per-commit gate exists.

Use `gatereeve help --recurse` for exact options. Native plugins call the same
current core directly; the CLI is optional. Historical journals remain untouched.
Resume records observed approvals without replaying an old state machine.
Parent-folder requirements and retained evidence need not be Git tracked.

For example, `verification.json` for a repository aliased `app` can contain:

```json
{
  "checks": [{ "repository": "app", "command": "npm", "args": ["test"], "purpose": "Project tests" }],
  "externalRuntimeInputs": { "app": [] }
}
```

Use an empty list only after establishing that the checks have no additional
external dependencies beyond the inputs captured automatically. Otherwise list
the absolute dependency files or roots. The old `--checks` shortcut is retired;
it cannot express this scope commitment. Use `--configuration` for runner checks.

The review commands above automatically select applicable retained Verification
evidence. `verification.json` configures the runner; it is not evidence. Use
`--consume` only with a JSON array of retained result references when explicitly
selecting evidence.

Runner checks contain command, args, repository and purpose. The native operation
requires `configuration.externalRuntimeInputs` for each checked repository, listing absolute external dependency roots/files (an explicit empty array declares no additional external inputs). Executable/shebang chains, known package trees and resolvable argument files are bound automatically; opaque dependencies must be declared conservatively. The runner
also accepts configuration.runtimeInputs (repository alias to relative paths) for
additional runtime dependencies/configuration, and explicit external validUntil
conditions. All inherited environment values are hashed and the runner receives that frozen environment; values are not logged. Environment differences conservatively invalidate runner proof. Installed
node_modules and .venv bytes and executable identity are included automatically.
Unknown external state requires fresh evidence or an explicit scoped exception.

`follow-ups` (default subcommand `list`) lists the run's follow-up records:
review findings that did not block and pre-existing conditions a gate
reported. `follow-ups decide <file>` runs `followup.decide`; for example,
to apply the policy defaults to every undecided follow-up after the human
answered "accept the defaults":

```json
{ "select": { "status": "undecided" }, "defaults": true, "reason": "Defaults at Completion",
  "authority": { "kind": "policy-default", "instruction": "Accept the defaults.", "context": "Completion follow-up question" } }
```

`new-work` decisions file GitHub issues through `gh` (or record a seed without
a GitHub remote). `follow-ups render` regenerates `follow-ups.md`. Completion
refuses undecided follow-ups.

A human decision records the actual instruction and scope. It does not authenticate
the speaker. Merge preparation produces an exact action for authorization; the
protected adapter rechecks evidence, branch direction, PR identity and hosted
checks. SessionStart guides the model; arbitrary shell actions are not intercepted.

## Maintainer commands

```bash
# Compose every registered plugin for both native platforms.
gatereeve plugin build

# Compose every registered Codex package with explicit provenance.
gatereeve plugin build \
  --platform codex \
  --plugin-version 0.1.0 \
  --source-commit "$(git rev-parse HEAD)"

# Remove generated packages.
gatereeve plugin clean

# Display the complete recursive command tree.
gatereeve help --recurse

# Validate the workflow and platform contracts.
gatereeve plugin validate

# Check canonical sources for inventory drift and non-portable content.
gatereeve plugin lint

# Validate both native manifests, catalogs, and activation hooks.
gatereeve plugin validate-native

# Inspect release tags, GitHub Actions runs, and the deployed marketplace.
gatereeve plugin release list

# Verify the currently deployed marketplace release.
gatereeve plugin release verify

# Create an offline ZIP and checksum for the deployed release.
gatereeve plugin release bundle

# Run deterministic composition tests.
npm test
```

## Release commands

New coordinated releases use schema-v2 hosted preparation, read-only
finalization, protected dry run, and separately approved publication. Local CLI
commands inspect retained packets and support exact-record recovery; they are
not an alternate production authority. The complete procedure lives in
[`../RELEASING.md`](../RELEASING.md).

```bash
# Inspect candidate checksums, trust, approval, and per-surface state.
gatereeve plugin release inspect-record \
  --release-record /path/to/coordinated-release/release-record.json

# Inspect the sealed schema-v2 primary publication packet.
gatereeve plugin release inspect-hosted \
  --release-record /path/to/hosted-publication/release-record.json

# Run read-only preflights against the exact sealed primary plan.
gatereeve plugin release publish-hosted \
  --release-record /path/to/hosted-publication/release-record.json \
  --plan-sha256 <PLAN_SHA256> \
  --dry-run

# Create a record locally from already verified candidate inputs.
gatereeve plugin release coordinate --help

# Watch a release started elsewhere.
gatereeve plugin release watch --tag v0.1.0-rc.2

# Bundle a verified release for repository-independent installation.
gatereeve plugin release bundle --tag v0.1.0-rc.2 --output-dir ~/Downloads

# Inspect the separate Cask record linked to completed primary publication.
gatereeve plugin release inspect-cask-hosted \
  --cask-record /path/to/linked-cask/cask-record.json

# Run read-only Cask preflights against its separately sealed plan.
gatereeve plugin release publish-cask-hosted \
  --cask-record /path/to/linked-cask/cask-record.json \
  --plan-sha256 <CASK_PLAN_SHA256> \
  --dry-run
```

An ad-hoc development record is intentionally not publishable. Hosted
publication requires complete Developer ID trust evidence, both native
verification authorities, exact finalization, the inspected plan digest, and
approval from `release-publication`. A dry run records no approval and has no
write token.

`gatereeve plugin release prepare`, `coordinate`, `finalize-hosted`, and
`prepare-cask-hosted` are low-level nonpublishing workflow operations.
`finalize-hosted` rejects Plugin, DMG, or native evidence inputs that differ
from the trusted lifecycle. `prepare-cask-hosted` accepts only a completed
primary record and binds direct public-DMG installation and launch proof.
Schema-v1 coordinated and Cask commands remain readable for immutable history;
their publication commands are no longer exposed. New release mutation is
reachable only through `release-conductor.yml` `start` or `resume`.
`gatereeve plugin smoke-install` remains a separate native-manager test.

`gatereeve plugin release bundle` verifies the selected deployed release, archives
the exact marketplace commit, adds the repository's canonical `INSTALL.md` and
`USER-GUIDE.md`, and writes a SHA-256 sidecar. With no `--tag`, it selects the
currently deployed release. Existing artifacts are preserved unless `--force`
is supplied. The bundle contains both Codex and Claude packages and does not
require recipients to access this repository.

The build rejects symlinks and overlay collisions, removes stale package output,
sets the native manifest version, and records source provenance plus the shared
file inventory under `.workflow-build/` in each generated package.

### Candidate readiness and explicit evaluation

`gatereeve candidate --pin <alias=base..head> --criterion <id> --scope FEATURE`
retains the selected source and approved local requirements. FEATURE scope uses
each repository's configured original `featureBaseSha`. `gatereeve ready`
records readiness without launching a reviewer. The model requests evaluations
explicitly with `gatereeve evaluate <gates...>` and chooses their order within
the authorized phase. For the required boundary pair, record runtime discovery
and choices with `gatereeve select-reviewers selection.json`, then request
`gatereeve review-boundary`. The two complete reviews use different model
providers and run in parallel with independent initial context. Each covers code,
requirements, evidence, scope and findings. Separate code/spec/Judge assessments
remain optional; both boundary perspectives are required in full and light rigor.

While reviewers run, `gatereeve review watch` shows one line per review attempt:
elapsed time, files read, the last tool call, tokens and state (`--follow`
redraws every 2 seconds until all have finished; `--json` prints the data).
Progress goes to the human only and never reaches a reviewer. Every launched
attempt retains its exact prompt, input, schema and event stream in the run
store; `gatereeve read activity <review record hash>` rebuilds a finished review
from the run store alone.

Reviewer models are agent-selected from available capabilities, preferring
suitable daily-driver models at high effort and honoring developer instructions.
The selection JSON is an input to a recorded run decision, not persistent model
configuration. The main implementing thread keeps its chosen model.

Autonomy is `supervised`, `delegated`, `mandated` (formerly `autonomous`, still accepted as an alias) or `goal`, defaulting to supervised. `goal` adds unattended rules to mandated authority: no questions, agent decision entries, a park operation (`goal.park`) and a Stop hook.
Use `gatereeve run set-dial choice.json` for an explicit named-run grant;
autonomous authority additionally retains the human goal and constraints.
`gatereeve adjudicate-review judgment.json` can record eligible residual risks
and a reasoned iteration stop under autonomous authority. Original reviews keep
their verdicts. Missing assessments, mandatory failures and known mandate
violations still block; final release merge remains separately authorized.

Coordinator reports (issue #264): `gatereeve run start --report-target
t3:<threadId>` (or `warren:<crd_ coordinator ID>`, with optional
`--report-title`) records where reports on the run go, and
`gatereeve report target <target> | --clear` changes it later. On a reportable
state (`blocked`, `failed`, `parked`, `question`, `ready-pr`, `merged`,
`done`) `status` carries the prewritten STATE/NEEDS message; for a `t3:`
target, `next` is a `report` step until `gatereeve report record --key <key>`
confirms the agent sent it. A `warren:` target is never sent: Warren holds a
dispatched run's state for that coordinator. Steer governance (issue #267):
inside a Warren workload, `gatereeve steer assess <file>` (`steerId`,
`assessment` `in-mandate` or `scope-change`, `reason`) records the agent's
judgment of each steer the host recorded; see PROTOCOL.md, Coordinator
reports and steer governance.

`gatereeve status` shows milestone blockers and any accepted exceptions with
their original outcomes and consequences. `--json` retains full structured
detail. The installed plugin exposes the same current protocol without requiring
this optional CLI. See `resources/commands/advisory-review.md` for readiness and
`resources/commands/pr-boundary.md` for the required milestone obligations.

When the merge target has advanced since the original feature base, fetch its full
commit and include `--target app=<target-sha>` with `gatereeve candidate`. Keep
`--pin app=<original-feature-base>..<head>` for a FEATURE assessment. GateReeve exports
the target snapshot for interaction review, invalidates affected proof when it changes,
and requires the protected merge action to match that assessed target.

### Unattended acceptance and explicitly authorized merges

An agent may record a user's scoped standing instruction once, then apply it to
fully passing candidates. Acceptance-only grants do not authorize merging.
For example, `standing-scope.json` may contain:

```json
{
  "actions": ["accept", "authorize-merge"],
  "candidateScopes": ["SLICE"],
  "repositories": [{"alias": "product", "headPrefix": "tb-example-feature", "baseBranch": "tb-example-feature", "methods": ["merge"]}],
  "expiresAt": null
}
```

Record `decide authorize-standing --subject <current-commitment-hash> --scope
standing-scope.json` with the usual `--instruction`, `--context`, `--reason` and
`--consequences` from the actual user decision. Use `apply-authorization --grant
<grant-event-hash>` after all required gates PASS. For a permitted merge, supply
`--action <prepared-action.json>` containing the action returned by `merge prepare`
(the CLI JSON response's `data`, not its envelope), publish the current review
summary with `publish-review --source-repository <alias> --number <n>`, then use
`merge execute`. `baseBranch` must be a distinct integration branch: a grant naming
the release branch is rejected, and the final PR into the release branch always
needs a per-PR human `decide accept --continue-with authorize-merge --action ...`.
The exact action is retained and rechecked at execution. To revoke, use `decide
revoke-standing --subject <grant-event-hash>` with the observed instruction.

Under delegated autonomy (a human `run.set-dial` delegation naming the run, after
the release branch is observed as protected), `review-planning design|spec|brief`
runs the independent planning review, `decide-delegated` records
`approve-design`/`authorize-implementation` citing the delegation and that PASS,
and `apply-delegation --action <prepared-action.json>` accepts and authorizes a
fully passing `SLICE` PR into the distinct integration branch. Release merges
still need the per-PR human decision above. See PROTOCOL.md (Delegated autonomy).

For acceptance only, remove `authorize-merge` and `methods`. A null expiry lasts
only for the current approved feature run; a UTC timestamp limits it further.
Changed requirements/approval, repository configuration, expiry or revocation
block subsequent use. Feature completion still requires actual integration and
all completion obligations. This grant never authorizes deployment or publishing.
PRs stay open, draft or ready for review (draft status is never a
precondition). Closed-PR delivery is retired: a repository configuration with
`keepPullRequestsClosed: true` is refused, and a retained `false` is ignored.

### Preserved exception policy

An explanation exception requires an explicit `policy-amend` decision naming
`explanation`; an ordinary waiver cannot bypass it. Enabled Whiteboard ordinarily
allows only an observed human `NON_BEHAVIORAL` classification with retained evidence.
Supply `--waiver-basis basis.json` with `{"classification":"NON_BEHAVIORAL",
"evidence":<retained-artifact-reference>}` on the Whiteboard waiver. Missing or altered
basis bytes block its use. A behavioral Whiteboard exception requires an explicit
`policy-amend` naming `whiteboard`. Neither policy amendment can waive integrity,
factual truth or action authority. Requirement amendments supersede old direct
approvals and candidate authority even if earlier document bytes are restored.

## Workflow performance metrics

Local measurement is enabled by default with an explicit off switch. CLI,
desktop and the local MCP adapter share the same bounded store and calculations.
See [measurement usage and privacy](../plugin-src/shared/resources/PERFORMANCE.md)
for wrapper/import commands, retention, capture limits and MCP configuration.
No metric changes required validation or authorizes reuse. Preserve active
sessions during upgrades and verify activation separately.

`gatereeve metrics convergence [--dataset <id>] [--project <label>] [--since <date>]
[--until <date>] [--format json|markdown]` reports the four review convergence
measures (rounds to PASS, demoted findings, escaped defects traced to demoted
findings, second opinion) and a per-reviewer table from the local reporting
store or a fixed dataset. Rows recorded before these fields are not recorded,
never zero.
