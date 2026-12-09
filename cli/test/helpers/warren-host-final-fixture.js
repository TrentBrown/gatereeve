// A delivered Warren workflow ready for host finalization: a real lifecycle
// ledger whose terminal governed workload delivered the run's exact FEATURE
// candidate, with the run's checkpoint retained at the frozen local handoff.
// The store, the ledger and the immutable checkpoint seam are real; only the
// Warren run record is supplied by the test.
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { WarrenLifecycle, workflowAdmission } from '../../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { inventories, packageObservation, nativeQualification } from './repin-fixture.js';
import { exportWorkflowCheckpoint, retainWarrenCheckpoint } from '../../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';

const fixtureAuthority = { kind: 'human-confirmed', instruction: 'Fixture only', context: 'Warren host finalization test fixture' };

// `f` is a lightweight fixture whose current candidate is the delivered
// FEATURE at `head`; `handoff` is the frozen local handoff's outcomes.
// `verified` registers the host's admission verification of the admitted
// pre-stamping package, which a repin (#254) needs.
export async function deliveredHostLedger(t, f, { head, handoff, verified = false }) {
  const { state } = await f.core.state();
  const root = join(f.root, 'warren-host-checkpoint'); await mkdir(root, { mode: 0o700 });
  const ledger = new WarrenLifecycle(join(root, 'ledger')); t.after(() => ledger.close());
  const opts = { runId: state.runId, storeId: f.core.store.resolved.origin.storeId, storeKey: f.core.store.resolved.storeKey };
  const exportNow = () => exportWorkflowCheckpoint(f.core.store.area, opts);
  const stable = { tracker: 'github', host: 'github.com', repositoryId: 'repo-id', issueId: 'issue-id', number: 1 };
  const snapshot = { stable, repository: 'fixture/project', title: 'Fixture', body: null, state: 'open', updatedAt: '2026-12-03T00:00:00Z' };
  const prepared = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId: 'feature', repository: 'fixture/project',
    issue: { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) }, source: { branch: 'feature', target: 'main', head: f.base, base: f.base },
    artifacts: Object.fromEntries(['design.md', 'spec.md', 'issue-preparation.json'].map(name => [name, { hash: identity(name), bytes: 1, path: name }])),
    authority: { runId: opts.runId, store: { storeId: opts.storeId, storeKey: opts.storeKey },
      approvals: { design: identity('design'), spec: identity('spec'), validation: { hash: identity('validation') } } } };
  const admission = { preparation: { ...prepared, preparationId: identity(prepared) }, warren: { instanceId: 'fixture', projectId: 'prj_fixture' },
    package: { version: '0.1.0', digest: identity('package') }, mandate: { goal: 'Controlled fixture', constraints: [] }, authority: fixtureAuthority, continuationAllowance: 1 };
  const { workflowId } = ledger.registerVerified(admission, verified ? { schemaVersion: 1, kind: 'warren-admission-proof',
    admissionId: workflowAdmission(admission).admissionId, preparationId: admission.preparation.preparationId,
    package: packageObservation(admission.package, inventories.preStamping(admission.package)), native: nativeQualification(admission.package) } : undefined);
  const seed = await retainWarrenCheckpoint({ ledger, root, workflowId, operationId: 'seed', checkpoint: await exportNow() });
  const writer = { runId: 'run_fixture', requestId: 'dispatch' };
  ledger.reserve(workflowId, 'dispatch'); ledger.beginDispatch(workflowId, 'submit', 'dispatch');
  ledger.observe(workflowId, 'observe', 'dispatch', { ...admission.warren, runId: writer.runId });
  const payload = { ...handoff, candidate: state.candidate, commit: head };
  const event = (await f.core.append(state, 'WARREN_DELIVERY_READY', payload, { id: 'fixture-handoff', hash: identity(payload) })).event;
  const locked = await retainWarrenCheckpoint({ ledger, root, workflowId, writer, operationId: 'handoff', prior: seed.state.checkpoint.checkpointId, checkpoint: await exportNow() });
  const proofPin = { kind: 'warren-qualified-local-handoff', schemaVersion: 1, workflowId, runId: writer.runId, checkpointId: locked.state.checkpoint.checkpointId,
    eventId: event.hash, candidate: state.candidate, commit: head, branch: 'feature', target: f.base, targetBranch: 'main' };
  const authorization = { commit: head, branch: 'feature', openPr: true, expectedRemoteSha: f.base };
  ledger.reserveDelivery(workflowId, 'reserve-delivery', writer, proofPin, authorization);
  const now = '2026-12-03T00:00:00Z', run = { id: writer.runId, projectId: admission.warren.projectId, branch: 'feature', deliveryMode: 'governed', state: 'running', agentEndedAt: null,
    deliveryAuthorization: { ...authorization, authorizedAt: now } };
  ledger.acknowledgeDelivery(workflowId, 'ack', writer, run);
  ledger.observeDelivery(workflowId, 'terminal-delivery', writer.runId, { ...run, state: 'succeeded', deliveryResult: { outcome: 'delivered', branch: 'feature', commit: head,
    tree: 'c'.repeat(40), headAtFinalize: head, headMatchesCommit: true, expectedRemoteSha: f.base, at: now } });
  ledger.ended(workflowId, 'terminal-execution', writer.runId, 'succeeded');
  return { ledger, root, workflowId, opts, proofPin, locked, exportNow };
}
