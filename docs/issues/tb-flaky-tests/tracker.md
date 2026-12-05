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
- 2026-12-05: Spec planning reviews rounds 1 to 4 FAIL. Fixed: post-exit
  signal semantics, the positive control must abort, a transparent handled
  signal, complete Fail columns, scheduled evidence, and the #196 environment.
  Two design Changes entries were re-reviewed (PASS) and re-approved.
- 2026-12-05: Spec review round 5 FAIL (S-001, failing-store record wording;
  mandate PASS). `authorize-implementation` was recorded under
  autonomous-evaluator authority with judgment (scratchpad S2), and a
  failing-store test was added.
