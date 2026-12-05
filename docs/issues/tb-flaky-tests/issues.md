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
- **PR:** #237

The listeners in `runMeasured` are registered before the first await, a
launch is cancelled when its signal arrived before spawn, and the staged
Desktop copy is updated. Tests:
- the gated pre-spawn and post-exit drivers, each also recorded once against
  the unfixed `run.js`;
- the hardened termination test for SIGTERM, SIGINT and SIGHUP;
- the handled-signal test;
- one recorded run against a leaking variant.

## I-2 - R5 names its refusal (#190)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P3
- **Rubric criteria:** R4
- **Depends on:** none
- **PR:** #237

The worker's stderr is piped into the R5 failure message. No retry, and the
assertions are unchanged.

## I-3 - Shard signal deaths name themselves (#196)

- **Status:** open
- **Estimate:** small
- **Plan steps:** P4
- **Rubric criteria:** R5
- **Depends on:** none
- **PR:** #237

A failed shard's signal is parsed from its TAP and named in the failure.
Tests: a parser and message unit test, and an end-to-end fixture shard
killed by SIGTERM. `docs/libuv-abort.md` gets the hosted evidence.

## I-4 - Load proof and delivery

- **Status:** open
- **Estimate:** medium
- **Plan steps:** P5, P6
- **Rubric criteria:** R6, R7
- **Depends on:** none for the first loops; the final reruns and delivery depend on I-1, I-2 and I-3
- **PR:** #237

The AC6 loops and the R7 scope check are recorded in
`verification-load.md`. Then: local and hosted Verification, a ready
unmerged PR, and the issue and #219 comments.
