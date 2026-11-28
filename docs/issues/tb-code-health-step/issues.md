# Issues - tb-code-health-step

**Feature:** `tb-code-health-step`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-11-27

Operational task breakdown derived from the plan.

## I-1 - Code-health wrapper and CLI command

- **Status:** open
- **Estimate:** large
- **Plan steps:** P1, P2
- **Rubric criteria:** R1, R2, R3, R4
- **Depends on:** none
- **PR:** -

Build the regression-comparing wrapper and `gatereeve code-health`.

## I-2 - Moderate preset, vendored GateReeve plugin and init

- **Status:** open
- **Estimate:** medium
- **Plan steps:** P3, P11
- **Rubric criteria:** R9
- **Depends on:** I-1
- **PR:** -

Write the preset files, the vendored plugin and `gatereeve code-health init --preset moderate`.

## I-3 - Core enforcement, decisions, CI coverage and docs

- **Status:** open
- **Estimate:** large
- **Plan steps:** P4, P5, P6, P7, P8
- **Rubric criteria:** R5, R6, R7, R8, R12
- **Depends on:** I-1
- **PR:** -

Add the run policy marker, the core-built command, round qualification, the two decision kinds, opt-out display, CI coverage and the mirrors.

## I-4 - Doctor checks and GateReeve dogfood

- **Status:** open
- **Estimate:** medium
- **Plan steps:** P9, P10, P8
- **Rubric criteria:** R10, R11, R12
- **Depends on:** I-2, I-3
- **PR:** -

Add the doctor checks, apply the preset to GateReeve, and write the `USER-GUIDE.md` code-health section (AC9).

## I-5 - Scratch cleanup stops making Node processes abort

- **Status:** open
- **Estimate:** small
- **Plan steps:** P12
- **Rubric criteria:** R13
- **Depends on:** none (delivered with I-4 in slice S4)
- **PR:** -

On Linux, inventory open files from `/proc` without reading fdinfo, so test runs stop dying with SIGABRT in libuv (amendment C1).
