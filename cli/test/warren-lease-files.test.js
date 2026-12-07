import './helpers/private-scratch.js';
// #247 AC1, AC3: the lease mount is settled against the ledger, and a
// coordinator hands a live workload off instead of timing out on it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../plugin-src/shared/resources/storage/run-stores.js';
import { WarrenLifecycle, workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { settleLeaseDirectory, writeLeaseFile } from '../../plugin-src/shared/resources/protocol/current/warren-lease-files.js';
import { coordinateWarrenOperator } from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';

const human = { kind: 'human-confirmed', instruction: 'Admit this bounded test workflow.', context: 'Test fixture only' };
function admission(issueId) {
  const featureId = 'tb-issue-' + issueId, stable = { tracker: 'github', host: 'github.com', repositoryId: 'repo-one', issueId, number: 1 };
  const snapshot = { stable, repository: 'example/project', title: 'Fixture', body: 'Test', state: 'open', updatedAt: '2026-12-06T00:00:00Z' };
  const p = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId, repository: 'example/project',
    issue: { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) }, source: { branch: featureId, target: 'main', head: 'a'.repeat(40), base: 'b'.repeat(40) },
    artifacts: Object.fromEntries(['design.md', 'spec.md', 'issue-preparation.json'].map(name => [name, { hash: identity(name), path: 'docs/' + name, bytes: 10 }])),
    authority: { runId: 'run-one', store: { storeId: 'store-' + featureId, storeKey: storeKeyFor('github.com/example/project', featureId) }, approvals: { design: identity('design'), spec: identity('spec'), validation: { hash: identity('validation') } } } };
  return { preparation: { ...p, preparationId: identity(p) }, warren: { instanceId: 'fixture', projectId: 'prj_fixture' }, package: { version: '0.1.0', digest: identity('package') },
    mandate: { goal: 'One fixture PR', constraints: ['No merge'] }, authority: human, continuationAllowance: 2 };
}
async function setup(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'warren-lease-files-'))); t.after(() => rm(root, { recursive: true, force: true }));
  const ledger = new WarrenLifecycle(join(root, 'ledger')); t.after(() => ledger.close());
  const leaseDirectory = join(root, 'mount', 'lease'); await mkdir(leaseDirectory, { recursive: true, mode: 0o700 });
  const start = (issueId, runId) => {
    const input = admission(issueId), { workflowId } = workflowAdmission(input); ledger.registerVerified(input);
    ledger.reserve(workflowId, 'reserve-' + runId);
    ledger.observe(workflowId, 'observe-' + runId, 'reserve-' + runId, { instanceId: 'fixture', projectId: 'prj_fixture', runId });
    return { workflowId, writer: { runId, requestId: 'reserve-' + runId }, package: input.package };
  };
  const leases = async (workflowId, writer, token = 'a') => {
    const value = { schemaVersion: 1, endpoint: 'http://127.0.0.1:9/v1/checkpoint', token: token.repeat(64), workflowId, writer };
    await writeLeaseFile(leaseDirectory, 'checkpoint.json', { lease: value, options: {} });
    await writeLeaseFile(leaseDirectory, 'review.json', { ...value, endpoint: 'http://127.0.0.1:9/v1/review' });
  };
  return { root, ledger, leaseDirectory, start, leases };
}

test('settling keeps the active writer, removes ended writers and temporary files, and refuses the rest', async t => {
  const s = await setup(t), live = s.start('live', 'run_live'), other = s.start('other', 'run_other');
  const settle = (workflowId, writer = null) => settleLeaseDirectory({ leaseDirectory: s.leaseDirectory, ledger: s.ledger, workflowId, writer });
  await s.leases(live.workflowId, live.writer);
  await writeFile(join(s.leaseDirectory, '.checkpoint.json.0123456789abcdef.tmp'), '{}', { mode: 0o600 });
  assert.deepEqual((await settle(live.workflowId, live.writer)).sort(), ['checkpoint.json', 'review.json'], 'the active writer is adopted');
  assert.deepEqual((await readdir(s.leaseDirectory)).sort(), ['checkpoint.json', 'review.json'], 'the temporary file is removed');
  await assert.rejects(settle(live.workflowId), /live or unrecorded writer/, 'an active writer is never removed');
  await assert.rejects(settle(other.workflowId, other.writer), /live or unrecorded writer/, 'another workflow\'s live writer is refused');
  s.ledger.ended(live.workflowId, 'ended', 'run_live', 'succeeded');
  assert.deepEqual(await settle(other.workflowId, other.writer), [], 'an ended writer is removed');
  assert.deepEqual(await readdir(s.leaseDirectory), []);
  await s.leases(live.workflowId, { runId: 'run_unknown', requestId: 'unknown' });
  await assert.rejects(settle(live.workflowId), /live or unrecorded writer/, 'an unrecorded writer is refused');
  await rm(join(s.leaseDirectory, 'checkpoint.json'));
  await writeFile(join(s.leaseDirectory, 'review.json'), 'not json', { mode: 0o600 });
  await assert.rejects(settle(live.workflowId), /JSON/u, 'a malformed lease is refused');
  await rm(join(s.leaseDirectory, 'review.json'));
  await writeFile(join(s.leaseDirectory, 'notes.txt'), 'foreign', { mode: 0o600 });
  await assert.rejects(settle(live.workflowId), /Foreign scoped lease entry/);
  assert.equal(await readFile(join(s.leaseDirectory, 'notes.txt'), 'utf8'), 'foreign', 'a foreign entry is preserved');
});

test('the coordinator reports a handoff without a handback, and gives post-workload work its own window', async t => {
  const s = await setup(t), live = s.start('coordinate', 'run_live');
  const host = { ledger: s.ledger, leaseDirectory: s.leaseDirectory, config: { instanceId: 'fixture', projectId: 'prj_fixture', package: live.package } };
  const handoff = async () => ({ state: 'controller-handoff', active: 'run_live', blocker: 'stopped' });
  assert.deepEqual(await coordinateWarrenOperator({ host, workflowId: live.workflowId, timeoutSeconds: 1 }, { serve: handoff }),
    { ready: false, phase: 'controller-handoff', active: 'run_live', blocker: 'stopped' });
  assert.equal(s.ledger.status(live.workflowId).lifecycle.handback ?? null, null, 'a live workload is not handed back');
  // A workload that outlasts the coordinator's bound: what follows is still evaluated.
  const longWorkload = async () => { await delay(1500); s.ledger.ended(live.workflowId, 'ended', 'run_live', 'failed'); return { state: 'failed' }; };
  const result = await coordinateWarrenOperator({ host, workflowId: live.workflowId, timeoutSeconds: 1 }, { serve: longWorkload });
  assert.notEqual(result.phase, 'observation-timeout');
  assert.equal(result.blocker, 'No exact governed delivery');
});
