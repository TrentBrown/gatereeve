# Reading gate findings

A reviewer verdict describes the two independent reviews. A gate can still need attention when both reviewers pass. GateReeve refreshes its verdict, exceptions and expandable record together. Keep your own notes outside the managed markers.

## Before and after a routine check

On #288 the generated record occupied 24,291 characters before it was folded manually. Habit Hooks counted 62 pre-existing findings, 130 advisories and no new enforced regression. No dependency manifest changed.

After publication the reviewer sees the verdict, reviewer finding counts and changed files. There is no **Gate findings** list. Expand **Full review and gate evidence** to see the inventory by rule, source references, dependency disclosure, decisions and follow-ups. The retained receipt contains individual sensor observations.

## Before and after a dependency exception

Before the exception the independent reviews may pass while the required dependency check remains unavailable. For a synthetic project with a changed Python manifest, a human waiver on this candidate produces the following visible entry.

**Gate findings**
- **Dependency check waived.** Observed UNAVAILABLE for the gate. The npm scanner cannot assess Python. Check those dependencies separately.

The author can record a separate check outside the generated section. This [synthetic pip-audit fixture](../cli/test/fixtures/gate-findings-audit.json) records the example repository, exact head, two pinned versions and empty vulnerability lists. It illustrates a separate check without contacting a package service.

> A separate pip-audit check found no known vulnerabilities in the two pinned packages.

The publisher does not derive that statement from a waiver. On another head the earlier waiver no longer appears as a new decision. If acceptance applies that decision to equivalent content, the summary identifies its earlier subject. Missing proof stays visible until current evidence is available.

## Before and after a rerun

Before a repair the reviewer might see the following entry.

- **Habit Hooks failed.** Enforced high-complexity regression in a changed file. Correct the regression and rerun Habit Hooks.

A comparable passing rerun that covered the same file and source rule can then show a confirmed fix. A check that skipped the file cannot. For dependencies a reused scan identifies its original result and adds no fresh confirmation. The [offline fixtures](../cli/test/current-gate-findings.test.js) exercise both cases and check the visible length independently of the stored review size.
