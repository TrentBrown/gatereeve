# Branch Tracker - tb-flaky-tests

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-05

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | No orphan on early termination | IMPLEMENTED | pending | `run.js` listeners before first await; pre-spawn cancel, forward, post-exit return; tests pass locally |
| R2 | Deterministic pre-spawn and post-exit regression tests | IMPLEMENTED | pending | Gated pre-spawn, post-exit and failing-store drivers; unfixed-code runs recorded |
| R3 | The #184 test cannot hang | IMPLEMENTED | pending | Bounded exit wait, PID-gone assertion, cleanup; three signals; leak variant recorded |
| R4 | R5 names its refusal | IMPLEMENTED | pending | Worker stderr in the failure; strict control message recorded |
| R5 | Shard signal deaths name themselves | IMPLEMENTED | pending | Shard signal deaths named; unit and end-to-end tests; doc evidence |
| R6 | Load proof recorded as Verification | IMPLEMENTED | pending | All loops (a) to (e) meet their thresholds; `load-proof/check-load-proof.mjs` re-derives them in Verification |
| R7 | Invariants | IMPLEMENTED | pending | Scope check passes; affected suites pass locally; hosted CI pending |

## Review Log

- 2026-12-05: Design planning review round 1 FAIL (D-001 scheduling-dependent
  pre-spawn test, D-002 endpoint comments); both fixed; round 2 PASS;
  `approve-design` recorded under autonomous-evaluator authority.
- 2026-12-05: Spec planning reviews rounds 1 to 4 FAIL. Fixed: post-exit
  signal semantics, the positive control must abort, a transparent handled
  signal, complete Fail columns, scheduled evidence, and the #196 environment.
  Two design Changes entries were re-reviewed (PASS) and re-approved.
- 2026-12-05: Spec review round 5 FAIL (S-001, failing-store record wording;
  mandate PASS). `authorize-implementation` was recorded under
  autonomous-evaluator authority with judgment (scratchpad S2), and a
  failing-store test was added.
- 2026-12-05: Boundary review round 1. Codex FAIL: F-001 (handled-signal test
  cleanup), F-002 (load proof not visible), F-003 (hosted CI not yet run).
  Claude UNAVAILABLE: RV-001 (load proof not visible), RV-002 low (cleanup of
  a child with an unknown PID). F-001 and RV-002 were fixed with process-group
  cleanup. The load proof is now a Verification check over committed logs and
  hosted job logs. F-003 is disputed: CI is qualified after convergence.
- 2026-12-05: Boundary review round 2 (a fresh initial round, because round
  1 was not complete): Claude PASS, with lows RV2-001 (source attribution
  of the loops) and RV2-002 (PR fields). Codex UNAVAILABLE: the load-proof
  document and its source attribution were not exposed, and exact-head CI was
  pending. Fixed: the check now proves every loop ran on source identical to
  HEAD for the files it exercised, and prints verification-load.md in its
  receipt; issues name PR #237. Round 3 consumes a `ci` Verification bound to
  the exact-head Plugin CI run.
