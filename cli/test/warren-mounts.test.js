import './helpers/private-scratch.js';
// #249: dispatch refuses, before reserving or sending anything, a workload
// whose sandbox would not mount its package, Node toolchain or leases.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../plugin-src/shared/resources/storage/run-stores.js';
import { WarrenLifecycle, workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { dispatchWarrenWorkflow } from '../../plugin-src/shared/resources/protocol/current/warren-controller.js';
import { requireWarrenSandboxMounts, sandboxReadOnlyPaths } from '../../plugin-src/shared/resources/protocol/current/warren-mounts.js';

async function layout(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'warren-mounts-'))); t.after(() => rm(root, { recursive: true, force: true }));
  const dir = async name => { const path = join(root, name); await mkdir(path, { recursive: true }); return path; };
  const home = await dir('home'), clone = await dir('data/projects/owner/pilot'), release = await dir('home/operator/release');
  const packageRoot = await dir('home/operator/release/package'), leaseDirectory = await dir('home/operator/release/state/lease');
  const bootstrapConfig = { packageRoot, nodePath: process.execPath, leaseDirectory }, node = await realpath(process.execPath);
  const toml = body => writeFile(join(clone, 'burrow.toml'), body);
  const check = (options = {}) => requireWarrenSandboxMounts({ instance: { runtime: 'local' }, project: { localPath: clone }, bootstrapConfig, home, ...options });
  return { root, home, clone, release, packageRoot, leaseDirectory, node, bootstrapConfig, toml, check };
}
const list = paths => `read_only_paths = ${JSON.stringify(paths)}`;

test('read_only_paths is read with Warren\'s line-based rules', () => {
  assert.deepEqual(sandboxReadOnlyPaths('[sandbox]\nread_only_paths = ["/a", \'/b\'] # trailing\n'), ['/a', '/b']);
  assert.deepEqual(sandboxReadOnlyPaths('[other]\nread_only_paths = ["/a"]\n[sandbox]\nmemory_limit_mb = 2\n'), [], 'another section does not count');
  assert.deepEqual(sandboxReadOnlyPaths('[sandbox]\nread_only_paths = ["/a"]\nread_only_paths = ["/b"]\n'), ['/b'], 'the last assignment wins');
  assert.deepEqual(sandboxReadOnlyPaths('[sandbox]\nread_only_paths = [\n  "/a",\n]\n'), [], 'a multi-line array mounts nothing');
  assert.deepEqual(sandboxReadOnlyPaths('[sandbox]\nread_only_paths = ["/a", /b]\n'), [], 'an unquoted item voids the list');
  assert.deepEqual(sandboxReadOnlyPaths('[sandbox]\n# read_only_paths = ["/a"]\n'), []);
  assert.deepEqual(sandboxReadOnlyPaths('[sandbox]\nread_only_paths = ["/a#b"]\n'), [], 'Warren strips from the first #, even inside quotes');
});

test('the preflight passes with direct, ancestor and ~/ entries, and names each missing path with its remedy', async t => {
  const m = await layout(t);
  await m.toml(`[sandbox]\n${list([m.packageRoot, m.leaseDirectory, process.execPath, m.node])}\n`);
  assert.equal((await m.check()).checked.length >= 3, true, 'direct entries');
  await m.toml(`[sandbox]\n${list(['~/operator/release', process.execPath, m.node])}\n`);
  await m.check();
  await m.toml(`[sandbox]\n${list([join(m.release, 'state'), process.execPath, m.node, join(m.root, 'missing')])}\n`);
  await assert.rejects(m.check(), error => {
    assert.match(error.message, /^Warren sandbox cannot see the package root /u);
    assert.ok(error.message.includes(m.packageRoot) && !error.message.includes('lease directory'));
    assert.ok(error.message.includes(`[sandbox] read_only_paths in ${join(m.clone, 'burrow.toml')}`));
    assert.match(error.message, /Nothing was reserved or spent\.$/u);
    return true;
  });
  await m.toml(`[sandbox]\n${list([join(m.root, 'missing-dir')])}\n`);
  await assert.rejects(m.check(), /the package root .*the Node executable .*the lease directory /u, 'a listed path that does not exist mounts nothing');
  await rm(join(m.clone, 'burrow.toml'));
  await assert.rejects(m.check(), /Warren sandbox cannot see the package root/u, 'no burrow.toml mounts nothing');
  await assert.rejects(m.check({ instance: { runtime: 'kubernetes' } }), /only be checked for the local runtime/u);
  await assert.rejects(m.check({ project: { id: 'prj' } }), /absolute localPath/u);
});

test('dispatch runs the preflight before reserving or posting, for initial and continuation workloads', async t => {
  const m = await layout(t), featureId = 'tb-issue-mounts';
  const stable = { tracker: 'github', host: 'github.com', repositoryId: 'repo-one', issueId: 'mounts', number: 1 };
  const snapshot = { stable, repository: 'example/project', title: 'Fixture', body: 'Test', state: 'open', updatedAt: '2026-12-06T00:00:00Z' };
  const p = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId, repository: 'example/project', issue: { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) },
    source: { branch: featureId, target: 'main', head: 'a'.repeat(40), base: 'b'.repeat(40) },
    artifacts: Object.fromEntries(['design.md', 'spec.md', 'issue-preparation.json'].map(name => [name, { hash: identity(name), path: 'docs/' + name, bytes: 10 }])),
    authority: { runId: 'run-one', store: { storeId: 'store', storeKey: storeKeyFor('github.com/example/project', featureId) }, approvals: { design: identity('design'), spec: identity('spec'), validation: { hash: identity('validation') } } } };
  const a = { preparation: { ...p, preparationId: identity(p) }, warren: { instanceId: 'fixture', projectId: 'prj_fixture' }, package: { version: '0.1.0', digest: identity('package') },
    mandate: { goal: 'One fixture PR', constraints: [] }, authority: { kind: 'human-confirmed', instruction: 'Admit.', context: 'Test' }, continuationAllowance: 2 };
  const ledger = new WarrenLifecycle(join(m.root, 'ledger')); t.after(() => ledger.close());
  const receipt = (id, model) => ({ provider: id, result: { receipt: { provider: { id, model, reasoningEffort: 'high' } } } });
  const { workflowId } = ledger.registerVerified(a, { schemaVersion: 1, kind: 'warren-admission-proof', admissionId: workflowAdmission(a).admissionId,
    preparationId: a.preparation.preparationId, native: { receipts: [receipt('claude-code', 'sonnet'), receipt('codex', 'gpt-6.2-sol')] } });
  ledger.seedCheckpoint(workflowId, 'seed', { storeId: 'store', storeKey: p.authority.store.storeKey, runId: 'run-one', checkpointId: identity('seed'), transferId: identity('transfer'),
    directory: m.root, histories: { 'run-one': [identity('initial')] } });
  let posts = 0;
  const client = { instance: async () => ({ runtime: 'local', capabilities: { governedDelivery: true } }),
    project: async () => ({ project: { id: 'prj_fixture', gitUrl: 'https://github.com/example/project.git', defaultBranch: 'main', localPath: m.clone } }),
    runs: async () => [], dispatch: async () => { posts += 1; throw new Error('must not post'); } };
  const tracker = { observeProtection: async () => ({ name: 'main', protected: true, sha: p.source.base }), observeBranch: async () => p.source.head };
  const options = { ledger, workflowId, requestId: 'dispatch', client, tracker, bootstrapConfig: m.bootstrapConfig };
  await m.toml(`[sandbox]\n${list([m.packageRoot, process.execPath, m.node])}\n`);
  const before = ledger.status(workflowId).lifecycle;
  await assert.rejects(dispatchWarrenWorkflow(options), /Warren sandbox cannot see the lease directory /u);
  ledger.reserve(workflowId, 'first'); ledger.observe(workflowId, 'seen', 'first', { instanceId: 'fixture', projectId: 'prj_fixture', runId: 'run_first' });
  ledger.ended(workflowId, 'ended', 'run_first', 'failed');
  const ended = ledger.status(workflowId).lifecycle;
  const continuation = { failure: identity('failure'), progress: identity('progress'), remedy: 'Bounded remedy', remediable: true };
  await assert.rejects(dispatchWarrenWorkflow({ ...options, requestId: 'continue', continuation }), /Warren sandbox cannot see the lease directory /u);
  assert.equal(posts, 0, 'nothing was sent');
  assert.deepEqual([ledger.status(workflowId).lifecycle.pending ?? null, ledger.status(workflowId).lifecycle.allowance], [null, ended.allowance], 'nothing was reserved');
  assert.equal(before.pending ?? null, null);
});
