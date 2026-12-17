# Branch Tracker - tb-293-review-cutoff

R1–R5 implemented and under review. Design passed independent review. Specification lint passed.

## Review log

The specification reviewer requested clearer criteria for the zero-blocker case, retry identity, fresh-run exclusion, stale decisions and repeatable progress. The revised specification passed. The baseline round suites passed 68 tests. Initial cutoff and delivery guidance fixtures passed 32 tests including an unavailable final peer. R1–R5 have local implementation and await candidate verification and independent review.

The first candidate passed all 226 tests in the 14-suite verification. Code health found six new complexity and file-length violations. Separated round status and admission from policy and factored out delivery handback before repeating verification.

The revised candidate passed 226 tests and code health. Both independent boundary reviewers requested changes in round 1. The fixes bind proposed revisions, reserve the last attempt, count interruptions and retained starts, preserve completed historical proof, require fresh evidence after closure, wait for every repository before closing a slice and align CLI and delivery guidance with exhausted recovery. The expanded verification includes installed instructions and desktop staging. Five targeted regression tests passed, including the fresh assessment after redesign. Desktop staging passed after refreshing the projection.

Round 2 resolved the first 13 findings. Anthropic passed. OpenAI identified additional replay, prompt, delivery and inventory issues. After refreshing from main at 3de05a9b, the previously missing plugin inventory entries passed the five portability checks. Eleven targeted tests passed for historical authorization, interrupted and repaired requests, admission races, prompt binding, unreadable evidence, progress and delivery. The verification now includes portability, autonomy, local-slice, metrics and dependency scan coverage.

Rounds 3–6 retained all prior evidence. Round 6 on bdec0dc7 had eight blocking findings after five in round 5. The goal parked. Trent chose “Redesign replay and prompt validation”. The redesign keeps R1–R5 and all six rounds. It changes historical request matching, amendment-period regression attribution, live prompt validation and recovery guidance. The Ubuntu planning fixtures now prove that stale decision entries invalidate approval and that neither a dial change nor a new decision entry replenishes attempts.

Focused tests cover the eight round 6 findings and the overlapping Claude F5. Candidate verification expands from 25 to 27 CLI suites with current-goal-decisions and current-delegation. Fresh paired review is still required. The installed workflow has no one-round grant and the redesign decision did not authorize a blanket continuation.

The one-pair safeguard is implemented for goal reviews held on a specific boundary revision. Local fixtures cover approval, two independent mock results, normal acceptance, interrupted publication, contention and older stores. The real run remains parked after six rounds. A new candidate, a compatible client and a separate human decision are required before round 7. No prior approval carries forward.

The offline assessment of 963beb61 reproduced acceptance on a restored revision while publication was interrupted. The repair uses the open scope to check outstanding pairs at admission, convergence and qualification. Tests cover the full acceptance path, decision and evidence changes, older approvals, supplemental work and verified abandonment. The live workflow remains parked. Offline checks do not count as independent boundary approval.

The independent offline recheck of 802f64cb confirmed all four original repairs, stale input handling and sibling progress. It also found that an unused version 1 answer could override a newer supervised answer. The lookup now retains an older pair only if the journal shows its reservation. The regression failed before this correction. Disposable cross-version tests with the original writer verified supervised handback and recovery of a spent pair through acceptance with no new reviewer calls.

Round seven on `22010ec0` completed after one explicitly authorized Codex recovery. The original Claude assessment and Codex outage remain recorded. The six open findings comprise one recovery gap and five issues with planning freshness, proof identity, older readers and delivery guidance. The previous round had eight blockers.

The local repairs cover all six cases. Focused checks include concurrent requests, a repeated outage, retained peer evidence, the final-round ceiling, stale planning answers and goal decisions, re-preparation, delivery guidance and reporting across a recovery. Independent verification of the repairs remains outstanding.

Round eight on `35cc17fb` closed the six round-seven findings and returned eight blockers. The design review reproduced the seven Codex cases and confirmed the four reporting suites were missing from the governed receipt. The existing supervised and goal budgets remain unchanged.

The repairs protect supervised stores from creation and require an explicit compatibility transition for legacy stores (F64). Replay now considers journal publication order and preserves completed individual reviews at the ceiling (F65–66). Regression tests cover a reserved final revision, flat positive counts, current mandate assessment and provider-specific recovery instructions (F67–70). The local verification plan includes all four reporting suites (Claude F6). The documentation distinguishes unused historical approval from invalidated current approval (advisory F7).

In disposable stores, rc.47 and the previous candidate refused to read, claim or append after the upgrade. A legacy writer that won a concurrent append invalidated the upgrade preflight. The new reader retained all twelve rounds. The existing live store and installed clients have no compatibility change. A fresh independent review still needs separate authorization.

Round nine on `48d73ced` closed all eight earlier blockers and accepted the six coverage replacements. Local corrections distinguish a pause from exhausted attempts (Claude F8, Codex F72), omit implicit CLI upgrade options (Claude F9, Codex F71), require the planning receipt for a PASS (Codex F73), and exercise both Desktop views on new stores (Codex F74–75). The focused regressions failed before correction and passed afterwards. Independent closure and hosted checks remain outstanding.

Round ten closed the seven previous findings. Repairs cover resumption after a convergence pause (Claude F10, Codex F2), stale planning evidence after both attempts (Codex F1), the CI repair stop after a clean tenth review (Codex F3) and held planning evidence after a renewed grant (Claude F11). Local tests exercise the transitions with disposable records. Independent closure is pending a separate decision.

Round eleven resolved the five prior findings. The new regression tests reproduced two blockers and passed after the repairs. A published retry of the same revision can precede a human repair decision (Codex F76). A changed candidate must have a matching proposal before GateReeve offers approval (Codex F77). The planning warning after implementation approval (Claude F12) is advisory and remains open. Independent confirmation requires a separate decision.
