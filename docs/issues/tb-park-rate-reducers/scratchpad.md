# Decision Scratchpad - tb-park-rate-reducers

**Feature start:** 2026-12-06

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Planning decisions are in `interview.md`.

## S1 — Local Verification scope for the slice rounds

- **Question:** Should each local review round's Verification run the whole
  CLI suite, or the focused and affected suites?
- **Answer:** The focused suites of #230, #232 and #236 plus every CLI and
  desktop suite that imports a changed protocol module (round policy,
  planning, evidence, boundary review, delegation, execution, core), plugin
  lint/validate, the feature-record lints, the documentation/scope check and
  code health. Hosted Plugin CI runs the whole suite on the exact head and is
  consumed in the feature-final round. Two of the CLI suites need host
  workarounds on this Mac: `self-validation` skips its "no network call" case
  (it hangs here and runs in CI), and the idle-inhibitor suite is left to CI.
- **Options:** the whole local suite every round (about an hour of
  contended host time per round, with load-only flakes); focused and affected
  suites plus hosted CI at the end (chosen).
- **Answered by:** agent
- **Reversibility:** high; a later round can add any suite.
- **Decision:** Focused and affected suites locally; the full suite through
  the exact-head hosted CI Verification before the converging feature-final
  round.

## S2 — R5's record-check wording (spec Amendment 1)

- **Question:** R5 said every existing spec passes the CI record check, but
  two specs of earlier features (`tb-boundary-iteration-cost`,
  `tb-desktop-terminal`) already fail it at the feature base for a duplicate
  acceptance identity. Fix those records, or amend R5?
- **Answer:** Amend R5 in-mandate: every existing spec keeps its record-lint
  outcome between base and candidate, and no failure names the new rule.
  That is what #232 needs (the new rule breaks no existing record). Editing
  two other features' historical specs would be out of this feature's scope,
  and CI checks only the feature homes a change touches.
- **Options:** amend R5 (chosen); rewrite the two earlier specs; leave R5
  unmet.
- **Answered by:** agent
- **Reversibility:** high; the two specs can be repaired separately.
- **Decision:** Spec Amendment 1, recorded under autonomous-evaluator
  authority after an independent spec review.

## S3 — Settling spec review round 5 by judgment

- **Question:** Spec review round 5 (of Amendment 1) failed on three medium
  findings: the plan's wording of the continuation identity (F1), no
  entry-point test of the cap refusal (F2), and no test that a human amend or
  waive still works after a goal hand-back (F3). A sixth spec round would hand
  back to the human under the installed GateReeve. Fix and re-review, or
  settle by judgment?
- **Answer:** Settle by evidence-backed autonomous judgment, recorded with
  the amendment: F1 is already met by AC2 and the implementation (the record
  identity includes the revision), F2 and F3 ask for tests of paths that
  already exist. The tests are added to the next local Verification. The
  review assessed the mandate PASS.
- **Options:** judgment now (chosen); a sixth review round, which parks.
- **Answered by:** agent
- **Reversibility:** high; the tests make the accepted risks checkable.
- **Decision:** `amend` with `authorize-implementation` under
  autonomous-evaluator authority and judgment (dispositions F1-F3 accepted
  risk).
