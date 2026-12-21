# Branch Tracker - tb-pr-risk-correctness

| # | Criterion | Status | Issue |
|---|-----------|--------|-------|
| R1 | Repository evidence | Focused tests pass | #308 |
| R2 | Clearance names | Focused tests pass | #309 |
| R3 | Pinned links | Focused tests pass | #310 |
| R4 | Evidence collisions | Focused tests pass | #311 |
| R5 | Privacy controls | Focused tests pass | #310, #311 |

## Review log

Design passed independent review. Specification validated on 2026-12-20.

The spec and implementation plan passed independent review. The four GitHub issues remain open for closure by one PR. Implementation is complete locally and the combined candidate awaits review.

### Before and after

Run the two test files with Node's test runner. For the before state use the new test files with the protocol at 348446f2.

- R1 and R2 in `cli/test/risk-evidence.test.js` had 3 failures out of 11 before the assessment fixes. A lost the guard receipt, went high and lost separate activation when B failed. Duplicate unrelated checks could mask a missing guard. The hash category gave unknown risk and standard review. All 11 passed after the fixes, including both orders, the bytes case and navigation control.
- R3 through R5 in `cli/test/risk-disclosure.test.js` had 3 failures out of 9 before the disclosure fixes. Home routes disappeared, the numeric run hid the icon and the issue reference was corrupted. All 9 passed after the fixes, including pinned link targets, fresh and reused times, auth, configured terms and lookalike prose.

The existing hosted Plugin CI matrix remains the backstop after the local pair. It includes automated package validation. No separate app build, release, deployment or change to merge policy is part of this feature.

### Local review round 1

Both reviewers requested preservation of pinned paths in additional displays. New regressions failed on 594ec111 for the health and finding displays and for missing guard history. The repair tracks the most recent local attempt separately from delivery coverage. It restricts issue link exemptions to the tracking field and redacts secret text before escaping it. Recheck the full publication and coverage suites, the tracked projection, plugin inventory and packaging. A disposable dependency fixture needs isolated Git configuration because it creates a local main branch. No hooks or repository configuration were changed.

### Local review round 2

Three new tests failed at 54eb0a08. The expanded evidence now checks scenario citations, mitigation and approval references and scan manifests against the pinned head and base, including unchanged files. A copied question URL stays filtered outside its human amendment. Parent paths in diagnostics are filtered before run masking. The 13 disclosure tests passed after repair. The disagreement on automatic package validation is addressed in the scratchpad.

### Local review round 3

Three further disclosure probes failed at 5c609cf2. Check parent segments on raw prose before encoding Markdown, and distinguish untrusted issue numbers from generated references even when they do not overlap the run. For an introduced dependency finding, use the pinned manifest to preserve the directory in both next steps and the path component in the waiver ID. No exception is granted. Include the Warren review and delivery target suites in the next verification.

### Local review round 4

The combined disclosure fixture reproduced an exclusion that spans a repository alias and the first path component. Apply configured exclusions to the complete field before rendering its components. Cover manifests, unsupported paths, derived directories, compound identifiers and qualified review paths. Also filter untrusted GH-number shorthand and entity-prefixed issue numbers. Check the two summary helper suites. Keep the direct Desktop projection comparison as an identical-tree rerun because the hosted Desktop contract regenerates staged resources before testing.

### Resumed after round 5

Trent authorized the two disclosure repairs and mandatory CI test packaging in D5. Five focused checks failed before the repair on 9f4eaac4. Only the fields that generate trusted revisions, receipts and follow-up identifiers now preserve them. A verbatim copy in a review, limitation or explanation undergoes the same run masking as any other text. Test the actual paired and single review renderers, scan and amendment fields, citations, mitigation and activation claims, and encoded issue mentions. Recheck review permission after verification.
