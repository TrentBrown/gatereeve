# Branch Tracker - tb-lifecycle-gaps

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-07

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Outside merge record | IN REVIEW | - | outside-merge-record.test.js; lifecycle-gaps-cli.test.js (reconcile-merge) |
| R2 | Close or move on | IN REVIEW | - | outside-merge-close.test.js; current-delivery-guidance.test.js (per-repository done, next-slice) |
| R3 | Reporting | IN REVIEW | - | outside-merge-close.test.js (status, closed, completion check); apps/desktop notification-observer.test.js |
| R4 | Ownerless abandonment | IN REVIEW | - | workflow-robustness.test.js (ownerless job); lifecycle-gaps-cli.test.js (abandon-job) |
| R5 | Owned jobs unchanged | IN REVIEW | - | workflow-robustness.test.js (owned, live, gone; every refusal with and without authority) |
| R6 | Follow-up identity | IN REVIEW | - | follow-up-identity.test.js; red-before-fix.sh receipt |
| R7 | #243/#244 | IN REVIEW | - | Issues closed 2026-12-07 with evidence; issue-state.sh and red-before-fix.sh (title-concern test on main and HEAD) |
| R8 | Documents and generated files | IN REVIEW | - | PROTOCOL.md, USER-GUIDE.md; plugin lint; staging-check.sh |
| R9 | Delivered endpoint (boundary part) | NOT YET | - | Staged: PR-state receipt after the PR opens (plan P7) |

## Review Log

Append pull-request review boundary entries here.

- 2026-12-07: design reviews 1-5 (Codex gpt-6.2-sol). Rounds 1-4 FAIL, answered
  in interview entries 12-27; round 5 FAIL on one non-regression medium
  (scheduled PASS under the round policy), mandate PASS; design approved by
  the autonomous evaluator. The medium (per-repository hosted `next`) is AC2.
- 2026-12-07: boundary round 1 (FEATURE, local Verification). Codex FAIL with
  F1-F8 (next-slice base, slice scope closure, shared merge rule, failed CI
  after a merged slice, disposition targeting, gathered identity,
  delivery.resume and abandoned jobs, adapter discovery); Claude UNAVAILABLE
  only on R9 (PR not yet open), three lows. All eight fixed with tests; the
  three lows' suites added to the Verification. PR opened to evidence R9.
