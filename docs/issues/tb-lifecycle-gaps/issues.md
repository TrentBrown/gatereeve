# Issues - tb-lifecycle-gaps

**Feature:** `tb-lifecycle-gaps`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-07

Operational task breakdown derived from the plan.

## I-1 - Follow-up identity across reused finding IDs

- **Status:** in-review
- **Estimate:** 2h
- **Plan steps:** P1
- **Rubric criteria:** R6, R7
- **Depends on:** none
- **PR:** -

Done 2026-12-07 (P0): #243 and #244 commented with the evidence and closed.
Remaining: fix the follow-up derivation that filed them; red-before-fix test.

## I-2 - Abandon ownerless pending jobs (#198)

- **Status:** in-review
- **Estimate:** 2h
- **Plan steps:** P2
- **Rubric criteria:** R4, R5
- **Depends on:** none
- **PR:** -

`job.abandon` with human-confirmed authority after 24 hours; CLI options.

## I-3 - Record outside merges (#199)

- **Status:** in-review
- **Estimate:** 4h
- **Plan steps:** P3, P4
- **Rubric criteria:** R1, R2, R3
- **Depends on:** none
- **PR:** -

`integration.reconcile`, closure and move-on, status, hosted `next`,
completion check and Desktop notification.

## I-4 - Documents, generated files and delivery

- **Status:** in-progress
- **Estimate:** 3h
- **Plan steps:** P5, P6, P7
- **Rubric criteria:** R8, R9
- **Depends on:** I-1, I-2, I-3
- **PR:** -

Protocol and user guide, inventory, staging; Verification receipts; PR.
