# Branch Tracker - tb-python-dependency-scan

## Rubric Status

| # | Criterion | Local evidence |
|---|---|---|
| R1 | Runtime coverage | Console metadata, pin changes, decline, deletion and empty pairs |
| R2 | Isolation | Scratch subprocess and generated input checks |
| R3 | Comparison | Mixed findings and Snyk quota tests |
| R4 | Failure handling | Unsupported inputs and malformed process results |
| R5 | Proof | Reuse, waiver isolation, expiry, invalidation and wrong receipt tests |

## Review Log

All 29 existing scanner cases passed before the change. The console fixture reproduced the npm-only refusal. The expanded suite passed 36 cases, then all eight focused Python cases passed including a mixed malformed-process retry. The adapter retains candidate verification and paired review results. No package resolution or live advisory service is needed for these fixtures.
The first candidate passed its test suites and build. The plugin inventory omitted the new file and Habit Hooks reported its size. P4 now stages and inventories separate input and audit modules. Plugin lint and ESLint on both modules passed locally. Rerun candidate verification and code health before paired review.
