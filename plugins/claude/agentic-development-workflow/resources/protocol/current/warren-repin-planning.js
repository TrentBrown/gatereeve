// Planning proof refresh for a repinned Warren workflow (#277). A repin
// (#254) moves a parked or ended workflow to a newer package, and host
// finalization then runs the run under that package. When the newer package
// has another planning policy, the run's retained spec-validation proof no
// longer passes, and #254 leaves a policy change to spec.validate. Host
// finalization records that validation under the latest repin, only for the
// unchanged documents; the host final checkpoint accepts it only when the
// host's own validator reproduces it.
import { project } from './core.js';
import { identity, requireThat } from './contracts.js';
import { assertPlanningProof, grandfatheredSpecification, validatePlanning } from './planning.js';

const equal = (a, b) => identity(a) === identity(b);
const UNAPPROVED = 'Unapproved host finalization event: SPEC_VALIDATED';

// The operation ID binds the refresh to the latest repin row of the host
// ledger, which holds the human authority, the checkpoint and the pins.
export function repinPlanningOperation(lifecycle) {
  const pin = (lifecycle?.packagePins ?? []).at(-1);
  return pin ? `repin-spec-validate-${pin.inventoryDigest.slice(7, 23)}` : null;
}

async function proofIsCurrent(store, validation) {
  try { await assertPlanningProof(await store.json(validation.proof), await store.get(validation.spec)); return true; }
  catch { return false; }
}

// Run spec.validate under the repin when the workflow was repinned, its
// retained proof fails the running validator, and the run's validation
// names the current spec.md and design.md. Otherwise record nothing, so the
// implementation check refuses as before. True when it recorded.
export async function refreshRepinnedPlanningProof(core, lifecycle) {
  const operationId = repinPlanningOperation(lifecycle);
  if (!operationId) return false;
  const { state } = await core.state();
  const validation = state.specValidation;
  if (!validation || state.dials?.rigor?.value === 'light' || await proofIsCurrent(core.store, validation)) return false;
  const { docs } = await core.commitments({ capture: false, state });
  if (docs['spec.md'].hash !== validation.spec.hash || docs['design.md'].hash !== validation.design.hash) return false;
  await core.execute({ operation: 'spec.validate', operationId });
  return true;
}

// The refresh names exactly the documents the run validated and the
// delivered candidate pinned.
const sameDocuments = (payload, before, candidate) => Object.keys(payload).sort().join(',') === 'design,proof,spec'
  && equal(payload.spec, before.spec) && equal(payload.design, before.design)
  && equal(payload.spec, candidate?.requirements?.['spec.md']) && equal(payload.design, candidate?.requirements?.['design.md']);

const proofFields = proof => identity({ guardId: proof?.guardId, binding: proof?.binding, passed: proof?.passed,
  exitCode: proof?.exitCode, facts: proof?.facts, grandfathered: proof?.grandfathered === true });

// The host final checkpoint's rule for SPEC_VALIDATED in the suffix that
// host finalization appended (`start` is the prior history length). At most
// one, under the latest repin's operation, for the documents the run had
// validated with a proof the host validator no longer accepts, which are
// also the documents the delivered candidate pinned, with a passing proof the
// host validator reproduces from the retained spec bytes and the run's
// earlier events.
export async function assertHostPlanningRefresh(events, start, lifecycle, store, candidate) {
  const refreshes = events.slice(start).filter(event => event.type === 'SPEC_VALIDATED');
  if (!refreshes.length) return;
  const [event] = refreshes, payload = event.payload, before = project(events.slice(0, start)).specValidation;
  requireThat(refreshes.length === 1 && event.operation?.id === repinPlanningOperation(lifecycle) && before
    && sameDocuments(payload, before, candidate) && !await proofIsCurrent(store, before), UNAPPROVED);
  const earlier = events.slice(0, events.indexOf(event));
  const grandfathered = await grandfatheredSpecification(earlier, payload.spec.hash, ref => store.json(ref));
  const fresh = await validatePlanning((await store.get(payload.spec)).toString(), { grandfathered });
  requireThat(fresh.passed && proofFields(fresh) === proofFields(await store.json(payload.proof)), UNAPPROVED);
}
