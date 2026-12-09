import './helpers/private-scratch.js';
// Issue #277: the host final checkpoint accepts a SPEC_VALIDATED in the host
// suffix only as the repinned workflow's unchanged-document refresh: one
// event, under the latest repin's operation, for the documents the run had
// validated, with a passing proof the host's own validator reproduces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { validatePlanning } from '../../plugin-src/shared/resources/protocol/current/planning.js';
import { recordHostPreVerification, recordHostRetryContinuations } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { repinPlanningOperation, assertHostPlanningRefresh } from '../../plugin-src/shared/resources/protocol/current/warren-repin-planning.js';
import { lifecycleOf } from './helpers/warren-host-park-fixture.js';
import { repinnedDelivery, hostCore, publishHost } from './helpers/warren-repin-finalize-fixture.js';

const UNAPPROVED = /Unapproved host finalization event: SPEC_VALIDATED/u;

// A SPEC_VALIDATED the host writes directly; `change` and `proofChange`
// alter it, `operationId` replaces the repin's.
async function appendRefresh(fx, host, { change = payload => payload, proofChange = proof => proof, operationId } = {}) {
  const { state } = await host.core.state();
  const body = (await host.core.store.get(state.specValidation.spec)).toString();
  const proof = proofChange(await validatePlanning(body, { grandfathered: true }));
  const ref = await host.core.store.putJson({ ...proof, runId: state.runId });
  const payload = change({ spec: state.specValidation.spec, design: state.specValidation.design, proof: ref });
  const id = operationId ?? repinPlanningOperation(lifecycleOf(fx)) ?? 'repin-spec-validate-0000000000000000';
  await host.core.append(state, 'SPEC_VALIDATED', payload, { id, hash: identity(payload) });
}

async function prepared(t, options) {
  const fx = await repinnedDelivery(t, options), host = await hostCore(fx);
  await recordHostRetryContinuations(host.core, lifecycleOf(fx));
  return { fx, host };
}

test('a directly written refresh that matches the rule publishes (control for the refusals below) (#277)', async t => {
  const { fx, host } = await prepared(t);
  await appendRefresh(fx, host);
  const published = await publishHost(fx, host);
  assert.equal(published.state.hostFinalization.commit, fx.head);
});

// Each case writes one SPEC_VALIDATED the rule refuses.
const cases = [
  ['under another operation ID', (fx, host) => appendRefresh(fx, host, { operationId: 'host-chosen-validation' })],
  ['through spec.validate under another operation ID', (fx, host) => host.core.execute({ operation: 'spec.validate', operationId: 'host-chosen-validation' })],
  ['for other documents', async (fx, host) => {
    const plan = await host.core.store.capture('plan.md');
    await appendRefresh(fx, host, { change: payload => ({ ...payload, spec: plan }) });
  }],
  ['with another design', async (fx, host) => {
    const plan = await host.core.store.capture('plan.md');
    await appendRefresh(fx, host, { change: payload => ({ ...payload, design: plan }) });
  }],
  ['with an extra payload field', (fx, host) => appendRefresh(fx, host, { change: payload => ({ ...payload, authority: { kind: 'human-confirmed' } }) })],
  ['with a proof the host validator does not reproduce', (fx, host) => appendRefresh(fx, host, { proofChange: proof => ({ ...proof, grandfathered: false }) })],
  ['with changed facts', (fx, host) => appendRefresh(fx, host, { proofChange: proof => ({ ...proof, facts: { ...proof.facts, acceptance: [] } }) })],
  ['with a failed proof', (fx, host) => appendRefresh(fx, host, { proofChange: proof => ({ ...proof, passed: false }) })],
  ['with another guardId', (fx, host) => appendRefresh(fx, host, { proofChange: proof => ({ ...proof, guardId: 'spec.validation.other' }) })],
  ['with another binding', (fx, host) => appendRefresh(fx, host, { proofChange: proof => ({ ...proof, binding: { ...proof.binding, parser: `sha256:${'0'.repeat(64)}` } }) })],
  ['with another exitCode', (fx, host) => appendRefresh(fx, host, { proofChange: proof => ({ ...proof, exitCode: 2 }) })],
  ['a second one after the refresh', async (fx, host) => {
    await recordHostPreVerification(host.core, lifecycleOf(fx));
    await appendRefresh(fx, host, { operationId: `${repinPlanningOperation(lifecycleOf(fx))}-again` });
  }],
];

test('the host final checkpoint refuses every other SPEC_VALIDATED and publishes nothing (#277)', async t => {
  for (const [name, write] of cases) await t.test(name, async st => {
    const { fx, host } = await prepared(st);
    await write(fx, host);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publishHost(fx, host), UNAPPROVED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
  await t.test('under an earlier repin\'s operation ID', async st => {
    const { fx, host } = await prepared(st, { repins: 2 }), [first] = lifecycleOf(fx).packagePins;
    await appendRefresh(fx, host, { operationId: `repin-spec-validate-${first.inventoryDigest.slice(7, 23)}` });
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publishHost(fx, host), UNAPPROVED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before);
  });
  await t.test('when the earlier proof was current', async st => {
    const { fx, host } = await prepared(st, { proof: null });
    await appendRefresh(fx, host);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publishHost(fx, host), UNAPPROVED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
  await t.test('without any repin', async st => {
    const { fx, host } = await prepared(st, { repin: false });
    await appendRefresh(fx, host);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publishHost(fx, host), UNAPPROVED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
});

test('the rule also requires the documents the delivered candidate pinned (#277)', async t => {
  const { fx, host } = await prepared(t);
  await recordHostPreVerification(host.core, lifecycleOf(fx));
  const { events } = await host.core.state(), store = host.core.store, lifecycle = lifecycleOf(fx);
  const start = lifecycle.checkpoint.histories[fx.opts.runId].length, candidate = await store.json(fx.proofPin.candidate);
  await assertHostPlanningRefresh(events, start, lifecycle, store, candidate);
  const plan = await store.capture('plan.md');
  for (const name of ['spec.md', 'design.md'])
    await assert.rejects(assertHostPlanningRefresh(events, start, lifecycle, store, { ...candidate, requirements: { ...candidate.requirements, [name]: plan } }), UNAPPROVED, name);
});
