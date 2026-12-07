# Decision Scratchpad - tb-finalize-resumed-retry

**Feature start:** 2026-12-07

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-7 (`interview.md`).

## 2026-12-07 — Two exported finalization steps

- **Question:** Design item 2 says the park-answer steps move into "one
  exported function", but it also places them at two points of
  finalization (Retry continuations before verification, the follow-up
  answer after acceptance). How is that shaped in code?
- **Answer:** As two exported functions, one per point:
  `recordHostRetryContinuations(core, lifecycle)` and
  `applyHostFollowUpAnswer(core, lifecycle, {operation, followUps, pr,
  repository})`. `finalizeWarrenHost` calls each where the inline code ran
  before, with the same flushes. Behaviour, ordering and operation IDs are
  as the design states.
- **Answered by:** agent
- **Options:** (a) two functions, one per point; (b) one function with a
  phase argument; (c) keep the steps inline and test only the validator.
- **Reversibility:** reversible; internal structure only.
- **Decision:** (a). (b) hides two unrelated steps behind a flag; (c) would
  not test the events finalization writes.

## 2026-12-07 — Spec review 1 findings

- **Question:** Spec review 1 (Codex) found that AC3/AC4 missed conditions
  the design requires (F1 exact payload, F2 listed follow-ups and PR
  number, F3 latest of several follow-up parks), that the failure model
  could be read as changing the policy-default rule (F4), and that R3/R4
  Fail columns were not exhaustive (F5). How are they answered?
- **Answer:** All five are accepted as stated. AC2-AC4 and R2-R4 gain the
  missing cases (extra `RESUMED` payload field; follow-up not listed; no PR
  number; earlier answer superseded; latest of two answered parks applied),
  the failure model limits the answer conditions to human-authority
  decisions, and the Fail columns cover every non-pass outcome. The tests
  for each new case are written and pass; the implementation already met
  them.
- **Answered by:** agent
- **Options:** (a) accept and extend the spec and tests; (b) dispute F3 as
  covered by `parkFollowUpAnswer`'s unit test.
- **Reversibility:** reversible; additions only.
- **Decision:** (a).

## 2026-12-07 — Spec review 2 findings

- **Question:** Spec review 2 (Codex) found R4's checkpoint condition
  limited to five of six cases (F1), Fail columns that did not cover
  missing or wrong evidence (F2), and no refusal case for the follow-up
  continuation of a superseded answer (F3). How are they answered?
- **Answer:** All three accepted. R4 requires the unchanged checkpoint for
  all six cases (the no-park test now asserts it); R1-R4 Fail columns cover
  untested cases and wrong values; AC3/R3 gain the superseded follow-up
  continuation case, which is tested and refused.
- **Answered by:** agent
- **Options:** (a) accept and extend; (b) dispute F2 as editorial.
- **Reversibility:** reversible; additions only.
- **Decision:** (a).

## 2026-12-07 — Spec review 3 findings

- **Question:** Spec review 3 (Codex) asked for coverage of several answered
  Retry parks (F1), positive coverage of both follow-up answer kinds (F2),
  and Fail columns covering missing receipts in R4-R6 (F3). How are they
  answered?
- **Answer:** All three accepted. AC1/R1 add two answered Retry parks, both
  recorded and published; AC2/R2 run the follow-up path for Accept risk and
  New work, asserting the decision kind and the filed issue (New work uses an
  in-memory GitHub issues double); R4-R6 Fail columns name missing receipts.
  To keep each new file under 200 lines, the tests split into a Retry file
  and a follow-up file with a shared helper.
- **Answered by:** agent
- **Options:** (a) accept and extend; (b) dispute F1 as implied by the loop.
- **Reversibility:** reversible; additions only.
- **Decision:** (a).

## 2026-12-07 — Spec review 4 findings

- **Question:** Spec review 4 (Codex) asked that the red-before-fix baseline
  not depend on the new exported steps (F1), and that the staging check
  catch a missing or untracked generated file (F2). How are they answered?
- **Answer:** Both accepted. The plan states that the AC1 reproduction test
  uses only merge-base APIs (it already did; its base receipt shows the live
  refusal); the staging check also requires an empty untracked-file status
  and that every changed or new module is committed in the Desktop copy.
- **Answered by:** agent
- **Options:** (a) accept; (b) dispute F1 as already met by the test.
- **Reversibility:** reversible.
- **Decision:** (a).

## 2026-12-07 — Spec review 5 settled by the autonomous authorization

- **Question:** Spec review 5 (Codex) failed on one non-regression medium:
  R2 accepted a repeat returning `false` without showing no duplicate side
  effect. A sixth spec round hands back to the human. How is it settled?
- **Answer:** `authorize-implementation` under autonomous-evaluator
  authority citing review 5 (mandate PASS), with the commitment met in the
  candidate: the R2 tests assert that a repeated application records no
  event and files no issue, for both Accept risk and New work.
- **Answered by:** agent
- **Options:** (a) authorize with the commitment; (b) a sixth spec round
  (hands back and parks the goal run).
- **Reversibility:** reversible; the commitment only adds assertions.
- **Decision:** (a).

## 2026-12-07 — Boundary round 1: publication identity per generation

- **Question:** Codex round 1 (codex/F1) showed that a second park answer
  on the same delivered PR, finalized under the same applicable hosted
  Verification operation, would reuse the flush's lifecycle operation ID
  (`<op>-park-decided`, `<op>-park-retry`) with a different checkpoint, and
  the ledger refuses that. How is it fixed?
- **Answer:** Every host final checkpoint publication's lifecycle operation
  ID also binds the prior generation it publishes from
  (`hostPublicationOperation(step, prior)` = step + 12 hex of the prior
  checkpoint ID). A later batch publishes from a new generation and gets a
  new ID; a crash retry from the same generation replays. IDs stay within
  the 128-character limit (longest 116). Tests publish two sequential Retry
  answers and two sequential follow-up answers, and show the step-only ID
  refused for the second.
- **Answered by:** agent
- **Options:** (a) bind every flush to the prior generation; (b) add the
  park ID only to the park-answer flushes; (c) choose a fresh Verification
  operation per attempt.
- **Reversibility:** reversible; operation naming only. A publication that
  already succeeded moved the generation, so no retained ID is reused.
- **Decision:** (a). It covers every flush, including later defaults,
  acceptance and publication after a new answer; (c) would re-run hosted
  Verification needlessly.

## 2026-12-07 — Boundary round 1: the policy-default host test

- **Question:** Both reviewers found that R4's "existing policy-default host
  test" in `current-code-health.test.js` never records a policy-default
  decision. How is R4 evidenced?
- **Answer:** A new test in that file publishes a scoped policy-default
  `FOLLOW_UP_DECIDED` with a PR number through the real host checkpoint seam
  and shows one without a PR number refused with the checkpoint unchanged.
- **Answered by:** agent
- **Options:** (a) add the test where R4 names it; (b) amend R4 to drop it.
- **Reversibility:** reversible; a test only.
- **Decision:** (a).
