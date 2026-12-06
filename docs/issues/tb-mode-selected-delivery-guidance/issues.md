# Issues - tb-mode-selected-delivery-guidance

**Feature:** `tb-mode-selected-delivery-guidance`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-04

Operational task breakdown derived from the plan. GitHub issue: #220.

## I-1 - Delivery status and recorded events in the core

- **Status:** open
- **Estimate:** 1 day
- **Plan steps:** P1, P2, P3
- **Rubric criteria:** R1, R2, R3
- **Depends on:** none
- **PR:** -

`delivery` in `status`/`next`, `WARREN_ADMITTED` via `warren.bind`,
`REVIEW_PUBLISHED`, branch-selected PR for publish and merge preparation.

## I-2 - Requirements, procedures and guidance audit

- **Status:** open
- **Estimate:** 0.5 day
- **Plan steps:** P4, P5, P7
- **Rubric criteria:** R4, R5, R7
- **Depends on:** I-1
- **PR:** -

Folds in #217 and #203.

## I-3 - Retire closed-PR delivery

- **Status:** open
- **Estimate:** 0.5 day
- **Plan steps:** P6
- **Rubric criteria:** R6
- **Depends on:** none
- **PR:** -

Folds in #209.

## I-4 - Sync and verification

- **Status:** open
- **Estimate:** 0.5 day
- **Plan steps:** P8
- **Rubric criteria:** R8
- **Depends on:** I-1, I-2, I-3
- **PR:** -

## I-5 - Delivered endpoint

- **Status:** open
- **Estimate:** 0.5 day
- **Plan steps:** P9
- **Rubric criteria:** R9
- **Depends on:** I-4
- **PR:** -

Ready, unmerged PR into `main` closing #220, PR-state receipt, published
summary, and the #219 comment with the PR link and head SHA.
