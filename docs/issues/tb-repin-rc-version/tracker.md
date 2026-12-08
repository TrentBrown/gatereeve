# Branch Tracker - tb-repin-rc-version

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-08

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Stamped pack | IN REVIEW | round 2 | pack-release.test.js, pack-release-compare.test.js; pack-receipt.sh |
| R2 | Release record check | IN REVIEW | round 2 | warren-release-record.test.js |
| R3 | Repin ordering | IN REVIEW | round 2 | warren-repin-ordering.test.js, warren-repin*.test.js, warren-admission.test.js; release-tags.sh, red-before-fix.sh |
| R4 | Documents and copies | IN REVIEW | round 2 | documents.sh, staging-check.sh, pack-release-compare.test.js (marker paths) |
| R5 | Delivery (boundary part) | IN REVIEW | round 2 | pr-state.sh, process.sh; PR #270 |

## Log

- 2026-12-08: run started (full, goal). Design review 1 FAIL (unverifiable
  `previousRelease`), design review 2 PASS (Codex gpt-6.2-sol); design
  approved by the autonomous evaluator.
- 2026-12-08: spec reviews 1-5 (Codex gpt-6.2-sol); review 5 PASS;
  implementation authorized by the autonomous evaluator. Implementation,
  tests and evidence committed; PR #270 opened before round 1.
- 2026-12-08: Verification 1 FAIL (the admission re-pin test used an
  unstamped fixture package); fixed; Verification 2 PASS (18 checks).
- 2026-12-08: boundary round 1: Claude PASS; Codex FAIL (ignored files in
  the pack cleanliness check, the process receipt not comparing the running
  Verification, stale tracker, tag-listing failure handling). All four fixed.
- 2026-12-08: Verification 3 PASS; boundary round 2: Claude PASS (one low),
  Codex FAIL (one high), both on the `prepack` assumption; fixed.
