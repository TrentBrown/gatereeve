# Plan - tb-lifecycle-gaps

**Feature:** `tb-lifecycle-gaps`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-07

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

Three independent changes in one FEATURE candidate, each in its own new
module where it touches files PR #252 also changes. Tests are written with
each change; the follow-up identity test is written first and run on the merge
base to show it failing. One local Verification covers every focused suite of
the changed areas plus plugin lint, plugin build, stage-protocol and code
health; the final `ci` Verification adds exact-head hosted CI and the PR-state
and issue-state receipts.

## Steps

- **P0. Issue dispositions (done 2026-12-07).** Comment on #243 and #244
  with the fixed title concern, its test and the derivation root cause, and
  close both as completed (interview entry 12). **Advances:** R7.
- **P1. Follow-up identity.** Change `deriveReviewRecords` in `follow-ups.js`
  to key rows by origin report and ID, continue a row only on a `present` /
  `present-low` disposition with matching ID, class and path, and target
  dispositions through the disposing report's supplied history; per-round
  perspectives hold row keys. New tests in `cli/test/follow-ups.test.js`
  (or a new focused file). **Advances:** R6, R7.
- **P2. Ownerless job abandonment.** New module `job-abandon.js` holding the
  `job.abandon` rules (owned and ownerless paths); `core.js` `abandonJob`
  delegates to it; CLI `abandon-job` gains `--instruction` and
  `--instruction-context`. Tests for every listed acceptance and refusal.
  **Advances:** R4, R5.
- **P3. Outside merge operation.** New module `outside-merge.js`:
  `integration.reconcile` observation, refusals and the
  `OUTSIDE_MERGE_RECORDED` record; a pure closure predicate used by the
  reducer. `core.js`: operation dispatch, reducer case for the new event and a
  closure evaluation after `INTEGRATED`; a closing record is followed by the
  owned source cleanup, as completion does. CLI `reconcile-merge`; adapter action
  and entry-point listing; performance operation list. Tests with a stubbed
  `gh` and real Git fixtures. **Advances:** R1, R2.
- **P4. Reporting.** `status` fields; hosted `next` (`closed`, per-repository
  `done`, `next-slice` after an outside slice merge) in `delivery-hosted.js`;
  the completion check of a closed run; the Desktop notification text. Tests.
  **Advances:** R2, R3.
- **P5. Documents and generated files.** `PROTOCOL.md` (operation table,
  outside merges, ownerless jobs, follow-up identity), `USER-GUIDE.md`, the
  workflow inventory, then the repository's staging and projection scripts.
  **Advances:** R8.
- **P6. Verification.** Local Verification: the focused suites of every
  changed area (follow-ups, current core and delivery guidance, the new
  suites, CLI command tests, Desktop notification and protocol-adapter tests,
  stage-protocol, test-shards), plugin lint/validate/build, code health, a
  red-before-fix receipt for R6 and an issue-state receipt for R7.
  **Advances:** R1-R8.
- **P7. Delivery.** R9 needs the PR, so it is staged: local review rounds
  iterate until every other row converges (they report R9 as not yet
  evidenced). Then push the reviewed head and open the PR ready for review
  (not draft; closes #199 and #198, references #243 and #244); wait for
  exact-head hosted CI; record it as a `ci` Verification that
  reruns the local checks and adds the PR-state receipt (the PR is already
  ready, so the receipt can pass); re-review; apply the follow-up defaults;
  publish the review summary. **Advances:** R9.

## Verification

- **Final step:** Run full rubric evaluation and produce the completion report.
