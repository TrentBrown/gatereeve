# Interview - tb-portable-autonomous-workflows

Human-led design interview for running a complete GateReeve autonomous
workflow within one Warren workload. This is a fresh exploration (Option A),
not an amendment to the separate Option B exploration on
`tb-pluggable-execution-backends`. The latter remains intact. No goal autonomy
is granted for this design session. No design, spec or implementation is
approved yet.

## Context at interview start

- Desired outcome from the initiating handoff: submit a GitHub issue, possibly
  with prepared GateReeve artifacts, and reach a reviewed, unmerged PR through
  one Warren-managed workload. The delivery boundary, admission requirements,
  provider availability, persistence and recovery remain design questions.
- Starting branch `tb-portable-autonomous-workflows` at `38d19af2` (same as
  locally recorded `origin/main`); installed GateReeve protocol current/8
  reports no existing current run for this feature. Default rigor/autonomy
  are full/supervised.
- Existing Goal mode already supports a fixed human mandate, independent
  review of autonomous planning decisions, and a ready unmerged PR endpoint.
  That capability does not itself establish Warren admission or delivery
  compatibility. The interview distinguishes this feature's supervised design
  process from the future workloads it enables.

## Decisions

Entries will be appended as the human ratifies them.

### D1 - First working use case: approved planning inputs

- **Question:** Require an approved design and specification plus explicit
  implementation authorization before Warren starts, or support issue-only
  autonomous planning in the first version?
- **Answer:** “I agree. Let's start with a pre-approved design and spec.”
- **Answered by:** human
- **Decision:** First version starts with one GitHub issue, a pre-approved
  design and specification, and explicit implementation authorization;
  the Warren workload executes the remaining GateReeve workflow to a
  reviewed, unmerged PR. Issue-only autonomous planning is deferred.
  The exact approval transfer, plan/issues preparation and grant are not
  yet settled.

### D2 - Bounded autonomous amendments

- **Question:** Are approved requirements frozen, or may the agent amend them
  for strong reasons within the original objective?
- **Answer:** Trent wants to relieve human attention and provisionally permit
  necessary amendments, tightening the policy later if operational evidence
  warrants it. He agreed to the proposed safeguards: “Yes, I agree. Let's
  proceed with that approach.”
- **Answered by:** human
- **Decision:** Preserve the immutable human-approved mandate (objective and
  constraints); allow justified design/spec amendments within it. Independently
  evaluate the amendment against the mandate, retain original and amended
  requirements, revalidate affected acceptance evidence, and prominently
  disclose material amendments in the final PR. Plans and issue breakdowns
  may evolve within scope. A mandate change requires human authority. Reuse
  GateReeve's existing Goal-mode amendment and evidence mechanisms rather than
  introducing a separate amendment process. This is provisional and may be
  tightened based on observed trustworthiness.

### D3 - Git-pinned preparation handoff

- **Question:** Make committed, pre-approved planning artifacts an admission
  prerequisite rather than relying on mutable issue text or uncommitted files?
- **Answer:** “Yes, that makes sense. Let's proceed.”
- **Answered by:** human
- **Decision:** Commit approved design and specification to a Git-accessible
  preparation branch and pin its exact SHA at Warren dispatch. Bind the human
  approval and autonomy grant to the approved artifacts. Warren creates the
  implementation workspace from that SHA. No merge of the preparation branch
  is required. Issue contents, target/base identity, and the form of the
  authority record still need to be settled separately.
- **Evidence:** Read-only inspection of installed Warren v0.19.3 on Playpen at
  `645517b6`: `src/runs/spawn/dispatch.ts` supports `baseCommit` and fetches
  the requested commit without moving the shared project clone HEAD. GateReeve
  current/8 `core.js` retains exact design/spec commitments and records actual
  observed human decisions; `run.resume-current` supports supplied observed
  planning approvals and revalidation. Neither proves integration currently.

### D4 - Intentional dispatch as the authority event

- **Question:** Require explicit human submission to Warren, or automatically
  pick up eligible issues from a GitHub label/backlog?
- **Answer:** “Yes, I agree. Let's start with explicit dispatch.”
- **Answered by:** human
- **Decision:** V1 requires deliberate human dispatch binding one GitHub issue,
  the approved planning commit, the human mandate/constraints and permission
  to implement, test, review and deliver an unmerged PR. GateReeve records
  this observed authority for the particular workflow run; no routine
  additional approvals. Automatic backlog/label admission is deferred. The
  exact authenticated handoff representation and replay behavior remain open.

### D5 - First-class local slice integration boundary

- **Question:** Can the first version retain incremental slice review and
  integration but defer hosted intermediate PRs? Should local integration be
  a first-class GateReeve capability rather than a Warren-specific exception?
- **Answer:** Trent values independently vetted slices and notes that
  intermediate PRs create friction with Brad. He agrees with the local mode
  on the understanding that hosted GitHub CI is deferred to the final feature
  PR, and sees a potential elapsed-time benefit. He expressly wants assurance
  that slice validation is not weakened by the refactor.
- **Answered by:** human
- **Decision:** V1 scope is one issue/repository/workload and one final hosted
  feature PR, with independently verified/reviewed/remediated local slice
  integration boundaries. Local integration is a first-class, reusable
  GateReeve capability (including T3 Code), not a Warren-only waiver. Retain
  exact candidate pins, slice-specific test evidence, paired independent
  review, decision reconciliation, packet integrity, and authorized exact
  integration. Do not require hosted CI/PR at every local slice; require
  real broad final hosted CI for the exact final PR head before release merge.
  Existing hosted slice paths retain their safeguards. The local/hosted
  selection and final hosted CI/delivery lifecycle are separate decisions.
- **Evidence:** `pr-boundary.md` already performs local commit review rounds
  before push; `current/core.js` candidate preparation/readiness, gate and
  acceptance logic do not intrinsically need a PR, but acceptance explicitly
  requires exact-head hosted CI on CI-enabled repositories. `current/actions.js`
  binds hosted PR authorization, publication, merge and integration observation
  to the actual remote. The change requires a distinct local slice-boundary
  qualification and integration action/receipt, not just a renamed skill or
  a waiver of verification. Warren local finalization deliberately keeps
  host-side Git credentials out of the sandbox and opens a PR at reap;
  intermediate hosted PRs would require another authorized delivery path.

### D6 - Final hosted CI and logical workflow continuation

- **Question:** Must the factory obtain passing exact-head final hosted CI and
  remediate failure before hand-back, even if Warren has finished the original
  workload? May one logical GateReeve workflow span several Warren workloads
  only when lifecycle continuation is necessary?
- **Answer:** “Yes, I agree. That makes sense to me. Let's proceed with that
  approach.”
- **Answered by:** human
- **Decision:** GateReeve's local feature review/convergence hands off a pinned
  candidate, not a completed workflow. Warren owns host-side push and final PR
  creation, and the factory observes hosted CI on the exact head. GateReeve
  qualifies CI and publishes its evidence before declaring the unmerged PR
  ready. Failure triggers a governed continuation of the same logical GateReeve
  run, restoring authoritative state, fixing, testing and re-reviewing the
  changed candidate before Warren updates that same PR. Warren workload success
  is distinct from GateReeve acceptance. Multiple Warren workloads are allowed
  for continuation, not job-level dispatch of each GateReeve gate. No automatic
  release merge. This supersedes D5's assumption of exactly one workload only
  to the extent continuation is necessary.
- **Evidence:** Installed Warren `src/runtime/local/drive.ts` treats a normal
  exit code 0 as workload success, then reap handles delivery. Its CI-fixer
  poller (`src/ci-fixer/poller.ts`, `dispatch.ts`) observes checks and can dispatch
  a new workload targeting the existing PR head, but its generic prompt does
  not restore GateReeve authority, evidence or require its independent gates.
  Must not permit that ungoverned path to modify the reviewed candidate.

### D7 - Durable, workflow-scoped persistence on Playpen

- **Question:** Keep each authoritative GateReeve store durably on the host,
  accessible only to its logical workflow across isolated Warren workloads,
  deferring cross-host migration?
- **Answer:** After clarification of the host directory and separate workflow
  identity, “Yes, that clarifies it. I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** V1 is single-host recovery on Playpen. Keep one authoritative
  run store outside disposable workspaces with one active writer, retaining
  current/8 SQLite, referenced artifacts, failure/decision history and source
  identities; preserve across success, cancellation, failure and continuation.
  Use a narrowly scoped authorized storage handoff or persistent mount, never
  access to unrelated stores, host credentials or arbitrary paths. Example
  host layout `/home/trent/.local/share/gatereeve/warren-workflows/<workflow-id>/run-stores/stores/<store-key>/`
  is illustrative, not a mandated implementation path. Git contains code and
  tracked documents, not the run store. Shared telemetry is analytical only.
  Cross-host migration deferred.
- **Evidence:** Existing `GATEREEVE_RUN_STORE_ROOT` defaults outside checkouts;
  `storage/run-stores.js` derives store identity from repo key/feature ID,
  with retained `origin.json`. Warren `runtime/local/paths.ts` allocates an
  isolated home/workspace per sandbox; `engine.ts` and `reap/destroy.ts`
  remove them. `runtime/local/profile.ts` offers configured read-only paths,
  not a general-purpose writable host mount; a `pre_reap` event is observe-only.
  Durable persistence and source retention thus require explicit proof, not
  assumptions about Warren's reap behavior.

### D8 - Independent provider qualification at admission

- **Question:** Preserve the existing two-provider independent boundary review
  and block dispatch unless safe execution of both can be established?
- **Answer:** “Yes, I agree. We should not compromise the quality of the independent reviews.”
- **Answered by:** human
- **Decision:** Do not weaken paired-review policy, fresh-context isolation,
  receipts, structured verdicts or evidence. Preflight actual provider
  execution and credential/isolated-view feasibility; do not mistake binary
  discovery for availability. Reject admission if either required provider
  cannot qualify. Preserve GateReeve direct evaluators and Warren main-agent
  runtime as distinct concepts; no need to add a native Warren Codex adapter
  merely to use GateReeve's Codex evaluator.
- **Evidence:** On Playpen, observed host Node v24.19.0, Claude Code 2.1.332,
  Codex CLI 0.172.0 and `/usr/bin/bwrap`. The installed Warren runtime adapter
  directory has Claude Code and Pi, not Codex. GateReeve
  `local-agent-adapters.js` invokes fresh Codex exec with read-only sandbox,
  scrubbed shell environment and schema-bound output; both adapters require
  current read-only/deny-network/isolated-scratch policy. Actual execution
  within Warren and available credentials are not yet established.

### D9 - Pin the governing GateReeve release

- **Question:** Provision a trusted GateReeve release on the host and keep its
  version fixed for the lifetime of each autonomous logical workflow?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Use host-provisioned pinned GateReeve packages and governing
  code, separate from the target application repository. Initial and continuation
  workloads use the same version. No agent self-upgrade within the run. Reuse
  existing packaging; actual install/activation and prerequisite preflight must
  be proven within the Warren runtime, not inferred from host installation.

### D10 - Autonomous refresh for release-target drift

- **Question:** If the target branch advances during implementation, may the
  factory incorporate it and handle ordinary conflicts autonomously?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Preserve original approved preparation SHA and release base;
  autonomously refresh the release target when needed, pin the refreshed base,
  resolve ordinary conflicts within the fixed mandate and revalidate affected
  tests/review evidence. Never reuse stale candidate or CI qualification.
  A conflict that requires a mandate change is a human blocker. The personal
  one-way development-sink rule still applies; no prohibited history direction.

### D11 - Truthful parked-workflow handoff

- **Question:** Preserve a draft PR when meaningful work is blocked, but
  report admission failure/no meaningful changes without an empty PR?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Retain blocked workflow state. When substantive work exists
  and delivery is possible, Warren delivers a draft unmerged PR with every
  unmet gate and blocker clearly listed; GateReeve records a parked handoff,
  not ready acceptance. Admission failure or lack of meaningful changes is
  reported without an empty/misleading PR. If delivery itself is unavailable,
  preserve the candidate/evidence, distinguish delivery failure from workflow
  failure, and report rather than fabricate a PR.
- **Evidence:** Current Goal mode `goal.park` requires an observed open PR
  listing every blocker, so the no-PR park must be explicitly modeled. Warren
  PR-open eligibility normally requires successful agent exit (or certain
  provider-error cases); host delivery of a parked candidate must be explicit.

### D12 - Follow-up issue authority

- **Question:** Does intentional dispatch also authorize the standard Goal-mode
  follow-up policies, including GitHub issue creation?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Preserve existing policy defaults, disclosure and high-severity
  blockers. Allow scoped, deduplicated follow-up issue creation under the same
  explicit grant via authorized host-side delivery; link originating workflow
  and finding. Do not grant arbitrary GitHub write access to the agent.

### D13 - Explicit cancellation applies to the logical workflow

- **Question:** Does operator cancellation prevent all automatic continuation
  of the logical workflow until explicit resume, while unexpected infrastructure
  failures can recover autonomously?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Intentional cancellation latches at the logical workflow level,
  stops/cancels outstanding workload activity, preserves state and prevents
  retries, CI-triggered continuations or new delivery until explicitly resumed.
  Unexpected recoverable infrastructure failures may resume under the existing
  mandate. Warren workload cancellation is not by itself a complete model of
  logical-workflow cancellation; correlate and reconcile the event durably.

### D14 - Default local slice boundaries and durable identities

- **Question:** Should local slice integration become the default across
  GateReeve? Can accepted integration commits be backed up and identified
  like PRs without opening intermediate PRs?
- **Answer:** Trent is inclined to default local slices for simplicity and to
  avoid intermediate PR noise for Brad; remote backups seem beneficial and
  he proposed tagging special commits. He agreed to the revised proposal:
  “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Default new GateReeve workflows to local slice boundaries,
  retain hosted slice delivery as an available mode and preserve existing
  in-flight workflows. Each accepted slice receives a durable identity tied
  to its exact candidate commit(s), verification and independent review,
  decisions and integration receipt. Support annotated Git tags on accepted
  commits (without changing reviewed SHA) and remote backup as appropriate;
  avoid triggering unnecessary hosted CI, never push a protected/development
  branch or change existing CI policy silently. Warren's sandbox does not
  acquire Git write credentials merely to support optional backup. Sequential
  accepted checkpoints on the feature branch are sufficient; separate slice
  branches are not mandatory. Specific tag namespace/backup policy is design
  detail, not fixed by this decision.

### D15 - Narrow host-side lifecycle integration; no job-by-job orchestration

- **Question:** Keep a narrow GateReeve–Warren integration component outside
  Warren core wherever its existing extension/API capabilities permit?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** A host-side integration owns admission/dispatch correlation,
  persistent state handoff, final delivery/CI reconciliation and necessary
  continuation. GateReeve owns methodology, criteria, gate decisions, review,
  verification and remediation inside each workload. Warren owns runtime,
  admission scheduling, workspace, lifecycle and host Git delivery. Do not
  dispatch individual gates/slices to external Warren jobs or build a generic
  execution backend. Preserve separate repositories and existing T3 workflows;
  make only minimal demonstrated Warren core changes if extension interfaces
  cannot satisfy a necessary contract.
- **Evidence:** Warren's existing `POST /runs`, GET run details, NDJSON
  per-run replay/tail, global lifecycle notification stream, cancellation and
  out-of-process campaign controller establish useful integration surfaces,
  not a complete GateReeve persistence/delivery gate.

### D16 - CLI-first operator interface

- **Question:** Start with CLI submission, Warren's existing workload monitoring
  and GateReeve's retained reporting/telemetry, deferring dedicated Desktop UI?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** CLI-first. Provide correlated logical workflow and Warren
  workload status/PR links through existing surfaces; preserve fine-grained
  GateReeve run, job, attempt, candidate and evidence identities with Warren
  instance/run IDs. Keep telemetry an analytical projection and retain existing
  harvester/store mechanisms. Dedicated Desktop integration deferred until
  end-to-end behavior is demonstrated.

### D17 - Deliver local slice mode independently first

- **Question:** Validate the general GateReeve local-slice change in the
  existing T3 environment before layering on Warren integration?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Deliver and independently validate the reusable GateReeve
  local slice boundary first, with exact-head evidence and regressions for
  the existing hosted path. Then deliver the Warren integration against that
  established capability. Keep the two changes independently reviewable;
  this is a design sequencing decision, not authorization to implement or
  release either change yet.

### D18 - End-to-end pilot evidence before client use

- **Question:** Require a low-risk dedicated GitHub repository with protected
  main to prove the normal path, CI-failure continuation, retained evidence
  and cancellation before operating on client repositories?
- **Answer:** “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Demonstrate a multi-slice prepared issue to reviewed,
  green, unmerged final PR; a final CI failure followed by governed
  continuation against the same PR; preservation of authoritative state
  through reaping and restart; and cancellation without unintended restart.
  Use a low-risk dedicated test repository with protected release branch.
  Do not treat a successful process exit, green OR unreviewed PR, or
  simulated-only lifecycle as end-to-end success. No client pilot until
  these demonstrations qualify. No actual dispatch or repo creation is
  authorized by this interview entry alone.

### D19 - Separate issue preparation and Warren dispatch CLI namespaces

- **Question:** Include issue preparation in v1, independent of its future
  execution environment, with separate `github` and `warren` CLI namespaces
  and an internal issue-tracker interface rather than an immediate public
  external plugin API?
- **Answer:** Trent proposed `gatereeve github prepare` and potential tracker
  plugins; after discussing the separation and deferral of a public plugin
  API, “Yes, I agree. Let's proceed with that approach.”
- **Answered by:** human
- **Decision:** Add GitHub issue preparation to v1 using the existing
  supervised interview/design/specification and approval workflow, optionally
  preparing plan and other lifecycle records. Reuse existing documents and
  approvals; preparation creates/resumes the feature workspace and commits
  approved evidence, without assuming Warren. Illustrative command paths:
  `gatereeve github prepare <issue>`, `gatereeve warren dispatch <prepared-feature>`,
  `gatereeve warren status <workflow>`. A narrow internal issue-tracker contract
  supports retrieval, stable issue identity and follow-up creation; GitHub is
  the first adapter. Defer public third-party plugin loading until a second
  tracker demonstrates the needed contract. No generic execution-backend
  abstraction or second tracker in v1.
- **Evidence:** No Warren references in current CLI/protocol/skill source.
  Existing branch-bootstrap skill creates lifecycle files from templates as
  phases become appropriate; current CLI supports `run start`, `run resume-current`
  and spec validation, and the core already has GitHub follow-up issuance.
  Reuse the existing mechanisms without manufacturing approvals.

## Interview close — 2026-12-01

Trent confirmed the interview is complete and authorized synthesis of a draft
`design.md` for approval. The 19 ratified decisions establish the architecture,
not specification/implementation or release authority. Local slice boundaries
are the independently deliverable first capability; Warren integration and
tracker preparation follow. The original Option B exploration is retained.

The unsettled matters are engineering feasibility and implementation detail:
trusted transfer of observed approvals, feature identity across Warren's branch
names, actual isolated two-provider execution, durable scoped state and pinned
source retention across reap, host-side exact-head delivery and publication,
reliable CI continuation/cancellation and telemetry correlation. They are risks
to be resolved with evidence, not permission to weaken acceptance or sandbox
isolation. No goal autonomy granted for this design session.

## D20 - Preserve one workload with a separate native evaluator isolation boundary (2026-12-02)

- **Question:** How should native review execute when the approved Warren local
  workload cannot safely nest Codex's own read-only sandbox?
- **Decision:** Trent: “Yes, I agree. Let's proceed with that approach.” Ratify
  the proposed validation of separately isolated evaluator execution on Playpen.
  GateReeve remains the complete workflow authority inside one Warren workload,
  not a per-job external scheduler. The narrow transport uses existing native
  evaluator contracts, exact candidate source closure, independently restricted
  fresh contexts, structured receipts and host-held reviewer credentials. No
  relaxation of Warren or Codex sandboxing.
- **Evidence:** Actual same-host native pair PASS; actual no-edit Warren workload
  invoked the fixed pinned host-side pair, received validated PASS receipts,
  wrong capability and source pin refused, identical replay, host evidence
  retained after reap. See [preflight](verification/stage-b-preflight.md).
  General candidate/source/authority validation and durable workflow storage
  are still implementation obligations, not inferred from the synthetic proof.
