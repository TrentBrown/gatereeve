// #277: a delivered full-rigor Warren workflow whose run retained a planning
// proof made by rc.42's validator, repinned (#254) to a newer package, and
// finalized by the host the way finalizeWarrenHost does it: the retained
// checkpoint is exported and restored into a fresh store, the run is opened
// there, the pre-Verification records and the exact-head CI Verification run,
// and the host final checkpoint is published. Only the hosted CI run and the
// Warren and GitHub observations are doubles.
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { CurrentCore } from '../../../plugin-src/shared/resources/protocol/current/core.js';
import { CurrentStore } from '../../../plugin-src/shared/resources/protocol/current/store.js';
import { exportWorkflowCheckpoint, restoreWorkflowCheckpoint, retainWarrenHostFinalCheckpoint } from '../../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { repinWarrenPackage } from '../../../plugin-src/shared/resources/protocol/current/warren-repin.js';
import { packageObservation, nativeQualification } from './repin-fixture.js';
import { delivered, answer, lifecycleOf, RETRY } from './warren-host-park-fixture.js';

// A real proof of rc.42's validatePlanning (planning-facts/2) for the
// fixture's SPEC, generated from the tag's planning.js (rc42-fixture.sh in
// the feature evidence regenerates and compares it).
export const RC42 = JSON.parse(readFileSync(new URL('../fixtures/rc42-planning-proofs.json', import.meta.url), 'utf8')).proofs;
export const ADMITTED = { version: '0.1.0', digest: identity('package') };
export const RC46 = { version: '0.1.0-rc.46', digest: identity('package rc.46') };
export const RC47 = { version: '0.1.0-rc.47', digest: identity('package rc.47') };
export const repinAuthority = { kind: 'human-confirmed', instruction: 'Move the parked workflow to rc.46', context: 'Repinned finalization test fixture only' };
export const PLANNING_MISSING = ['current trusted specification validator proof', 'Planning validation is stale or unavailable'];

// Record `proof` as the run's latest validation of its current documents, as
// a run validated under the older package has it.
export async function retainProof(f, proof, operationId = 'rc42-spec-validation') {
  const { state } = await f.core.state();
  const ref = await f.core.store.putJson({ ...proof, runId: state.runId, operation: { id: operationId, hash: identity(operationId) } });
  const payload = { spec: state.specValidation.spec, design: state.specValidation.design, proof: ref };
  await f.core.append(state, 'SPEC_VALIDATED', payload, { id: operationId, hash: identity(payload) });
}

// The delivered workflow, parked on its delivered PR, repinned from the
// admitted package to rc.46, and then answered Retry (the Pilot C path).
// `repins` is how many successive repins (rc.46, then rc.47) are recorded.
export async function repinnedDelivery(t, { proof = RC42.fixture, repin = true, repins = repin ? 1 : 0, before = async () => {} } = {}) {
  const fx = await delivered(t, async f => { await before(f); if (proof) await retainProof(f, proof); }, { rigor: 'full', verified: true });
  for (const [previous, next] of [[ADMITTED, RC46], [RC46, RC47]].slice(0, repins))
    repinWarrenPackage(fx.ledger, fx.workflowId, `repin-${next.version.replace(/\W/gu, '-')}`,
      { authority: repinAuthority, checkpointId: lifecycleOf(fx).checkpoint.checkpointId, previous, package: next },
      { package: packageObservation(next), native: nativeQualification(next) });
  await answer(fx, RETRY);
  return fx;
}

// finalizeWarrenHost's restore: the retained generation into a fresh store,
// opened under the workspace context with a hosted CI double.
export async function hostCore(fx) {
  const { opts } = fx, lifecycle = lifecycleOf(fx);
  const snapshot = await exportWorkflowCheckpoint(lifecycle.checkpoint.directory, { runId: opts.runId });
  const scratch = await mkdtemp(join(fx.root, 'finalize-'));
  const restored = await restoreWorkflowCheckpoint(snapshot, join(scratch, 'store'), opts);
  const runtime = { ...fx.f.core.runtime, fetchValidationRun: async () => ({ head_sha: fx.head, status: 'completed',
    jobs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', started_at: '2026-12-09T00:00:00Z', completed_at: '2026-12-09T00:01:00Z',
      html_url: 'https://github.com/fixture/project/actions/runs/7/job/1' }] }) };
  const core = new CurrentCore(fx.f.context, new CurrentStore(fx.f.context.featureHome, restored.directory), runtime);
  return { core, directory: restored.directory };
}

// finalizeWarrenHost's final Verification: exact-head hosted CI, no local checks.
export const verify = (core, operationId = 'host-ci-fixture') => core.execute({ operation: 'gate.execute', operationId, input: { gates: ['verification'],
  configuration: { checks: [], validation: { kind: 'ci', runs: [{ alias: 'app', repository: 'fixture/project', run: 7, attempt: 1, requiredChecks: ['test'] }] } } } });

// finalizeWarrenHost's flush: publish the host suffix as a final checkpoint.
export async function publishHost(fx, host, operationId = 'host-ci-fixture-park-retry') {
  return retainWarrenHostFinalCheckpoint({ ledger: fx.ledger, root: fx.root, workflowId: fx.workflowId, operationId,
    prior: lifecycleOf(fx).checkpoint.checkpointId, proof: fx.proofPin,
    checkpoint: await exportWorkflowCheckpoint(host.directory, { runId: fx.opts.runId }) });
}
