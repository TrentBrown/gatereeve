# Design - tb-workflow-release-repin

**Status:** draft

Synthesized from `interview.md` (entries 1-15, all answered by the agent
under Trent's goal grant; entries 13-15 answer design review 1). Issue:
#254. Program: #219.

## Problem

A Warren workflow is bound to the GateReeve package it was admitted with, and
a redispatch is bound to bytes that change in every release:

1. **No move to a newer package.** `bindOperator` refuses every operator
   action unless the host's package equals the admission's, and the workload
   bootstrap and runtime pin refuse any other package. A workflow stopped by
   a defect (#247 in Pilot C) cannot pick up the release that fixes it. The
   only ways out are the buggy package or cancel-and-redispatch. #250's D13
   claimed the opposite.
2. **`updatedAt` makes the issue snapshot stale.** Preparation and admission
   compare the whole issue snapshot, including `updatedAt`. GateReeve's own
   park comments move `updatedAt`, so a redispatch needs a new design and spec
   approval although title, body and state are byte-identical.
3. **A release makes the planning proof stale.** `assertPlanningProof` binds
   the spec-validation proof to the digests of `planning.js`, `contracts.js`
   and `rubric-lifecycle.js`. Any release that touches them refuses
   preparation, admission and an in-flight run's milestones until someone
   runs `validate-spec` again on unchanged documents.

## Intent

- A host operator can move a parked or ended workflow to a newer package
  with an explicit, human-authorized, recorded re-pin. The workflow keeps its
  admission, mandate, checkpoint and allowance. Nothing re-pins implicitly.
- An issue snapshot stays current while its title, body and state are
  unchanged; any change to those still refuses.
- A planning proof stays current across releases when the current validator
  derives the same result from the same spec bytes; anything else still
  refuses.

## Chosen shape

### 1. Re-pin (`warren-repin.js`, operator, CLI)

- **Grant.** A private JSON file with exactly `authority` (human-confirmed),
  `checkpointId`, `previous: {version, digest}` and `package: {version,
  digest}` (entry 4). `package.version` must be strictly newer than
  `previous.version` under SemVer 2.0.0 precedence; an unparseable version
  refuses (entry 13).
- **Ledger operation** `repinPackage(ledger, workflowId, operationId, grant,
  verification)` through the ledger's existing `change`. It requires: not
  cancelled; no active or pending workload; at least one workload; phase
  `workload-ended` or `parked`; `grant.checkpointId` equals the retained
  checkpoint; `grant.previous` equals the effective pin; `grant.package`
  is strictly newer than it and equals the verification's observed
  `{version, digest}`; the new native qualification names the same provider models as
  the current one (entry 5). It then:
  - appends `{previous, package, previousInventoryDigest, inventoryDigest,
    checkpointId, authority}` to `lifecycle.packagePins`;
  - sets `lifecycle.packagePin` to the new pin;
  - replaces `lifecycle.verification.package` and `.native` with the new
    observation; `verification.admissionId` and everything else stay.
  The operation receipt keeps the full input. A replay with the same
  operation ID and grant returns the retained state; a different grant under
  the same ID is refused.
- **`effectivePackage(admission, lifecycle)`** returns
  `lifecycle.packagePin ?? admission.package` (entry 2).
- **Operator** `repinWarrenOperator({host, workflowId, operationId,
  grantPath})`: checks the Warren instance and project like `bindOperator`
  (not the package), reads the grant, requires `grant.package` to equal the
  host configuration's pin, observes the installed package with
  `observeWarrenPackage`, re-qualifies the native pair with
  `qualifyWarrenNativePair`, then records the ledger operation. It dispatches
  nothing.
- **CLI** `gatereeve warren repin <workflow> --host-config <file>
  --operation-id <id> --grant <file>`.
- **Effective package everywhere a runtime package is compared** (entry 3):
  `bindOperator`, `recordRuntimePin`, and the bootstrap. The controller adds
  `packagePin` to the bootstrap scope when the workflow is re-pinned; the
  bootstrap requires `scope.runtime` to match `scope.packagePin ??
  admission.package` (entry 6). Delivery and the controller already read
  `lifecycle.verification.package`. Dispatch keeps comparing the admission.
- **D13 correction** (entry 7): dated correction notes in #250's
  `interview.md` D13 and `design.md` Constraints; the USER-GUIDE Warren
  section documents `warren repin`.

### 2. Issue snapshot content (`issue-preparation.js`)

- `sameIssueContent(recorded, live)` compares `stable`, `repository`,
  `title`, `body` and `state` of the two snapshots (and the outer `stable`).
- `inspectIssuePreparation` refuses with the existing message unless the
  recorded and live snapshots have the same content, then builds its manifest
  from the recorded snapshot. The committed `issue-preparation.json` must
  still equal the recorded snapshot exactly. Admission's exact manifest
  comparison is unchanged and now holds (entry 8).
- `github-issues.js` is unchanged.

### 3. Planning proof refresh (`planning.js`, callers)

- `assertPlanningProof(proof, specBytes)`: a current binding passes as now.
  A stale binding passes only when `proof.passed`, `proof.facts.source`
  equals the digest of `specBytes`, and `validatePlanning(specBytes,
  {grandfathered: proof.grandfathered === true})` passes with the same
  substantive facts as `proof.facts`: `policy`, `source`, `acceptance` and
  `criteria`. Warnings may differ (entry 14). Otherwise it refuses with the
  existing message.
- Every caller (`issue-preparation.js`, four in `core.js`) passes the
  validated spec bytes, read through the store from
  `state.specValidation.spec`. The callers' spec/design hash checks stay.
  Nothing is written (entry 9).

## Alternatives considered

- **Cancel and redispatch as the policy** (entry 1): loses the checkpoint,
  park history and allowance, and needs re-approval.
- **A new admission on re-pin** (entry 2): orphans the run store's
  `warren.bind` and the lease bindings.
- **Implicit acceptance of a newer package**: forbidden by the mandate.
- **Dropping `updatedAt` from the snapshot** (entry 8): changes every
  existing `snapshotId` and edits the file #255 changes.
- **Writing a new `SPEC_VALIDATED` event automatically** (entry 9): writes
  from read paths and changes the preparation's validation reference.

## Constraints

- No change to existing ledger, lease, checkpoint, admission or preparation
  record formats; a workflow never re-pinned behaves exactly as before.
- `github-issues.js` is not edited (#255 changes it).
  `warren-finalize.js` and `warren-checkpoint.js` are not edited (#260).
- The new module is listed in `plugin-src/contracts/workflow-inventory.json`,
  stays under 200 lines, and changed files stay within code-health limits.
- No merge, release, deploy, Playpen or remote-host change; Pilot C is not
  touched. Tests use local ledgers and stand-in clients.
- Delivery (entry 15): the branch starts from `origin/main`; the PR opens
  before boundary review round 1; Verification check arguments stay
  identical across rounds; after #255 and #260 merge, `main` is merged in
  and `featureBaseSha` is set to the new merge base; the work stops at a
  ready, unmerged PR.

## Open risks

- **A newer package may not read an older run store.** The re-pin moves the
  host and workload code, not the store. Store compatibility across releases
  is the same assumption a normal plugin upgrade makes; the workload's first
  GateReeve call fails closed if it does not hold.
- **Rollback needs a redispatch.** A re-pin only moves forward (entry 13);
  going back to an older package is cancel-and-redispatch with full human
  approvals.
- **Substantive facts are strict.** A validator change that alters any
  criterion's parsed text still forces `validate-spec`. That is the
  fail-closed direction; warning-only changes refresh (entry 14).
