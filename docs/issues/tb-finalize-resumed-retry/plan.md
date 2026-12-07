# Plan - tb-finalize-resumed-retry

**Feature:** `tb-finalize-resumed-retry`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-07

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

One FEATURE candidate. The host-ledger derivations move next to the park
ledger, finalization uses them, and the host checkpoint validator binds the
two new event kinds to them. Tests are written first and run on the merge
base to show the live failure. The AC1 reproduction test uses only APIs that
exist on the merge base (`parkRetryContinuations` and `run.continue`, exactly
as `finalizeWarrenHost` ran them there), so on the base it fails with the
live refusal, not a missing export; tests of the new exported steps are
separate and expected to fail to load on the base. One local Verification covers the focused and
affected suites, plugin lint and build, staging and code health, plus the
red-before-fix and scope receipts; after the PR opens, the PR-state receipt
joins it, and the final `ci` Verification adds exact-head hosted CI.

## Steps

- **P1. Ledger-derived continuations.** New module `warren-park-answers.js`
  (listed in `workflow-inventory.json`) holds `parkFollowUpAnswer`,
  `parkRetryContinuations` (moved from `warren-finalize.js`, which
  re-exports them), `parkFollowUpContinuation` and `hostParkContinuations`.
  A new module keeps `warren-park-ledger.js` under the 200-line code-health
  file limit. **Advances:** R1, R2.
- **P2. Finalization steps.** `warren-finalize.js` exports
  `recordHostRetryContinuations` (before verification) and
  `applyHostFollowUpAnswer` (after acceptance, stable follow-up continuation
  ID); `finalizeWarrenHost` calls both. **Advances:** R1, R2.
- **P3. Host suffix validator.** `retainWarrenHostFinalCheckpoint` accepts a
  bound `RESUMED` and a bound human `FOLLOW_UP_DECIDED`; everything else is
  unchanged. **Advances:** R1-R4.
- **P4. Tests.** New `cli/test/warren-host-park-answers.test.js` (Retry),
  `cli/test/warren-host-followup-answers.test.js` (follow-up answers), helper
  `cli/test/helpers/warren-host-park-fixture.js` and shared
  helper `cli/test/helpers/warren-host-final-fixture.js`, which the
  code-health host test also uses. **Advances:** R1-R5.
- **P5. Generated copy and verification.** Stage the Desktop protocol copy;
  run the local Verification with every R5 suite, lint, build, staging, code
  health, scope and red-before-fix receipts. **Advances:** R5.
- **P6. PR and review.** Open the PR (ready) before boundary round 1, add the
  PR-state receipt, run boundary reviews, then the final `ci` Verification,
  acceptance, follow-up defaults and `review.publish`. **Advances:** R6.
