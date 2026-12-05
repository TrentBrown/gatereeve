# Branch Tracker - tb-self-healing-acceptance

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-04

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Final Verification heals host drift | IMPLEMENTED | pending | Implemented (`warren-finalize.js`); chooser and real-core PATH-drift tests pass locally |
| R2 | Latest hosted set follows recurrence | IMPLEMENTED | pending | Implemented (`warren-hosted-sets.js`); A → B → A and coordinator-then-finalize tests pass locally |
| R3 | Review waivers cover retained findings | IMPLEMENTED | pending | Implemented (`pairWaiverReport`); retained, omitted, UNAVAILABLE and missing-reviewer tests pass locally |
| R4 | Fresh exact-head CI supersedes historical coverage | IMPLEMENTED | pending | Implemented (`verificationCoverage` supersede); positive, drifted-replacement and 6 negative tests pass locally |
| R5 | Code-health opt-out decided before dispatch | IMPLEMENTED | pending | Option B implemented; refusal and retained-grant tests pass locally; admission test unchanged |
| R6 | Invariants and documentation | IMPLEMENTED | pending | Docs and staged Desktop copy updated; affected suites in local Verification; hosted CI pending |

## Review Log

- 2026-12-04: Design planning review round 1 FAIL (D-001, #214 part 2
  wording); clarified; round 2 PASS; `approve-design` recorded under
  autonomous-evaluator authority.
- 2026-12-04: Spec planning review rounds 1–3 FAIL (evidence completeness,
  coverage fallback, reporting obligations); fixed; round 4 PASS;
  `authorize-implementation` recorded under autonomous-evaluator authority.
- 2026-12-04: I-1 to I-6 implemented on local commits; paired boundary review
  and exact-head hosted CI pending. Status `IMPLEMENTED` is not acceptance.
