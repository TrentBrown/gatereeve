# Spec - tb-portable-autonomous-workflows

**Feature:** `tb-portable-autonomous-workflows`
**Created:** 2026-12-01
**Status:** draft for human review; implementation not authorized

## Summary

Enable a human to prepare a GitHub issue with approved requirements, submit it
intentionally to Warren, and receive a GateReeve-qualified green unmerged final
PR (or a truthful recoverable blocker). First deliver independently usable local
slice boundaries in GateReeve, then the Warren integration. The approved
[design](design.md) controls scope; [interview](interview.md) D1–D19 supplies
rationale and edge cases.

The first capability is generally available in existing GateReeve environments
and changes the default for new workflows, not the meaning of existing active
runs. The second capability is limited to one repository, one prepared issue,
one named human mandate, one logical workflow, and one final PR, with subsequent
Warren workloads only as necessary for continuation. Neither capability implies
permission to merge a release branch or deploy.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Existing mandatory gate
policies continue to govern acceptance except for the explicitly specified
local-slice hosted-CI distinction. This specification adds observable product
behavior, not a second workflow authority.

## Scope and evidence boundaries

- **Stage A:** Local slice boundary capability and compatibility. AC1–AC2 must
  qualify independently before Stage B relies on it. Evidence is available in
  the existing T3 environment and controlled repositories before release.
- **Stage B:** GitHub preparation and Warren integration. AC3–AC8 qualify at
  the integration's feature-final boundary. Live pilot evidence may be obtained
  with a pinned, locally built candidate GateReeve package provisioned in an
  authorized controlled test environment; it does not require a published
  production GateReeve release, a release merge, or client access. If the
  environment or authority needed for the pilot is unavailable, the live
  criterion remains unproven, not waived or inferred from a mock.
- No client use until the pilot in AC8 qualifies. Additional trackers, dynamic
  third-party tracker plugins, issue-only planning, automatic backlog pickup,
  cross-host migration, generalized execution backends, and dedicated Desktop
  UI integration are outside v1 scope.

## Failure model

Handled conditions:

- **FM1 — Slice state and policy:** New and existing active GateReeve runs in
  full or light rigor, including existing hosted slice mode; a feature with
  multiple local slices; candidate/base/criteria/evidence drift, missing or
  failed current verification, incomplete or contradictory independent
  assessments, unsupported risk dispositions, reused stale evidence, rejected
  authorization/direction, and deferred hosted CI. A local Git or optional
  backup/tag operation can fail, partially complete, or be retried.
- **FM2 — Preparation and admission:** A GitHub issue with reachable repository,
  a preparation commit and human-approved design and spec; plan/issues may be
  present or absent. Ref/issue content changes after preparation; missing,
  malformed, mismatched, stale or unobserved approvals/mandate; changed repository
  or feature identity; duplicate dispatch, lost dispatch response, missing
  protection, unavailable preflight or required providers, unavailable credentials,
  and denied action scope; missing or invalid finite continuation allowance.
- **FM3 — Execution and authority:** Warren's Playpen local runtime, a trusted
  pinned GateReeve package, an independently qualified Claude Code/Codex pair;
  normal work, an in-mandate requirement amendment, an amendment exceeding the
  mandate, evolving plan, release-target drift and ordinary merge conflicts;
  missing provider during execution, test/review failure, higher-severity
  unresolved findings, scope/original authority drift and change of prerequisites; foreign, malformed, replayed with conflicting input, or unverified evaluator requests and mismatched or unavailable receipts.
- **FM4 — State and lifecycle:** Same host; distinct isolated workload homes and
  workspaces, normal reap, agent or integration process interruption, cancellation,
  host service restart, loss/corruption of retained required evidence, replay or
  duplicate events/requests, attempted concurrent writers, unrelated workflow
  access, a queued continuation racing a user cancellation, and recovery using
  the exact logical workflow/store identity and required pinned Git objects; repeated interruption with no retained progress and exhausted continuation allowance.
- **FM5 — Hosted delivery and CI:** A dedicated protected GitHub release target
  and final PR with hosted checks. Push or PR creation fails, is ambiguous, or
  the delivered head/base differs from the reviewed target; a PR head changes;
  checks are pending, fail, are unavailable, or pass on the wrong SHA; ordinary
  CI fix continuation; persistent/non-remediable CI failure or missing external prerequisite; final publication/issue write failure or duplicate retry;
  meaningful blocked work, admission failure/no meaningful work, or delivery
  unavailable. Generic auto-merge and ungoverned CI-fixer paths are incompatible
  with the governed endpoint.

Outside the model (e.g. multiple repositories per Warren workflow, another
execution backend/host, unsupported tracker, absent required host or GitHub
capabilities, loss of the only authoritative store, unauthorized production or
release action), detect and refuse the unsupported operation with a specific
reason. Do not fabricate missing approval/evidence, silently grant a new mandate,
claim successful recovery or merge, or widen sandbox/credential access to make
a gate pass. Where recoverable state remains, retain it and report its identity
and the unresolved blocker. This is not a cross-host disaster-recovery guarantee.

## Acceptance Criteria

- **AC1. Local slice delivery policy and compatibility.** A newly started GateReeve run defaults to local slice delivery; an explicitly selected hosted slice mode still performs its pre-existing hosted CI, PR publication and protected merge. A previously active hosted run resumes with its original policy and retained evidence. The chosen delivery policy is observable and stable for the run; deferred hosted CI applies to local SLICE candidates, not final FEATURE candidates. Ordinary commits continue without per-commit milestone passage. (D5, D14, D17; FM1)
- **AC2. Exact, independently accepted slice checkpoints.** Within FM1, form a local slice from a pinned base/head, criteria and current requirements; retain the same applicable gate proof, focused and affected regression verification, paired independent assessment, findings/decisions and packet integrity as the hosted path, with local verification independently assessed rather than fabricated hosted CI. A governed integration/checkpoint binds authorized candidate and integration result to the exact reviewed commit (and subsequent slice baseline), and refuses stale/missing proof, changed scope or unauthorized direction. Display a durable slice identity and its evidence; support an annotated tag at the accepted SHA and permitted remote backup without requiring an intermediate PR or per-slice hosted CI. A failed/retried tag, backup or checkpoint cannot mislabel an unaccepted commit. (D5, D14, D17; FM1)
- **AC3. Tracker-independent preparation and explicit dispatch.** A CLI GitHub preparation path creates or resumes the intended feature workspace, reuses the existing supervised interview/design/specification and actual approval and validation process, optionally prepares supporting plan/issues, and produces Git-accessible pinned artifacts without requiring Warren. A separate Warren dispatch path binds the intended issue snapshot, normalized repository/feature identity, exact preparation commit and approved requirements, release target/original base, actual human mandate/instructions, implementation/test/review/PR/follow-up authorization and a finite nonnegative integer continuation-workload allowance resolved from explicit human dispatch or an approved operator policy to one logical workflow; validate the handoff before stating that implementation is admitted. Absence/mismatch of required artifacts, approvals, identity, release protection, or required preflight refuses implementation; repeated dispatch/replay under FM2 cannot create competing logical workflows or expand authority. Issue retrieval, stable identity and follow-up creation use the internal tracker seam with GitHub as the sole v1 adapter; no automatic issue pickup. (D1, D3, D4, D12, D19; FM2)
- **AC4. Whole-workflow execution under bounded authority.** A Warren workload uses a host-provisioned pinned GateReeve release and existing Goal methodology; starting and continuing work preserve the same version, named run and fixed human mandate. Admission requires demonstrated actual execution of both independent providers with their existing fresh-context, read-only-view, isolated-scratch, restricted-tool, structured result/receipt contracts via the admitted runtime: inside the workload where compatible, or through a narrowly scoped trusted same-host evaluator execution boundary with host-held credentials, verified source closure and replay-safe request/receipt binding; fail preflight if unavailable. Within FM3, the agent may autonomously plan, justify and independently assess in-mandate requirement amendments, preserve old/new requirements and invalidate affected evidence, and incorporate release-target drift with new pins/revalidation. It cannot grant itself a different mandate, excuse mandatory factual proof, merge release or deploy. Material amendments, decisions, eligible residual findings and policy follow-ups remain visible; follow-up writes are scoped and deduplicated, without general GitHub write credentials in the sandbox. No external scheduling of individual slices or gate jobs; the narrow evaluator execution transport does not own gates, grant authority or schedule Warren workloads. (D2, D8–D10, D12, D15, D20; FM2–FM3)
- **AC5. Durable logical workflow and cancellation.** Each admitted workflow retains one authoritative store outside disposable workspaces with a stable repository/feature/run/store identity, original authority, versioned events, evidence closure and required source identities through multiple workloads. Within FM4, authorized continuations recover the same store and prior state without rebuilding authority from Git, telemetry or agent prose. Enforce single active writer and deny unrelated workload access, preserve replay identities and reject conflicting/invalid recovery. Intentional cancellation prevents further automatic dispatch or delivery until explicitly resumed; recoverable unexpected failure can continue under the unchanged mandate and remaining admitted continuation allowance. Count each admitted continuation workload, not local review/remediation rounds; park before dispatch if exhausted, the same failure recurs with no retained progress, or there is no distinct feasible remedial action under the mandate. Only explicit human approval may extend the admitted allowance. (D6, D7, D13, D15; FM4)
- **AC6. Exact-head final PR and governed CI continuation.** Local whole-feature acceptance evidence and an exact candidate handoff permit Warren host delivery, not terminal readiness. The host pushes and opens/updates the one intended unmerged PR; mismatching head/target, stale proof, unauthorized changes, failed publication or nonqualifying CI cannot yield ready status. Only current whole-feature qualification, decided follow-ups under existing policy, passing exact-head hosted CI and matching published review evidence produce the ready unmerged endpoint. Within FM5, a remediable final CI failure permits a governed continuation of the same workflow against the same PR with a specific changed remedy, remaining admitted allowance and expected progress. Require affected verification and independent review of the changed candidate before host delivery and fresh CI. Park for external prerequisites, infeasible remedies, repeated unchanged failure without retained progress, or exhausted allowance. Neither Warren process success nor green CI alone grants acceptance; no ungoverned fixer, auto-merge or second PR for a continuation. (D6, D10–D12, D15; FM3–FM5)
- **AC7. Truthful operator status and recoverable handback.** CLI submission/status and existing Warren monitoring expose correlated logical workflow status, workload identities and PR link when present. Distinguish admission rejection, running, waiting for delivery/CI, continuation, parked/cancelled, ready and unavailable evidence; preserve fine-grained GateReeve store/workflow/job/attempt/candidate identities and Warren instance/run correlation. For FM4–FM5 blockers, deliver a visibly blocked draft PR when substantive work and authorized delivery exist; otherwise record/report the blocker without a fabricated or empty PR. Preserve state and required evidence; distinguish delivery failure from workflow acceptance. Existing telemetry harvesting consumes the retained facts as a projection, not decision authority. (D7, D11, D13, D16; FM4–FM5)
- **AC8. Qualifying staged pilot.** Establish Stage A compatibility and local-boundary behavior independently in the existing T3 environment before Stage B. Before client use, demonstrate in a dedicated low-risk GitHub repository with protected release branch: 1 prepared multi-slice issue completing to a reviewed, green, unmerged final PR; 1 final CI failure with governed continuation to a green reviewed head on the same PR; retained workflow/evidence recovery after reap and restart; and intentional cancellation without unintended continuation. Include actual two-provider qualification, exact-head delivery and correlated status/retention, not exclusively mocked results. Record hosted CI invocation counts and elapsed time through trustworthy handoff for comparable local and hosted slice observations, including final remediation, without imposing an unmeasured speed threshold. (D5, D14, D17–D18; FM1–FM5)

## Rubric

Each row is binary. Evidence references must identify the candidate, workflow,
actual execution or observation, and relevant scope. Stage A rows R1–R4 are the
independently reviewable first capability; Stage B rows R5–R16 cover the full
integration. Failure of a Stage B proof is not evidence that Stage A failed.
Rows with live pilot evidence are feasible before a release merge in the controlled
test environment described above. A product end-to-end pass requires those
actual pilot observations; unit or mocked provider/forge responses are supporting
regression evidence only.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 — Default and compatibility | New run selects local; explicit hosted and existing active hosted runs retain hosted semantics; final hosted-CI policy and ordinary commit behavior remain unchanged. | Default, retained policy, hosted behavior, final CI requirement or ordinary commit behavior differs. | CLI/protocol policy observations for new full/light, explicit hosted, existing run resume and final feature scope; regression checks of hosted paths. |
| R2 | AC2 — Local proof discipline | Local SLICE integrates only with current exact source/criteria/requirements, assessed local receipts, applicable mandatory proof and qualifying paired assessments/authority; no fictitious hosted CI; final scope still requires full feature proof. | A missing, failed, stale, insufficient or unauthorized proof is allowed through, hosted CI is synthesized, or final qualification accepts slice-only coverage. | Multi-slice test; positive/negative acceptance checks for pin, requirements, gate, reviewer, scope, evidence and authority drift; exact receipts. |
| R3 | AC2 — Pinned integration and durable identity | Accepted slice record binds prior baseline, reviewed head, applicable authority/proof and integration outcome; next slice reflects the accepted result; unaccepted/mismatched integration and partial-action retries cannot acquire a successful receipt. | Identity is ambiguous, checkpoint differs from reviewed commit, drift is undetected, or retry manufactures acceptance. | Real Git history and slice IDs; integration receipts; drift/retry tests and status/evidence lookup. |
| R4 | AC2, AC1 — Tags, backup and hosted path | Accepted exact-head tag is supported and permitted backup preserves candidate SHA without intermediate PR; tag/push retry is truthful; no protected/development write or silent CI-policy change. Hosted-slice delivery remains functional when selected. | Tag points at unaccepted/different head, backup changes candidate or triggers an unauthorized action, or hosted path regresses. | Git tag/ref verification; controlled remote backup and denied-direction tests; hosted delivery regression evidence. |
| R5 | AC3 — Preparation independent of execution | GitHub preparation resolves stable issue/repo and feature workspace, preserves actual design/spec approvals and required pinned artifacts; optional lifecycle docs work; internal tracker seam has GitHub adapter; preparation does not dispatch. | Missing or invented approval, wrong issue/repo/artifact, reliance on Warren to prepare, or automatic dispatch occurs. | CLI normal/resume outputs, prepared Git commit inspection, captured source/approval records, tracker interface tests. |
| R6 | AC3, AC4 — Explicit admission and idempotency | Intentional human grant binds the exact issue snapshot, repository/feature, preparation SHA, target/base, artifact approvals, mandate, finite continuation allowance and permitted scope; supported matching request admits once; FM2 invalid/replayed/conflicting requests fail safely. | An unapproved/mismatched request launches implementation, replay duplicates a logical workflow or expands authority, or protection/preflight failure or missing/invalid continuation allowance is ignored. | Admission grant and manifest/records; positive request; missing/mismatched approval or allowance, changed ref, lost response/restart and duplicate tests; dispatch correlation. |
| R7 | AC4 — Trusted runtime and two providers | Actual Warren environment uses the pinned GateReeve package and both providers independently execute the required receipt/isolation/schema contract through the qualified direct or scoped same-host transport; continuations use the same version; missing provider or isolation fails admission. | Different/mutable governing version, unavailable provider admitted as usable, incomplete receipt or weakened isolation, provider availability asserted solely from binary discovery, acceptance of unrelated workflow or unverified source, conflicting replay or receipt, arbitrary execution, or exposure of general provider credentials. | Version/digest observation inside runtime; real provider receipts with bound inputs and isolation validation; denied foreign, wrong-source and conflicting requests, exact replay and receipt binding tests; controlled isolation and credential-boundary checks. |
| R8 | AC4 — Mandate and amendments/base drift | Original human mandate is immutable; permitted amendment is independently assessed, old/new retained, affected proof refreshed and disclosed; drift refresh preserves original identities and revalidates new candidate; scope-changing/forbidden direction blocks. | Agent changes mandate, hides amendment, carries stale proof, or exceeds authorized direction/scope. | Original/amended artifacts and decision records; review/revalidation receipts; target-drift and mandate rejection cases; PR summary. |
| R9 | AC4, AC6 — Authority and follow-ups | Goal execution/continuation preserves existing review/adjudication and follow-up policies; scoped issue writes are linked/idempotent; release merge/deploy and ungoverned writes are refused. | Mandatory proof is waived by agent, follow-up policy silently changes, duplicate issue or unauthorized write/merge/deploy occurs. | Policy regression cases, observed controlled follow-up creation/retry links, denied-action tests, PR state. |
| R10 | AC5, AC7 — Durable isolated state | One workflow identity links the authoritative database, artifact closure and source pins for initial and future workloads; state survives reap/restart with prior evidence and authority; unrelated access/concurrent write/corrupt state fail safely. | Evidence or authority lost/fabricated, unrelated access, conflicting writer or ambiguous identity accepted, or only an ephemeral/telemetry copy remains. | Real host/store and workload correlation; before/after reap and restart state/closure observations; scoped access and concurrent/recovery tests. |
| R11 | AC5, AC7 — Cancel and replay | Intentional cancel durably stops further dispatch/delivery until explicit resume; queued continuation/event replay cannot restart cancelled work; recoverable unexpected failure resumes the same authorized run within admitted allowance and progress constraints. | Automatic activity after cancel, retry creates competing workflow, recovery invents new authority, or continuation occurs after allowance exhaustion, non-remediable failure or repeated no-progress interruption. | Controlled cancel-versus-continuation/replay cases, counted allowance and no-progress/exhaustion park, service restart/status events and explicitly authorized resumption. |
| R12 | AC6 — Exact host delivery | A locally converged whole-feature candidate's handoff identifies exact reviewed SHA and authorized target; actual Warren push and PR head match; changed head/base, bookkeeping change or delivery failure does not yield ready. | Different head/target is delivered as accepted, duplicate PR created on reconcile, or delivery/execution success alone is ready. | Candidate handoff and actual GitHub PR/head/target receipts; mismatch, push/PR failure and repeated delivery tests; unmerged status. |
| R13 | AC6 — Final CI and continuation | Passing current exact-head hosted checks plus current whole-feature proof, follow-ups and publication qualify one unmerged PR; remediable CI failure with remaining allowance triggers governed same-workflow continuation, a changed head is re-reviewed/reverified and same PR updated. | Pending/failed/wrong-head CI qualifies, changed candidate reuses stale review, generic fixer alters governed branch without proof, repeated unchanged/non-remediable failure or exhausted allowance causes another workload, or auto-merge or extra PR occurs. | Actual failed/passing CI run IDs and head SHAs; two workload/run identities, continuation receipts and updated same PR; negative/stale qualification tests. |
| R14 | AC7 — Blockers and terminal reporting | Operator sees separate lifecycle/acceptance states with blocker and evidence; meaningful blocked work yields draft unmerged PR when deliverable; admission/no work or unavailable delivery has honest no-PR report. | Empty/fabricated PR, misleading ready result, blocked draft missing unmet gates, or lost recoverable state. | CLI/status with real or controlled blocker scenarios; PR description/head when present; retained store/diagnostics. |
| R15 | AC7, AC4 — Correlation and separation | CLI namespaces separate issue preparation from Warren integration; Warren instance/run IDs correlate with retained GateReeve store/workflow/job/attempt/candidate IDs; projections cannot grant authority; internal gates remain GateReeve work rather than external workload-per-job. | Missing/ambiguous correlation, loss of fine-grained history, analytics grants passage, or tracker preparation depends on Warren/gates externally scheduled. | CLI help and status, representative event replay/projection and harvested record, boundary operation traces and component contract review. |
| R16 | AC8 — Real staged validation | Stage A evidence independently qualifies in existing T3 environment; actual controlled Stage B multi-slice happy path, CI-failure continuation, persistence and cancellation demonstrations have protected target, exact reviewed heads, both providers and unmerged endpoint; capture comparable CI counts/elapsed timing including recovery. | Stage A not established first, a named pilot case or actual evidence missing, unprotected or merged endpoint, or client workflow used before qualification. | Independently reviewable Stage A record; authorized pilot repository/PR links, actual CI and reviewer receipts, cancellation/restart logs and timing/CI-count observations. |

## Changes

- 2026-12-01: Initial draft from the approved design and ratified interview
  decisions D1–D19. No implementation authorization.

- 2026-12-02 (D20): After actual nested sandbox failure and host-side paired evaluator transport proof, scope the evaluator transport without moving workflow authority, and make the admitted continuation allowance and non-progress park policy explicit. No review criterion or isolation guarantee weakened.
