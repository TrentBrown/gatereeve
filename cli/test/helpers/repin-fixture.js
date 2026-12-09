// Shared fixtures for the #254 package re-pin tests: a verified admission at
// an older package, an ended or parked workflow, and the host's observation
// of a newer package. Everything is local; no Warren or GitHub call is made.
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../../plugin-src/shared/resources/storage/run-stores.js';
import { WarrenLifecycle, workflowAdmission } from '../../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';

export const human = { kind: 'human-confirmed', instruction: 'Move the parked workflow to the newer package.', context: 'Re-pin test fixture only' };
export const hash = text => identity(text);
export const OLD = { version: '0.1.0-rc.40', digest: hash('package rc.40') };
export const NEW = { version: '0.1.0-rc.42', digest: hash('package rc.42') };

export function admissionInput({ allowance = 2, issueId = 'issue-repin', pinned = OLD } = {}) {
  const featureId = 'tb-' + issueId;
  const stable = { tracker: 'github', host: 'github.com', repositoryId: 'repo-repin', issueId, number: 254 };
  const snapshot = { stable, repository: 'example/project', title: 'Fixture', body: 'Test', state: 'open', updatedAt: '2026-12-07T00:00:00Z' };
  const p = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId, repository: 'example/project',
    issue: { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) },
    source: { branch: featureId, target: 'main', head: 'a'.repeat(40), base: 'b'.repeat(40) },
    artifacts: Object.fromEntries(['design.md', 'spec.md', 'issue-preparation.json'].map(name => [name, { hash: hash(name), path: 'docs/' + name, bytes: 10 }])),
    authority: { runId: 'run-repin', store: { storeId: 'store-' + featureId, storeKey: storeKeyFor('github.com/example/project', featureId) },
      approvals: { design: hash('design'), spec: hash('spec'), validation: { hash: hash('validation') } } } };
  return { preparation: { ...p, preparationId: identity(p) }, warren: { instanceId: 'playpen-fixture', projectId: 'prj_fixture' },
    package: pinned, mandate: { goal: 'One fixture PR', constraints: ['No merge'] }, authority: human, continuationAllowance: allowance };
}

// Package inventories by class (#269): stamped by pack:release (the
// default), built before the stamping command existed, or stamping-era
// source packed without it.
const manifestFile = pin => ({ path: 'package.json', hash: hash('manifest ' + pin.version) });
export const inventories = {
  stamped: pin => [manifestFile(pin), { path: 'resources/package-release.json', hash: hash('record ' + pin.version) }, { path: 'scripts/pack-release.js', hash: hash('stamping') }],
  preStamping: pin => [manifestFile(pin)],
  unstamped: pin => [manifestFile(pin), { path: 'scripts/pack-release.js', hash: hash('stamping') }],
};
export function packageObservation(pin, files = inventories.stamped(pin)) {
  return { version: pin.version, digest: pin.digest, files: files.length, fileDigests: files, inventoryDigest: identity(files) };
}
export function nativeQualification(pin, model = 'fixture') {
  const receipt = id => ({ provider: id, result: { receipt: { provider: { id, model, reasoningEffort: 'high', contextId: id + '-context' } } } });
  return { schemaVersion: 1, kind: 'warren-native-qualification', packageDigest: pin.digest, instanceId: 'playpen-fixture', projectId: 'prj_fixture',
    runId: 'native-' + pin.version, receipts: [receipt('claude-code'), receipt('codex')] };
}

export async function privateRoot(t, prefix = 'warren-repin-') {
  const root = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

// A verified workflow admitted at `pinned`, left in phase `stage`:
// 'admitted', 'active', 'workload-ended' or 'parked'.
export async function workflow(t, { stage = 'workload-ended', allowance = 2, issueId, pinned = OLD, files, verified = pinned } = {}) {
  const root = await privateRoot(t), a = admissionInput({ allowance, issueId, pinned }), validation = workflowAdmission(a);
  const ledger = new WarrenLifecycle(root); t.after(() => ledger.close());
  const { workflowId: id } = ledger.registerVerified(a, { schemaVersion: 1, kind: 'warren-admission-proof', admissionId: validation.admissionId,
    preparationId: a.preparation.preparationId, package: packageObservation(verified, files), native: nativeQualification(pinned) });
  const { storeId, storeKey } = a.preparation.authority.store, runId = a.preparation.authority.runId;
  const checkpoint = { storeId, storeKey, runId, checkpointId: hash('checkpoint-' + id), transferId: hash('transfer'), directory: root, histories: { [runId]: [hash('start')] } };
  ledger.seedCheckpoint(id, 'seed', checkpoint);
  if (stage !== 'admitted') {
    ledger.reserve(id, 'initial'); ledger.observe(id, 'observe', 'initial', { instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: 'run_1' });
  }
  if (stage === 'workload-ended' || stage === 'parked') ledger.ended(id, 'ended', 'run_1', 'failed');
  if (stage === 'parked') ledger.reserve(id, 'exhausted', { failure: hash('f'), progress: hash('p'), remedy: 'Bounded remedy', remediable: false });
  return { root, ledger, id, admission: a, checkpoint };
}

export const grantFor = (f, overrides = {}) => ({ authority: human, checkpointId: f.ledger.status(f.id).lifecycle.checkpoint.checkpointId,
  previous: OLD, package: NEW, ...overrides });
export const verificationFor = (pin = NEW, model = 'fixture', files = undefined) => ({ package: packageObservation(pin, files), native: nativeQualification(pin, model) });
