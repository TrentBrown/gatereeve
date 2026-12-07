# Branch Tracker - tb-park-rate-reducers

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-06

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Continuation rule | IMPLEMENTED | pending | `continuationOutcome`, `openBlocking`, `roundEvidence` in round-policy.js; unit tests in goal-round-continuation.test.js |
| R2 | Recording and enforcement | IMPLEMENTED | pending | `ROUND_CONTINUATION` from round-continuation.js at review.execute, gate.execute and planning.review; integration tests |
| R3 | Unchanged elsewhere | IMPLEMENTED | pending | Supervised and mandated keep the hand-back; adjudication stays refused; existing round-policy tests unchanged |
| R4 | Clearing a park | IMPLEMENTED | pending | `gatereeve run continue` / `run pause`; CLI test; goal skill guidance |
| R5 | Post-acceptance rubric rows | IMPLEMENTED | pending | planning-facts/3 rule in planning.js; tests in current-planning.test.js; four guidance surfaces |
| R6 | Feature-folder deliverables | IMPLEMENTED | pending | `excluded()` in evidence.js; dirty-source remedy; feature-folder-source.test.js |
| R7 | Documentation | IMPLEMENTED | pending | PROTOCOL, goal skill, spec-draft, spec-validate, pr-boundary, WORKFLOW, USER-GUIDE; `checks/docs-scope-check.mjs` |
| R8 | Delivered endpoint (boundary part) | NOT YET | - | `checks/pr-receipt.mjs` after the PR opens; feature-final review only |

## Review Log

- 2026-12-06: Design planning review round 1 (Codex gpt-6.2-sol) FAIL:
  F1 (a recoverable incomplete-round hand-back could not be reassessed), F2
  (a recorded continue outlived the goal grant), F3 (a tests exemption let a
  real readback through). All three were fixed in the design and interview
  Q5, Q6 and Q9.
- 2026-12-06: Design review round 2 FAIL: F1 (completeness and count from
  different reports), F2 (recoverable incomplete round told to park), F3
  (readback split across Pass and Evidence). All three fixed.
- 2026-12-06: Design review round 3 PASS (mandate PASS). interview.md had
  missed the round-2 updates (Q4, Q5, Q9), so they were applied and the
  same design revision was reviewed again before approval.
- 2026-12-06: Design review round 3 re-review (same design revision) FAIL:
  F1 high ("This run reaches ready-pr" was not flagged). Fixed: `ready-pr`
  with a self-reference to this run's status is flagged.
- 2026-12-06: Design review round 4 PASS (mandate PASS); `approve-design`
  recorded under autonomous-evaluator authority. Spec validated.
- 2026-12-06: Spec review round 1 FAIL (mandate PASS): F1 planning-round
  completeness, F2 latest-report wording in P1, F3 continuation audit fields,
  F4 retained-candidate migration test, F5 boundary evidence ordering in P7.
  All fixed in spec.md and plan.md.
- 2026-12-06: Design review round 4 PASS (mandate PASS); `approve-design`
  recorded under autonomous-evaluator authority. Spec validated.
- 2026-12-06: Spec review round 1 FAIL (mandate PASS): F1 planning-round
  completeness, F2 latest-report wording in P1, F3 continuation audit fields,
  F4 retained-candidate migration test, F5 boundary evidence ordering in P7.
  All fixed in spec.md and plan.md.
- 2026-12-06: Spec review round 2 FAIL (mandate PASS): F1 R8 evidence
  unavailable in local rounds (local rounds are now SLICE candidates without
  R8; R8 is assessed only by the feature-final review after the PR exists),
  F2 `kind` values undefined (defined in AC2), F3 and F4 R5/R6 now check the
  remedy text and the amendment guidance.
- 2026-12-06: Spec review round 3 PASS (mandate PASS);
  `authorize-implementation` recorded under autonomous-evaluator authority.
- 2026-12-06: Slice review round 1 (R1-R7). Claude Opus 5.5 PASS with lows
  L1-L4. Codex gpt-6.2-sol FAIL, F1-F19: failed planning retries and
  unreadable individual results now count as incomplete (F1, F2); a
  continuation binds the exact revision (F3); delegated entry-point,
  planning-judgment, CLI goal-park and self-reference tests added (F4-F6,
  L1, L2); an all-feature record-lint compatibility check (F7); the rename
  diagnostic names the deliverable (F8); the last stale protocol sentence
  (F9); plugin build and nine more affected suites in Verification (F10-F19,
  L3); raw finding IDs resolve latest-wins as review history does (L4).
- 2026-12-06: Slice review round 2. Claude PASS (L5 low). Codex FAIL
  F20-F23: counts fixed at report time (F20); qualification binds the
  continued revision (F21); spec Amendment 1 rewords R5's record check
  (F22, scratchpad S2); the "status shows" self-reference test (F23).
- 2026-12-06: Spec review rounds 4-5 of Amendment 1. Round 5 FAIL on three
  mediums; settled by autonomous judgment with `amend` +
  `authorize-implementation` (scratchpad S3); the cap entry-point and
  human amend/waive tests were added.
- 2026-12-06: Slice review round 3. Claude PASS (low L-epoch). Codex FAIL
  F24 (earlier-epoch findings did not count through present dispositions;
  now every review of the run is learned, current-epoch reports counted)
  and F25 (the reported pair decision is now bound to the reviewed revision).
- 2026-12-06: Slice review round 4. Claude PASS. Codex FAIL F26 (a same-round
  peer changed how a present disposition counted; counts now use only reviews
  finished before the report started) and F27 (a present disposition of an
  unknown finding now makes the count unknown and the round incomplete).
- 2026-12-06: Slice review round 5. Claude PASS (low L6). Codex FAIL with
  mandate FAIL: F26 still present for retries and repair turns sharing a
  round's baseline, and F28 (a lost later definition fell back to an older
  one). Fixed by counting each boundary report against the definitions in
  its own retained input history; an unreadable history entry makes a present
  disposition's count unknown (round incomplete). The next slice round is
  round 6, which the installed GateReeve hands back to the human.
- 2026-12-06: Slice review round 6. Claude PASS (mandate PASS; lows L5, L6
  present-low). Codex FAIL, one finding F29 (unvalidated definitions
  overrode validated ones; fixed: only validated findings define an ID).
  Open blocking findings per round: 19, 4, 2, 2, 2, 1. The installed
  GateReeve hands the slice scope back at round 6, so the run parks for the
  human's review-rounds decision before round 7.
- 2026-12-06: Park at slice round 6 (installed GateReeve hand-back); the
  answer "Continue (Recommended)" came through the harness question tool and
  was recorded as review-rounds continue, then run.continue. Slice round 7:
  Claude PASS; Codex F30 (an "After merge:" phrase in Pass/Evidence was
  exempt as if it were the Criterion marker; now only text that names the
  marker itself is exempt).
- 2026-12-06: Slice round 8. Claude PASS (L7 low). Codex F30 still present:
  a digit or punctuation after "After merge:" was exempt. Now only "the
  After merge: marker", closing punctuation directly after the colon, or the
  end of the text names the marker; any evidence after the colon is flagged.
- 2026-12-07: Slice round 9: both PASS with mandate PASS; slice checkpoint
  recorded. Merged main (#246, #251; review contract c3 kept); featureBaseSha
  is now 77cb420c. PR #252 ready. Feature-final round 1 (R1-R8, exact-head
  ci Verification of run 47714840406): Claude PASS; Codex FAIL F1 (prose
  "After merge: marker ..." was exempt; now only the code-span marker is) and
  F2 (field-list rows dropped wrapped lines; the parser now keeps them), F3
  low.
- 2026-12-07: Feature-final round 2 (ci Verification of run 47719580637
  attempt 2; the Desktop runtime smoke flake passed on re-run). Both FAIL on
  one gap: "after merge" wrapped across lines or split by emphasis was not
  read (codex F4, claude N1); the field text is now normalized. Numbered
  rubric lists end a field at the next row (claude N3). N2 low.
- 2026-12-07: Feature-final round 3 (ci Verification of run 47726249190).
  Codex FAIL F1/F2 and Claude FAIL N4: numbered and '*' field lists, double
  spaces, tabs and inline code split the #232 rule's second reader from the
  parser. Fixed at the source: planningFacts keeps each field's source text
  (non-enumerable), and every check runs on one normalized form. N5 (wrapped
  code-span marker) fixed with it.
- 2026-12-07: Merged main (#250); featureBaseSha 1335597b. The first ci
  Verification of run 47734085985 failed one local receipt: the current-cli
  "evaluate --force-rescan" test lost its fixture's git directory under
  load (git rev-parse --git-common-dir). It passed 3 of 3 in isolation and
  in hosted CI on the same head; the Verification was re-run unchanged.
- 2026-12-07: Feature review round 4. The first attempt failed at both
  providers while the host slept (Codex unsupported-model, Claude timeout);
  the Verification was re-run for the woken environment and the round
  retried. Claude Opus 5.5 PASS. Codex gpt-6.2-sol FAIL: F1 (high) prose
  between two separate code spans (`a` after merge: `b`) was removed as if
  it were the `After merge:` marker span. Fixed: code spans are now read as
  CommonMark reads them (a backtick run closes only at the next run of the
  same length), and only a span holding the marker is removed. F2 (low) an
  unreadable linked failed planning attempt is not counted; accepted as a
  follow-up.
