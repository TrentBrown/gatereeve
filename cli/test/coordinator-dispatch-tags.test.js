import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, realpath, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatchWarrenWorkflow, managedWarrenBootstrap } from '../../plugin-src/shared/resources/protocol/current/warren-controller.js';
import { WarrenLifecycle, workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { buildWorkloadRequest, requireCoordinatorTag, requireDispatchTags } from '../../plugin-src/shared/resources/protocol/current/warren-api.js';
import { readWarrenOperatorGrant, dispatchAdmissionInput } from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';
import { requirePreparedReportRouting } from '../../plugin-src/shared/resources/protocol/current/warren-coordination.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { human, hash, admission, fixture as ledgerRoot } from './helpers/warren-delivered-fixture.js';
import { fixture } from './helpers/lightweight-fixture.js';

// Issues #264 and #267: every workload request carries the workflow tag and,
// when the grant names one, the coordinator tag that Warren acknowledged.
const CRD = 'crd_0123456789ab';

test('the request carries workflowId always and coordinatorId only when admitted; the admission pins an optional valid coordinator', () => {
  const input = admission();
  const legacy = workflowAdmission(input), tagged = workflowAdmission({ ...input, coordinatorId: CRD });
  assert.equal(tagged.workflowId, legacy.workflowId, 'the coordinator never changes the logical workflow');
  assert.notEqual(tagged.admissionId, legacy.admissionId);
  assert.equal(legacy.coordinatorId, undefined, 'an admission without a coordinator keeps its identity');
  assert.throws(() => workflowAdmission({ ...input, coordinatorId: 'crd_bad' }), /optional valid model and coordinator/u);
  const lifecycle = { pending: { requestId: 'dispatch-1' }, checkpoint: { checkpointId: 'c' }, workloads: [], cancelled: false };
  const build = value => buildWorkloadRequest({ admission: value, lifecycle, bootstrap: 'Fixed host bootstrap', baseCommit: input.preparation.source.head, branchName: 'warren/fixture' });
  assert.equal(build(legacy).workflowId, legacy.workflowId);
  assert.equal(Object.hasOwn(build(legacy), 'coordinatorId'), false);
  assert.equal(build(tagged).coordinatorId, CRD);
  assert.equal(build(tagged).metadata.gatereeve.workflowId, legacy.workflowId, 'the metadata tag is unchanged');
});

test('the operator grant takes an optional coordinatorId; fresh dispatch pins it and a replay keeps the admitted one', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'grant-coordinator-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const grantFile = join(root, 'grant.json'), write = async value => { await writeFile(grantFile, JSON.stringify(value)); await chmod(grantFile, 0o600); };
  const grant = { authority: human, mandate: { goal: 'One fixture PR', constraints: ['No merge'] }, continuationAllowance: 0 };
  await write({ ...grant, coordinatorId: CRD });
  assert.equal((await readWarrenOperatorGrant(grantFile)).coordinatorId, CRD);
  await write({ ...grant, model: 'claude-opus-5-5', coordinatorId: CRD });
  assert.equal((await readWarrenOperatorGrant(grantFile)).model, 'claude-opus-5-5');
  await write({ ...grant, coordinatorId: 'warren:crd_0123456789ab' });
  await assert.rejects(readWarrenOperatorGrant(grantFile), /coordinatorId must be a Warren coordinator ID/u);
  const ledger = new WarrenLifecycle(join(root, 'ledger')); t.after(() => ledger.close());
  const { preparation, warren, package: pinned } = admission();
  const args = { ledger, preparation, warren, pinned, policy: null };
  assert.equal(dispatchAdmissionInput({ ...args, grant }).input.coordinatorId, undefined);
  const fresh = dispatchAdmissionInput({ ...args, grant: { ...grant, coordinatorId: CRD } });
  assert.equal(fresh.input.coordinatorId, CRD);
  ledger.registerVerified(fresh.input);
  const replay = dispatchAdmissionInput({ ...args, grant });
  assert.notEqual(replay.existing, null);
  assert.equal(replay.input.coordinatorId, CRD, 'a replay keeps the admitted coordinator');
  assert.equal(workflowAdmission(replay.input).admissionId, workflowAdmission(fresh.input).admissionId);
});

test('pre- and post-dispatch tag checks fail closed on an older Warren, an unknown coordinator or a missing tag', async () => {
  const legacy = workflowAdmission(admission()), tagged = workflowAdmission({ ...admission(), coordinatorId: CRD });
  const known = { coordinator: async id => ({ coordinator: { id } }) };
  assert.equal(await requireCoordinatorTag(known, { capabilities: {} }, legacy), null, 'no coordinator, no check');
  await assert.rejects(requireCoordinatorTag(known, { capabilities: { governedDelivery: true } }, tagged), /does not advertise coordinators/u);
  await assert.rejects(requireCoordinatorTag({ coordinator: async () => ({ coordinator: { id: 'crd_zzzzzzzzzzzz' } }) }, { capabilities: { coordinators: true } }, tagged), /does not know coordinator/u);
  await assert.rejects(requireCoordinatorTag({ coordinator: async () => { throw Object.assign(new Error('Warren GET /coordinators returned HTTP 404'), { status: 404 }); } }, { capabilities: { coordinators: true } }, tagged), /HTTP 404/u);
  assert.equal(await requireCoordinatorTag(known, { capabilities: { coordinators: true } }, tagged), CRD);
  requireDispatchTags({ id: 'run_1' }, legacy);
  requireDispatchTags({ id: 'run_1', workflowId: legacy.workflowId }, legacy);
  assert.throws(() => requireDispatchTags({ id: 'run_1', workflowId: null }, legacy), /does not carry this workflow tag/u);
  assert.throws(() => requireDispatchTags({ id: 'run_1', workflowId: legacy.workflowId }, tagged), /does not carry coordinator/u);
  requireDispatchTags({ id: 'run_1', workflowId: legacy.workflowId, coordinatorId: CRD }, tagged);
});

async function dispatchFixture(t, { instance, coordinator, respond }) {
  const root = await ledgerRoot(t), a = { ...admission(), coordinatorId: CRD }, ledger = new WarrenLifecycle(root); t.after(() => ledger.close());
  const validation = workflowAdmission(a);
  const { workflowId } = ledger.registerVerified(a, { schemaVersion: 1, kind: 'warren-admission-proof', admissionId: validation.admissionId,
    preparationId: a.preparation.preparationId, native: { receipts: [
      { provider: 'claude-code', result: { receipt: { provider: { id: 'claude-code', model: 'sonnet', reasoningEffort: 'high' } } } },
      { provider: 'codex', result: { receipt: { provider: { id: 'codex', model: 'gpt-6.2-sol', reasoningEffort: 'high' } } } }] } });
  const { storeId, storeKey } = a.preparation.authority.store, runId = a.preparation.authority.runId;
  ledger.seedCheckpoint(workflowId, 'seed', { storeId, storeKey, runId, checkpointId: hash('seed'), transferId: hash('transfer'), directory: root, histories: { [runId]: [hash('initial')] } });
  const sent = [];
  const client = { instance: async () => instance, coordinator: coordinator ?? (async id => ({ coordinator: { id } })),
    project: async () => ({ project: { id: a.warren.projectId, gitUrl: 'https://github.com/example/project.git', defaultBranch: 'main' } }),
    runs: async () => [], run: async () => ({ run: null }),
    dispatch: async (request, _key, beforePost) => { beforePost(); sent.push(request);
      return { run: { id: 'run_fixture', projectId: request.project, prompt: request.prompt, ref: request.ref, baseCommit: request.baseCommit,
        branch: request.targetBranch, deliveryMode: 'governed', state: 'running', ...respond(request) } }; } };
  const tracker = { observeProtection: async () => ({ name: 'main', protected: true, sha: a.preparation.source.base }), observeBranch: async () => a.preparation.source.head };
  const options = { ledger, workflowId, requestId: 'dispatch', client, tracker, bootstrapConfig: { nodePath: '/opt/node/bin/node', packageRoot: '/opt/gatereeve/package', leaseDirectory: '/opt/gatereeve/lease' }, mounts: async () => {} };
  return { options, sent, ledger, workflowId };
}

test('a coordinator-tagged dispatch POSTs only to a Warren that knows the coordinator and accepts only an acknowledged response', async t => {
  const full = { capabilities: { governedDelivery: true, coordinators: true } };
  const echo = request => ({ workflowId: request.workflowId, coordinatorId: request.coordinatorId });
  const old = await dispatchFixture(t, { instance: { capabilities: { governedDelivery: true } }, respond: echo });
  await assert.rejects(dispatchWarrenWorkflow(old.options), /does not advertise coordinators/u);
  assert.equal(old.sent.length, 0, 'refused before any POST');
  assert.equal(old.ledger.status(old.workflowId).lifecycle.pending, null, 'nothing reserved');
  const unknown = await dispatchFixture(t, { instance: full, coordinator: async () => ({ coordinator: { id: 'crd_zzzzzzzzzzzz' } }), respond: echo });
  await assert.rejects(dispatchWarrenWorkflow(unknown.options), /does not know coordinator/u);
  assert.equal(unknown.sent.length, 0);
  const ignored = await dispatchFixture(t, { instance: full, respond: () => ({}) });
  await assert.rejects(dispatchWarrenWorkflow(ignored.options), /does not carry coordinator/u);
  assert.equal(ignored.sent.length, 1, 'one POST; the mismatch is reconciled, never retried');
  const good = await dispatchFixture(t, { instance: full, respond: echo });
  const result = await dispatchWarrenWorkflow(good.options);
  assert.equal(result.state.active, 'run_fixture');
  assert.equal(good.sent[0].coordinatorId, CRD);
  assert.match(good.sent[0].workflowId, /^wf-[0-9a-f]{32}$/u);
});

test('dispatch refuses a prepared run whose report target a workload cannot serve, before admission', async t => {
  const local = await fixture(t, { report: { target: 't3:thread-1' } });
  await assert.rejects(requirePreparedReportRouting({ context: local.context, coordinatorId: CRD }), /Warren workload cannot send/u);
  const warren = await fixture(t, { report: { target: `warren:${CRD}` } });
  assert.equal(await requirePreparedReportRouting({ context: warren.context, coordinatorId: CRD }), CRD);
  await assert.rejects(requirePreparedReportRouting({ context: warren.context, coordinatorId: undefined }), /names no coordinator/u);
  await assert.rejects(requirePreparedReportRouting({ context: warren.context, coordinatorId: 'crd_zzzzzzzzzzzz' }), /names crd_zzzzzzzzzzzz/u);
  const none = await fixture(t);
  assert.equal(await requirePreparedReportRouting({ context: none.context, coordinatorId: CRD }), null);
});

test('warren.bind records an admitted coordinator and refuses a replay naming another; the bootstrap prompt states the steer rules', async t => {
  const f = await fixture(t, { report: { target: `warren:${CRD}` } });
  const managed = new CurrentCore(f.context, f.core.store, { warrenCheckpoint: { flush: async () => {}, sourceBindings: [] }, warrenReview: {} });
  const bind = (input, id) => managed.execute({ operation: 'warren.bind', input, operationId: id });
  const ids = { admissionId: 'sha256:' + 'a'.repeat(64), workflowId: 'wf-' + 'b'.repeat(32), preparationId: 'sha256:' + 'c'.repeat(64) };
  await assert.rejects(bind({ ...ids, coordinatorId: 'crd_bad' }, 'bad'), /Invalid Warren admission identity/u);
  await bind({ ...ids, coordinatorId: CRD }, 'bind');
  assert.equal((await f.core.state()).state.warren.coordinatorId, CRD);
  await assert.rejects(bind({ ...ids, coordinatorId: 'crd_zzzzzzzzzzzz' }, 'rebind'), /already bound to another Warren admission/u);
  await assert.rejects(bind(ids, 'rebind-none'), /already bound to another Warren admission/u);
  const prompt = managedWarrenBootstrap({ nodePath: '/opt/node/bin/node', packageRoot: '/opt/gatereeve/package', leaseDirectory: '/opt/gatereeve/lease' });
  const line = prompt.split('\n').find(item => item.includes('Warren steers'));
  assert.ok(line, 'the prompt names Warren steers');
  assert.match(line, /may carry Warren steers/u);
  assert.match(line, /The bootstrap records them/u);
  assert.match(line, /before acting on one, judge it against the fixed mandate with .* steer assess/u);
  assert.match(line, /is never applied/u);
  assert.match(line, /parked for the human \(run park\)/u);
});

test('a lost dispatch response is reconciled once and refused when the observed run lacks the admitted coordinator tag', async t => {
  const full = { capabilities: { governedDelivery: true, coordinators: true } };
  const fx = await dispatchFixture(t, { instance: full, respond: request => ({ workflowId: request.workflowId, coordinatorId: request.coordinatorId }) });
  let row = null;
  fx.options.client.dispatch = async (request, _key, beforePost) => { beforePost(); fx.sent.push(request);
    // Warren created the run but dropped the response, and (the regression this guards) lost the coordinator tag.
    row = { id: 'run_fixture', projectId: request.project, prompt: request.prompt, ref: request.ref, baseCommit: request.baseCommit,
      branch: request.targetBranch, deliveryMode: 'governed', state: 'running', workflowId: request.workflowId, coordinatorId: null };
    throw Error('Fixture lost response'); };
  fx.options.client.runs = async () => (row ? [row] : []);
  fx.options.client.run = async () => ({ run: row });
  await assert.rejects(dispatchWarrenWorkflow(fx.options), /lost response/u);
  await assert.rejects(dispatchWarrenWorkflow(fx.options), /does not carry coordinator crd_0123456789ab; reconcile without retry/u);
  assert.equal(fx.sent.length, 1, 'never a second POST');
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.active, null, 'the untagged run is not bound as the workload');
  row.coordinatorId = CRD;
  const reconciled = await dispatchWarrenWorkflow(fx.options);
  assert.equal(reconciled.state.active, 'run_fixture', 'the tagged run reconciles');
  assert.equal(fx.sent.length, 1);
});
