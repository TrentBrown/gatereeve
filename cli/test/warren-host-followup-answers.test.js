import './helpers/private-scratch.js';
// Issue #260: a follow-up answer (Accept risk or New work) given on a park of
// an already delivered PR is applied at Warren host finalization with its
// RESUMED and human decision, and published in the host final checkpoint. A
// human follow-up decision the answer does not authorize is still refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyHostFollowUpAnswer, hostPublicationOperation } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { PARK, LATER, tagOf, answerAuthority, laterAuthority, followUpDelivered, answer, lifecycleOf, publish, summary } from './helpers/warren-host-park-fixture.js';

const tag = tagOf(PARK);
const REFUSED = /Only existing scoped follow-up defaults or the answered park decision/u;
const apply = async fx => applyHostFollowUpAnswer(fx.f.core, lifecycleOf(fx), { operation: 'host-ci-fixture', followUps: await summary(fx), pr: 12, repository: 'app' });

for (const kind of ['accept-risk', 'new-work']) test(`a ${kind} answer on a delivered PR finalizes with its RESUMED and human decision (#260)`, async t => {
  const { fx, ids, option, filed } = await followUpDelivered(t, kind);
  await answer(fx, option);
  assert.equal(lifecycleOf(fx).parks[0].effect.finalization, true);
  assert.deepEqual((await summary(fx)).undecided, ids);
  assert.equal(await apply(fx), true);
  const events = (await fx.f.core.state()).events;
  assert.deepEqual(events.slice(-2).map(event => [event.type, event.operation.id]),
    [['RESUMED', `park-followup-continue-${tag}`], ['FOLLOW_UP_DECIDED', `host-ci-fixture-park-${tag}`]]);
  assert.deepEqual(events.at(-2).payload, { authority: answerAuthority });
  assert.deepEqual(events.at(-1).payload.authority, answerAuthority);
  assert.deepEqual(events.at(-1).payload.decisions.map(row => [row.id, row.decision]), [[ids[0], kind]]);
  assert.equal(filed.length, kind === 'new-work' ? 1 : 0, 'Only New work files an issue');
  const published = await publish(fx, 'host-ci-park-decided');
  assert.equal(published.state.hostFinalization.commit, fx.head);
  assert.deepEqual((await summary(fx)).undecided, [ids[1]], 'Only the answered follow-up is decided');
  const count = (await fx.f.core.state()).state.eventCount, issues = filed.length;
  assert.equal(await apply(fx), false, 'A decided answer is not applied again');
  assert.equal((await fx.f.core.state()).state.eventCount, count, 'A repeat records no event');
  assert.equal(filed.length, issues, 'A repeat files no issue');
});

test('with several answered follow-up parks, finalization applies and accepts only the latest (#260)', async t => {
  const { fx, option } = await followUpDelivered(t);
  await answer(fx, option);
  await answer(fx, option, { parkId: LATER, authority: laterAuthority });
  assert.equal(await apply(fx), true);
  const events = (await fx.f.core.state()).events;
  assert.equal(events.at(-2).operation.id, `park-followup-continue-${tagOf(LATER)}`);
  assert.deepEqual(events.at(-1).payload.authority, laterAuthority);
  await publish(fx, 'host-ci-park-decided');
});

test('a later follow-up answer publishes after an earlier one under the same Verification operation (#260 review codex/F1)', async t => {
  const { fx, ids, option } = await followUpDelivered(t);
  const step = 'host-ci-fixture-park-decided';
  await answer(fx, option);
  assert.equal(await apply(fx), true);
  // A step-only identity, as the flush used before, publishes the first batch...
  await publish(fx, step);
  await answer(fx, { ...option, authorizes: { ...option.authorizes, followUps: [ids[1]] } }, { parkId: LATER, authority: laterAuthority });
  assert.equal(await apply(fx), true);
  // ...but is refused for the next one; the generation-bound identity publishes it.
  const before = lifecycleOf(fx).checkpoint.checkpointId;
  await assert.rejects(publish(fx, step), /Lifecycle operation identity reused for different input/u);
  const published = await publish(fx, hostPublicationOperation(step, before));
  assert.notEqual(published.state.checkpoint.checkpointId, before);
  assert.deepEqual((await summary(fx)).undecided, [], 'Both answers are decided');
});

test('host finalization refuses a human follow-up decision the answer does not authorize (#260)', async t => {
  const other = { ...answerAuthority, instruction: 'Accept every risk' };
  const decide = (fx, ids, decision, authority, pr = { pr: 12, prRepository: 'app' }) => fx.f.core.execute({ operation: 'followup.decide', operationId: 'host-decide',
    input: { followUps: ids, decision, reason: 'Fixture decision', authority, ...pr } });
  const cases = [
    ['another human authority', (fx, ids) => decide(fx, [ids[0]], 'accept-risk', other)],
    ['another decision kind', (fx, ids) => decide(fx, [ids[0]], 'reject', answerAuthority)],
    ['a follow-up the answer does not list', (fx, ids) => decide(fx, ids, 'accept-risk', answerAuthority)],
    ['no PR number', (fx, ids) => decide(fx, [ids[0]], 'accept-risk', answerAuthority, {})],
    ['an earlier answer superseded by a later one', async (fx, ids, option) => {
      await answer(fx, option, { parkId: LATER, authority: laterAuthority });
      await decide(fx, [ids[0]], 'accept-risk', answerAuthority);
    }],
  ];
  for (const [name, write] of cases) await t.test(name, async st => {
    const { fx, ids, option } = await followUpDelivered(st);
    await answer(fx, option);
    await write(fx, ids, option);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publish(fx, 'host-ci-unapproved'), REFUSED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
  await t.test('a decision without an answered follow-up park', async st => {
    const { fx, ids } = await followUpDelivered(st);
    await decide(fx, [ids[0]], 'accept-risk', answerAuthority);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publish(fx, 'host-ci-unapproved'), REFUSED);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
});
