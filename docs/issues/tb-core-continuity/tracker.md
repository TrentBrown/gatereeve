# Branch Tracker - tb-core-continuity

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2027-01-01

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | AC1 equivalence | NOT YET | pending | I-1 |
| R2 | AC2 stable identities | NOT YET | pending | I-1 |
| R3 | AC3 reconnect | NOT YET | pending | I-1 |
| R4 | AC4 startup | NOT YET | pending | I-1 |
| R5 | AC5 settlement | NOT YET | pending | I-1 |
| R6 | AC6 CI | NOT YET | pending | I-1 |
| R7 | AC7 operators | NOT YET | pending | I-1 |

## Review Log

The independent design review passed. Specification validation passed.

The first spec review required explicit compatibility, strict fallback, rubric and host verification bounds. The revised spec and implementation plan passed. P1 through P5 are implemented. Independent source assessment is pending.

## Pre-fix evidence

The ten new regression cases ran with isolated repositories and a temporary copy of core commit 560c7023. The harness reported 10 failures and zero passes before the fixes. These were separate local checks. The candidate receipts exercise the updated suites. The pre-fix individual results follow.

```text
✖ a reviewed advisory job needs exact live PR protection and cannot mask required or unrelated failures (4924.427821ms)
✖ stable selectors reject ambiguous jobs, wrong repository, attempt, workflow and late classifications (2.028683ms)
✖ managed scratch fingerprints actual root, explicit settings and ordered execution, ignoring overwritten temp and set order (14.731756ms)
✖ validated identical reselection preserves approval, changed direction invalidates it (3704.854602ms)
✖ recovery subject tolerates a report but new evidence invalidates it (11152.92267ms)
✖ resumption publishes the retained pair once with a non-default original request and no launches (13649.895265ms)
✖ startup consent recovers only a proven native spawn failure once on its named slot (7231.436965ms)
✖ resume settles only a confirmed local dead verification, fencing stale proof (2209.900122ms)
✖ only declared structured timing may change during equivalent refresh, and both raw logs survive (9955.63228ms)
✖ a failed initial attempt is pending during repair, then terminal without approval or another attempt (943.543293ms)
ℹ tests 10
ℹ suites 0
ℹ pass 0
ℹ fail 10
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 48130.837348

```
