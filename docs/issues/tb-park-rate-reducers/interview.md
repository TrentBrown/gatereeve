# Interview - tb-park-rate-reducers

**Feature start:** 2026-12-06
**Status:** concluded 2026-12-06

Working design notes from the Grill Me interview. This is the "park-rate
reducers" wave of the Warren autonomy program,
[#219](https://github.com/TrentBrown/gatereeve/issues/219). It fixes the top
causes that [#229](https://github.com/TrentBrown/gatereeve/issues/229) found
(report merged in #235, `docs/issues/tb-park-reason-analysis/report.md`):
[#230](https://github.com/TrentBrown/gatereeve/issues/230),
[#232](https://github.com/TrentBrown/gatereeve/issues/232) and
[#236](https://github.com/TrentBrown/gatereeve/issues/236). The baseline park
rate is 50% (9 of 18 goal runs); Trent's target is 10% or less.

Trent granted a full-rigor goal run on 2026-12-05 ("let's begin with goal
autonomy with those so that the interview phase and the creation of design plan
and other documents can be done autonomously as well") and decided #230 on
2026-12-06 ("Auto-continue to a cap"). Q1 and Q2 restate the grant and that
decision, so they are human answers. Every later question was answered by the
agent from the issues, the #235 report, the code and the local run stores.
Those entries carry **Options:** and **Reversibility:**.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**.

## Q1 — What is in scope?

- **Question:** Which issues does this run fix, and where does it end?
- **Answer:** "Cut the goal-run park rate by fixing the top causes that #229
  found … #230, #232 and #236." "The endpoint is a ready PR. Don't merge
  it." "Don't touch release files" (a release thread is cutting rc.40 from
  `main` at the same time). "When done: comment on each issue with the PR
  link, and post a short status comment on #219."
- **Answered by:** human (goal grant, 2026-12-05; relayed 2026-12-06)
- **Decision:** One feature and one PR into `main` covering #230, #232 and
  #236. Release files (`RELEASING.md`, `workflow-site/releases/`, version
  fields, release workflows) are not edited. After the endpoint, comment the
  PR link on each issue and a status comment on #219.

## Q2 — #230: what replaces the round-6 hand-back in goal runs?

- **Question:** How should a goal run handle a review scope that reaches
  round 6?
- **Answer:** "Auto-continue to a cap." Under goal autonomy a scope that
  reaches round 6 continues automatically while the review is still
  converging. It parks at a hard cap (round 10 unless the design finds a
  better-grounded number) or when findings stop going down. "Converging" must
  be defined concretely, for example fewer open blocking findings than the
  previous round. Supervised runs keep the current hand-back. The policy is
  recorded in the run so the auto-continue is auditable.
- **Answered by:** human (Trent, 2026-12-06)
- **Decision:** Adopted as stated. Q3–Q8 settle the details.

## Q3 — #230: what is the cap?

- **Question:** Is round 10 the right cap, or is there a better-grounded
  number?
- **Answer:** Round 10. In the 48 local run stores, 13 review scopes went
  past round 6 after a human "continue". Their final rounds were 6, 7, 7, 7,
  7, 8, 8, 8, 8, 9, 10, 12 and 13. A cap of 10 would have let 11 of the 13
  finish without the human (85%). The two that went further (a
  `feature-final` at 12 and the #224 spec at 13) are the runs where a human
  look is most likely to help. A cap of 8 would cover only 9 of 13; a cap of
  12 adds one more scope for two extra unattended rounds of cost each time.
- **Options:** 8 (69% covered, cheaper); 10 (85%); 12 (92%, more unattended
  review cost per stuck scope).
- **Answered by:** agent
- **Reversibility:** high. The cap is one named constant
  (`GOAL_ROUND_CAP`), recorded in every continuation record, so a later
  change is visible in the run history.
- **Decision:** Rounds 6 to 10 may continue automatically. Round 11 and later
  need the human, exactly as round 6 does today.

## Q4 — #230: what does "converging" mean?

- **Question:** How is "still converging" measured, concretely?
- **Answer:** By the number of open blocking findings in a round. For one
  review report, that is the findings it flags `blocking` whose severity is
  not `low`, plus its `present` dispositions of earlier findings that were
  flagged blocking with a severity other than `low`. Reviewers already apply
  the round band themselves (PROTOCOL.md, Round policy), so this is the count
  as the reviewers reported it. Each provider's latest report in a round is
  its perspective, whatever its outcome. A boundary round is complete when at
  least two providers report and every provider's latest report is PASS or
  FAIL, and its count is the sum over those latest reports (one report for a
  planning round). A later UNAVAILABLE re-review of the same revision makes
  the round incomplete rather than lowering its count (design review round 2,
  F1).
  Before round *r* (6 ≤ *r* ≤ 10) starts, the policy compares round *r*−1
  with the latest complete round before it. The scope is converging when
  round *r*−1's count is 0, or lower than that earlier round's count.
- **Options:** (a) open blocking count goes down (Trent's example); (b) no new
  high finding; (c) the mechanical `materialFindings` of the pair evaluation.
  (c) needs the whole pair evaluation per historical round and changes when
  history is re-read; (b) does not capture "findings stop going down".
- **Answered by:** agent
- **Reversibility:** high. The rule is one pure function with its own policy
  identifier (`goal-round-continuation/1`); each record carries the counts it
  used.
- **Decision:** (a), as defined above. A count of 0 counts as converging, so
  a clean round that still needs another round (for example after a CI fix
  or a target re-pin) continues.

## Q5 — #230: what if the previous round is incomplete?

- **Question:** What if round *r*−1 has no complete review (a reviewer was
  UNAVAILABLE, failed or was refused)?
- **Answer:** There is no evidence that findings are going down, so the
  evaluation is `hand-back`. Transient provider failures are already retried
  once inside the round, so an UNAVAILABLE that survives is more likely
  structural, which is the #232 pattern; continuing to the cap on incomplete
  rounds would spend up to five more rounds and still park. But the
  deficiency is recoverable: a same-revision re-review completes round *r*−1
  without using a new round. So in a goal run a `hand-back` refuses to *start*
  round *r* (nothing is counted), and the next attempt evaluates again. Once
  round *r*−1 is complete, the new evaluation can record `continue`. The
  refusal message names this recovery, not a park: re-review the round *r*−1
  revision (prepare the same candidate content again if the source moved)
  and retry; park only if its reviews stay incomplete (design review round
  2, F2). The earlier
  comparison round may be any complete round of the scope.
- **Options:** (a) hand back, re-evaluated at each attempt, without using
  round *r*; (b) skip the incomplete round and compare the last two complete
  ones; (c) count the available reviewer only.
- **Answered by:** agent
- **Reversibility:** high (one branch of the same pure function).
- **Decision:** (a). The goal skill says to complete an incomplete round on
  the same revision before fixing, from round 5 on. This also applies to the
  other hand-back reasons: a goal run that must park does not first spend a
  round-6 review that cannot qualify, and the human's `review-rounds` answer
  is accepted for the round the evaluation refused (today it is refused until
  round 6 has started, a known trap).

## Q6 — #230: how is the auto-continue recorded, and when is it valid?

- **Question:** Where does the run record the policy and each continuation,
  and what keeps it from outliving the goal grant?
- **Answer:** A new event, `ROUND_CONTINUATION`, recorded whenever a review
  would start round 6 or later of a scope in a goal run without a human
  `review-rounds` decision, and the evaluation differs from the latest one
  recorded for that scope, epoch and round. It records the scope, epoch,
  round, revision, the policy (`goal-round-continuation/1`, cap 10, rule
  text), the outcome (`continue` or `hand-back`), the reason, the per-round
  counts it compared, and the goal grant's dial event. The latest evaluation
  of a round governs it. A `continue` is valid only while the run is still at
  goal under that same dial event; after any autonomy change it no longer
  covers anything, so a run that leaves goal gets the ordinary hand-back.
  `status.rounds` shows the latest evaluation per scope. Reusing `DECIDED`
  with a new authority kind would make older readers treat it as a
  persistent human continue, which is wrong.
- **Options:** new event; `DECIDED` `review-rounds` with policy authority;
  status-only computation with no record.
- **Answered by:** agent
- **Reversibility:** medium. A new event type is part of the current/8 event
  log; an older GateReeve reading such a run refuses the unknown event
  (fails closed). Every earlier event addition had the same property.
- **Decision:** New `ROUND_CONTINUATION` event, re-recorded only when the
  evidence changes. A `continue` covers only its own round and only under the
  goal grant that recorded it; each later round is evaluated again, unlike a
  human continue, which covers every later round of the scope.

## Q7 — #230: which runs and scopes does it apply to?

- **Question:** Does it apply to mandated runs, planning scopes and slices?
  Does adjudication past round 5 become possible?
- **Answer:** Goal autonomy only: Trent's decision names goal, and supervised
  runs keep the hand-back. `mandated`, `delegated` and `supervised` are
  unchanged. It applies to every scope kind (`slice`, `feature-final`,
  `planning:<artifact>`); the run stores show planning spec scopes reaching
  round 6 as often as feature-final ones. Adjudication and autonomous
  planning judgment stay refused from round 6: the decision is about
  continuing while reviewers converge, not about settling disagreements
  later.
- **Options:** goal only, or goal and mandated; all scopes, or boundary only;
  allow late adjudication, or keep it refused.
- **Answered by:** agent
- **Reversibility:** high.
- **Decision:** Goal only; every scope kind; late adjudication stays refused.
  A human `review-rounds` decision keeps its current meaning in every
  autonomy and takes precedence over the policy.

## Q8 — #230: how does a human clear a goal park without losing authority?

- **Question:** The report's C11 cause: clearing a park by setting autonomy
  back to supervised drops the implementation authorization. What is the
  documented way?
- **Answer:** A human `run.continue` clears the park and keeps the run at
  goal (PROTOCOL.md, Goal autonomy), but the CLI has no command for it, so
  agents reached for `run.set-dial`. Add `gatereeve run continue <file>` and
  `gatereeve run pause <file>` subcommands over the existing operations, and
  say in the goal skill: clear a park with a human `run continue`, never by
  changing autonomy.
- **Options:** CLI subcommand plus guidance; guidance only (adapter call).
- **Answered by:** agent
- **Reversibility:** high (additive CLI commands).
- **Decision:** Both.

## Q9 — #232: how is a post-acceptance rubric row caught?

- **Question:** Should `spec.validate` reject such rows, or reclassify them?
  Which words identify them?
- **Answer:** Reject, as a specification rule, with a message that says how
  to fix the row. Silent reclassification would move a row out of review
  without the author knowing. The rule lives with the existing
  specification rules (`specificationRules` in `planning.js`), so it runs in
  `spec.validate`, the planning lint and CI's record check, and a spec
  validated under an earlier policy reports it as a warning (grandfathering,
  existing behaviour). The planning policy becomes `planning-facts/3`.
  The words must name *this run's* post-acceptance state or a lifecycle
  phase, not an operation a feature may test: GateReeve's own specs test
  `review.publish`, `ready-pr` and `merge.execute` as behaviour (five
  existing rows), and an exemption for fields that name tests would let a
  real readback requirement through (design review round 1, F3). So a row
  not marked `After merge:` is flagged when its Pass or Evidence field names
  `goal.terminal`, `GOAL_READY` or `REVIEW_PUBLISHED`, a readback of the
  review publication (`review.publish`, `publish-review` or "publication"
  together with "readback"/"read back", anywhere across the row's Pass and
  Evidence fields, since a row may state the readback in one and the
  operation in the other: design review round 2, F3), `ready-pr` together
  with a reference to this run's own status ("this run", "the run
  reaches/reports/ends/shows", "the run's status", "run status", "status
  reports/shows", "this PR") anywhere across those fields (design review
  round 3, F1: "This run reaches ready-pr"), or the phrases "after
  acceptance", "post-acceptance", "once acceptance", "after merge" (other
  than the `After merge:` marker itself), "post-merge" or "after the PR
  merges". No exemption applies. Measured on the 47 existing specs: the rule
  flags 3 rows. Two are genuinely post-merge evidence in a boundary row; one
  is a behaviour-test row that names the `REVIEW_PUBLISHED` event (all three
  grandfathered, so warnings). The behaviour-test rows naming the operations
  are not flagged, and none of the 10 rows naming `ready-pr` or `parked`
  carries a self-reference. The event and state names stay flagged on their
  own: a false positive costs the author a rewording at `spec.validate`,
  while a miss costs a park.
  The fix the message names: keep only pre-acceptance evidence in the row (PR
  open, ready, unmerged, on the head, closes the issue) and leave publication
  and the goal endpoint outside the rubric, or mark the row `After merge:`.
- **Options:** reject; reclassify as `After merge:`; warn only. Token sets:
  operation names with a tests exemption (rejected, F3); operation names with
  no exemption (5 false positives in existing specs); states and phrases
  (chosen).
- **Answered by:** agent
- **Reversibility:** high (one rule function; the policy version bump
  grandfathers specs validated before it).
- **Decision:** Reject, applied to every run's spec (the UNAVAILABLE trap is
  the same in supervised runs), with the state-and-phrase token set. The
  independent planning review still assesses whether each row's evidence can
  exist at its boundary. Spec-drafting and spec-validation guidance and the
  goal skill state the rule, and state that an in-mandate amendment fixing
  such a row is recorded under autonomous-evaluator authority without
  parking.

## Q10 — #236: how do feature-folder deliverables become visible?

- **Question:** Expose deliverables through receipts, include the feature
  folder in the candidate revision, or refuse such candidates?
- **Answer:** Include them in the candidate. Today `excluded()` in
  `evidence.js` treats *every* Markdown file under `docs/issues/<any>/` as
  reserved workflow history. For the current feature's own folder, only the
  workflow's own records stay reserved: the lifecycle documents
  (`interview.md`, `design.md`, `spec.md`, `plan.md`, `issues.md`,
  `tracker.md`, `scratchpad.md`, `decisions.md`, `completion-report.md`,
  `brief.md`), the generated `follow-ups.md`, the recognized reports
  (`code-review.md`, `judge.md`, `verification.md` and the rest of the
  existing list, plus `pattern-status.md` and `learning-recommendations.md`
  that pattern skills write there), `.gatereeve-current/` and the
  review/advisory/verification/evidence areas. Any other Markdown file in the
  current feature folder (a report, an evidence note such as
  `verification-load.md`) becomes application source. It then enters the
  candidate's content identity, so Verification is not reused across heads
  that change it, the round counter advances, and reviewers see it in the
  diff. Other features' folders stay reserved as history. Receipts are
  today's workaround and stay possible; refusing such candidates would block
  the #229 kind of work outright.
- **Options:** (a) deliverables become source; (b) deliverables through
  receipts only (documented workaround); (c) refuse candidates that change
  nothing outside the feature folder; (d) a declared deliverables list in the
  spec or configuration.
- **Answered by:** agent
- **Reversibility:** medium. The classification is part of the source
  contract: a candidate prepared before the change whose feature folder holds
  such a file fails its pinned-manifest check and is prepared again (fails
  closed, then self-heals with a fresh candidate).
- **Decision:** (a). An uncommitted file of that kind now makes the
  application source dirty, so the dirty-source refusal names the path and
  says to commit it as a deliverable or move it out of the feature folder.
  (d) adds ceremony and a second list to keep in sync.

## Q11 — What else changes for operators?

- **Question:** Which surfaces must change with the behaviour?
- **Answer:** PROTOCOL.md (Round policy, Goal autonomy, Source and
  retained-record classification), the goal skill, the spec-draft and
  spec-validate commands, the PR-boundary requirements where they describe
  round 6, USER-GUIDE.md where it describes round 6 and parks, and the desktop
  app's staged protocol copy (`apps/desktop/resources`, regenerated by its
  stage script). Release files are not touched.
- **Answered by:** agent
- **Options:** update every surface that states the old rule; or protocol only.
- **Reversibility:** high.
- **Decision:** Update every surface that states the changed rules.
