# Branch Tracker - tb-dependency-scan-gate

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-11-28

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Required and waivable | PASS (local) | pending | current-dependency-scan.test.js R1 cases; fixtures run the gate |
| R2 | Applicability | PASS (local) | pending | current-dependency-scan.test.js R2 cases |
| R3 | Request and clean tree | PASS (local) | pending | stub and real shebang stub on PATH |
| R4 | Verdict | PASS (local) | pending | current-dependency-scan.test.js R4 cases |
| R5 | Unavailability | PASS (local) | pending | one case per Failure model cause |
| R6 | Reuse | PASS (local) | pending | 24 h window, invalidations, forceRescan |
| R7 | Reporting, guidance, parity | PASS (local) | pending | summary, explainer, metrics tests; docs; plugin validate/lint/build; full suite 739 pass after main merge |
| R8 | Live check | PASS (local) | pending | evidence/live-check/ (runner, fixtures, raw outputs, GateReeve probe), evidence/issues/, follow-up #175; Usage counter unobservable per spec Changes 2026-11-28 |

## Review Log

Append pull-request review boundary entries here.

- **Round 1 (2026-11-27).** Codex FAIL, Claude FAIL: strict declaration
  and response validation. Fixed in `b74bb2eb`.
- **Round 2 (2026-11-27).** Codex FAIL, Claude FAIL: contract-impossible
  target and finding combinations, reuse tests, plugin build check. Fixed in
  `48c34675`.
- **Round 3 (2026-11-28, after the origin/main merge).** Claude PASS with
  three lows; Codex UNAVAILABLE because the R8 live-check records weren't
  retained, plus one low. Fixed for round 4 (scratchpad, round 3 fixes).
- **Round 4 (2026-11-28).** Claude PASS with one low; Codex UNAVAILABLE:
  the live-check suite had no verification receipt (blocking medium). The
  live check now runs as a verification check; origin/main (#176) merged.
  Fixed for round 5 (scratchpad, round 4 fixes).
