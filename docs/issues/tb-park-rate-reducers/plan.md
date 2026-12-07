# Plan - tb-park-rate-reducers

**Feature:** `tb-park-rate-reducers`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-06

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

Three independent protocol changes in one PR, each with its own focused test
file, then the guidance surfaces and the desktop staged copy. The protocol
modules live in `plugin-src/shared/resources/protocol/current/`; the CLI
commands in `cli/src/commands/current.js`. Every change is made in
`plugin-src` and copied to `apps/desktop/resources` with
`apps/desktop/scripts/stage-protocol.mjs`. Focused suites run locally with
`GIT_CONFIG_GLOBAL=/dev/null`; hosted Plugin CI is the broad check.

## Steps

- **P1. Continuation rule.** In `round-policy.js`: `GOAL_ROUND_CAP`,
  `GOAL_CONTINUATION_POLICY`, the per-report open blocking count, the
  per-round aggregation (each provider's latest report in the round,
  whatever its outcome; boundary: complete when at least two providers report
  and every latest report is PASS or FAIL; planning: the latest review of the
  round, complete when PASS or FAIL) and
  the pure `continuationOutcome(rounds, round)` with reasons. A loader in a
  new module `round-continuation.js` reads the scope's retained review
  results (boundary results from `state.results` with their input
  `roundPolicy`; planning reviews from `state.planningReviews`) into the
  per-round rows. **Advances:** R1.
- **P2. Recording and enforcement.** `ROUND_CONTINUATION` event: appended
  by `evaluateContinuation(core, scope, revision)` at the three entry points
  (`executeBoundaryReviews`, the selection-tagged path in
  `executeGates`, the planning review in `delegation.js`) before
  `assertRoundOpen`; idempotent operation identity over scope, epoch, round
  and evidence; projection into `reviewScopes[scope].continuations`;
  `roundDecision(state, scope, round)` with the goal-and-dial-event validity
  rule; `assertRoundOpen` refuses a goal round ≥ 6 without a decision for
  that round; the `review-rounds` human decision accepted after a
  goal hand-back below round 6, recording the handed-back round;
  `roundStatus` shows the latest evaluation. Existing callers of
  `roundDecision`, `roundHandBack` and `assertRoundOpen` pass the round.
  **Advances:** R2, R3.
- **P3. Clearing a park.** `gatereeve run continue <file>` and
  `gatereeve run pause <file>` in `cli/src/commands/current.js`, plus a CLI
  test; goal skill guidance. **Advances:** R4.
- **P4. Post-acceptance rubric rows.** New rule in `specificationRules`
  (`planning.js`), `PLANNING_POLICY` = `planning-facts/3`; tests in
  `cli/test/current-planning.test.js`; spec-draft and spec-validate
  commands, the spec template's rubric note, the goal skill and PROTOCOL.md.
  **Advances:** R5.
- **P5. Feature-folder deliverables.** `excluded()` in `evidence.js`
  distinguishes the current feature folder's workflow records from other
  Markdown; the dirty-source refusal in `assertClean` names the path and the
  remedy; `cli/test/feature-folder-source.test.js`, including a candidate
  recorded under the earlier classification being refused and a fresh one
  accepted; PROTOCOL.md Source classification. **Advances:** R6.
- **P6. Documentation and staging.** PROTOCOL.md Round policy and Goal
  autonomy, the goal skill, USER-GUIDE.md, the PR-boundary requirements,
  `workflow-inventory.json` for the new module, the desktop staged copy; a
  search for the old goal round-6 park wording. **Advances:** R7.
- **P7. Delivery.** In this order, so every receipt exists before the
  review that evaluates it:
  1. Commit; prepare a SLICE candidate with criteria R1–R7 (R8 needs the
     PR, so the slice reviews leave it out); local Verification (focused
     suites, plugin lint/validate/build, planning record lint, desktop
     stage check, code health, dependency scan); paired `slice` review
     rounds on local commits until they converge; record the local slice
     checkpoint with `slice.integrate`.
  2. Push and open the PR into `main`, ready for review, closing #230, #232
     and #236.
  3. Prepare the FEATURE candidate (every row, R1–R8); a Verification with
     the same local checks plus the PR-state receipt check; the exact-head
     hosted `ci` Verification; paired `feature-final` review rounds that
     consume it until they converge.
  4. `review.publish`; follow-up defaults.
  **Advances:** R8.

## Verification

- **Final step:** Run full rubric evaluation and produce the completion report.
