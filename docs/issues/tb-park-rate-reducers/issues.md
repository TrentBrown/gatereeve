# Issues - tb-park-rate-reducers

**Feature:** `tb-park-rate-reducers`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-06

Operational task breakdown derived from the plan.

## I-1 - Goal runs continue past round 6 while converging (#230)

- **Status:** in-review
- **Estimate:** medium
- **Plan steps:** P1, P2, P3
- **Rubric criteria:** R1, R2, R3, R4
- **Depends on:** none
- **PR:** -

The continuation rule, its `ROUND_CONTINUATION` record and enforcement at
every review entry point, unchanged behaviour outside goal runs, and the
`run continue` / `run pause` commands.

## I-2 - Reject post-acceptance evidence in rubric rows (#232)

- **Status:** in-review
- **Estimate:** small
- **Plan steps:** P4
- **Rubric criteria:** R5
- **Depends on:** none
- **PR:** -

The specification rule, the planning policy bump and the guidance.

## I-3 - Feature-folder deliverables are source (#236)

- **Status:** in-review
- **Estimate:** small
- **Plan steps:** P5
- **Rubric criteria:** R6
- **Depends on:** none
- **PR:** -

The current feature folder's non-record Markdown enters the candidate; the
dirty-source refusal names the path.

## I-4 - Documentation, staging and delivery

- **Status:** open
- **Estimate:** small
- **Plan steps:** P6, P7
- **Rubric criteria:** R7, R8
- **Depends on:** I-1, I-2, I-3
- **PR:** -

Every surface that states the changed rules, the desktop staged copy, and
the ready PR.
