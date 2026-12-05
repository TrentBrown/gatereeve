# Branch Tracker - tb-flaky-tests

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-05

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | No orphan on early termination | NOT STARTED | pending | |
| R2 | Deterministic pre-spawn and post-exit regression tests | NOT STARTED | pending | |
| R3 | The #184 test cannot hang | NOT STARTED | pending | |
| R4 | R5 names its refusal | NOT STARTED | pending | |
| R5 | Shard signal deaths name themselves | NOT STARTED | pending | |
| R6 | Load proof recorded as Verification | NOT STARTED | pending | |
| R7 | Invariants | NOT STARTED | pending | |

## Review Log

- 2026-12-05: Design planning review round 1 FAIL (D-001 scheduling-dependent
  pre-spawn test, D-002 endpoint comments); both fixed; round 2 PASS;
  `approve-design` recorded under autonomous-evaluator authority.
