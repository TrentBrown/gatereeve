# Issues - tb-flaky-tests

**Feature:** `tb-flaky-tests`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-05

Operational task breakdown derived from the plan.

## I-1 - No orphan on early termination (#184 root cause)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P1, P2
- **Rubric criteria:** R1, R2, R3, R7
- **Depends on:** none
- **PR:** -

The listeners in `runMeasured` are registered before the first await, a
launch is cancelled when its signal arrived before spawn, and the staged
Desktop copy is updated. Tests: the gated pre-spawn and post-exit drivers
and the hardened termination test.

## I-2 - R5 names its refusal (#190)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P3
- **Rubric criteria:** R4
- **Depends on:** none
- **PR:** -

The worker's stderr is piped into the R5 failure message. No retry, and the
assertions are unchanged.

## I-3 - Shard signal deaths name themselves (#196)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P4
- **Rubric criteria:** R5
- **Depends on:** none
- **PR:** -

A failed shard's signal is parsed from its TAP and named in the failure,
with a unit test. `docs/libuv-abort.md` gets the hosted evidence.

## I-4 - Load proof and delivery

- **Status:** open
- **Estimate:** medium
- **Plan steps:** P5, P6
- **Rubric criteria:** R6, R7
- **Depends on:** I-1, I-2, I-3
- **PR:** -

The AC6 loops are recorded in `verification-load.md`. Then: local and
hosted Verification, a ready unmerged PR, and the issue and #219 comments.
