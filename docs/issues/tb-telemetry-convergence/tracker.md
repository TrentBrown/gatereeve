# Branch Tracker - tb-telemetry-convergence

[Spec](spec.md) · [Plan](plan.md) · [Issues](issues.md)

## Rubric Status

| # | Criterion | Local evidence |
|---|---|---|
| R1 | Whole rounds | Linked evidence and inclusive cutoffs pass |
| R2 | Waiver target | Named, inferred, filtered and retried cases pass |
| R3 | Coverage | Pair isolation and old projections pass |
| R4 | Replay | Real projection replay, conflict and timestamp fixtures pass |
| R5 | Contract | Updated PERFORMANCE.md and verified CLI date handling |

## Review Log

Against 55732720 the original suite passed 14 tests. The new cases exposed five failures, including one extension of the replay fixture. After repair, 18 convergence tests and 85 tests total across five affected suites passed. The journal retains the independent planning approvals and the current acceptance results. No live metrics store is required.

The first review found missing cases for repairs, retries, incomplete pairs and conflicts hidden by a third dataset. These failed on the first reviewed code, as did the Desktop copy check. The revised code passes 109 tests across the six CLI suites and the Desktop metrics and IPC suites. The staged Desktop resources now match the canonical files. Plugin packaging and independent verification receipts are retained in the journal.

Four additional failures from the second review reproduced on 0d2bdaea. The new cases cover a standalone rejection before a restarted slice, an older reused result without its original pair, waiver targeting with a missing reviewer and missing status masked by a later pair. An additional fixture covers the bounded transient retry and repair sequence.

The third review found a tie between a FAIL summary and its surviving passing peer. The summary-first regression failed on 40811c1d and passes in both orders with the corrected ordering. All 114 tests across the eight affected suites passed. PERFORMANCE.md describes the remaining ambiguity in an incomplete restart sequence.

On d758968f two further regressions reproduced. A window could remove an earlier pass from waiver eligibility, and a partial history could lose an adjudication's effect on waiver selection. Both are covered in the 116 passing tests. A partial snapshot missing a restarted slice's initial attempt can be indistinguishable from one in which an earlier standalone rejection is that initial attempt. The interpretation limit is recorded in PERFORMANCE.md.

Round five exposed a historical waiver changing when a later revision passed. The same cutoff now reports the same waiver with or without a later pass or adjudication. The regression failed before the fix. The eight affected suites passed all 117 tests. The separate pre-counter provider failure limitation is documented in PERFORMANCE.md.

Round six exposed a waiver after a failed review followed by passage within that same round. The new case failed on 9b3b8d2d. Both same-round passage and adjudication now preserve the historical streak. The CLI fixture explicitly verifies that two passed scopes still miss the no-waiver target. All 30 convergence tests passed.
