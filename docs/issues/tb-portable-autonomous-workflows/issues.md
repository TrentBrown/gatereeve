# Issues - tb-portable-autonomous-workflows

**Feature:** `tb-portable-autonomous-workflows`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-01

Operational task breakdown. Stage A I-1–I-4 merged through PR #205; Stage B I-5–I-10 merged through PR #213 with explicit human acceptance exceptions. Historical narratives below are retained; see the final closeout record for current status.

## I-1 - Persist local/hosted delivery policy

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P1
- **Rubric criteria:** R1
- **Depends on:** none
- **PR:** https://github.com/TrentBrown/gatereeve/pull/205

New/current/legacy run policy, explicit hosted opt-out and final FEATURE CI compatibility; tests and status.

## I-2 - Qualify and integrate exact local slice checkpoints

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P2
- **Rubric criteria:** R2, R3
- **Depends on:** I-1
- **PR:** https://github.com/TrentBrown/gatereeve/pull/205

Scope-aware local verification and paired review, exact accepted baseline/receipt, stale proof and authority denial, replay-safe integration.

## I-3 - Expose checkpoint identities, tags and permitted backup

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P3
- **Rubric criteria:** R3, R4
- **Depends on:** I-2
- **PR:** https://github.com/TrentBrown/gatereeve/pull/205

CLI/report identifier, exact-SHA annotated tags and authorized backup, truthful failure/retry and hosted path regression; update guidance.

## I-4 - Qualify Stage A independently in T3 Code

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P4
- **Rubric criteria:** R1, R2, R3, R4, R16
- **Depends on:** I-1, I-2, I-3
- **PR:** https://github.com/TrentBrown/gatereeve/pull/205

Actual controlled multi-slice evidence and hosted compatibility, packaged regression suite, acceptance report; separately authorized Stage A review/delivery before Stage B reliance.

## I-5 - Resolve Warren integration feasibility and delivery seams

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P5
- **Rubric criteria:** R6, R7, R10, R12, R15
- **Depends on:** I-4
- **PR:** https://github.com/TrentBrown/gatereeve/pull/213

Read-only investigation plus authorized controlled prerequisites: pinned source, runtime, providers and isolation, persistence, host exact-head delivery, minimal extension needs; record concrete blockers.

Controlled isolated pilot created and read-only pinned package executes. D20 same-host transport proof passed actual native pair in a Warren workload using a scoped lease, retaining evidence after reap without mounting provider credentials. General admission/source closure and authoritative store persistence remain unqualified. See [preflight evidence](verification/stage-b-preflight.md).

## I-6 - Prepare GitHub issues with existing supervised workflow

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P6
- **Rubric criteria:** R5, R6, R15
- **Depends on:** I-5
- **PR:** https://github.com/TrentBrown/gatereeve/pull/213

CLI and tracker seam, pinned issue/artifact/approval provenance, optional plan/issues, exact prepared commit, no dispatch.

Initial implementation and focused tests passed. Actual issue preparation and supervised approval provenance were exercised in Pilot A; independent Stage B acceptance remains pending.

## I-7 - Admit explicit Warren dispatch and bootstrap governed run

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P7
- **Rubric criteria:** R6, R7, R8, R9, R15
- **Depends on:** I-5, I-6
- **PR:** https://github.com/TrentBrown/gatereeve/pull/213

Fixed grant and finite continuation allowance binding, preflight, version pin and required providers, D20 scoped evaluator source/request/receipt transport with denial and replay checks, host-held credentials, stable context, duplicate/replay-safe logical dispatch, Goal-mode authority.

## I-8 - Preserve authoritative state and lifecycle recovery

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P8
- **Rubric criteria:** R10, R11, R14, R15
- **Depends on:** I-7
- **PR:** https://github.com/TrentBrown/gatereeve/pull/213

Workflow-scoped persistence, source retention, single writer, correlated events, cancellation latch, counted continuation allowance and no-progress/exhaustion park, resume/recovery.

## I-9 - Reconcile exact-host delivery and final CI continuation

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P9
- **Rubric criteria:** R8, R9, R11, R12, R13, R14, R15
- **Depends on:** I-7, I-8
- **PR:** https://github.com/TrentBrown/gatereeve/pull/213

Host push/PR, exact-head CI, scoped issue follow-ups, same-PR remediable continuation within allowance, immutable mandate, non-remediable/no-progress park, parked/cancelled/ready state and guarded publication.

## I-10 - Demonstrate staged pilot and final qualification

- **Status:** closed
- **Estimate:** unknown
- **Plan steps:** P10
- **Rubric criteria:** R5, R6, R7, R8, R9, R10, R11, R12, R13, R14, R15, R16
- **Depends on:** I-4, I-5, I-6, I-7, I-8, I-9
- **PR:** https://github.com/TrentBrown/gatereeve/pull/213

Package and regression validation; after requisite authorization, real protected repository happy path, CI-failure continuation, retained state across reap/restart and cancellation; whole-feature acceptance packet.

Actual Pilot A stopped without delivery after its one allowed continuation: both native planning and slice reviews ran, but required code-health was unavailable and no slice was accepted. The retained candidate and journal survived reap. See [preflight evidence](verification/stage-b-preflight.md). Final delivery/hosted CI, further required pilot cases and independent Stage B acceptance remain open.

Pilot A subsequently reached actual ready-pr through the explicitly extended same logical workflow. Both local slices, paired FEATURE reviews, exact host delivery, one hosted CI, acceptance and publication passed. Stage B final CI failure/recovery, cancellation, operator surface and independent qualification remain in progress. See [actual evidence](verification/stage-b-preflight.md).

Actual Pilot B: exact first PR delivery and real red CI correctly triggered the one approved continuation; the corrected head was independently reviewed but host delivery refused stale-candidate dependency proof. R13/R16 remain blocked on positive same-PR red-to-green evidence; no extra continuation authorized or dispatched. Early exact-candidate guard and proof refresh regression passed. Separate actual cancellation probe passed (no delivery, no PR, protected target unchanged, retained bootstrap and correlation). See [preflight evidence](verification/stage-b-preflight.md).

The explicitly authorized second and final Pilot B continuation restored the archived corrected head, exact fresh runner gates and both native reviews; Warren updated the same PR, hosted CI 47142992989/1 passed, and the actual core recorded ready-pr after a host-only correction authenticating prior same-source runner coverage. Real staged pilot cases now have substantive final evidence. GateReeve final independent review and hosted CI remain pending.


## Final closeout

All listed implementation slices were integrated. This is not a claim of unwaived criterion passage or a deployed release. The retained final review, acceptance and merge record and open follow-ups are in [stage-b-closeout.md](verification/stage-b-closeout.md).
