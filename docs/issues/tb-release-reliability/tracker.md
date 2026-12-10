# Branch Tracker - tb-release-reliability

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-08

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Signing retry | IMPLEMENTED | round 1 | signing-retry.test.js |
| R2 | Classifier | IN REVIEW | round 4 | classify-trust-failure.test.js (real rc.41/43/45 listings) |
| R3 | Routing | IN REVIEW | round 4 | release-conductor-trust-restart.test.js, release-conductor-state.test.js; unchanged.sh, red-before-fix.sh |
| R4 | CLI tarball | IN REVIEW | round 4 | cli-release-package.test.js, coordinated-release-cli-package.test.js, release-finalize-cli-package.test.js; cli-package-receipt.sh |
| R5 | Version | IN REVIEW | round 4 | cli-version.test.js; cli-package-receipt.sh |
| R6 | Documents | IN REVIEW | round 4 | documents.sh |
| R7 | Delivery (boundary part) | IN REVIEW | round 4 | pr-state.sh, process.sh |

## Log

- 2026-12-08: run started (full, goal). Design review 1 PASS (Codex
  gpt-6.2-sol, one low finding D-001 carried into the spec); design
  approved by the autonomous evaluator.
- 2026-12-08: spec reviews 1-4 FAIL (evidence gaps), spec review 5 PASS
  (Codex gpt-6.2-sol); implementation authorized by the autonomous
  evaluator. Implementation, tests and evidence receipts written.
- 2026-12-08: PR #274 opened before round 1. Verification 1 PASS (17
  checks). Boundary round 1: Codex FAIL (REV-001 high: restart after an
  unrecorded cancelled attempt; REV-002 malformed job entries; REV-003, REV-004
  lows), Claude FAIL (RV-1: pre-#271 pinned sources can't take
  `--cli-package`). All five fixed (scratchpad 16-18).
- 2026-12-08: Verification 2 UNAVAILABLE (full CLI suite timed out at 60
  minutes under host load); Verification 3 PASS with a 2-hour timeout
  (same checks). Boundary round 2: Claude PASS (one low, RV2-L1), Codex FAIL
  (REV-005 malformed stepful job entries, REV-006 incomplete listings). All
  three fixed (scratchpad 19).
- 2026-12-08: Verification 4 PASS. Boundary round 3: Claude PASS, Codex
  FAIL (REV-007 unknown statuses and blank names, REV-008 per-page totals and
  an unvalidated run listing). Evidence validation moved into
  `trust-evidence.js` (scratchpad 20).
- 2026-12-09: Verification 5 PASS. Boundary round 4: Claude FAIL and Codex
  FAIL on the same high (the discover outputs step read an undeclared
  `RELEASE_TAG`), plus Codex REV-010 and REV-011 (unfinished steps in
  completed jobs, blank titles, duplicate ids). Fixed; step tests now run
  each step with only its declared env (scratchpad 21).
