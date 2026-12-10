import './helpers/private-scratch.js';
// Issue #277: after a repin (#254) to a package with another planning
// policy, host finalization's Verification refused with "Current
// implementation authorization is required", because the run's retained
// spec-validation proof was rc.42's. Host finalization now records a fresh
// spec validation under the repin when the documents are unchanged.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { recordHostPreVerification, recordHostRetryContinuations } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { repinPlanningOperation } from '../../plugin-src/shared/resources/protocol/current/warren-repin-planning.js';
import { lifecycleOf } from './helpers/warren-host-park-fixture.js';
import { PLANNING_MISSING, ADMITTED, RC46, RC47, repinnedDelivery, hostCore, verify, publishHost } from './helpers/warren-repin-finalize-fixture.js';

const REFUSED = /Current implementation authorization is required/u;
const validations = async core => (await core.state()).events.filter(event => event.type === 'SPEC_VALIDATED');

test('reproduction: repinned to rc.46, finalization without a refresh refuses on the rc.42 planning proof alone (#277)', async t => {
  const fx = await repinnedDelivery(t);
  assert.equal(lifecycleOf(fx).packagePins.at(-1).package.version, '0.1.0-rc.46');
  const host = await hostCore(fx);
  await recordHostRetryContinuations(host.core, lifecycleOf(fx)); // finalization's step before #277
  const check = await host.core.check('implementation');
  assert.equal(check.allowed, false);
  assert.deepEqual(check.missing, PLANNING_MISSING, 'The retained planning proof is the only stale implementation input');
  await assert.rejects(verify(host.core), REFUSED);
});

test('repinned finalization refreshes the unchanged-document proof under the repin and passes Verification (#277)', async t => {
  const fx = await repinnedDelivery(t);
  const host = await hostCore(fx), operationId = repinPlanningOperation(lifecycleOf(fx));
  assert.match(operationId, /^repin-spec-validate-[0-9a-f]{16}$/u);
  await recordHostPreVerification(host.core, lifecycleOf(fx));
  const [, , refresh] = await validations(host.core);
  assert.equal(refresh.operation.id, operationId);
  const proof = await host.core.store.json(refresh.payload.proof);
  assert.equal(proof.passed, true); assert.equal(proof.binding.policy, 'planning-facts/3');
  assert.equal(proof.grandfathered, true, 'A spec validated under an earlier policy is grandfathered');
  assert.deepEqual((await host.core.check('implementation')).missing, []);
  const verification = await verify(host.core);
  assert.equal((await host.core.store.json(verification.event.payload.results[0])).outcome, 'PASS');
  const published = await publishHost(fx, host);
  assert.equal(published.state.hostFinalization.commit, fx.head);
  const count = (await host.core.state()).state.eventCount;
  await recordHostPreVerification(host.core, lifecycleOf(fx));
  assert.equal((await host.core.state()).state.eventCount, count, 'A repeated finalization records nothing new');
});

test('no refresh without a repin, with a current proof, or with a changed spec or design; each still decides as before (#277)', async t => {
  await t.test('no repin: nothing recorded, still refused', async st => {
    const fx = await repinnedDelivery(st, { repin: false }), host = await hostCore(fx);
    assert.equal(repinPlanningOperation(lifecycleOf(fx)), null);
    const before = (await validations(host.core)).length;
    await recordHostPreVerification(host.core, lifecycleOf(fx));
    assert.equal((await validations(host.core)).length, before);
    assert.deepEqual((await host.core.check('implementation')).missing, PLANNING_MISSING);
    await assert.rejects(verify(host.core), REFUSED);
  });
  for (const repin of [true, false]) await t.test(`current proof${repin ? '' : ' and no repin'}: nothing recorded, allowed`, async st => {
    const fx = await repinnedDelivery(st, { proof: null, repin }), host = await hostCore(fx);
    const before = (await validations(host.core)).length;
    await recordHostPreVerification(host.core, lifecycleOf(fx));
    assert.equal((await validations(host.core)).length, before);
    assert.deepEqual((await host.core.check('implementation')).missing, []);
    assert.equal((await host.core.store.json((await verify(host.core)).event.payload.results[0])).outcome, 'PASS');
  });
  for (const name of ['spec.md', 'design.md']) await t.test(`changed ${name}: nothing recorded, still refused`, async st => {
    const fx = await repinnedDelivery(st), host = await hostCore(fx);
    await writeFile(join(fx.f.home, name), `${await readFile(join(fx.f.home, name), 'utf8')}\nChanged after delivery.\n`);
    const before = (await validations(host.core)).length;
    await recordHostPreVerification(host.core, lifecycleOf(fx));
    assert.equal((await validations(host.core)).length, before);
    const check = await host.core.check('implementation');
    assert.equal(check.allowed, false);
    assert.ok(check.missing.includes('current specification validation'), check.missing.join('; '));
    await assert.rejects(verify(host.core), REFUSED);
  });
});

test('after two repins the refresh is recorded under the latest one (#277)', async t => {
  const fx = await repinnedDelivery(t, { repins: 2 }), pins = lifecycleOf(fx).packagePins;
  assert.deepEqual(pins.map(pin => pin.package.version), ['0.1.0-rc.46', '0.1.0-rc.47']);
  const host = await hostCore(fx), operationId = repinPlanningOperation(lifecycleOf(fx));
  assert.equal(operationId, `repin-spec-validate-${pins[1].inventoryDigest.slice(7, 23)}`);
  assert.notEqual(operationId, `repin-spec-validate-${pins[0].inventoryDigest.slice(7, 23)}`);
  await recordHostPreVerification(host.core, lifecycleOf(fx));
  assert.equal((await validations(host.core)).at(-1).operation.id, operationId);
  assert.equal((await publishHost(fx, host)).state.hostFinalization.commit, fx.head);
});

test('a spec the running validator rejects stops finalization before Verification and publishes nothing (#277)', async t => {
  const fx = await repinnedDelivery(t), host = await hostCore(fx);
  const { state } = await host.core.state(), get = host.core.store.get.bind(host.core.store);
  // The current parser can't read the validated bytes, even grandfathered.
  host.core.store.get = async ref => ref.hash === state.specValidation.spec.hash ? Buffer.from('# Unreadable specification\n') : get(ref);
  await assert.rejects(recordHostPreVerification(host.core, lifecycleOf(fx)), /Specification validation failed/u);
  const before = lifecycleOf(fx).checkpoint.checkpointId;
  await assert.rejects(publishHost(fx, host), /Unapproved host finalization event: VALIDATION_FAILED/u);
  assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
});

test('the operator finalizes only on the latest repin\'s package, before any refresh (#277)', async t => {
  const { finalizeWarrenOperator } = await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const fx = await repinnedDelivery(t, { repins: 2 }), lifecycle = lifecycleOf(fx);
  const host = pin => ({ config: { instanceId: 'fixture', projectId: 'prj_fixture', package: pin }, ledger: fx.ledger });
  for (const pin of [ADMITTED, RC46]) await assert.rejects(finalizeWarrenOperator({ host: host(pin), workflowId: fx.workflowId }),
    /Host project or pinned package differs from the admitted workflow/u, pin.version);
  assert.deepEqual(lifecycleOf(fx), lifecycle, 'Nothing is recorded');
  assert.equal(lifecycle.packagePin.version, RC47.version, 'Only the latest repin (rc.47) binds the operator');
});

test('finalizeWarrenHost records the pre-Verification step before its Verification (#277)', async () => {
  const source = await readFile(new URL('../../plugin-src/shared/resources/protocol/current/warren-finalize.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export async function finalizeWarrenHost('));
  const step = body.indexOf('await recordHostPreVerification(core,lifecycle);'), verification = body.indexOf("operation:'gate.execute'");
  assert.ok(step > 0 && verification > step, 'The step runs before the final Verification');
  assert.equal(body.includes('recordHostRetryContinuations('), false, 'The Retry continuations run only inside the step');
});
