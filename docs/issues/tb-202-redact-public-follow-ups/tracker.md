# Branch Tracker — Public follow-up redaction

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Terms | Focused tests pass | - | I-1 |
| R2 | URLs | Focused tests pass | - | I-1 |
| R3 | Paths | Focused tests pass | - | I-1 |
| R4 | Controls | Focused tests pass | - | I-1 |

## Review Log

Design passed independent review.

The first specification review requested explicit failure conditions for losing tracking numbers, leaking a path prefix and altering safe controls. The revised specification and plan passed the second review.

## Regression evidence

The #202 tests in the follow-up and risk disclosure suites use synthetic terms, temporary repositories and a fake issue host. On the original protocol at 11d7fc3f, the tests exposed an unmasked mixed-case slug, an unfiltered PR backlink, a residual directory and leaf in issue text, and fragments in both current and retained risk findings. The four cases passed after the changes. An additional check exposed the first component of a bracketed path and now passes too.

The direct tests cover quoted and unquoted POSIX, home, drive and network paths, run IDs, traversal, configured roots and preservation of clear surrounding text. The integration test reads the generated Markdown and published summary and checks the stored URL and marker. The desktop projection comes from the canonical staging utility.

Local verification covers the affected suites, projection comparison, plugin lint and builds. Hosted Plugin CI supplies full portable, container, desktop and packaging coverage after independent review. Direct ESLint comparison found existing errors about size, complexity and unused code in the base files. The repository code-health check evaluates regressions against the base.
