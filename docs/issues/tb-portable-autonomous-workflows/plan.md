# Plan - tb-portable-autonomous-workflows

**Feature:** `tb-portable-autonomous-workflows`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-01
**Status:** Stage A independently accepted in unmerged PR #205; Stage B mandated implementation in progress, D20 amendment pending requalification

## Inputs

- `spec.md` controls scope, required behavior and rubric mapping. Trent approved
  the validated specification: “Yes, I approve the specification. Let's
  proceed with the implementation plan.” The original current/8 validation records
  approved spec SHA-256 `ff3a1738eef71ef9a5685296c00f16ac920189dbc6ab3732997003e55a0b5578`.
- `design.md` is human-approved and pins the architecture, authority, and
  separation of local slice delivery from Warren execution.
- `interview.md` records D1–D20. The original Option B worktree and artifacts
  remain separate and untouched.
- The governed run started full/supervised; Stage A is accepted and Stage B
  is under the explicit scoped mandate. D20 requires amended-spec requalification.
  Neither the mandate nor pilot permission grants release merge or deployment.

## Strategy

### Two independent delivery stages

**Stage A — GateReeve local slice boundaries (P1–P4, R1–R4).** Reuse the current
candidate, test evidence, pair review, findings, dependency-scan, packet and
acceptance machinery. Make the delivery medium explicit (local or hosted),
qualified by scope and retained policy. Establish a new default only for new
runs, and preserve in-progress workflows. Demonstrate a real multi-slice
checkpoint path in T3 Code before Warren integration depends on it. This is an
independently reviewable delivery unit and can be separately delivered with
explicit human approval. Under the existing workflow, assess the Stage A rubric
as a SLICE, not a false FEATURE pass of the combined 16-row specification. If
separate release requires its own feature run, derive a Stage A-only reviewed
spec and branch from the approved scope before changing delivery history; do
not duplicate or fabricate authority. Stop at the Stage A review/delivery
boundary for the human's separate release/merge decision, if applicable.

**Stage B — Issue preparation and Warren integration (P5–P10, R5–R16).** Build
on the qualified Stage A capability. Keep GateReeve's current store/authority
and workflow execution within the managed workload. A narrowly scoped host
integration coordinates only admission, persistence, delivery and lifecycle
continuation. Use GitHub issue preparation independently of Warren; CLI-first
with separate `github` and `warren` namespaces. Treat the installed Warren
v0.19.3 implementation at `645517b6` as observed research, not a permanent API
guarantee. Recheck the actual supported integration surfaces during P5; do not
promise a core change or a new runtime adapter without demonstrating need.

### Delivery and safety guardrails

- Preserve GateReeve current/8 historical runs and artifacts. Select the
  compatibility/migration approach from observed code and tests; never
  reinterpret recorded hosted acceptance as local acceptance. Scope decisions
  about schema, execution contracts and cross-repository changes belong in the
  scratchpad and are triaged under the existing workflow.
- A local slice does not imply direct writes to the release or development
  branch. Record exact candidate and integration baseline; optional backup
  actions must preserve the same commit and obey repository permissions/CI
  policy. Verify source and target before merges/rebases; development branches
  are one-way integration sinks. Preserve hosted-release safeguards.
- Stage A must be qualified before proceeding to Stage B integration. A
  prerequisite feasibility analysis may be read-only before Stage B, but no
  Warren service modification or dispatch is implied by this plan. Any
  required host provisioning, credential setup, repository creation, or live
  test that changes external state needs the applicable human authority.
- Use existing repository-native packaging/staging and verification processes.
  Authoritative plugin source must remain the source of generated CLI/Desktop
  copies; prove package parity, not just an edited mirror. Avoid dependency
  changes unless necessary. If needed, follow the existing dependency scan
  procedure.
- Do not replace existing independent providers with synthetic or weaker
  approval, loosen isolation, grant general GitHub writes in a sandbox, or
  alter Warren auto-merge/CI configuration without authorized safe integration.
- Preserve the user's PR closure preference in the current supervised
  development work; the future explicitly authorized factory's ready endpoint
  is a qualified unmerged PR, as specified. Neither this plan nor its proof
  authorizes a release merge or deploy.

## Steps

### Stage A — local slice boundary

- **P1. Define and retain slice delivery policy and compatibility.** Trace the
  current contracts, run start/resume, workspace context, candidate scope,
  CLI/status/harness guidance and hosted delivery paths. Introduce the explicit
  local/hosted selector and durable run policy, defaulting only new workflows
  to local slices. Establish regression fixtures for full/light new runs,
  explicit hosted selection, retained active hosted runs and final FEATURE CI.
  Update `current/{contracts,core,workspace,adapter,authorization}.js`, CLI
  command/status presentation and relevant documentation where applicable.
  **Advances:** R1.
- **P2. Implement exact local qualification and checkpoint integration.** Reuse
  applicable candidate/readiness, local focused/regression Verification,
  independent pair review, decision/finding reconciliation and packet checks.
  Add the local SLICE passage and recorded integration identity/receipt without
  creating a PR or asserting hosted CI. Keep the final FEATURE/hosted path
  intact. Model stale pins, requirements, target drift, insufficient evidence,
  authority refusal and interrupted operations explicitly; the next slice
  starts from the accepted integration result. Target existing `core.js`,
  `evidence.js`, `coverage.js`, `ci-qualification.js`, `actions.js`,
  `source-retention.js`, `authorization.js` and relevant delivery/projection
  seams rather than cloning their proof logic. **Advances:** R2, R3.
- **P3. Present durable slice identity and optional Git references/backup.**
  Expose accepted boundaries, exact commits and evidence through current CLI
  and reports; support annotated tags and permitted remote feature backup,
  without changing the reviewed SHA. Use the existing Git checks and scoped
  authority. Make tag/backup failure or partial success truthfully retryable;
  reject unaccepted or mismatched commits and unauthorized source/target
  direction; preserve the existing hosted path. Update the PR-boundary skill
  and appropriate docs to distinguish local checkpoint from hosted delivery.
  **Advances:** R3, R4.
- **P4. Independently qualify Stage A in T3 Code.** Stage packages via the
  existing build path and run the focused current core/dials/delivery/goal/
  reviewer/CLI/workspace and source-retention regression suites and broader
  applicable verification. Demonstrate multiple local accepted checkpoints
  with actual exact-pinned validation/paired evidence and inspect a hosted
  compatibility path in an authorized controlled environment. Record CI
  invocation counts and comparable elapsed observations where available;
  do not assume a speed gain. Reconcile R1–R4 and publish a scoped independent
  review artifact using the current governed boundary. No Stage B work may
  rely on an unqualified Stage A. **Advances:** R1–R4, R16.

### Stage B — prepare, dispatch, and return a governed final PR

- **P5. Resolve admission and environment feasibility before integration.**
  Inspect the actual provisioned Warren API/runtime, supported extension points,
  exact Git checkout/delivery identity, GateReeve package activation, available
  dependencies and paired provider credential/isolation prerequisites. Establish
  the supported, narrowly scoped state and authority handoff options and
  document genuine blockers. Do not weaken sandbox isolation or choose guessed
  credentials; obtain explicit authorization for necessary controlled runtime
  tests. Rely on existing lifecycle APIs, not job-level orchestration. Record
  feasibility evidence, proposed required contract changes and independent
  Stage A handoff. D20 ratifies the narrowly scoped same-host native evaluator
  execution transport following actual nested sandbox failure and host bridge
  proof; qualify source closure, request/receipt identity, and denial/replay
  before production admission. **Advances:** R6, R7, R10, R12, R15.
- **P6. Build tracker-independent issue preparation and pinned handoff.** Extend
  CLI command organization (`cli/src/index.js`, `commands/`, help tree and
  tests) with the GitHub preparation surface and narrow internal tracker
  interface; reuse `workspace.js`, existing branch-bootstrap templates,
  planning validation and actual approval capture. Determine and preserve
  stable issue/repository/feature identity and separate required design/spec
  commitments from optional plan/issues. Produce/inspect a Git-accessible
  prepared commit and actual observed approval reference; reject mismatch
  without dispatch. Keep GitHub preparation useful without Warren and defer
  external tracker plugin loading. **Advances:** R5, R6, R15.
- **P7. Implement explicit Warren admission and governed workload bootstrap.**
  Add CLI dispatch/status plus a narrow host lifecycle adapter. Bind the
  intentional human grant to the exact feature, repository, issue snapshot,
  base/target and preparation/artifact identities, finite continuation allowance
  and the fixed mandate;
  reuse GateReeve current/8 decisions, validation and Goal authority. Enforce
  protected branch, host-provisioned pinned package and actual two-provider
  qualification before implementation admission. Resolve the feature across
  Warren branch naming without relying on mutable issue text. Preserve the
  original authority and unchanged package through continuations; implement the
  D20 native evaluator execution transport with verified workflow/source closure,
  host-held credentials, exact request/receipt binding, denial and replay checks; reconcile
  repeated/lost dispatch responses without duplicate or competing runs.
  Keep external permission/identity verification separate from untrusted agent
  input. **Advances:** R6, R7, R8, R9, R15.
- **P8. Implement durable logical workflow state, recovery and cancellation.**
  Reuse `current/run-store.js`, `store.js`, `workflow-database.js`,
  `storage/run-stores.js`, source-retention and existing metrics/harvesting.
  Design and demonstrate scoped state persistence/handoff within Warren's
  authorized isolation constraints; preserve authoritative journal, referenced
  objects, required source identities and a single active writer across reap
  and restart. Correlate the logical workflow and Warren instance/run IDs with
  jobs, attempts and candidate pins. Make lifecycle events/replays idempotent;
  honor explicit cancellation before additional dispatch/delivery, preserve
  recoverable state and refuse ambiguous/invalid recovery. Retain allowance consumption,
  identity/replay and observed progress; park on exhaustion, repeated unchanged
  failure without retained progress, or an infeasible remedy. Do not use telemetry
  to confer authority. **Advances:** R10, R11, R14, R15.
- **P9. Implement final exact-head delivery, CI reconciliation and follow-ups.**
  Extend the existing Goal and delivery/publication/CI qualification contracts
  to separate local feature convergence/handoff from ready PR. Host-side
  Warren delivery must verify the pinned reviewed SHA/target; prevent
  bookkeeping or generic fixer drift becoming accepted work. Observe real
  CI receipts, qualify the exact current FEATURE candidate, apply scoped
  follow-up writes through the host, and publish GateReeve's matching review
  summary. On remediable failed hosted CI with admitted allowance and a concrete changed remedy, restore the same authorized logical workflow
  at the exact PR head, with affected checks and independent review before
  updating the same PR, then requalify CI. Park for unavailable external prerequisites or repeated no-progress
  failures; never auto-extend allowance. Preserve in-mandate amendments and
  base-drift safeguards. Truthfully handle delivery failure, draft blocked
  work/no-PR blockers, cancellation and resume; no release merge or synthetic
  success. **Advances:** R8, R9, R11–R15.
- **P10. Execute controlled integration and pilot qualification.** Expand the
  existing package, protocol, CLI and lifecycle regression suites; replay
  malformed/mismatched admission, evidence/drift, duplicate requests, missing
  required provider, delivery mismatch, wrong-head CI, park/no-PR/cancel and
  recovery failures in the specification failure model. With separately
  authorized provisioning and GitHub actions, install the pinned candidate
  package in the controlled Playpen environment, run the dedicated protected
  test repository pilot: multi-slice happy path; real final hosted CI failure
  and governed continuation to the same PR; reap/restart recovery; and
  cancellation without unintended continuation. Capture actual review receipts,
  store/identity closure, PR/head/CI observations, status and comparable timing.
  No client use or release claim in advance of qualification. **Advances:**
  R5–R16, especially R16.

## Verification

### Stage A checks

- Read-only baseline and scoped current-source tests before changing behavior.
  Candidate production/runtime paths: `plugin-src/shared/resources/protocol/current/`
  and current commands/skills; CLI/Desktop package mirrors generated with
  existing staging scripts. Relevant focused suites include
  `cli/test/current-{core,dials,light,delivery,delivery-targets,goal,workspace-config,source,cli,boundary-review,delegation,autonomous}.test.js`
  and run-store tests; exact commands should be taken from repository scripts
  after resolving the current test harness.
- Exercise the explicit local/hosted policy and legacy current/8 resumption;
  proof failure, stale candidate, changed base, missing paired reviewer,
  invalid scope, unauthorized direction, and partial local action/replay must
  fail without false acceptance. Positive real Git checkpoint history and tag
  identity/backup tests prove the happy path. Validate final FEATURE hosted CI
  and protected merge test coverage is preserved. Ordinary commits not gated.
- Demonstrate a representative local slice journey in actual T3 environs with
  independently qualified evidence; record a separately reviewable Stage A
  report and check R1–R4. Do not mark the whole feature complete at this gate.

### Stage B checks

- Use unit/contract/fixture tests for preparation/admission checks, scope
  enforcement, stage handoff, stable feature and store identity, idempotent
  dispatch/delivery, CI qualification and failure transitions; use existing
  trusted runner/evaluator/receipt adapters rather than invented PASS records.
- Qualify real provider execution and isolation with controlled fixtures on
  the intended runtime, trusted pinned package and authorized credentials.
  Inability to establish both providers blocks admission. Code/mock-only
  evidence does not satisfy R7 or R16.
- Verify the actual low-risk protected GitHub pilot as specified in AC8/R16
  before client use, including observed hosted check IDs and SHAs, actual
  reviewers, unmerged PR identity, durable state across reaping/restart and
  cancel-versus-continuation behaviors. Preserve the actual provider/run
  evidence in GateReeve and correlate Warren telemetry. Report missing pilot
  authority or capabilities as blockers, not passing tests.
- Run applicable repository test/lint/build and packaging/parity mechanisms;
  run formal GateReeve Verification and independent review under the existing
  workflow at the proper candidate boundaries. Measure comparable elapsed
  time to trustworthy handoff, including final CI remediation, without a
  fabricated speed threshold or redundant test runs solely to collect metrics.
- **Final step:** Run whole-feature rubric evaluation of R1–R16 at the exact
  candidate, produce the review/acceptance evidence and completion report
  distinguishing implemented and tested behavior from live pilot qualification,
  open blockers, and post-merge obligations. Deliver an unmerged review-ready
  PR under applicable human authority; release integration/deployment remains
  separate.
