import './helpers/private-scratch.js';
// Issue #260: Warren host finalization records a park answered on an already
// delivered PR (Retry, or a follow-up answer) in the run and publishes it in
// the host final checkpoint. A continuation or human follow-up decision that
// does not match an answered park in the host ledger is still refused.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { retainWarrenHostFinalCheckpoint } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { parkRetryContinuations } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { recordPark, recordAnswer, recordEffect } from '../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { resumer } from '../../plugin-src/shared/resources/protocol/current/warren-sweep-host.js';
import { recordFollowUps, followUpRecords, followUpSummary } from '../../plugin-src/shared/resources/protocol/current/follow-ups.js';
import { fixture, branchWith, candidate } from './helpers/lightweight-fixture.js';
import { deliveredHostLedger } from './helpers/warren-host-final-fixture.js';

const AT = '2026-12-07T17:50:00Z';
const PARK = identity('delivered-pr-park'), parkId = PARK;
const tag = PARK.slice(7, 23);
const answerAuthority = { kind: 'human-confirmed', instruction: 'Retry', context: `Warren question q1 answer revision 1 at ${AT} on Warren fixture by operator; park ${parkId}` };
const RETRY = { id: 'retry', label: 'Retry', authorizes: { kind: 'retry' } };
const UNAPPROVED = /Unapproved host finalization event: RESUMED/u;

// A delivered FEATURE whose workload parked (goal.park left PARKED in the
// run) before the frozen handoff; `before` adds run records ahead of it.
async function delivered(t, before = async () => {}) {
  // A canonical remote gives the run the store key a GitHub admission names;
  // each delivered run gets its own run-store root, since that key repeats.
  const previous = process.env.GATEREEVE_RUN_STORE_ROOT;
  const stores = await mkdtemp(join(tmpdir(), 'gatereeve-host-park-'));
  process.env.GATEREEVE_RUN_STORE_ROOT = join(stores, 'run-stores');
  t.after(async () => { process.env.GATEREEVE_RUN_STORE_ROOT = previous; await rm(stores, { recursive: true, force: true }); });
  const f = await fixture(t, { canonicalRemote: true });
  await git(f.repo, ['config', `url.${join(f.root, 'host.git')}.insteadOf`, 'https://github.com/fixture/project.git']);
  const head = await branchWith(f, 'feature', 'export const answer = 42;\n');
  await candidate(f, 'FEATURE', head);
  const { state } = await f.core.state();
  const parked = { pr: { repository: 'app', number: 12 }, blockers: ['External blocker'], evidence: ['Fixture'] };
  await f.core.append(state, 'PARKED', parked, { id: 'workload-park', hash: identity(parked) });
  await before(f);
  const fx = await deliveredHostLedger(t, f, { head, handoff: { outcomes: [] } });
  return { ...fx, f, head };
}
// The sweep's answer path: record the park, the answer, and the effect the
// real resumer returns for this delivered PR, with the answer's authority.
async function answer(fx, option, { fragment = option.authorizes, effect: given = null, authority = answerAuthority, parkId = PARK } = {}) {
  recordPark(fx.ledger, fx.workflowId, { parkId, cause: 'external', options: [option] }, AT);
  recordAnswer(fx.ledger, fx.workflowId, { parkId, key: parkId, answer: { optionId: option.id, questionId: 'q1', revision: 1 } });
  if (given === false) return;
  const effect = given ?? await resumer({ ledger: fx.ledger }, { observeBlocked: async () => null })({ workflowId: fx.workflowId, park: { parkId }, fragment,
    answer: { authority, remedy: 'Fixture remedy' } });
  recordEffect(fx.ledger, fx.workflowId, { parkId, effect: { ...effect, authority } });
}
const lifecycleOf = fx => fx.ledger.status(fx.workflowId).lifecycle;
const resume = (fx, operationId, authority = answerAuthority) => fx.f.core.execute({ operation: 'run.continue', operationId, input: { authority } });
async function publish(fx, operationId) {
  return retainWarrenHostFinalCheckpoint({ ledger: fx.ledger, root: fx.root, workflowId: fx.workflowId, operationId,
    prior: lifecycleOf(fx).checkpoint.checkpointId, proof: fx.proofPin, checkpoint: await fx.exportNow() });
}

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

test('the finalization step replays its Retry continuation and records nothing new (#260)', async t => {
  const { recordHostRetryContinuations } = await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const fx = await delivered(t);
  await answer(fx, RETRY);
  await recordHostRetryContinuations(fx.f.core, lifecycleOf(fx));
  await publish(fx, 'host-ci-park-retry');
  const count = (await fx.f.core.state()).state.eventCount;
  await recordHostRetryContinuations(fx.f.core, lifecycleOf(fx));
  assert.equal((await fx.f.core.state()).state.eventCount, count, 'A repeated finalization replays the same operation');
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

// Two high pre-existing follow-ups have no policy default: only a human answer
// decides them. The answer lists the first.
async function followUpDelivered(t) {
  let ids;
  const fx = await delivered(t, async f => {
    const finding = vulnId => ({ repository: 'app', manifest: 'package-lock.json', vulnId, package: 'fixture', version: '1.0.0', severity: 'high', title: 'Fixture vulnerability' });
    ids = await recordFollowUps(f.core, { origin: { kind: 'dependency-scan' }, findings: [finding('SNYK-JS-FIXTURE-1'), finding('SNYK-JS-FIXTURE-2')] });
  });
  const option = { id: 'accept-risk', label: 'Accept the risk', authorizes: { kind: 'accept-risk', followUps: [ids[0]] } };
  return { fx, ids, option };
}
const summary = async fx => followUpSummary(await followUpRecords(fx.f.core));
const LATER = identity('later-delivered-pr-park');
const laterAuthority = { ...answerAuthority, instruction: 'Accept the risk: reviewed again', context: `Warren question q2 answer revision 1 at ${AT}; park ${LATER}` };

test('a follow-up answer on a delivered PR finalizes with its RESUMED and human decision (#260)', async t => {
  const { applyHostFollowUpAnswer } = await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const { fx, ids, option } = await followUpDelivered(t);
  await answer(fx, option);
  assert.equal(lifecycleOf(fx).parks[0].effect.finalization, true);
  const followUps = await summary(fx);
  assert.deepEqual(followUps.undecided, ids);
  assert.equal(await applyHostFollowUpAnswer(fx.f.core, lifecycleOf(fx), { operation: 'host-ci-fixture', followUps, pr: 12, repository: 'app' }), true);
  const events = (await fx.f.core.state()).events;
  assert.deepEqual(events.slice(-2).map(event => [event.type, event.operation.id]),
    [['RESUMED', `park-followup-continue-${tag}`], ['FOLLOW_UP_DECIDED', `host-ci-fixture-park-${tag}`]]);
  assert.deepEqual(events.at(-1).payload.authority, answerAuthority);
  const published = await publish(fx, 'host-ci-park-decided');
  assert.equal(published.state.hostFinalization.commit, fx.head);
  assert.deepEqual((await summary(fx)).undecided, [ids[1]], 'Only the answered follow-up is decided');
  assert.equal(await applyHostFollowUpAnswer(fx.f.core, lifecycleOf(fx), { operation: 'host-ci-fixture', followUps: await summary(fx), pr: 12, repository: 'app' }), false,
    'A decided answer is not applied again');
});

test('with several answered follow-up parks, finalization applies and accepts only the latest (#260)', async t => {
  const { applyHostFollowUpAnswer } = await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const { fx, option } = await followUpDelivered(t);
  await answer(fx, option);
  await answer(fx, option, { parkId: LATER, authority: laterAuthority });
  assert.equal(await applyHostFollowUpAnswer(fx.f.core, lifecycleOf(fx), { operation: 'host-ci-fixture', followUps: await summary(fx), pr: 12, repository: 'app' }), true);
  const events = (await fx.f.core.state()).events;
  assert.equal(events.at(-2).operation.id, `park-followup-continue-${LATER.slice(7, 23)}`);
  assert.deepEqual(events.at(-1).payload.authority, laterAuthority);
  await publish(fx, 'host-ci-park-decided');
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
    await assert.rejects(publish(fx, 'host-ci-unapproved'), /Only existing scoped follow-up defaults or the answered park decision/u);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
  await t.test('a decision without an answered follow-up park', async st => {
    const { fx, ids } = await followUpDelivered(st);
    await decide(fx, [ids[0]], 'accept-risk', answerAuthority);
    const before = lifecycleOf(fx).checkpoint.checkpointId;
    await assert.rejects(publish(fx, 'host-ci-unapproved'), /Only existing scoped follow-up defaults or the answered park decision/u);
    assert.equal(lifecycleOf(fx).checkpoint.checkpointId, before, 'Nothing is published');
  });
});
