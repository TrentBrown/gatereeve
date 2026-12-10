# Design - tb-repin-finalize

**Status:** draft

Synthesized from `interview.md` (entries 1-8, all answered by the agent
under Trent's goal grant; entry 8 answers design review 1). Issue: #277. Program: #219.

## Problem

After `warren repin` moves a parked Warren workflow to a newer GateReeve
package, host finalization restores the run under the new package. Its
final Verification then refuses with "Current implementation authorization
is required". `check('implementation')` reports the retained
spec-validation proof as stale: the proof was made under rc.42's validator
(`planning-facts/2`), and rc.46's validator is `planning-facts/3`. #254's
in-memory refresh accepts only a proof of the same policy, and leaves a
policy change to `validate-spec`. Nothing runs `validate-spec` during host
finalization, so a repinned workflow can't finish. The live case is Pilot
C, parked at `7ba523ef...` on rc.46.

## Intent

- Host finalization of a repinned workflow refreshes the planning proof
  when the spec and design are unchanged, records the refresh in the run
  under the repin, and continues to its Verification.
- A changed spec or design, a workflow that was never repinned, or a proof
  the current validator can't reproduce still refuses.
- Nothing changes for workflows whose proof is current.

## Chosen shape

1. **Refresh step.** A new module `warren-repin-planning.js` exports:
   - `repinPlanningOperation(lifecycle)`: `null` without a repin, otherwise
     `repin-spec-validate-<tag>`, the tag being the first 16 hex digits of
     the latest `packagePins` row's `inventoryDigest`;
   - `refreshRepinnedPlanningProof(core, lifecycle)`: when the operation
     exists, the run's retained proof fails `assertPlanningProof`, and the
     run's validation names the current `spec.md` and `design.md` hashes,
     it runs `spec.validate` under that operation ID. Otherwise it records
     nothing. A failing validation throws, as `spec.validate` does, so
     finalization stops before its Verification.
   `spec.validate` grandfathers the spec (its bytes were validated under an
   earlier policy), so new-policy rules are warnings (#143 AC5).
2. **Finalization wiring.** `recordHostPreVerification(core, lifecycle)` in
   `warren-finalize.js` runs the #260 retry continuations and then the
   refresh. `finalizeWarrenHost` calls it where it now calls
   `recordHostRetryContinuations`, before its first flush and its
   Verification. The flush publishes both in one host checkpoint
   generation.
3. **Checkpoint rule.** `retainWarrenHostFinalCheckpoint` accepts a
   `SPEC_VALIDATED` in the host suffix only when
   `hostPlanningRefresh(...)` (in the new module) holds:
   - its operation ID equals `repinPlanningOperation(lifecycle)`;
   - it is the only `SPEC_VALIDATED` in the suffix;
   - its `spec` and `design` equal the run's validation before the suffix;
   - `validatePlanning` on the retained spec bytes, with grandfathering from
     the events before it, reproduces the proof's `guardId`, `binding`,
     `passed`, `exitCode`, `facts` and `grandfathered`, and it passed.
   Otherwise it refuses with "Unapproved host finalization event:
   SPEC_VALIDATED".
4. **Desktop copies** of the changed protocol modules are restaged, and the
   new module is listed in `plugin-src/contracts/workflow-inventory.json`.
5. **User guide.** The repin paragraph says host finalization refreshes an
   unchanged-document planning proof under the repin, and that a changed
   spec or design still needs the workflow's own `validate-spec`.
6. **Tests** (interview entries 7 and 8). A delivered full-rigor workflow
   retains a real rc.42 proof, is repinned with the real
   `repinWarrenPackage` and answered Retry; then finalization's own steps
   run: checkpoint export and restore, the pre-Verification step, the
   exact-head CI Verification and the host checkpoint publication.
   - Reproduction: without the refresh, `check('implementation').missing`
     is only the planning proof, and the Verification refuses.
   - Fix: refresh under the repin, Verification PASS, publication, replay.
   - Fail-closed: each no-refresh condition and each checkpoint refusal.
   - Wiring: `finalizeWarrenHost` calls the step before its Verification.

## Alternatives considered

- **Refresh in the repin** (interview 2): the repin changes only the host
  ledger and has no restored documents. Rejected.
- **Cross-policy in-memory refresh in `assertPlanningProof`** (interview 2):
  changes the rule for every run against #254's decision, compares facts
  from two parser versions, and records nothing. Rejected.
- **Refresh without a repin** (interview 3): a host running a package the
  workflow was not pinned to should stay a refusal. Rejected.
- **An authority field on `SPEC_VALIDATED`** (interview 4): changes an event
  shape every run projects. Rejected.

## Constraints

- Fail-closed: only an unchanged-document proof is refreshed, only after a
  recorded repin, only with the host's own validator, and only under the
  repin's operation ID. Everything else refuses as today.
- No change to the repin, the ledger schema, the `SPEC_VALIDATED` shape,
  `assertPlanningProof` or the planning policy.
- `execution.js` and `delegation.js` are not changed (parallel work on the
  review repair contract).
- Stop at a ready, unmerged PR: no merge, release, deploy, Playpen or
  remote-host change, and the parked Pilot C workflow is not touched.
- New files stay under the code-health line limits.

## Open risks

- Pilot C gets the fix only from a release that carries it, so its next
  Retry waits for that release on Playpen. The refresh keys off the latest
  repin row, whichever release it names.
- A future package that changes `CONTRACT` changes the commitment subject,
  so the implementation authorization itself no longer applies. That is a
  real authority change and stays a refusal; it is out of scope here.
- Whether acceptance after a repin has other package-bound inputs (for
  example review results) is not part of #277; the final Verification
  must first get past the implementation check to show it.

## Changes
