import './helpers/private-scratch.js';
// Issue #260: Warren host finalization records a Retry answered on a park of
// an already delivered PR in the run and publishes it in the host final
// checkpoint. A RESUMED that no answered park in the host ledger authorizes
// is still refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { parkRetryContinuations } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { PARK, LATER, tagOf, answerAuthority, laterAuthority, RETRY, delivered, answer, lifecycleOf, resume, publish } from './helpers/warren-host-park-fixture.js';

const tag = tagOf(PARK);
const UNAPPROVED = /Unapproved host finalization event: RESUMED/u;

test('a Retry answered on a delivered PR finalizes: its RESUMED is published and the park cleared (#260)', async t => {
  const fx = await delivered(t);
  await answer(fx, RETRY);
  assert.equal(lifecycleOf(fx).parks[0].effect.deliveredRetry, true);
  // Exactly what host finalization runs before its final Verification.
  for (const retry of parkRetryContinuations(lifecycleOf(fx)))
    await fx.f.core.execute({ operation: 'run.continue', operationId: retry.operationId, input: { authority: retry.authority } });
  assert.equal((await fx.f.core.state()).state.park, null, 'The answer clears the workload park');
  const published = await publish(fx, 'host-ci-park-retry');
  assert.equal(published.state.hostFinalization.commit, fx.head);
  const histories = published.state.checkpoint.histories[fx.opts.runId];
  assert.equal(histories.length, fx.locked.state.checkpoint.histories[fx.opts.runId].length + 1);
  const events = (await fx.f.core.state()).events;
  assert.deepEqual(events.at(-1).payload, { authority: answerAuthority });
  assert.equal(events.at(-1).operation.id, `park-retry-continue-${tag}`);
});

test('the finalization step records every answered Retry once and replays on a repeat (#260)', async t => {
  const { recordHostRetryContinuations } = await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const fx = await delivered(t);
  await answer(fx, RETRY);
  await answer(fx, RETRY, { parkId: LATER, authority: laterAuthority });
  await recordHostRetryContinuations(fx.f.core, lifecycleOf(fx));
  const resumed = (await fx.f.core.state()).events.filter(event => event.type === 'RESUMED');
  assert.deepEqual(resumed.map(event => [event.operation.id, event.payload]),
    [[`park-retry-continue-${tag}`, { authority: answerAuthority }], [`park-retry-continue-${tagOf(LATER)}`, { authority: laterAuthority }]]);
  const published = await publish(fx, 'host-ci-park-retry');
  assert.equal(published.state.hostFinalization.commit, fx.head);
  const count = (await fx.f.core.state()).state.eventCount;
  await recordHostRetryContinuations(fx.f.core, lifecycleOf(fx));
  assert.equal((await fx.f.core.state()).state.eventCount, count, 'A repeated finalization replays the same operations');
});

test('a later Retry answer publishes after an earlier one under the same Verification operation (#260 review codex/F1)', async t => {
  const { recordHostRetryContinuations, hostPublicationOperation } = await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const fx = await delivered(t), step = 'host-ci-fixture-park-retry';
  await answer(fx, RETRY);
  await recordHostRetryContinuations(fx.f.core, lifecycleOf(fx));
  await publish(fx, hostPublicationOperation(step, lifecycleOf(fx).checkpoint.checkpointId));
  await answer(fx, RETRY, { parkId: LATER, authority: laterAuthority });
  await recordHostRetryContinuations(fx.f.core, lifecycleOf(fx));
  const before = lifecycleOf(fx).checkpoint.checkpointId;
  const published = await publish(fx, hostPublicationOperation(step, before));
  assert.notEqual(published.state.checkpoint.checkpointId, before);
  assert.equal((await fx.f.core.state()).events.at(-1).operation.id, `park-retry-continue-${tagOf(LATER)}`);
});

test('host finalization still refuses a RESUMED that no answered park in the host ledger authorizes (#260)', async t => {
  const other = { ...answerAuthority, instruction: 'Retry everything' };
  const cases = [
    ['another authority under the Retry operation', fx => answer(fx, RETRY), fx => resume(fx, `park-retry-continue-${tag}`, other)],
    ['the answer authority under another operation', fx => answer(fx, RETRY), fx => resume(fx, 'host-chosen-continue')],
    ['an answer whose effect is not yet recorded', fx => answer(fx, RETRY, { effect: false }), fx => resume(fx, `park-retry-continue-${tag}`)],
    ['an answer whose effect started a workload', fx => answer(fx, RETRY, { effect: { kind: 'retry', summary: 'Continuation dispatched', coordinate: true } }),
      fx => resume(fx, `park-retry-continue-${tag}`)],
    ['no park at all', async () => {}, fx => resume(fx, `park-retry-continue-${tag}`)],
    ['a follow-up continuation of an answer superseded by a later one', async fx => {
      const option = { id: 'accept-risk', label: 'Accept the risk', authorizes: { kind: 'accept-risk', followUps: ['fixture-follow-up'] } };
      await answer(fx, option);
      await answer(fx, option, { parkId: LATER, authority: laterAuthority });
    }, fx => resume(fx, `park-followup-continue-${tag}`)],
    ['the answer authority and operation with another payload field', fx => answer(fx, RETRY), async fx => {
      const { state } = await fx.f.core.state(), payload = { authority: answerAuthority, note: 'Also skip verification' };
      await fx.f.core.append(state, 'RESUMED', payload, { id: `park-retry-continue-${tag}`, hash: identity(payload) });
    }],
  ];
  for (const [name, setup, write] of cases) await t.test(name, async st => {
    const fx = await delivered(st);
    await setup(fx);
    await write(fx);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publish(fx, 'host-ci-unapproved'), UNAPPROVED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
});
