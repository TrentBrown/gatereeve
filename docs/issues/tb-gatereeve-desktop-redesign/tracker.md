# Branch Tracker - tb-gatereeve-desktop-redesign

[Specification](spec.md) · [Plan](plan.md) · [Local work breakdown](issues.md)

**Created:** 2026-12-30

## Feature

Replace GateReeve Desktop with an independent, read-only web observer for projects. Keep the visual studies and use them to evaluate the new design.

Delivery branch `tb-gatereeve-desktop-redesign` targets `main`. Full rigor with goal autonomy for implementation.

- [x] [Interview](interview.md) completed by Trent.
- [x] [Design](design.md) approved by Trent on 2026-12-30.
- [x] [Specification](spec.md) drafted and validated on 2026-12-30.
- [x] Trent approved the validated specification on 2026-12-30. Core recorded the decision at event 6.
- [x] Plan and local work breakdown drafted for review.
- [x] Trent authorized P1–P11. Full rigor with goal autonomy recorded at events 8 and 9.

## Rubric Status

Each row lists its planned work. I-11 verifies the integrated feature against the first 22 rows. Deployment and retirement have separate decisions and evidence.

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|--------|-------|
| R1 | AC1 Private access | IN PROGRESS | - | P4 / I-4 |
| R2 | AC1 Passive operation | IN PROGRESS | - | P3 / I-3, P4 / I-4 |
| R3 | AC1 Content safety | IN PROGRESS | - | P4 / I-4, P10 / I-10 |
| R4 | AC2 Identity | IN PROGRESS | - | P5 / I-5 |
| R5 | AC2 Organization | IN PROGRESS | - | P7 / I-7 |
| R6 | AC2 Closure | IN PROGRESS | - | P5 / I-5, P7 / I-7 |
| R7 | AC3 Attention | IN PROGRESS | - | P1 / I-1, P3 / I-3, P6 / I-6 |
| R8 | AC3 Advice | IN PROGRESS | - | P1 / I-1, P6 / I-6 |
| R9 | AC3 Freshness | IN PROGRESS | - | P5 / I-5, P6 / I-6 |
| R10 | AC4 Chapters | IN PROGRESS | - | P1 / I-1, P3 / I-3, P6 / I-6, P8 / I-8 |
| R11 | AC4 State machine | IN PROGRESS | - | P3 / I-3, P8 / I-8 |
| R12 | AC5 Explain R5 | IN PROGRESS | - | P1 / I-1, P2 / I-2, P3 / I-3, P6 / I-6 |
| R13 | AC5 Incomplete history | IN PROGRESS | - | P1 / I-1, P3 / I-3, P6 / I-6 |
| R14 | AC5 Then and now | IN PROGRESS | - | P2 / I-2, P6 / I-6, P7 / I-7 |
| R15 | AC6 Execution | IN PROGRESS | - | P1 / I-1, P3 / I-3, P9 / I-9 |
| R16 | AC6 Catalog | IN PROGRESS | - | P3 / I-3, P9 / I-9 |
| R17 | AC7 Reading | IN PROGRESS | - | P1 / I-1, P3 / I-3, P10 / I-10 |
| R18 | AC7 Activity | IN PROGRESS | - | P1 / I-1, P3 / I-3, P10 / I-10 |
| R19 | AC8 Continuity | IN PROGRESS | - | P7 / I-7, P10 / I-10 |
| R20 | AC8 Visual hierarchy | IN PROGRESS | - | P2 / I-2, P9 / I-9 |
| R21 | AC8 Responsive use | IN PROGRESS | - | P2 / I-2, P8 / I-8, P9 / I-9, P10 / I-10 |
| R22 | AC8 Accessible investigation | IN PROGRESS | - | P2 / I-2, P8 / I-8, P9 / I-9, P10 / I-10 |
| R23 | After merge: AC1 private deployment | NOT YET | - | P12 / I-12 |
| R24 | After merge: AC2 and AC8 desktop retirement | NOT YET | - | P13 / I-13 |

## Review Log

Local checks and [visual comparison](visuals/implementation/README.md) cover the implementation. Independent round 1 on a602d26 returned 37 blocking findings across the two reports. Repairs and evidence are under evaluation. R23 and R24 remain separate post-merge decisions.

## Spec Validation Report

**Spec file** · [spec.md](spec.md)
**Status** · PASS for specification validation. Product verification is tracked separately in the review log.

### Failure Model and Bounded Criteria

PASS · The draft covers the configured local sources, denied identity, unsafe evidence, stale and incomplete records, missing integrations and refusal outside scope.

### Acceptance Criteria

PASS · Eight criteria cover observer access, projects, attention, workflow, convergence, checks, reading and cross-device investigation. The seven-round example has changed-input cases.

### Rubric

PASS · Each of the 22 feature rows and two deployment or retirement rows names a pass condition, failure and evidence. Live proof is confined to the last two rows.

### Cross-Layer Consistency

PASS · The approved design and interview support the criteria. Each criterion has feature-level coverage. R20–R22 assess visual hierarchy, responsive use and accessible investigation. Proposed details are identified under Review choices.

### Verdict

READY FOR PLANNING. Trent subsequently approved the validated specification. Core recorded SPEC_VALIDATED at event 4 for SHA-256 `93403b91f1062ad01682381ddc7fb0b31ca556d6af34aebc9a7cff7fee29d100`.

## Implementation review log

R1–R22 remain in progress until the independent pair qualifies the same revision and hosted evidence is available. R23 and R24 remain separate operational steps.

- Round 1 found 37 blockers. Repairs covered private service access, worktree identity, document binding, missing evidence, CI scope, and visual contrast.
- Round 2 found 35 blockers including prior items still present. The next revision makes passive reads explicit, separates repository verdicts, traces attempts to their rounds and shares conditional transitions with the Core reducer. The 19 Web tests and five Core observer tests passed locally, including a changed run with a delayed response and seven rounds with separate health receipts. Independent reassessment is pending.
- Round 3 was interrupted before publication. Core checked both stopped job owners, retained the interruption and accepted the authorized fresh pair on the unchanged head. Both reviewers returned verdicts at event 87 with 35 blockers. The repairs preserve the original discovery context, distinguish project availability from PR qualification, and track supersession, attempts, waivers and trace gaps. Local tests include an observed Core ready PR, same-path checkout replacement, loss of the workflow database, an interrupted recovery, R5 repair receipts and reading position across R7. The next pair must reassess them.

- Round 4 returned Claude PASS and Codex FAIL with 15 blockers including carryovers. On c088bd3a the new continuity tests failed in all eight cases. Markdown emphasis left the credential visible, round six lacked a decision, R5 reported a reopening across a gap, the Python repeat count was zero, the changed brief stayed current, the solo trace was first6 instead of solo, missing Relay proof yielded PASS and the finish event had no round. The Core goal replay reached Ready PR without a matching direct edge. After repairs all eight regressions pass in the 31-test Web suite. The published PR 12 replay and five Core observer tests pass. The latter replay each displayed edge through the reducer and remove retained design bytes while the working document differs. The R5 fixture now interleaves both jobs and reconstructs separate activity streams. Definition and Handoff captures are in the visual review. Independent reassessment remains pending.
- Round 5 completed at event 123 with Claude PASS and 11 Codex blockers including carryovers. On 1f09938c the new tests reproduced disclosure of a prefixed credential, a false human request after resumption, stale reviewer clearance, missing solo history, loss of a failed retry, a carried receipt presented as fresh, and a missing trace link before publication. Comparing the diagram against a separate operation matrix also found missing direct local and hosted integration and acceptance requalification. After repair, 38 Web tests and five Core observer tests pass. Read-only replay of this project's five rounds found a health result for every round and no unlinked round-bound finish. Disputed dispositions keep distinct counts unknown in the observer. Core's own review budget counts remain authoritative for continuation.
- Round 6 at event 142 returned Claude PASS and eight Codex blockers. Tests on 5cc13cb6 reproduced leaked block values, missing external review requests, stale light-run clearance, supplemental failures blocking acceptance, missing Ready PR resume edges, an unevaluated direct merge, unplaced review evidence and outdated health selection. All now pass, including 45 Web tests, five Core observer tests and a direct publication with a blocked merge. Extra checks cover table columns, code fences, multiline values and preserving subsequent ordinary prose. The observer does not grant merge permission.
- Round 7 at event 161 confirmed all eight prior repairs. Codex reported six new blockers and Claude passed with two advisory findings. New tests failed on 67db05d5 for credential tables and markup, closed PR requests, withdrawal edges, assessment currency after an agent decision, partial reviewer counts, running verification and opted-out health. The repairs separate optional health evidence from a required verification failure. All 51 Web tests, five Core observer tests and the published-PR replay with changed decisions pass locally.
- Round 8 recorded both verdicts at event 180. Both confirmed the previous six repairs. GateReeve counted nine blockers including overlapping document findings, up from six, and paused. Trent resumed for repairs and local verification only at event 182. Tests on 423900ce reproduced session disclosure, lost rubric rows and ordinary prose, missing human follow-up visibility, the missing exit after reconciliation of a ready PR, incorrect repair guidance after a waiver, unknown reviewer counts shown as zero and rewritten historical obligations. The repairs pass 57 Web tests, five Core observer tests, the supervised follow-up replay and lint. Read-only replay of this project showed all 24 rubric rows in both retained and working specifications. Independent reassessment needs a separate decision.
- Round 9 at event 204 recorded fourteen blocking entries, including four carryovers. After human resumption at 206, the architectural repair moves attention, transition coverage, historical obligations, acceptance and convergence into Core read projections. The Web boundary classifies paired credential fields, tables and prose before rendering. R3 and R12 use a self-contained rubric excerpt because one reviewer lacked the planning document in its packet. A local project replay preserved all 24 rows in both the approved and working copies. Added the R10 amended view and tested focus reading during a live update. Local checks passed 65 Web tests, five Core observer tests, the follow-up regression and targeted lint. Separate review permission is still required.
- Round 10 at event 226 recorded 11 blocking entries. Trent resumed at 228 for a local repair pass only. Six of eight focused tests reproduced failures on f95d703b. The repair handles compound headers, multi-record manifests, password prose and policy headings, keeps unresolved completion requests visible, distinguishes adjudication from waiver, and separates each round’s policy from its later acceptance evidence. Ready PR tests replay the actual causes of readiness loss against Core. All 70 Web tests, five Core observer tests and the targeted completion test passed locally. All 24 specification rows remained readable. A new independent review requires separate approval.
- Round 11 recorded eight blockers at event 248. Trent authorized local repairs and verification only at 250. New failing tests on 1e944869 covered multiword credentials and lists, rubric prose, reused finding IDs, adjudicated dissent, historical obligations, partial delivery, leaving a parked run and returning to live from a focused file. The observer now preserves section context, binds history to retained evidence, shows the recorded exit cause and restores the latest investigation. All 75 Web tests, five Core observer tests, the autonomous publication replay and targeted lint passed locally. All 24 specification rows remained readable. Stop before round 12 pending separate approval.
- The first full local verification of the round 11 repairs detected an ordering regression in the ready PR fixture. The ordinary merge route again appears first, and a failed merge check blocks both routes. A successful check cannot independently prove outside delivery. The previously failing goal replay, the five observer tests including both permission outcomes, and targeted lint passed before repeating verification.
