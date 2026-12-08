import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { digest } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { repinWarrenOperator, extendWarrenOperator } from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';
import { AGENT_WORKFLOW_PROTOCOL_VERSION, sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { warrenCommands } from '../src/commands/warren.js';
import { OLD, human, workflow } from './helpers/repin-fixture.js';

// #254: the host operator re-pins only after observing the installed newer
// package and re-qualifying both native reviewers under it; never Warren.

function adapters({ wrong = false } = {}) {
  return Object.fromEntries(['claude-code', 'codex'].map(id => [id, {
    async describe() { return { provider: id, model: 'fixture', reasoningEffort: 'high' }; },
    async runStage(request) {
      const output = { answer: wrong ? 'wrong' : (await readFile(join(request.repositoryPath, 'proof.txt'), 'utf8')).trim(), evidence: 'Read proof.txt' };
      return { schemaVersion: 1, protocolVersion: AGENT_WORKFLOW_PROTOCOL_VERSION, stageId: 'review', status: 'completed', output,
        receipt: { schemaVersion: 1, kind: 'gatereeve-agent-workflow-receipt', protocolVersion: AGENT_WORKFLOW_PROTOCOL_VERSION,
          runId: request.runId, attemptId: request.attemptId, module: request.module, stage: 'review', capabilityProfile: request.capabilityProfile,
          provider: { id, adapterVersion: 'fixture-v1', model: 'fixture', reasoningEffort: 'high', contextId: id + '-fixture-context' },
          isolation: { method: 'fixture', freshContext: true, inheritedTurns: 0 }, policy: request.policy,
          startedAt: '2026-12-07T00:00:00Z', completedAt: '2026-12-07T00:00:01Z', status: 'completed',
          digests: { instructions: sha256Digest(request.instructions), input: sha256Digest(request.input), output: sha256Digest(output), snapshot: request.snapshotDigest } } };
    },
  }]));
}

async function operatorFixture(t) {
  const f = await workflow(t, { issueId: 'issue-operator' });
  const packageRoot = join(f.root, 'package'), archive = join(f.root, 'package.tgz');
  await mkdir(packageRoot); await writeFile(join(packageRoot, 'package.json'), JSON.stringify({ name: '@quality-code/gatereeve', version: '0.1.0-rc.42' }));
  // A stamped package (#269): pack:release's record and the stamping source.
  await mkdir(join(packageRoot, 'resources')); await mkdir(join(packageRoot, 'scripts'));
  await writeFile(join(packageRoot, 'resources', 'package-release.json'),
    JSON.stringify({ schemaVersion: 1, tag: 'v0.1.0-rc.42', version: '0.1.0-rc.42', sourceCommit: 'c'.repeat(40) }));
  await writeFile(join(packageRoot, 'scripts', 'pack-release.js'), '// stamping\n');
  execFileSync('tar', ['-czf', archive, '-C', f.root, 'package']);
  const NEW = { version: '0.1.0-rc.42', digest: digest(await readFile(archive)) };
  const calls = [];
  const client = new Proxy({}, { get: (_, name) => () => { calls.push(name); throw new Error('No Warren call is allowed'); } });
  const host = { ledger: f.ledger, client, adapters: adapters(),
    config: { instanceId: 'playpen-fixture', projectId: 'prj_fixture', package: NEW, installation: { archive, packageRoot } } };
  const file = async (name, value, mode = 0o600) => { const path = join(f.root, name); await writeFile(path, JSON.stringify(value), { mode }); await chmod(path, mode); return path; };
  const checkpointId = f.ledger.status(f.id).lifecycle.checkpoint.checkpointId;
  const grant = { authority: human, checkpointId, previous: OLD, package: NEW };
  return { ...f, NEW, host, calls, file, grant, packageRoot, checkpointId };
}

test('the operator observes the newer package, re-qualifies the pair and records the re-pin without Warren', async t => {
  const f = await operatorFixture(t), grantPath = await f.file('grant.json', f.grant);
  const extension = await f.file('extend.json', { previousAllowance: 2, newAllowance: 3, checkpointId: f.checkpointId, authority: human });
  // Before: the newer host cannot operate the workflow admitted at the old package.
  await assert.rejects(extendWarrenOperator({ host: f.host, workflowId: f.id, operationId: 'extend-early', grantPath: extension }),
    /Host project or pinned package differs/);
  const result = await repinWarrenOperator({ host: f.host, workflowId: f.id, operationId: 'repin', grantPath });
  assert.deepEqual(result.state.packagePin, f.NEW);
  const verification = f.ledger.status(f.id).lifecycle.verification;
  assert.equal(verification.package.digest, f.NEW.digest); assert.equal(verification.package.version, '0.1.0-rc.42');
  assert.equal(verification.package.files, 3);
  assert.equal(verification.native.packageDigest, f.NEW.digest);
  assert.deepEqual(verification.native.receipts.map(row => row.provider), ['claude-code', 'codex']);
  assert.deepEqual(f.calls, []);
  // After: the old package refuses and the newer one operates.
  await assert.rejects(extendWarrenOperator({ host: { ...f.host, config: { ...f.host.config, package: OLD } }, workflowId: f.id,
    operationId: 'extend-old', grantPath: extension }), /Host project or pinned package differs/);
  assert.equal((await extendWarrenOperator({ host: f.host, workflowId: f.id, operationId: 'extend', grantPath: extension })).state.allowance, 3);
  // A retry with the same operation ID re-observes and replays.
  assert.equal((await repinWarrenOperator({ host: f.host, workflowId: f.id, operationId: 'repin', grantPath })).replayed, true);
});

test('operator refusals record nothing', async t => {
  const f = await operatorFixture(t), before = JSON.stringify(f.ledger.status(f.id));
  const attempt = async (host, grantPath, pattern, id) => {
    await assert.rejects(repinWarrenOperator({ host, workflowId: f.id, operationId: id, grantPath }), pattern, id);
    assert.equal(JSON.stringify(f.ledger.status(f.id)), before, id);
  };
  const grantPath = await f.file('grant.json', f.grant);
  await attempt({ ...f.host, config: { ...f.host.config, instanceId: 'other-instance' } }, grantPath, /Host project differs/, 'instance');
  await attempt({ ...f.host, config: { ...f.host.config, projectId: 'other-project' } }, grantPath, /Host project differs/, 'project');
  const later = { version: '0.1.0-rc.43', digest: digest('another archive') };
  await attempt(f.host, await f.file('other.json', { ...f.grant, package: later }), /does not name the host configuration package/, 'grant-package');
  await attempt(f.host, await f.file('open.json', f.grant, 0o644), /private regular file/, 'not-private');
  await attempt({ ...f.host, adapters: adapters({ wrong: true }) }, grantPath, /did not verify/, 'native');
  await writeFile(join(f.packageRoot, 'package.json'), JSON.stringify({ name: '@quality-code/gatereeve', version: '0.1.0-rc.42', edited: true }));
  await attempt(f.host, grantPath, /differs from the pinned archive/, 'installation');
  assert.deepEqual(f.calls, []);
});

test('gatereeve warren repin forwards its arguments to the full operator re-pin', async () => {
  const calls = [], pin = { version: '0.1.0-rc.42', digest: digest('cli') };
  const operator = async () => ({
    openWarrenOperator: async (path, mode) => { calls.push(['open', path, mode]); return { close: () => calls.push(['close']) }; },
    repinWarrenOperator: async ({ host, ...args }) => { calls.push(['repin', args, typeof host.close]);
      return { state: { packagePin: pin, phase: 'workload-ended' }, replayed: false }; },
  });
  const printed = [], log = console.log;
  console.log = line => printed.push(line);
  try {
    await warrenCommands({ operator }).exitOverride().parseAsync(['node', 'warren', 'repin', 'wf-fixture',
      '--host-config', 'host.json', '--operation-id', 'repin-1', '--grant', 'grant.json']);
  } finally { console.log = log; }
  assert.deepEqual(calls, [['open', resolve('host.json'), {}],
    ['repin', { workflowId: 'wf-fixture', operationId: 'repin-1', grantPath: resolve('grant.json') }, 'function'], ['close']]);
  assert.deepEqual(JSON.parse(printed.at(-1)), { workflowId: 'wf-fixture', package: pin, phase: 'workload-ended', replayed: false });
});
