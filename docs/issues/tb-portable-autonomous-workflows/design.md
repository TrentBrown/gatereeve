# Design - tb-portable-autonomous-workflows

**Status:** approved (human approval 2026-12-01)

**Basis:** [Human-led interview, decisions D1–D19](interview.md), closed
2026-12-01. This document synthesizes the ratified architecture. It does not
approve a specification, authorize implementation, grant goal autonomy to this
session, or authorize a deployment, repository creation, or Warren dispatch.

## Problem

GateReeve already defines a rigorous development workflow: human intent and
approved requirements, implementation, exact-candidate verification, independent
paired review, remediation, controlled acceptance and evidence retention. Goal
mode provides unattended authority bounded by a fixed human mandate. But the
workflow currently relies on an attended development environment (such as T3
Code or Claude Code) for its agent runtime and GitHub delivery. Making GateReeve
an external dispatcher of each implementation or review job would duplicate
execution and delivery responsibilities, require worktree and authority handoffs
at every step, and complicate evidence reconciliation.

Warren already provides workload admission, scheduling, isolated workspaces,
agent execution, lifecycle monitoring and host-side Git delivery. It is a
candidate operational substrate for a software factory, but a successful Warren
workload and a green GitHub PR do not by themselves demonstrate GateReeve
acceptance. Warren's disposable workspaces and host-side finalization also do
not automatically preserve GateReeve's authority, exact candidate identity or
review history through subsequent workloads.

There is a broader GateReeve problem independent of Warren: intermediate slice
PRs add GitHub noise and hosted CI latency. The useful unit is a well-defined,
independently reviewed, verified change integrated at an exact commit boundary,
not the hosted PR itself. Merely removing intermediate PRs would be unsafe if
it also removed the validation and evidence that made slices valuable.

## Intent

Provide a factory to which a human intentionally submits a prepared GitHub issue,
including approved design and specification, and receives a reviewed, passing,
unmerged final PR without routine human intervention. Use the existing GateReeve
methodology inside Warren workloads rather than creating a second orchestrator
for individual gates or agent jobs. (D1–D4, D6, D15)

Reduce intermediate PR noise and time spent waiting for hosted CI while retaining
incremental review, verification, remediation and auditable integration. Make
local slice boundaries useful to existing T3 Code users too, not a Warren-specific
exception. (D5, D14, D17)

The first end-to-end use case is bounded to one issue, repository, fixed human
mandate, logical GateReeve workflow and final hosted PR, on Playpen. The normal
implementation runs in one Warren workload; lifecycle continuation can use
additional workloads under the same workflow identity and authority. The endpoint
is a qualified, reviewed, green, **unmerged** PR, or a truthful parked/blocker
handoff when success is unavailable. (D6, D7, D11, D18)

## Chosen shape

### 1. Two independently deliverable capabilities (D5, D14, D17)

First deliver local slice boundaries within GateReeve and validate them in the
existing T3 Code environment. Preserve and regression-test existing hosted slice
behavior. Then integrate the established local boundary capability with Warren.
Keep the changes independently reviewable; the initial Warren work does not need
to solve every external execution environment in order to establish this value.

### 2. Make a slice boundary independent of its delivery medium (D5, D14)

Default **new** GateReeve workflows to local slice integration. Retain hosted
slice delivery as a supported mode and preserve the semantics of workflows already
in progress; do not silently convert existing retained authority or evidence.

A local slice is a logical integration boundary, not an ordinary commit, and
not necessarily a separate branch. The implementation may proceed through a
sequence of accepted checkpoints on the feature branch. Each accepted slice has
its own durable identity and exact base/head, scope, approved criteria and
applicable evidence. The integration receipt demonstrates that the reviewed
change is the one used as the next slice's baseline. A different tree/commit or
an unexpected target movement cannot be passed off as the accepted candidate.

Both local and hosted modes share the current candidate, verification, paired
independent assessment, findings/remediation, decision reconciliation and packet
integrity machinery. No routine gate is removed just because there is no GitHub
PR. Use meaningful local focused tests and affected regression suites; retain
actual receipts and have reviewers assess validation adequacy. Do not fabricate
hosted CI evidence. The difference is that local slices have an explicitly
qualified local integration action/checkpoint, whereas hosted slices still
perform hosted CI, PR publication, authorization and protected merge.

| Obligation | Local slice | Hosted slice | Final feature PR |
|---|---|---|---|
| Pinned candidate and requirements | Required | Required | Required |
| Focused verification and affected regression suites | Required | Required | Required, whole-feature scope |
| Paired independent review and remediation | Required | Required | Required, whole-feature scope |
| Evidence and integration/publication receipt | Local checkpoint | Hosted integration | Hosted publication, merge separately authorized |
| Hosted CI | Deferred | Existing policy | Exact-head passing CI before ready handoff |

Provide accepted checkpoints with identities comparable to PR numbers. Support
annotated Git tags referencing the accepted commit (not modifying its message or
SHA), and remote backup of accepted feature commits where permitted. Tags are
references, not evidence or authority; the GateReeve record is authoritative.
Avoid unnecessary hosted CI by respecting the project's actual trigger policy;
never silently change workflows or push protected/development branches. In Warren,
intermediate backup is not an excuse to expose Git write credentials inside the
sandbox. Specific tag namespace and authorized backup mechanism remain design
implementation details.

Current code already prepares and reviews local commits before push. The existing
core explicitly requires exact-head hosted CI for acceptance in hosted-CI
repositories, and publication/protected merge/integration observation depend on
a hosted PR. The local boundary must therefore be a real, scope-aware qualification
and recorded integration path, not an agent workaround, renamed skill, or generic
CI waiver. The final FEATURE candidate must be assessed over the whole feature
against the release target; accepted slices do not replace the final review.

### 3. Issue preparation is independent of Warren (D1, D3, D4, D19)

Separate the issue-tracker integration and the workload-specific command path.
Illustrative CLI commands (exact syntax will be specified later):

```
gatereeve github prepare <issue>
gatereeve warren dispatch <prepared-feature>
gatereeve warren status <workflow>
```

Preparation creates or resumes the correct feature workspace and uses the existing
supervised interview, design, spec and human approval mechanisms. The approved
design and specification are the minimum required artifacts. Preparation can also
produce plan, issue breakdown, tracker and other lifecycle documents, or leave
permitted remaining planning for the admitted Goal workflow. A pre-created artifact
is reusable only with its actual provenance and approval; a template, a mutable
issue description or a status line is not approval. The plan and issue breakdown
can evolve within the mandate.

Commit the approved artifacts to a Git-accessible preparation branch. The handoff
identifies the issue snapshot/stable issue identity, repository, exact preparation
commit, feature identity, approved artifact commitments and observed human
instructions. Pin the intended release branch and original base SHA separately
from the preparation commit. No merge of the preparation branch is required.
Warren materializes a workspace from the preparation SHA, not whichever ref is
current later. This avoids copying an entire T3 session or relying on an
uncommitted workspace.

Define a narrow internal issue-tracker interface for retrieval, stable identity
and policy-authorized follow-up creation. GitHub is its first implementation.
Defer a public third-party plugin API and additional trackers until a second
implementation demonstrates the needed variability. Do not define issue tracking
in terms of Warren or create a generic execution-backend framework.

### 4. Explicit admission and bounded autonomy (D2–D4, D8–D10, D12)

Intentional authenticated human dispatch is the single admission/authorization
event. It identifies one prepared issue and pins the actual approved artifacts,
immutable mandate (goal and constraints), scope and permission to implement,
test, review, apply existing follow-up policies and deliver an unmerged PR.
There is no automatic backlog/label pickup in v1. Record observed authority in
GateReeve for the named workflow using the existing Goal-mode contract, not by
inferring approval from issue contents or embedding an unverified claim in an
agent prompt. Admission checks release protection and the repository's delivery
policy, availability of the required runtime, independent evaluators and other
mandatory prerequisites, and access to the exact pinned source. A failed
preflight does not launch implementation.

GateReeve Goal mode already permits independently evaluated amendments within a
fixed mandate. Provisionally retain that autonomy: when a strong reason warrants
an amendment, record the justification and original/amended requirements, obtain
independent assessment against the immutable mandate, revalidate affected evidence,
and prominently disclose material amendments in the final PR. A change of the
mandate itself requires human authority. This is deliberately revisitable after
operational evidence establishes the level of trust justified.

If the release target advances, the workflow may autonomously incorporate it and
resolve ordinary conflicts within scope; retain original base/preparation identities
and pin the refreshed base. Requalify affected local review, verification and
exact-head hosted CI evidence as necessary. Mend or park rather than treating an
old acceptance as valid for a new candidate or silently changing the mandate.
Never violate the one-way development-sink rule.

Use host-provisioned, trusted and pinned GateReeve packages and governing code,
not an install chosen or upgraded by the application agent. All continuations
use the same governing version. Preserve existing independent Claude Code and
Codex perspectives with fresh read-only source views, isolated scratch, limited
capabilities, structured verdicts, receipts and original outcomes. No second
provider substitute or isolation downgrade. Warren's main agent runtime and
GateReeve's evaluator runtimes are distinct; there need not be a native Warren
Codex runtime merely to run GateReeve's direct Codex evaluator. Qualify actual
execution, not just installed executables, as an admission requirement.

**D20 — native evaluator isolation boundary (ratified after P5).** The local
Warren sandbox cannot nest Codex's read-only Bubblewrap namespace. Rather than
weakening either isolation boundary, permit GateReeve's existing native
evaluator requests to execute through a narrowly scoped trusted host-side
boundary on the same host, using independently isolated, exact source views
and host-held provider credentials. GateReeve in the workload selects and
requests each review, owns the candidate, validates the actual structured
receipts, retains the evidence, and determines gate progression. The host
boundary admits only the associated workflow's bounded request and verified
source closure, with one-use/replay-safe identities; it is not an arbitrary
command runner, job scheduler or transferable workflow authority. No
per-gate Warren workloads or general provider credential mount. A direct
inside-workload evaluator remains valid only where its native isolation and
credentials actually qualify. The proof and remaining product qualifications
are recorded in the controlled pilot report.

### 5. Execution and lifecycle ownership (D6, D7, D15, D16)

```
Human + prepared issue / Git commit
                |
      explicit mandate + dispatch
                v
   Narrow GateReeve-Warren integration
     admission / correlation / recovery
                |
                v
   Warren managed workload (Claude Code)
   +-----------------------------------+
   | GateReeve Goal workflow           |
   | plan / implement / local slices   |
   | test / paired review / remediate  |
   | whole-feature local convergence   |
   +-----------------------------------+
                |
       exact candidate handoff + store
                v
   Warren host-managed push + final PR
                |
          hosted CI on exact head
          /                     \
       FAIL                     PASS
        |                        |
   continuation of         GateReeve qualifies
   same logical run        and publishes evidence
        |                        |
   new reviewed head       ready, unmerged PR
        |
   update same PR, rerun CI
```

| Concern | Responsible component |
|---|---|
| Issue identity, preparation, human approval | GateReeve's issue integration and existing supervised workflow |
| Scheduling, runtime, sandbox/workspace, workload status, cancellation | Warren |
| Methodology, scope, authority, gates, candidate/evidence, adaptation and remediation | GateReeve |
| Dispatch correlation, state handoff, final delivery/CI reconciliation, necessary continuation | Narrow host-side integration |
| Git branch push and final PR delivery | Warren host-side Git delivery, coordinated by integration |
| Qualification of exact-head hosted checks and publication of acceptance evidence | GateReeve, via the authorized host-side mechanism |
| Release merge and deployment | Separate explicit human authority; not part of factory endpoint |

Use one logical workflow with one initial workload and, only if needed, subsequent
continuation workloads. Admission retains a finite continuation-workload allowance
selected by the explicit operator grant or approved policy. Reconcile admission
replays without counting twice; each genuinely admitted continuation consumes one.
Park before dispatch for exhaustion, repeated unchanged failure without retained
progress, non-remediable external prerequisites or no distinct feasible remedy;
only a new explicit human grant can extend the allowance. This does not cap
productive local review/remediation rounds. The integration component belongs outside Warren core where
existing APIs/extensions suffice; it is a lifecycle bridge, not an external gate
scheduler. It does not decide whether a test or review passes. Keep repositories
separate and do not alter established T3-native MCP or collaboration capabilities.
Only a demonstrated missing contract justifies a minimal Warren core change.

### 6. Final delivery, hosted CI and continuation (D6, D10–D13)

When local feature convergence is reached, GateReeve records the exact candidate
and durable evidence and signals a delivery handoff, not terminal acceptance.
Warren normal process exit alone cannot qualify a candidate. Host delivery must
match the pinned reviewed SHA and authorized release target; any bookkeeping
commit, rewrite, unexpected head or target invalidates the corresponding proof and
requires requalification. Prevent Warren auto-merge or other ungoverned delivery
paths from violating the unmerged endpoint.

The host observes actual PR identity and hosted CI on its exact head. GateReeve
qualifies the CI evidence, checks all required acceptance obligations and publishes
the current review summary and retained handoff before declaring the PR ready.
Do not conflate a successful local agent exit, branch push, PR creation or green
CI with accepted work. A delivery/qualification failure is distinct from a failure
of implementation or review; retain evidence and recover the authorized delivery
when possible. A ready PR is not post-merge feature completion.

On CI failure, resume the same logical GateReeve workflow and persisted authority
in a fresh Warren workload pinned to the current PR head. Diagnose and remediate
within the mandate, run affected checks and independent review of the changed
candidate, and use Warren host delivery to update that same PR. Repeat hosted CI
qualification; a new head cannot inherit the old review qualification. Avoid
Warren's generic CI-fixer modifying a governed PR without these safeguards.

Existing GateReeve follow-up policy remains: authorized deduplicated issue
creation for its applicable defaults, links to originating finding/workflow,
recorded residual risk, and high-severity blockers as currently defined. Use
scoped host-side issue writes rather than general GitHub write credentials in the
sandbox.

A genuine blocker parks the logical workflow after authorized progress. Where
meaningful changes exist and delivery is possible, produce a draft, unmerged PR
listing unmet gates/blockers; otherwise report without an empty or fabricated PR.
Allow an explicit no-PR parked state for admission or delivery failures. Keep the
state recoverable and distinguish parked from ready. Intentional operator
cancellation latches at logical workflow scope, stops active work and prevents
further automatic dispatch or delivery until explicit human resume. Recoverable
unexpected infrastructure failures may continue under the original grant;
reconcile retry and cancellation races without duplicate workload or PR effects.

### 7. Persistent workflow state and telemetry (D7, D13, D16)

Retain the authoritative GateReeve feature run store independently of Warren's
disposable checkout and private HOME, on Playpen. Current GateReeve run stores
already contain versioned SQLite workflow events and referenced objects and are
keyed by repository identity and feature ID, outside checkouts. Use that model
rather than replaying Warren events to fabricate workflow approvals. Give the
logical workflow a stable feature/run/store identity through every Warren
continuation even though the runtime branch and workload IDs may differ.

Illustrative host layout (not a required literal path):

```
/home/trent/.local/share/gatereeve/warren-workflows/<workflow-id>/
    run-stores/stores/<store-key>/
        workflow.sqlite.current-8
        objects/
        ...
```

Provide a narrowly scoped, authorized storage handoff or persistent mount for
that workflow alone, with single active writer semantics. Preserve referenced
artifacts, required local Git source pins/objects, original authority and adverse
outcomes through success, failure, cancellation, reaping and restart. The underlying
application source may be in Git; the run database and evidence are not committed
to the product repository. Do not give unrelated workloads access to the store.
Retention cannot rely solely on best-effort reap observation or the agent exiting
normally. In v1 recovery is on the same host, not cross-host migration.

Retain correlation between Warren instance/run IDs and GateReeve logical
workflow, store, job, attempt and candidate identities. Warren's existing
per-run NDJSON replay/tail and lifecycle events establish operational status;
GateReeve retains fine-grained workflow events and evidence. Reuse the existing
harvester/analytics system. A shared telemetry projection is read/analysis-oriented,
not workflow authority. The first operator surface is CLI submission/status,
Warren's existing workload UI, and existing GateReeve reports; defer dedicated
Desktop integration.

### 8. Evidence before client use (D17, D18)

The local-slice capability must be independently validated in the existing T3
environment first, including that missing/inapplicable evidence, changed pins or
unauthorized scope cannot pass a local boundary and that the hosted mode still
behaves correctly. Evaluate whether fewer hosted CI runs actually improve elapsed
time without an unacceptable increase in final remediation.

Then qualify the Warren integration using a dedicated low-risk test GitHub
repository with protected release branch. Demonstrate the normal multi-slice
path to one reviewed green unmerged PR, a final CI failure with governed
continuation on the same PR, retention and recovery across sandbox reap/restart,
and cancellation without unintended continuation. Also establish actual independent
review execution, exact-head delivery and failure/blocker truthfulness. A mocked
handoff, successful process exit, or green but unreviewed PR alone is insufficient.
Do not use client repositories before the pilot evidence qualifies.

## Alternatives considered

- **Option B — external GateReeve job dispatch to Warren/T3 or interchangeable
  execution backends.** Retain the prior exploration unchanged, but defer this
  architecture. It duplicates lifecycle/delivery authority, increases worktree
  handoffs and requires more state synchronization than the chosen portable
  whole-workflow execution. The chosen lifecycle bridge is intentionally not
  this architecture.
- **Hosted PR at every slice.** Retain as a mode but no longer default new
  workflows to it. It supplies hosted evidence and human-visible PR history
  but creates noise and latency; local accepted checkpoints preserve the useful
  quality boundary. A wholesale removal of slice gates is rejected.
- **Freeze approved requirements absolutely.** Rejected for now in favor of
  bounded, independently assessed, disclosed amendments against the original
  immutable mandate. Tighten if trust evidence warrants.
- **Start from issue text alone / automatic label pickup.** Defer until the
  prepared explicit-dispatch workflow has been proven.
- **Keep all lifecycle activity in one continuously running sandbox.** Rejected
  because Warren finalizes delivery on workload exit; CI troubleshooting may
  require fresh workloads. One single logical workflow remains authoritative.
- **Use Warren's generic CI fixer or auto-merge.** Rejected for governed PRs:
  such an action must preserve GateReeve evidence, authority and exact-head
  acceptance, and the endpoint is unmerged.
- **Commit workflow DB to product Git, reconstruct from logs, or share all host
  stores with sandbox.** Rejected: separate persistent workflow authority and
  least-privilege scoped access are required.
- **New desktop UI, generalized backend or public tracker plugin ecosystem.**
  Defer until the CLI-first single-tracker single-host end-to-end path warrants
  such expansion.

## Constraints

- No weakened gate, fabricated result, downgraded isolation, waived mandatory
  factual obligation or claim of actual acceptance without sufficient evidence.
- Source and authority must be bound to exact identified revisions. Retain
  original decisions, amendments, failed attempts and review receipts.
- No automatic release merge, deployment or unauthorized GitHub actions; existing
  human authority and configured hosted delivery safeguards remain operative.
- Never merge or rebase a `development` or `development-*` branch into another
  branch. Preserve existing worktrees and retained Option B artifacts.
- No arbitrary host write access or unnecessary credential exposure within Warren.
  Single-writer durable state, scoped issue/PR actions, and cancellation must be
  enforced rather than merely instructed.
- Reuse current GateReeve Goal contracts, run store and evidence infrastructure,
  independent evaluator adapters, approved preparation process and telemetry;
  no second source of gate authority. Existing workflows must still work in their
  native T3 environment, including hosted-slice opt-out.
- Limit v1 to a deliberate prepared issue, one repository, Playpen, one logical
  workflow and one final PR; no issue-only autonomous planning, cross-host
  transfer, generic execution backend, additional tracker or dedicated Desktop UI.

## Open risks

Observed implementation facts below were established by read-only inspection of
GateReeve source at `38d19af2` (current/8, release rc.36) and Playpen's installed
Warren v0.19.3 at `645517b6`. They are not claims that the proposed integration
already works. Resolve these feasibility questions during authorized subsequent
work; if a necessary prerequisite cannot be demonstrated, report a blocker rather
than relaxing a ratified requirement.

| Risk / open engineering question | Evidence and required direction |
|---|---|
| Local boundary qualification, integration and compatibility | `plugin-src/shared/resources/commands/pr-boundary.md` already reviews local commits; `current/core.js` explicitly ties hosted-CI acceptance to exact head, and `current/actions.js` requires hosted PR identity for protected merge. Keep gate semantics and introduce genuine local-scope passage/receipt; regression-test hosted mode and retained in-flight histories. |
| Transfer of human approval and stable feature identity | `current/core.js` pins design/spec and supports observed approval resumption. Warren `baseCommit` can pin preparation, but the workload branch name and hosted target are independent; `ref` affects PR base at reap. Specify trustworthy authority representation, identity resolution, repo/base validation, durable dispatch deduplication and replay, not agent-supplied authority. |
| Evaluator feasibility | Playpen has Claude Code, Codex CLI, Node and Bubblewrap on the host; Warren ships Claude Code/Pi adapters, not native Codex. GateReeve direct adapters require fresh isolated execution and current receipt contracts. Prove prerequisites, credential availability and safe evaluator execution under Warren, including nested isolation where applicable; fail admission if unavailable. |
| Persistent store and source retention | Warren `runtime/local/paths.ts` has per-sandbox HOME/workspaces and teardown removes them. Its local profile offers read-only host paths, not a general writable mount, and `pre_reap` is observe-only. Prove a scoped authorized durable storage mechanism including source objects, single-writer recovery and crash/cancel behavior without widening sandbox access. |
| Exact-head host delivery | Warren local `finalize.ts` can create bookkeeping commits before push and reap owns delivery; `pr-open.ts` targets `ref` or default. Prove delivery of the reviewed commit to the intended target, prevent auto-merge/conflicting fixers, and make mismatch fail closed. Goal-mode `review.publish` needs observed matching PR head; retain proof and reconcile delivery independently. |
| Hosted CI continuation and terminality | Warren local `drive.ts` marks successful exit as success; `ci-fixer` dispatches generic fixes to the existing PR branch. Neither means GateReeve acceptance. Establish durable handoff, exact-head CI qualification and governed continuation, park/cancel recovery and duplicate-safe replays. Existing Goal stop/park conditions need compatible delivery and no-PR blocker semantics. |
| Follow-up and telemetry access | GateReeve presently creates follow-up issues using GitHub CLI; its harvester and metrics are separate from authority. Establish scoped host-side writes and correlated, retained telemetry without unrestricted credentials or duplicate issue effects. |
| Performance and usability | The reduction in hosted CI executions is intentional; the elapsed-time benefit and later failure-detection tradeoff have not been measured for local slices. Measure complete time to trustworthy handoff, rather than model cost or number of gates alone. |

## Changes

- 2026-12-01: Initial draft synthesized from the closed human-led interview
  (D1–D19). Pending explicit human approval.

- 2026-12-01: Trent approved the design and authorized specification drafting.

- 2026-12-02: D20 ratified following the actual nested sandbox failure and host-side native paired transport proof; clarify finite admitted continuation allowance and park conditions under the existing Stage B mandate.
