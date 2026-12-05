# Issues - tb-self-healing-acceptance

**Feature:** `tb-self-healing-acceptance`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-04

Operational task breakdown derived from the plan.

## I-1 - Final Verification heals host drift (#212 first part)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P1
- **Rubric criteria:** R1, R6
- **Depends on:** none
- **PR:** -

Applicability predicate for `warrenFinalVerificationOperation`, supplied by
`finalizeWarrenHost`; chooser unit test and real-core PATH-change test.

## I-2 - Latest hosted set follows recurrence (#212 second part)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P2
- **Rubric criteria:** R2, R6
- **Depends on:** none
- **PR:** -

Shared latest-set recording helper for the coordinator and finalize;
A → B → A lifecycle test; coordinator-then-finalize single-entry test.

## I-3 - Review waivers cover retained findings (#214 part 1)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P3
- **Rubric criteria:** R3, R6
- **Depends on:** none
- **PR:** -

Waiver report built from each boundary member's current blocking findings,
including retained `present` ones; acceptance and revalidation tests,
including UNAVAILABLE and missing reviewers.

## I-4 - Fresh exact-head CI supersedes historical coverage (#214 part 2)

- **Status:** open
- **Estimate:** medium
- **Plan steps:** P4
- **Rubric criteria:** R4, R6
- **Depends on:** none
- **PR:** -

Superseding condition in `checkObserved`/`verificationCoverage`,
`supersededCoverage` record, positive and negative acceptance tests.

## I-5 - Code-health opt-out decided before dispatch (#216 option B)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P5
- **Rubric criteria:** R5, R6
- **Depends on:** none
- **PR:** -

Refuse `codeHealthOptOut` in `extend`; remove the unwired recorder and its
test; refusal test; retained-grant test (unchanged bytes, later valid
extension, unchanged code-health requirement).

## I-6 - Docs, staged copy and verification

- **Status:** open
- **Estimate:** small
- **Plan steps:** P6
- **Rubric criteria:** R6
- **Depends on:** I-1, I-2, I-3, I-4, I-5
- **PR:** -

`PROTOCOL.md`, `USER-GUIDE.md`, staged Desktop protocol copy, focused and
affected suites, exact-head hosted CI.

## I-7 - Delivery and reporting

- **Status:** open
- **Estimate:** small
- **Plan steps:** P7
- **Rubric criteria:** R6
- **Depends on:** I-6
- **PR:** -

Ready, unmerged PR into `main`; exact-head CI as final Verification;
acceptance, follow-ups, published review summary; comments on #219 (PR link
and head SHA) and on #212, #214 and #216 (delivered scope).
