import './helpers/private-scratch.js';
// #247: a coordinator's bound or exit never takes the leases away from a live
// workload. Real store, ledger and checkpoint transport; only the Warren run
// observation and the local-source connection are simulated.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, realpath, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture, human } from './helpers/lightweight-fixture.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { WarrenLifecycle, workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { exportWorkflowCheckpoint, retainWarrenCheckpoint } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { openCheckpointTransport } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-transport.js';
import { restoreWarrenWorkload, withWarrenCheckpointRuntime } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-runtime.js';
import { writeLeaseFile, removeLeaseFiles } from '../../plugin-src/shared/resources/protocol/current/warren-lease-files.js';
import { serveWarrenOperator } from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';
import { controllerLive } from '../../plugin-src/shared/resources/protocol/current/warren-sweep-host.js';

const mandate = { goal: 'Export the constant answer.', constraints: [] };
const question = { question: 'Which naming should the export use?', reasonClass: 'judgment',
  options: [{ id: 'retry', label: 'Retry', consequences: 'Retries the same step.', authorizes: { kind: 'retry' } }], recommended: { option: 'retry', reason: 'Fixture.' } };
const writer = { runId: 'run_fixture', requestId: 'dispatch' };

// A goal run retained by a host ledger with one live workload.
async function hosted(t) {
  const f = await fixture(t, { canonicalRemote: true }); // The store is keyed by the GitHub repository, as admission requires.
  await f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one',
    authority: { ...human, instruction: 'Goal mode for run-one.' }, reason: 'Unattended', mandate }, 'goal');
  const store = f.core.store, options = { runId: 'run-one', storeId: store.resolved.origin.storeId, storeKey: store.resolved.storeKey };
  const root = await realpath(await mkdtemp(join(tmpdir(), 'warren-handoff-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stable = { tracker: 'github', host: 'github.com', repositoryId: 'repo-id', issueId: 'issue-id', number: 1 };
  const snapshot = { stable, repository: 'fixture/project', title: 'Fixture', body: null, state: 'open', updatedAt: '2026-12-06T00:00:00Z' };
  const prepared = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId: 'feature', repository: 'fixture/project',
    issue: { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) }, source: { branch: 'feature', target: 'main', head: 'a'.repeat(40), base: 'b'.repeat(40) },
    artifacts: Object.fromEntries(['design.md', 'spec.md', 'issue-preparation.json'].map(name => [name, { hash: identity(name), bytes: 1, path: name }])),
    authority: { runId: options.runId, store: { storeId: options.storeId, storeKey: options.storeKey }, approvals: { design: identity('design'), spec: identity('spec'), validation: { hash: identity('validation') } } } };
  const admission = { preparation: { ...prepared, preparationId: identity(prepared) }, warren: { instanceId: 'fixture', projectId: 'prj_fixture' },
    package: { version: '0.1.0', digest: identity('package') }, mandate, authority: human, continuationAllowance: 1 };
  const ledger = new WarrenLifecycle(join(root, 'ledger')); t.after(() => ledger.close());
  const { workflowId } = workflowAdmission(admission); ledger.registerVerified(admission);
  await retainWarrenCheckpoint({ ledger, root, workflowId, operationId: 'seed', checkpoint: await exportWorkflowCheckpoint(store.area, options) });
  ledger.reserve(workflowId, 'dispatch');
  ledger.observe(workflowId, 'observe', 'dispatch', { instanceId: 'fixture', projectId: 'prj_fixture', runId: writer.runId });
  const leaseDirectory = join(root, 'mount', 'lease'); await mkdir(leaseDirectory, { recursive: true, mode: 0o700 });
  const host = { ledger, leaseDirectory, config: { instanceId: 'fixture', projectId: 'prj_fixture', package: admission.package },
    client: { run: async () => ({ run: { id: writer.runId, state: 'running', workspaceReadyAt: '2026-12-06T00:00:00Z', sandboxId: 'local-' + writer.runId, reapedAt: null } }) } };
  // The connection the real controller makes, minus the Warren local source.
  const connect = async () => {
    const cp = await openCheckpointTransport({ ledger, root, workflowId, writer });
    await writeLeaseFile(leaseDirectory, 'checkpoint.json', { lease: cp.lease, options });
    await writeLeaseFile(leaseDirectory, 'review.json', { ...cp.lease, endpoint: cp.lease.endpoint.replace('/v1/checkpoint', '/v1/review') });
    return { release: () => cp.close(), close: async () => { await cp.close(); await removeLeaseFiles(leaseDirectory); } };
  };
  const leasePath = join(leaseDirectory, 'checkpoint.json'), localRoot = join(root, 'workload-root');
  const workload = (operation, input, operationId, reconnect = { windowSeconds: 30 }) =>
    withWarrenCheckpointRuntime({ leasePath, root: localRoot, reconnect }, {}, operation, async runtime =>
      (await CurrentCore.at(f.context, runtime, { mode: 'write' })).execute({ operation, operationId, input }));
  const retained = async () => { const dir = ledger.status(workflowId).lifecycle.checkpoint.directory; return new CurrentStore(dir, dir).events('run-one'); };
  return { f, ledger, workflowId, host, connect, leasePath, localRoot, workload, retained, lockPath: join(dirname(leaseDirectory), 'controller.lock') };
}
const waitFor = async (check, ms = 10000) => { const end = Date.now() + ms; while (!(await check())) { assert.ok(Date.now() < end, 'condition not reached'); await delay(20); } };
const noAdvance = async () => ({ state: 'running' });

test('a workload outlives the coordinator bound: it still checkpoints and parks, and its leases go only when it ends (R1, R2)', async t => {
  const h = await hosted(t);
  const served = serveWarrenOperator({ host: h.host, workflowId: h.workflowId, timeoutSeconds: 1 }, { connect: h.connect, advance: noAdvance, wait: delay });
  await waitFor(() => existsSync(h.leasePath));
  await delay(1500); // The bound has elapsed; the coordinator still serves.
  await restoreWarrenWorkload({ leasePath: h.leasePath, root: h.localRoot });
  await h.workload('workflow.observe', { kind: 'artifact', reason: 'Long workload progress' }, 'progress');
  const parked = await h.workload('goal.park', { blockers: ['Round 6 hand-back.'], evidence: ['Review round policy.'], question }, 'park');
  assert.equal(parked.state.park.managed, true);
  assert.deepEqual((await h.retained()).slice(-2).map(event => event.type), ['OBSERVATION', 'PARKED'], 'the host retained both');
  assert.deepEqual((await readdir(h.host.leaseDirectory)).sort(), ['checkpoint.json', 'review.json']);
  h.ledger.ended(h.workflowId, 'ended', writer.runId, 'succeeded');
  await served;
  assert.deepEqual(await readdir(h.host.leaseDirectory), [], 'leases of an ended writer are removed');
  assert.equal(existsSync(h.lockPath), false);
});

test('a coordinator that stops hands off; a successor adopts the leases without a gap and the workload reconnects (R1, R3, R4)', async t => {
  const h = await hosted(t);
  let stop = false;
  const failing = async ms => { if (stop) throw new Error('fixture controller stop'); await delay(ms); };
  const first = serveWarrenOperator({ host: h.host, workflowId: h.workflowId, timeoutSeconds: 5 }, { connect: h.connect, advance: noAdvance, wait: failing });
  await waitFor(() => existsSync(h.leasePath));
  await restoreWarrenWorkload({ leasePath: h.leasePath, root: h.localRoot });
  const before = JSON.parse(await readFile(h.leasePath, 'utf8')).lease;
  stop = true;
  const handed = await first;
  assert.deepEqual(handed, { state: 'controller-handoff', active: writer.runId, blocker: 'fixture controller stop' });
  assert.equal(existsSync(h.lockPath), false, 'the lock is released');
  assert.equal(await controllerLive(h.host.leaseDirectory), false, 'the sweep sees no live controller');
  assert.deepEqual((await readdir(h.host.leaseDirectory)).sort(), ['checkpoint.json', 'review.json'], 'the leases stay');
  await assert.rejects(fetch(before.endpoint), 'nothing serves the old endpoint');
  // A workload call made in the gap waits, then completes on the successor.
  const call = h.workload('workflow.observe', { kind: 'artifact', reason: 'Made during the handoff' }, 'gap');
  let missing = 0; const watch = setInterval(() => { if (!existsSync(h.leasePath)) missing += 1; }, 5);
  await delay(1200);
  stop = false;
  const second = serveWarrenOperator({ host: h.host, workflowId: h.workflowId, timeoutSeconds: 5 }, { connect: h.connect, advance: noAdvance, wait: failing });
  const observed = await call;
  clearInterval(watch);
  assert.equal(missing, 0, 'the lease file is never missing while the writer is active');
  assert.equal((await h.retained()).at(-1).hash, observed.event.hash);
  assert.notEqual(JSON.parse(await readFile(h.leasePath, 'utf8')).lease.token, before.token, 'the successor replaced the lease');
  // Crash shape: the controller dies holding the lock.
  stop = true; await second; stop = false;
  const dead = spawn(process.execPath, ['-e', 'process.exit(0)']); await once(dead, 'exit');
  await writeFile(h.lockPath, String(dead.pid), { mode: 0o600 });
  assert.equal(await controllerLive(h.host.leaseDirectory), false, 'a dead owner is not live');
  await assert.rejects(serveWarrenOperator({ host: h.host, workflowId: h.workflowId, timeoutSeconds: 5 }, { connect: h.connect, advance: noAdvance }), /EEXIST/);
  const third = serveWarrenOperator({ host: h.host, workflowId: h.workflowId, timeoutSeconds: 5, recoverController: true }, { connect: h.connect, advance: noAdvance, wait: failing });
  await h.workload('workflow.observe', { kind: 'artifact', reason: 'After crash recovery' }, 'after-crash');
  assert.equal(await controllerLive(h.host.leaseDirectory), true);
  h.ledger.ended(h.workflowId, 'ended', writer.runId, 'succeeded');
  assert.notEqual((await third).state, 'controller-handoff', 'the ended workload is not a handoff');
  assert.deepEqual(await readdir(h.host.leaseDirectory), []);
});
