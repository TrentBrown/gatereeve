# Branch Tracker - tb-pr-risk-assessment

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-18

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | AC1 independent inputs | IN REVIEW | Pending | Hosted and local fixtures, malformed optional payload |
| R2 | AC2 calculation | IN REVIEW | Pending | Matrix, grouping, conservative mitigation and activation |
| R3 | AC3 decision | IN REVIEW | Pending | Pinned policy, recommendations and independent repositories |
| R4 | AC4 findings | IN REVIEW | Pending | Scoped gate findings, reuse, fixes and exceptions |
| R5 | AC5 visuals | IN REVIEW | Pending | Inspected synthetic media and simulated GitHub rewrite |
| R6 | AC6 self-contained handoff | IN REVIEW | Pending | Hosted review and structured handoff regression suites |
| R7 | AC7 delivery integrity | IN REVIEW | Pending | Label recovery, head drift, overflow and content verification |
| R8 | AC8 calibration | IN REVIEW | Pending | First publication timing and immutable corrections |

## Review Log

The first independent design review passed. Specification review identified four missing test outcomes, then the start of decision latency on republication. The revised plan and rubric cover those cases. D45 records the timing rule.

The renewed design check identified the two D31 and D34 omissions. The corrected design with the D45 interview record passed independent evaluation and the current specification passed structural validation.

The implementation includes all eight rows. Local risk and publication tests, the existing delivery and waiver fixtures, both plugin builds and the Desktop contract suite passed before candidate preparation. The delivery suite uses temporary repositories with an isolated Git configuration. Desktop tests require Electron in application mode.

### Manual interoperability check pending

This Mac's GitHub CLI does not offer native attachments. The rewrite and interrupted response tests used a simulated transport. On a test repository with a capable CLI, inspect a synthetic PNG, record its digest, scenario, caption, revision and viewport on a local check and publish to a disposable PR. Open the PR in a second session, verify inline playback or rendering, then republish and compare the returned attachment URL. Remove upload permission and verify a new image produces a visible gap without external storage.

The first implementation pair requested changes. The revision addresses evidence isolation, visual freshness and access, conservative scoring, scope of reruns, proper redaction, live head and label checks, sibling receipt verification, CLI coverage and timing fixtures. The next round must independently confirm the corrections. Live native media verification remains pending as described above.

The second pair requested changes on prevention of false positives and omissions, per-PR exceptions, redaction, evidence recovery and proof of publication. The revision adds explicit tests for both optional assessment gaps, the governed health configuration, stale summaries after waiting for checks, the first usable publication clock and a Warren host retry from the frozen local handoff. The host test uses simulated GitHub responses and a synthetic pixel.

The third round prompted order-independent modifier selection, comparison of grouped judgments, stricter history validation and coverage of all required viewports. Additional fixtures exercise finding-specific waivers, historical material findings, scoped scan counts and scanner versions, escaped client names, stale readiness, and a Warren host that recovers from unavailable permissions. Risk labels remain advisory throughout.

In round four Claude passed and Codex requested further changes. The next revision ties the visible ratings to each reviewer and scenario, keeps calibration stable across reordered groups, restricts drift cleanup to known publications, distinguishes hosted failures from local postflight failures and preserves evidence of fixes through repeated health checks.

Round five confirmed the previous fixes and identified 14 further concerns. The human authorized repairs and verification only. The revision withdraws credit after unsuccessful local verification, requires complete coverage before isolating sibling findings, checks visual pairs in both directions and distinguishes unrelated scenarios. It preserves original modifier reasons, explicit adjudication, safe issue and question links, and confirmed repairs across matching reruns. Regression cases cover partial scans, baseline health counts, legacy publications, initial publication races, merge preparation and active Warren coordination. Another paired review requires a separate decision.

Round six reduced the blocking entries from 42 to 16. Both reviewers confirmed 32 of 35 claims. The three remaining claims described one broken sibling issue link. The human authorized repairs and round seven. The revision addresses nine distinct issues. Regression tests exercise worsening exposure, different causes of the same harm, lost payment expertise after a failed check, multiple gate repairs, sibling links, unsupported objections and stale labels or readiness during publication, parking and merge preparation. The round-seven verification plan covers historical check variants with explicit replacement evidence.

Round seven reduced blocking entries from 16 to nine across six issues. The human authorized repairs and round eight. The revision prevents expedited review when replacement coverage is rejected or incomplete, reports confirmed fixes from partial scans, distinguishes rebuttals from accepted risk throughout the PR, and preserves filed issue links and question IDs. Same-head publication failures withdraw readiness. An active Warren finalizer can clean up after a push between first publication and checkpoint persistence when the live marker matches the delivered candidate. The moderate label regression now asserts the actual label request.

Round eight reduced the blocking entries from nine to seven across four issues. The human authorized repairs and round nine. Local coverage gaps now stay visible by repository even after hosted delivery qualifies. The revised tests cover both sides of a replacement, unknown scope, mixed npm and Python scanner availability, filed links with path-like names and retries after a temporary GitHub read failure. The latter addresses Claude Code’s advisory finding.

Round nine reduced blocking entries from seven to five. The human authorized repairs and round ten. Tests now follow the same guard through failure, hosted and unrelated passes, and a successful local rerun. Additional cases cover focused sibling verification, citations to deleted source, follow-up identity, a closed PR and a failed read before republishing. The verification plan includes the delivery and robustness suites Claude Code identified.

Round ten closed all seven prior claims and found five new blockers. The human resumed for repairs and verification. Regression tests cover symlink additions and removals, explicit empty judgments, missing reviewer inputs in both orders, capture ordering, redaction of numeric run names, and a push during an initial upload. A combined handoff fixture checks the correct base and head links with one provider unavailable. The risk suites passed 45 tests. The overlapping publication, follow-up and Warren run also passed 45 tests. The next paired review requires its own decision.

Round eleven confirmed all five prior fixes. Eight blocking entries covered six behaviors and one verification gap. The human resumed for repairs and verification only. All six new regression tests failed on the reviewed revision and passed after repair. They cover equivalent modifier explanations, distinct health rules on reruns, repeated frame positions, cached assets when uploads are unavailable, source links for parameterized routes and public identifiers that contain a private run name. The verification plan adds verdict self-validation and follow-up tests alongside the new regressions. The final paired review requires a separate decision.
