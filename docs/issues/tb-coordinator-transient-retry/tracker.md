# Branch Tracker - tb-coordinator-transient-retry

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-07

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Transient failures are marked | NOT YET | - | warren-transient-retry.test.js |
| R2 | Only the failed read, within the deadline | NOT YET | - | warren-transient-retry.test.js |
| R3 | Coordinator coverage, no reissued write | NOT YET | - | warren-transient-retry.test.js |
| R4 | Live failure 1 (502 on topic-PR read) | NOT YET | - | warren-transient-retry.test.js |
| R5 | Live failure 2 (empty check-runs body) | NOT YET | - | warren-transient-retry.test.js |
| R6 | Fail closed | NOT YET | - | warren-transient-retry.test.js; Warren suites |
| R7 | Each retry is recorded | NOT YET | - | warren-transient-retry.test.js |
| R8 | Red before the fix | NOT YET | - | red-before-fix receipt |
| R9 | Documents and generated files | NOT YET | - | USER-GUIDE.md; lint; staging diff |
| R10 | Delivered endpoint (boundary part) | NOT YET | - | Staged: PR-state receipt after the PR opens |

## Review Log

Append pull-request review boundary entries here.

- 2026-12-07: design reviews 1-3 (Codex gpt-6.2-sol). Round 1 FAIL (F1
  finalization excluded, F2 deadline, F3 cumulative budget); round 2 FAIL (F1
  whole-finalization retry can reissue writes, F2 fixed allowance, F3
  Verification result path); answered by interview Q7-Q9 (in-place read
  retry). Round 3 PASS, mandate PASS; design approved by the autonomous
  evaluator.
