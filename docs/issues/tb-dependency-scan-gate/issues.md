# Issues - tb-dependency-scan-gate

**Feature:** `tb-dependency-scan-gate`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-11-27

Operational task breakdown derived from the plan.

## I-1 - Stdin for runner processes

- **Status:** done (on branch, not yet reviewed)
- **Estimate:** small
- **Plan steps:** P1
- **Rubric criteria:** R3
- **Depends on:** none
- **PR:** -

## I-2 - Dependency-scan planning and verdict logic

- **Status:** done (on branch, not yet reviewed)
- **Estimate:** medium
- **Plan steps:** P2
- **Rubric criteria:** R2, R3, R4, R5
- **Depends on:** none
- **PR:** -

## I-3 - Executable dependency-scan gate

- **Status:** done (on branch, not yet reviewed)
- **Estimate:** large
- **Plan steps:** P3
- **Rubric criteria:** R3, R4, R5, R6
- **Depends on:** I-1, I-2
- **PR:** -

## I-4 - Required at acceptance

- **Status:** done (on branch, not yet reviewed)
- **Estimate:** medium
- **Plan steps:** P4
- **Rubric criteria:** R1
- **Depends on:** I-3
- **PR:** -

## I-5 - Reporting

- **Status:** done (on branch, not yet reviewed)
- **Estimate:** medium
- **Plan steps:** P5
- **Rubric criteria:** R7
- **Depends on:** I-3
- **PR:** -

## I-6 - Docs, guidance, packaging

- **Status:** done (on branch, not yet reviewed)
- **Estimate:** small
- **Plan steps:** P6
- **Rubric criteria:** R7
- **Depends on:** I-4, I-5
- **PR:** -

## I-7 - Live check with real vulnicide

- **Status:** done (not yet reviewed)
- **Estimate:** small
- **Plan steps:** P7
- **Rubric criteria:** R8
- **Depends on:** I-6
- **PR:** -
