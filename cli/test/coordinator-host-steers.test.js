import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runSteers, connectSteers, requireAssessedSteers } from '../../plugin-src/shared/resources/protocol/current/warren-steers.js';
import { bodyDigest } from '../../plugin-src/shared/resources/protocol/current/steers.js';

// Issue #267, host side: steers read when a workload connects and again
// before delivery is authorized, failing closed on every difference.
const WF = 'wf-' + 'a'.repeat(32);
const steer = (id, extra = {}) => ({ id, runId: 'run_1', sentAt: '2026-12-08T10:00:00.000Z', sender: { kind: 'operator', verification: 'asserted' },
  kind: 'guidance', kindSource: 'default', body: 'Keep it small.', questionId: null, workflowId: null, runWorkflowId: WF, disposition: 'delivered', ...extra });
function client({ runs = {}, steers = {}, fail = null } = {}) {
  const calls = [];
  return { calls, run: async id => ({ run: runs[id] ?? null }),
    steers: async id => { calls.push(id); if (fail) throw fail; return { steers: steers[id] ?? [] }; } };
}
const source = name => readFile(new URL(`../../plugin-src/shared/resources/protocol/current/${name}`, import.meta.url), 'utf8');

test('a Warren without steering is skipped; a foreign workflow tag, a failed read or a malformed record refuses', async () => {
  const c = client({ steers: { run_1: [steer('stc_0123456789ab')] } });
  assert.deepEqual(await runSteers(c, { id: 'run_1' }, WF), [], 'no workflowId key: no steering, no read');
  assert.deepEqual(c.calls, []);
  assert.equal((await runSteers(c, { id: 'run_1', workflowId: WF }, WF)).length, 1);
  assert.equal((await runSteers(c, { id: 'run_1', workflowId: null }, WF)).length, 1, 'a workload dispatched before the tag');
  await assert.rejects(runSteers(c, { id: 'run_1', workflowId: 'wf-' + 'b'.repeat(32) }, WF), /tagged with another workflow/u);
  await assert.rejects(runSteers(client({ steers: { run_1: [steer('stc_0123456789ab', { workflowId: 'wf-other' })] } }), { id: 'run_1', workflowId: WF }, WF), /another run or workflow/u);
  await assert.rejects(runSteers(client({ steers: { run_1: [steer('stc_0123456789ab', { runWorkflowId: 'wf-other' })] } }), { id: 'run_1', workflowId: WF }, WF), /another run or workflow/u);
  await assert.rejects(runSteers(client({ steers: { run_1: [steer('stc_0123456789ab', { runId: 'run_2' })] } }), { id: 'run_1', workflowId: WF }, WF), /another run or workflow/u);
  await assert.rejects(runSteers(client({ steers: { run_1: [steer('stc_bad')] } }), { id: 'run_1', workflowId: WF }, WF), /stc_ ID/u);
  await assert.rejects(runSteers(client({ fail: Object.assign(new Error('Warren GET /runs/run_1/steers returned HTTP 503'), { status: 503 }) }), { id: 'run_1', workflowId: WF }, WF), /HTTP 503/u);
  await assert.rejects(runSteers({ steers: async () => ({}) }, { id: 'run_1', workflowId: WF }, WF), /steer-list contract/u);
  assert.deepEqual(await connectSteers(c, { id: 'run_1', workflowId: WF }, WF), { runId: 'run_1', steers: [{ ...steer('stc_0123456789ab'), principal: undefined }].map(({ principal: _p, ...rest }) => rest) });
});

const lifecycle = { workloads: [{ runId: 'run_0' }, { runId: 'run_1' }] };
const runs = { run_0: { id: 'run_0', workflowId: WF }, run_1: { id: 'run_1', workflowId: WF } };
const observedState = (steers, assessments) => ({ observedSteers: steers, steerAssessments: assessments });
const assessed = (item, extra = {}) => ({ steerId: item.id, kind: item.kind, bodyDigest: bodyDigest(item.body), assessment: 'in-mandate', settled: true, ...extra });

test('delivery is refused unless every delivered steer of every workload is observed unchanged and assessed', async () => {
  const s0 = steer('stc_0123456789ab', { runId: 'run_0' }), s1 = steer('stc_1123456789ab');
  const both = client({ runs, steers: { run_0: [s0], run_1: [s1] } });
  const check = (c, state) => requireAssessedSteers({ client: c, admission: { workflowId: WF }, lifecycle, state });
  await check(client({ runs }), observedState([], []));
  await check(client({ runs, steers: { run_1: [steer('stc_2123456789ab', { disposition: 'refused', kind: 'scope-change' }), steer('stc_3123456789ab', { disposition: 'failed' })] } }), observedState([], []));
  await check(both, observedState([s0, s1], [assessed(s0), assessed(s1)]));
  await check(client({ runs, steers: { run_0: [{ ...s0, body: 'Keep it small.  \n' }], run_1: [s1] } }), observedState([s0, s1], [assessed(s0), assessed(s1)]));
  await assert.rejects(check(both, observedState([s1], [assessed(s1)])), /stc_0123456789ab delivered to run run_0 was not observed unchanged/u);
  await assert.rejects(check(client({ runs, steers: { run_0: [{ ...s0, body: 'Rewrite everything.' }], run_1: [s1] } }), observedState([s0, s1], [assessed(s0), assessed(s1)])), /was not observed unchanged/u);
  await assert.rejects(check(both, observedState([s0, s1], [assessed(s0)])), /stc_1123456789ab delivered to run run_1 is not assessed/u);
  await assert.rejects(check(both, observedState([s0, s1], [assessed(s0), assessed(s1, { assessment: 'scope-change', settled: false })])), /scope change the human has not answered/u);
  await assert.rejects(check(client({ runs: { ...runs, run_1: { id: 'run_1', workflowId: 'wf-' + 'c'.repeat(32) } } }), observedState([], [])), /tagged with another workflow/u);
  await assert.rejects(check(client({ runs: { run_0: runs.run_0, run_1: { id: 'run_9', workflowId: WF } } }), observedState([], [])), /different run/u);
  await check(client({ runs: { run_0: { id: 'run_0' }, run_1: { id: 'run_1' } }, steers: { run_0: [s0] } }), observedState([], []));
});

test('the host wiring reads steers at connection and checks them before any delivery intent is reserved', async () => {
  const controller = await source('warren-controller.js');
  const connect = controller.slice(controller.indexOf('export async function connectWarrenWorkflow'), controller.indexOf('export async function advanceWarrenWorkflow'));
  assert.match(connect, /const steers=await connectSteers\(client,run,admission\.workflowId\);/u);
  assert.match(connect, /\.\.\.\(steers\.steers\.length\?\{steers\}:\{\}\)/u, 'the steers ride in the bootstrap scope');
  const host = await source('warren-delivery-host.js');
  const live = host.slice(host.indexOf('export async function qualifyLiveWarrenDelivery'), host.indexOf('export async function authorizeWarrenHandoff'));
  assert.match(live, /await requireAssessedSteers\(\{client,admission,lifecycle,state:project\(await store\.events\(p\.authority\.runId\)\)\}\);/u);
  const authorize = host.slice(host.indexOf('export async function authorizeWarrenHandoff'));
  assert.ok(authorize.indexOf('qualifyLiveWarrenDelivery(options)') < authorize.indexOf('ledger.reserveDelivery('), 'qualification, with the steer check, precedes the reserved intent');
  const bootstrap = await source('warren-bootstrap.js');
  assert.match(bootstrap, /operation:'steer\.observe',operationId:'warren-steers-'\+identity\(scope\.steers\)\.slice\(7,39\),input:scope\.steers/u);
  assert.equal((bootstrap.match(/await observe\(\);/gu) ?? []).length, 2, 'both bootstrap paths record the steers after binding');
  assert.match(bootstrap, /\.\.\.\(admission\.coordinatorId===undefined\?\{\}:\{coordinatorId:admission\.coordinatorId\}\)\}\);/u, 'the admission rebuild carries the coordinator');
});
