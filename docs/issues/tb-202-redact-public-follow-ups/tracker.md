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

## Local review round 1

The first pair found overlapping terms, whitespace normalization, a collision between a public issue number and a numeric run ID, a possessive apostrophe and route separators after brackets. The synthetic cases failed before repair. The repair collects name and run matches before replacing them, preserves the generated withheld reference in its own field and shares path handling between follow-up text and risk formatting. It also handles encoded backticks, first components with leading spaces and a known home prefix in risk prose. The focused publication case and 26 disclosure tests pass. Expand the next verification to the delivery target and dependency scan suites.

## Local review round 2

Both reviewers confirmed the first round examples. The next probes failed on plural possessives and folded text with a Unicode route. The shared scanner now finds the end of a quoted path even with internal apostrophes, trailing Windows separators or punctuation. Relative path tests cover Unicode, Markdown-encoded brackets and home-like components. A redundant late path rewrite in PR detail was removed. The 28 disclosure tests pass locally.

## Local review round 3

The next two disclosure tests reproduced losses of following instructions and masked relative paths on 1f88f5ea. Check closing quotes before a separate setting and adjacent Japanese text, keep masked relative components and globs intact on a second pass, and preserve punctuation and numeric counts around slash separators. The 30 disclosure tests pass. A raw leading-space name after prose can still resemble a word separator, as documented in the protocol.

## Local review round 4

The interrupted pair produced no saved result. The same revision was reviewed after confirming that both jobs had lost their owner. The expanded review fixture exposed traversal before path masking. The other new fixture checks instructions after a path, comparisons, globs and untrusted URLs. The scanner now runs before folding in review prose and preserves separate tracking links. All 32 disclosure tests and the three focused publication checks passed. The local protocol kept the interrupted attempts and the completed reviews.

The broader verification exposed two further problems before the next pair. An escaped control in the existing GitHub rewrite fixture was mistaken for a local path, and the scanner pushed the risk field formatter over its file budget. The dedicated public path module lets standalone control escapes reach the existing encoder. The rewrite test, 32 disclosure tests, canonical validation and a byte comparison with the staged module pass.

A second GitHub transport case also requires printable Unicode and hex escapes to survive. After extending the standalone escape rule, all 20 selected publication, transport and disclosure tests pass. A network share with an escape-like host and an actual separator remains private.
