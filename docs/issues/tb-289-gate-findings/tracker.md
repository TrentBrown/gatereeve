# Branch Tracker - tb-289-gate-findings

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Evidence | IN REVIEW | - | P1 |
| R2 | Fold | IN REVIEW | - | P2 |
| R3 | Risks and fixes | IN REVIEW | - | P2 |
| R4 | Exceptions | IN REVIEW | - | P1 |
| R5 | Integrity | IN REVIEW | - | P3 |
| R6 | Examples | IN REVIEW | - | P4 |

## Review Log

Independent design review passed. The adapter validated the specification.

Implementation authorized after independent specification review. The two new publication assertions failed against the original renderer. The focused replacement and waiver cases passed after integration. The GitHub control-escape test caught an overly broad path match. Narrowing it restored the original readback contract. Evidence fixtures cover attribution, absence, reuse, redaction and the #288 inventory. The adapter retains subsequent verification and paired assessments.

Round 1 on 95f4a8d0 requested changes. Corrected repository attribution, waiver presentation, shared reviewer risks, scan adapter comparison, credential filtering and Markdown fence handling. Added the independent audit fixture and exercised the real equivalent-content acceptance path. Reproduced the follow-up placeholder regression and confirmed its fix. Widened verification to include affected callers, packaging and Desktop parity.

On 56ae6a04 the unfiltered 18-file run, Desktop renderer build, staged parity, native build and plugin checks passed. Habit Hooks failed on the size of gate-findings.js. Moved the dependency projection and comparison helpers into dependency-evidence.js without changing the policy or verification scope.

Round 2 recorded Claude PASS and Codex FAIL. The equivalent-content integration case led to the approved in-mandate clarification. New failing fixtures exposed reviewer overflow, mixed ratings, credential assignments and reference definitions in generated Markdown. Corrected those cases and added explicit receipt overlap and raw target assertions. Verification now includes the native inventories and provenance, the live staged Desktop adapter tests and the paired review producer tests. Remaining P2–P4 status in the approved issue record is tracked here and in the run store.

Round 3 on 42d44393 found ambiguous repairs, reused scan wording, lost reviewer ratings on overlap, long path links, credential-shaped URLs and keys, and excessive filtering of ordinary prose. Four new red cases passed after correction. The default native smoke workspace contained scratch metadata, so the smoke uses an explicitly empty disposable workspace. Both native managers installed both plugins and reported ready. Broaden verification to all CLI and Desktop suites and retain the native smoke on the candidate.

Full-suite verification on 3df255a6 exposed a missing private scratch import in the new test and a host-specific failure in the unchanged release seal fixture. Node starts Bash with a socket on stdin, which loads the user startup file and prepends the real Node ahead of the stub. Both cases now pass with the import restored and an empty startup file mounted only inside a disposable test process. Neither the release test nor the user profile changed. Desktop reported 200 passes and one skip.

Round 4 on a8488360 recorded Claude PASS and Codex FAIL after the full isolated run (1,548 CLI passes, two skips, 200 Desktop passes, one skip, native profiles and health passing). Three red fixtures caught missing present dispositions, identical same-file repairs from different sensors, and the distinction between ordinary multiline prose and credential or tool payloads. The summary now consumes the pair's existing material findings and retains original IDs supplied by reviewer history. The 20 focused cases passed. Scope, blocking policy and admission remain unchanged.

Round 5 on 2866e5cb recorded Claude PASS and Codex FAIL with four blocking findings, down from five. The full CLI suite passed on retry after a Node helper stalled on shutdown in scratch-defaults.test.js, which also passed independently. Added failing checks in the actual lost-artifact recovery flow and for formatted secrets and diagnostic text. Retain findingProvenance in the evidence-unavailable context, with no new proof authority. Keep Markdown inspection and public rendering separate. Focused recovery, publication and gate tests pass.

Round 6 on 0e4a4907 produced four blocking observations across the pair. Both reviewers reproduced ordinary Basic prose being withheld. Codex also found local paths between punctuation and class statements exposed to GitHub rewrites. Two red cases now pass. Moved control handling to the shared public text path, changed the path boundary rule and checked the Basic credential encoding directly. All 22 gate findings fixtures and the focused GitHub rewrite checks pass. The next paired review remains subject to the goal continuation rule.
