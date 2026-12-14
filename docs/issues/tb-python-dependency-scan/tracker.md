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
The first paired review identified a commit-only waiver transfer, metadata exclusions and a lost Python observation beside an oversized npm file. Three new regressions failed on 1f6c7a65 and passed with the fixes. The current scanner checks policy and exact commits for every outcome. The same-tree test exercises waiver application before and after a reused finding. The expanded checks cover guidance, delivery, core and an offline pip-audit 2.10.1 process with synthetic PyPI responses and blocked network and subprocess calls.
On 1210776e the scanner, waiver, staging, core (205 cases), guidance, build and offline CLI checks passed. Habit Hooks flagged one more complex function. The revised candidate centralizes original receipt checks. The CLI shard rule also reproduced a missing first import and passed after restoring the private scratch import order.
The second pair confirmed the first fixes and identified resolver indexes, wheel layouts, lint keys and interrupted scans. All four regressions including managed handoff failed on f0b4f540 and passed after narrowing the package-management checks, preserving current UNAVAILABLE attempts and restoring the stale-proof diagnostic. Candidate verification now includes the full local-slices suite and an independent distribution version check in the same isolated Python as the smoke test.
All 13 checks and Habit Hooks passed on 41a71061. The third pair identified the Hatch script false refusal, missing-record rendering and an extra npm scan when a new Python input was unsupported. All three reproduced before the changes. Six focused checks passed after separating Hatch dependency options from test commands, showing an interrupted UNAVAILABLE with its result reference, and reusing only eligible original observations while preserving new preparation failures. The setup guide now accounts for the isolated Python user site.
On c501be40 the full 13 checks passed after a stopped verification process was abandoned through the adapter and rerun. Round four found inline tox source controls, inactive options, Hatch override variable syntax and incomplete handoff evidence. Three regressions failed before the fixes. Seven focused cases passed, then the expanded environment tests caught a pytest_env index and an unrelated unittest flag and passed after separating installation options from environment variables. The same compact interrupted observation now reaches the milestone and PR consumers. Verification adds seven downstream suites.
All 14 checks passed on 8879afef. The fifth pair confirmed the prior fixes and found pip-tools index settings and legacy tox parsing. Two new regressions failed before the fix. Nine unsafe inputs reached planning, and an ordinary test command was refused. Seven focused tests passed after parsing tox INI settings without interpolation, treating tox dependency declarations separately from commands and checking pip-tools index options and pip arguments. Review round four had two blocking findings and round five had three. The adapter must decide continuation before any further paired review.
