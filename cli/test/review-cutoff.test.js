import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { roundStatus } from '../../plugin-src/shared/resources/protocol/current/round-status.js';
import { test } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CurrentCore, project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { assertRoundOpen, ROUND_POLICY } from '../../plugin-src/shared/resources/protocol/current/round-policy.js';
import { fixture, human, evaluator, reviewConfig } from './helpers/lightweight-fixture.js';
import { selection } from './helpers/paired-review-fixture.js';
import { revise, reviewers, seedRounds } from './helpers/round-fixture.js';

const scope = async (f, name = 'slice') => (await f.request('status')).rounds.scopes.find(row => row.scope === name);
const answer = (f, row, choice = 'continue') => f.request('human.decide', { kind: 'review-rounds', reviewScope: row.scope,
  choice, subject: row.prompt.subject, authority: { ...human, instruction: row.prompt.question + ' ' + choice },
  reason: 'Review scope decision', consequences: 'Only the requested round or a new scope' });
const individual = { gates: ['review'], configuration: reviewConfig };
async function late(t, count) {
  const f = await fixture(t);
  await revise(f, { 'app.js': 'export const answer = 42;\n' }, 'start');
  await f.request('review.select', selection(), 'selection');
  await seedRounds(f, count);
  return f;
}
async function seedPlanning(f, count) {
  for (let i = 1; i <= count; i++) {
    const { state } = await f.core.state();
    const roundPolicy = { policy: ROUND_POLICY, scope: 'planning:brief', revision: identity({ i }) };
    await f.core.append(state, 'ROUND_COUNTED', { roundPolicy }, { id: 'seed-plan-' + i, hash: identity(roundPolicy) });
  }
}

test('old broad approval does not spend another round on upgrade, in every autonomy', () => {
  for (const autonomy of ['supervised', 'delegated', 'mandated', 'goal']) {
    const events = [{ type: 'STARTED', payload: { optionalGates: [], dials: { autonomy: { value: autonomy } } } }];
    for (let i = 1; i <= 54; i++) {
      events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope: 'feature-final', revision: String(i) } } });
      if (i === 6) events.push({ type: 'DECIDED', payload: { kind: 'review-rounds', reviewScope: 'feature-final', round: 6, choice: 'continue' } });
      if (i === 10) assert.throws(() => assertRoundOpen(project(events), 'feature-final', '11', autonomy === 'goal'));
    }
    const state = project(events);
    for (const revision of ['54', '55']) assert.throws(() => assertRoundOpen(state, 'feature-final', revision, autonomy === 'goal'), /hard ceiling 12/);
    assert.equal(roundStatus(state).scopes[0].remaining, 0);
    assert.equal(roundStatus(state).scopes[0].handBack, null, 'the authorized result remains eligible');
    assert.doesNotThrow(() => assertRoundOpen(state, 'slice', '1'));
  }
});

test('distinct prompts for 11 and 12, clean final result, stale answers and concurrent requests after restart', async t => {
  const f = await late(t, 10);
  const first = await scope(f);
  await answer(f, first);
  reviewers(f);
  await f.request('review.execute', {}, 'eleven');
  await assert.rejects(answer(f, first), /Stale/);
  await revise(f, { 'app.js': 'export const answer = 42; // final\n' }, 'last');
  await assert.rejects(f.request('review.execute', {}), /round 12 only/);
  await assert.rejects(f.request('gate.execute', individual), /round 12 only/);
  await answer(f, await scope(f));
  await f.request('review.execute', {}, 'twelve');
  const { state } = await f.core.state();
  const pair = await boundaryReviews(f.core, state, await f.core.store.json(state.candidate));
  assert.equal(pair.outcome, 'PASS', pair.summary);
  const final = await scope(f);
  assert.equal(final.round, 12);
  assert.equal(final.remaining, 0);
  assert.deepEqual(final.prompt.choices, ['split', 'redesign']);
  assert.deepEqual(final.recent.map(row => row.blocking), [0, 0]);
  await assert.rejects(answer(f, final), /hard ceiling/);
  const reopened = await CurrentCore.at(f.context);
  await assert.rejects(reopened.execute({ operation: 'run.start', input: { runId: 'fresh', implementers: ['another'] } }), /already exists/);
  const calls = reviewers({ core: reopened });
  const again = (operation, input = {}) => reopened.execute({ operation, input });
  await Promise.all([again('review.execute'), again('gate.execute', individual)].map(call => assert.rejects(call, /hard ceiling/)));
  assert.equal(calls(), 0);
  assert.deepEqual(await scope(f), final);
  assert.equal((await f.core.state()).state.eventCount, state.eventCount);
  assert.equal((await f.request('review.execute', {}, 'twelve')).event.type, 'BOUNDARY_REVIEWED');
  await answer(f, final, 'redesign');
  assert.equal(await scope(f), undefined);
  const redesigned = (await f.core.state()).state;
  await assert.rejects(boundaryReviews(f.core, redesigned, await f.core.store.json(redesigned.candidate)), /Missing current boundary/);
  await assert.rejects(answer(f, final, 'split'), /Stale.*no live prompt/);
  const fresh = reviewers(f);
  await f.request('review.execute', {});
  assert.equal(fresh(), 2, 'the closed pair cannot be reused');
  assert.equal((await scope(f)).round, 1);
});

test('blocked last review stops unchanged retries and a new revision before a job starts', async t => {
  const f = await late(t, 11);
  await answer(f, await scope(f));
  reviewers(f, { findings: { codex: [{ path: 'app.js', evidence: 'app.js:1 [high]' }] } });
  await f.request('review.execute', {});
  const last = await scope(f);
  assert.equal(last.recent.at(-1).blocking, 1);
  assert.match(last.handBack, /stop before repairs.*split or redesign.*1 open blocking/);
  const calls = reviewers(f);
  await assert.rejects(f.request('review.execute', {}), /hard ceiling/);
  await revise(f, { 'app.js': 'export const answer = 43;\n' }, 'too-late');
  const { state } = await f.core.state();
  const tagged = { ...individual, configuration: { ...reviewConfig, reviewerSelection: state.reviewerSelection.event } };
  await assert.rejects(f.request('review.execute', {}), /hard ceiling/);
  for (const request of [individual, tagged]) await assert.rejects(f.request('gate.execute', request), /hard ceiling/);
  assert.equal(calls(), 0);
  assert.deepEqual((await f.core.state()).state.jobs, state.jobs);
  assert.equal((await scope(f)).round, 12);
});

test('an unfinished last pair can recover only on its own revision and keeps its charge', async t => {
  const f = await late(t, 11);
  await answer(f, await scope(f));
  reviewers(f, { unavailable: 'claude-code' });
  await f.request('review.execute', {});
  const last = await scope(f);
  assert.equal(last.recent.at(-1).complete, false);
  assert.match(last.risk, /unknown/);
  const calls = reviewers(f);
  await f.request('review.execute', {});
  assert.ok(calls() > 0);
  assert.equal((await scope(f)).round, 12);
  assert.equal((await scope(f)).recent.at(-1).complete, true);
  await assert.rejects(f.request('review.execute', {}), /hard ceiling/);
});

test('planning refuses new work at 12 before launch and retains results', async t => {
  const f = await fixture(t, { authorize: false });
  await seedPlanning(f, 11);
  const calls = evaluator(f);
  const review = () => f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  await answer(f, await scope(f, 'planning:brief'));
  assert.equal((await f.core.store.inspect()).schemaVersion, 2);
  await review();
  assert.equal((await f.core.store.inspect()).schemaVersion, 2);
  await assert.rejects(review(), /hard ceiling/);
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nNew revision\n## Scope\nTests\n## Findings log\n');
  await assert.rejects(review(), /hard ceiling/);
  assert.equal(calls.length, 1);
  assert.equal((await f.core.state()).state.planningReviews.length, 1);
});

test('planning timeouts spend attempts even across revision churn, with no round charge', async t => {
  const f = await fixture(t, { authorize: false });
  evaluator(f);
  let calls = 0;
  f.core.runtime.evaluator.runStage = async () => { calls++; throw new Error('provider offline'); };
  const review = () => f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  await assert.rejects(review(), /provider offline/);
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nRevised\n## Scope\nTests\n## Findings log\n');
  await assert.rejects(review(), /provider offline/);
  await assert.rejects(review(), /exhausted its 2 attempts/);
  const row = await scope(f, 'planning:brief');
  assert.equal(row.round, 0);
  assert.equal(calls, 2);
  assert.equal(row.exhausted, true);
  await answer(f, row, 'split');
});

test('concurrent individual requests contend for the final uncharged attempt, even after changing revision', async t => {
  const f = await late(t, 0);
  const calls = [];
  reviewers(f);
  f.core.runtime.evaluators.codex.runStage = async request => { calls.push(request); throw new Error('offline'); };
  for (let n = 0; n < 11; n++) await f.request('gate.execute', individual);
  await revise(f, { 'app.js': 'export const answer = 44;\n' }, 'churn');
  const results = await Promise.allSettled([f.request('gate.execute', individual), f.request('gate.execute', individual)]);
  assert.equal(calls.length, 12);
  assert.ok(results.some(result => result.status === 'rejected' && /exhausted its 12 attempts/.test(result.reason.message)));
  const row = await scope(f);
  assert.equal(row.exhausted, true);
  assert.equal(row.round, 0);
  assert.equal(row.attempts.next, 12);
  await assert.rejects(f.request('review.execute', {}), /exhausted its 12 attempts/);
});

test('an interrupted final publication reconnects without starting another job', async t => {
  const f = await late(t, 11);
  await answer(f, await scope(f));
  const calls = reviewers(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (...args) => {
    if (args[1] === 'BOUNDARY_REVIEWED') throw new Error('lost publication');
    return append(...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'interrupted'), /lost publication/);
  f.core.append = append;
  await f.request('review.execute', {}, 'interrupted');
  assert.equal(calls(), 2);
  assert.equal((await scope(f)).round, 12);
  assert.equal((await f.core.state()).state.boundaryReviewHistory.at(-1).outcomes.every(row => row.status === 'completed'), true);
});

test('a damaged active journal cannot silently replace retained spend', async t => {
  const f = await late(t, 12);
  const { database } = await import('../../plugin-src/shared/resources/protocol/current/workflow-database.js');
  await database(f.core.store.area, true, db => db.prepare("UPDATE events SET body='{}' WHERE sequence=1").run());
  await assert.rejects(f.request('run.resume-current', { runId: 'fresh', implementers: ['fixture'] }), /retained review budget/);
  assert.equal((await f.core.store.active()).runId, 'run-one');
});

test('parallel attempts to start a second run cannot displace an active scope', async t => {
  const f = await late(t, 10);
  const again = await CurrentCore.at(f.context);
  const start = (core, runId) => core.execute({ operation: 'run.start', input: { runId, implementers: ['another'] } });
  await Promise.all([start(f.core, 'parallel-one'), start(again, 'parallel-two')].map(job => assert.rejects(job, /already exists/)));
  assert.equal((await scope(f)).round, 10);
});

test('attempts to recover a different candidate after a missing final peer do not start', async t => {
  const f = await late(t, 11);
  await answer(f, await scope(f));
  reviewers(f, { unavailable: 'claude-code' });
  await f.request('review.execute', {});
  const calls = reviewers(f);
  await revise(f, { 'app.js': 'export const answer = 45;\n' }, 'different');
  await assert.rejects(f.request('review.execute', {}), /hard ceiling/);
  assert.equal(calls(), 0);
  assert.equal((await scope(f)).round, 12);
});

test('a final planning timeout reserves the revision even before a verdict', async t => {
  const f = await fixture(t, { authorize: false });
  await seedPlanning(f, 11);
  await answer(f, await scope(f, 'planning:brief'));
  evaluator(f);
  f.core.runtime.evaluator.runStage = async () => { throw new Error('timeout'); };
  const review = () => f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  await assert.rejects(review(), /timeout/);
  const calls = evaluator(f);
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nChanged\n## Scope\nTests\n## Findings log\n');
  await assert.rejects(review(), /reserved for recovery/);
  assert.equal(calls.length, 0);
  assert.equal((await scope(f, 'planning:brief')).round, 11);
});

test('stale proposed planning revision can neither receive nor spend a grant', async t => {
  const f = await fixture(t, { authorize: false });
  const name = 'planning:brief';
  await seedPlanning(f, 5);
  const refuse = async revision => {
    const payload = { reviewScope: name, epoch: 0, round: 6, revision, outcome: 'hand-back', kind: 'incomplete', reason: 'No complete review' };
    await f.core.append((await f.core.state()).state, 'ROUND_CONTINUATION', payload, { id: 'refuse-' + revision.slice(7), hash: identity(payload) });
    return scope(f, name);
  };
  const first = await refuse((await f.core.commitments()).subject);
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nC\n## Scope\nTests\n## Findings log\n');
  const docC = (await f.core.commitments()).subject;
  const current = await refuse(docC);
  await assert.rejects(answer(f, first), /Stale/);
  await answer(f, current);
  const { state } = await f.core.state();
  assert.doesNotThrow(() => assertRoundOpen(state, name, docC, true));
  assert.throws(() => assertRoundOpen(state, name, 'docD', true), /cannot start round 6/);
});

test('used recovery of a counted unavailable review gives a scope decision, never another retry', async t => {
  const f = await fixture(t, { authorize: false });
  await seedPlanning(f, 4);
  evaluator(f, { planning: 'UNAVAILABLE' });
  for (let i = 0; i < 2; i++) await f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  const row = await scope(f, 'planning:brief');
  assert.equal(row.round, 5);
  assert.equal(row.exhausted, true);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  assert.match(row.handBack, /Attempts exhausted/);
  await answer(f, row, 'split');
});

test('an upgrade retains old start costs and places post-amendment reviews in cumulative rounds', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const events = [];
  const add = (type, payload) => events.push({ sequence: events.length + 1, hash: String(events.length), type, payload });
  add('STARTED', { optionalGates: [] });
  add('ROUND_COUNTED', { roundPolicy: { scope: 'slice', revision: 'first' } });
  add('DECIDED', { kind: 'amend', authority: human });
  for (let round = 1; round <= 5; round++) {
    const roundPolicy = { scope: 'slice', epoch: 1, revision: 'post' + round, round };
    for (const provider of ['a', 'b']) {
      const jobId = provider + round;
      const input = { roundPolicy, configuration: { provider, reviewerSelection: 'pair' } };
      add('JOB_STARTED', { jobId, gates: ['review'], input });
      add('JOB_FINISHED', { jobId, results: [{ gate: 'review', outcome: 'PASS', findings: [] }] });
    }
    add('ROUND_COUNTED', { roundPolicy });
  }
  const store = { json: async ref => ref };
  const state = project(events, await retainedRounds(store, events));
  const rows = await scopeRounds({ store }, state, events, 'slice');
  assert.deepEqual(rows.at(-1), { round: 6, revision: 'post5', complete: true, blocking: 0 });
  assert.equal(roundStatus(state).scopes[0].attempts.current, 2);
});

test('a changed sixth revision cannot qualify on the old early grant after switching to supervision', async () => {
  const { roundHandBack } = await import('../../plugin-src/shared/resources/protocol/current/round-policy.js');
  const scope = 'planning:design';
  const state = { reviewScopes: { [scope]: { scope, round: 6, revisions: [{ revision: 'C' }],
    decisions: [{ choice: 'continue', round: 6, nextRound: 6, nextRevision: 'B' }] } } };
  assert.match(roundHandBack(state, scope, 6, false, 'C'), /not qualifying/);
  assert.equal(roundHandBack(state, scope, 6, false, 'B'), null);
});

test('admission recomputes goal convergence if a new planning start races a clear decision', async () => {
  const { checkAdmission } = await import('../../plugin-src/shared/resources/protocol/current/round-admission.js');
  const scope = 'planning:design', state = { runId: 'run', jobs: {}, dials: { autonomy: { value: 'goal', event: 'grant' } },
    reviewScopes: { [scope]: { scope, round: 5, revisions: [{ round: 5, revision: 'A' }], decisions: [],
      continuations: [{ round: 6, outcome: 'continue', autonomy: 'grant', revision: 'B' }] } } };
  const events = [{ type: 'PLANNING_REVIEWED', payload: { artifact: 'design', subject: 'A', result: { outcome: 'PASS', findings: [] } } }];
  const attempt = () => checkAdmission({ store: { json: async ref => ref } }, { state, events }, { scope, epoch: 0, round: 6, revision: 'B' });
  await attempt();
  events.push({ type: 'PLANNING_REVIEW_STARTED', payload: { slot: { scope, revision: 'A', round: 5 } } });
  await assert.rejects(attempt(), /evidence changed/);
});

test('pre-upgrade post-amendment continuation qualifies the historical result only', () => {
  const scope = 'planning:design';
  const events = [{ type: 'STARTED', hash: 'grant', payload: { optionalGates: [], dials: { autonomy: { value: 'goal' } } } }];
  const count = revision => events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision } } });
  count('a'); count('b');
  events.push({ type: 'DECIDED', payload: { kind: 'amend', authority: human } });
  for (let i = 1; i < 10; i++) count('rev-' + i);
  events.push({ type: 'ROUND_CONTINUATION', payload: { reviewScope: scope, epoch: 1, round: 10, outcome: 'continue', autonomy: 'grant', revision: 'last' } });
  assert.throws(() => assertRoundOpen(project(events), scope, 'last', true), /cannot start/);
  count('last');
  const state = project(events);
  assert.equal(roundStatus(state, { goal: true }).scopes[0].handBack, null);
  assert.throws(() => assertRoundOpen(state, scope, 'new', true), /hard ceiling/);
});

test('legacy interrupted planning counts and successful repairs each spend one request', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const scope = 'planning:design';
  const store = { localBytes: async () => Buffer.from('ref'), json: async ref => ref.hash === 'sha256:first'
    ? { kind: 'planning-review', failedAttempt: true, artifact: 'design', subject: 'A' } : { repairOf: { hash: 'sha256:first' } } };
  const start = { type: 'STARTED', hash: 'start', payload: { optionalGates: [] } };
  const count = { type: 'ROUND_COUNTED', hash: 'count', payload: { roundPolicy: { scope, revision: 'A' } } };
  const first = { type: 'OBSERVATION', hash: 'obs', payload: { kind: 'artifact', outcome: 'UNAVAILABLE', links: ['sha256:first'] } };
  const completed = { type: 'PLANNING_REVIEWED', hash: 'pass', payload: { roundPolicy: ROUND_POLICY, artifact: 'design', subject: 'A', result: { hash: 'pass' } } };
  for (const events of [[start, count], [start, first, count, completed]]) {
    const state = project(events, await retainedRounds(store, events));
    assert.equal(roundStatus(state).scopes[0].attempts.current, 1);
  }
});

test('missing old inputs block unsafe starts and known slots isolate unrelated scopes', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const store = { json: async ref => { if (!ref) throw new Error('missing'); return ref; } };
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }, { type: 'CANDIDATE', payload: { scope: 'SLICE' } },
    { type: 'JOB_STARTED', hash: 'missing', payload: { jobId: 'old', gates: ['review'] } }];
  const state = project(events, await retainedRounds(store, events));
  assert.throws(() => assertRoundOpen(state, 'slice', 'A'), /Restore retained evidence/);
  const scope = 'feature-final', revision = 'feature';
  assert.doesNotThrow(() => assertRoundOpen(state, scope, revision));
  state.reviewScopes[scope] = { round: 1, revisions: [{ round: 1, revision }] };
  state.jobs.unrelated = { gates: ['review'], slot: { scope: 'slice', epoch: 0 } };
  for (const provider of ['a', 'b']) state.jobs[provider] = { gates: ['review'], results: [{ gate: 'review', outcome: 'PASS' }],
    input: { configuration: { provider, reviewerSelection: 'pair' }, roundPolicy: { scope, revision, epoch: 0, round: 1 } } };
  assert.equal((await scopeRounds({ store }, state, events, scope))[0].complete, true);
});

test('a reserved final revision keeps recovery and scope choices visible instead of offering another grant', async () => {
  const scope = 'planning:brief';
  const state = { reviewReservations: { [scope]: 'B' }, reviewScopes: { [scope]: { scope, round: 11, revisions: [{ round: 11, revision: 'A' }],
    decisions: [{ choice: 'continue', round: 11, nextRound: 12, nextRevision: 'B' }],
    continuations: [{ round: 12, revision: 'C', outcome: 'hand-back' }] } } };
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const row = (await reviewBudget({}, { ...state, planningReviews: [] }, [], { goal: true })).scopes[0];
  assert.equal(row.pending.nextRevision, 'B');
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  assert.match(row.prompt.question, /Recover only B/);
});

test('a first planning failure shows recent progress and risk', async t => {
  const f = await fixture(t, { authorize: false });
  evaluator(f, { planning: 'FAIL' });
  await f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  const row = await scope(f, 'planning:brief');
  assert.equal(row.recent[0].blocking, 1);
  assert.match(row.risk, /1 open blocking/);
});

test('an interrupted restoration cannot rewrite the baseline of the earlier matching planning document', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const { continuationOutcome } = await import('../../plugin-src/shared/resources/protocol/current/goal-continuation-rule.js');
  const scope = 'planning:design', revisions = [3, 4, 5].map(round => ({ round, revision: 'rev' + round, at: String(round) }));
  const state = { reviewScopes: { [scope]: { revisions } } };
  const events = revisions.map(({ round, revision, at }) => ({ type: 'PLANNING_REVIEWED', recordedAt: at,
    payload: { artifact: 'design', subject: revision, result: { outcome: 'FAIL',
      findings: Array.from({ length: round === 3 ? 4 : 2 }, (_, i) => ({ id: String(i), blocking: true })) } } }));
  events.push({ type: 'PLANNING_REVIEW_STARTED', recordedAt: '6', payload: { slot: { scope, epoch: 0, round: 6, revision: 'rev4' } } });
  const rows = await scopeRounds({ store: { json: async ref => ref } }, state, events, scope);
  assert.deepEqual(rows.map(row => row.blocking), [4, 2, 2]);
  assert.equal(continuationOutcome(rows, 6).kind, 'not-converging');
});

test('a legacy grant never releases a new post-upgrade sixth round', () => {
  const scope = 'planning:brief';
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
  for (let i = 1; i < 6; i++) events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision: String(i) } } });
  events.push({ type: 'DECIDED', payload: { kind: 'review-rounds', choice: 'continue', round: 6, reviewScope: scope } });
  events.push({ type: 'ROUND_COUNTED', payload: { reserved: true, roundPolicy: { scope, revision: 'new' } } });
  assert.match(roundStatus(project(events)).scopes[0].handBack, /not qualifying/);
});

test('legacy post-amendment early rounds preserve implicit qualification without allowing a thirteenth round', () => {
  const scope = 'planning:brief';
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
  for (let i = 1; i <= 12; i++) {
    events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision: String(i) } } });
    if (i === 7) events.push({ type: 'DECIDED', payload: { kind: 'amend', authority: human } });
  }
  const state = project(events);
  assert.equal(roundStatus(state, { goal: true }).scopes[0].handBack, null);
  assert.throws(() => assertRoundOpen(state, scope, 'later', true), /hard ceiling/);
});

test('an untagged legacy job spends a start even without a verdict and unreadable planning failures stop admission', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const store = { json: async ref => ref, localBytes: async () => { throw new Error('lost'); } };
  const candidate = { scope: 'SLICE', contract: 'test', featureId: 'test', criteria: [], requirements: {}, repositories: [] };
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } },
    { type: 'JOB_STARTED', hash: 'job', payload: { jobId: 'old', gates: ['review'], input: { candidate, configuration: {} } } },
    { type: 'OBSERVATION', hash: 'lost', payload: { kind: 'artifact', outcome: 'UNAVAILABLE',
      reason: 'Planning review attempt (design) ended without a review record', links: ['sha256:gone'] } }];
  for (let i = 0; i < 11; i++) events.push({ type: 'JOB_STARTED', hash: 'slot' + i, payload: { jobId: String(i), gates: ['review'],
    slot: { scope: 'slice', epoch: 0, round: 1, revision: 'next' } } });
  const state = project(events, await retainedRounds(store, events));
  assert.throws(() => assertRoundOpen(state, 'slice', 'next'), /exhausted its 12 attempts/);
  assert.throws(() => assertRoundOpen(state, 'planning:design', 'B'), /Restore retained evidence/);
});

test('feature integration leaves unfinished slice spend intact for governed and outside observations', () => {
  const candidate = { hash: 'feature' }, scope = 'slice';
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } },
    { type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision: 'slice-A' } } },
    { type: 'CANDIDATE', payload: candidate },
    { type: 'INTEGRATED', payload: { candidate, scope: 'FEATURE', repository: 'app', repositories: ['app'] } }];
  assert.equal(project(events).reviewScopes.slice.round, 1);
  events.push({ type: 'OUTSIDE_MERGE_RECORDED', payload: { candidate, repository: 'app',
    delivery: { scope: 'FEATURE', repositories: [{ alias: 'app', releaseBranch: 'release' }] }, baseBranch: 'integration' } });
  assert.equal(project(events).reviewScopes.slice.round, 1);
});

test('a revision-bound proposal refreshes after goal autonomy ends', async t => {
  const f = await fixture(t, { authorize: false });
  const scopeName = 'planning:brief';
  await seedPlanning(f, 10);
  const original = (await f.core.commitments()).subject;
  const payload = { reviewScope: scopeName, epoch: 0, round: 11, revision: original, outcome: 'hand-back', kind: 'cap', reason: 'cap', autonomy: 'old' };
  await f.core.append((await f.core.state()).state, 'ROUND_CONTINUATION', payload, { id: 'cap', hash: identity(payload) });
  await answer(f, await scope(f, scopeName));
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nChanged after approval\n## Scope\nTests\n## Findings log\n');
  const calls = evaluator(f);
  const review = () => f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  await assert.rejects(review(), /round 10|round 11/);
  const row = await scope(f, scopeName);
  assert.equal(row.pending, null);
  assert.notEqual(row.prompt.nextRevision, original);
  assert.equal(row.prompt.nextRevision, (await f.core.commitments()).subject);
  await answer(f, row);
  await review();
  assert.equal(calls.length, 1);
});

test('one uncharged request makes the new revision risk unknown even after an earlier PASS', async t => {
  const f = await fixture(t, { authorize: false });
  evaluator(f);
  const review = () => f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  await review();
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nChanged\n## Scope\nTests\n## Findings log\n');
  f.core.runtime.evaluator.runStage = async () => { throw new Error('offline'); };
  await assert.rejects(review(), /offline/);
  const row = await scope(f, 'planning:brief');
  assert.equal(row.recent.at(-1).blocking, 0);
  assert.equal(row.attempts.next, 1);
  assert.match(row.risk, /unknown/);
  assert.equal(row.planningOutcome, 'UNAVAILABLE');
});

test('an amendment fences legacy broad grants and preserves the original finding severity band', async () => {
  const { planningSchedule } = await import('../../plugin-src/shared/resources/protocol/current/delegation.js');
  const events = [{ type: 'STARTED', hash: 'start', payload: { optionalGates: [] } }];
  const count = i => events.push({ type: 'PLANNING_REVIEWED', hash: 'event' + i, recordedAt: String(i).padStart(2, '0'),
    payload: { roundPolicy: ROUND_POLICY, artifact: 'design', subject: 'review' + i, documents: {}, outcome: 'FAIL' } });
  for (let i = 1; i <= 6; i++) count(i);
  events.push({ type: 'DECIDED', payload: { kind: 'review-rounds', reviewScope: 'planning:design', choice: 'continue', round: 6 } });
  events.push({ type: 'DECIDED', payload: { kind: 'amend', authority: human } });
  count(7); count(8);
  const state = project(events);
  const finding = { id: 'medium', document: 'requirements/design.md', severity: 'medium', blocking: true };
  const schedule = await planningSchedule({ store: { json: async () => ({ findings: [] }) } }, state, 'design', state.planningReviews.at(-1),
    { outcome: 'FAIL', findings: [finding] });
  assert.equal(schedule.round, 8);
  assert.equal(schedule.outcome, 'FAIL');
  assert.equal(schedule.handBack, null);
  for (let i = 9; i <= 12; i++) count(i);
  assert.match(roundStatus(project(events)).scopes[0].handBack, /not qualifying/);
});

test('success of an earlier concurrent planning request cannot complete the later request', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const scope = 'planning:brief', slot = { scope, revision: 'doc', round: 5, epoch: 0 };
  const state = { reviewScopes: { [scope]: { revisions: [slot] } } };
  const start = request => ({ type: 'PLANNING_REVIEW_STARTED', hash: request, payload: { request, slot } });
  const done = id => ({ type: 'PLANNING_REVIEWED', operation: { id }, payload: { artifact: 'brief', subject: 'doc', slot,
    result: { outcome: 'PASS', findings: [] } } });
  const events = [start('A'), start('B'), done('A')];
  const complete = async () => (await scopeRounds({ store: { json: async ref => ref } }, state, events, scope))[0].complete;
  assert.equal(await complete(), false);
  events.push(done('B'));
  assert.equal(await complete(), true);
});

test('overlapping planning evaluations qualify the charged revision on its own authority', () => {
  const scope = 'planning:design', events = [{ type: 'STARTED', hash: 'grant', payload: { optionalGates: [], dials: { autonomy: { value: 'goal' } } } }];
  const count = revision => events.push({ type: 'ROUND_COUNTED', payload: { reserved: true, roundPolicy: { scope, revision } } });
  for (let i = 1; i <= 5; i++) count(String(i));
  for (const revision of ['C', 'B']) events.push({ type: 'ROUND_CONTINUATION', payload: { reviewScope: scope, epoch: 0,
    round: 6, outcome: 'continue', autonomy: 'grant', revision } });
  count('C');
  assert.equal(roundStatus(project(events), { goal: true }).scopes[0].handBack, null);
});

test('a Warren planning intent survives interruption and shares its attempt with the charge and publication failure', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const scope = 'planning:design';
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } },
    { type: 'WARREN_REVIEW_INTENT', hash: 'intent', payload: { kind: 'planning-review', operationId: 'first', artifact: 'design', subject: 'A' } }];
  const store = { localBytes: async () => Buffer.from('ref'), json: async () => ({ kind: 'planning-review', failedAttempt: true, artifact: 'design', subject: 'A' }) };
  assert.equal(roundStatus(project(events)).scopes[0].attempts.next, 1);
  events.push({ type: 'ROUND_COUNTED', hash: 'count', payload: { roundPolicy: { scope, revision: 'A' } } });
  events.push({ type: 'OBSERVATION', hash: 'obs', operation: { id: 'activity_first' }, payload: { kind: 'artifact', outcome: 'UNAVAILABLE', links: ['sha256:activity'] } });
  const state = project(events, await retainedRounds(store, events));
  assert.equal(roundStatus(state).scopes[0].attempts.current, 1);
  assert.doesNotThrow(() => assertRoundOpen(state, scope, 'A'));
});

test('legacy final recovery follows the charged revision when an earlier failed request tried other content', () => {
  const scope = 'slice', events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
  for (let i = 1; i <= 11; i++) events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision: String(i) } } });
  for (const revision of ['A', 'B']) events.push({ type: 'JOB_STARTED', payload: { jobId: revision, gates: ['review'], slot: { scope, round: 12, revision } } });
  events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision: 'B' } } });
  const state = project(events);
  assert.doesNotThrow(() => assertRoundOpen(state, scope, 'B'));
  assert.throws(() => assertRoundOpen(state, scope, 'A'), /hard ceiling/);
  assert.equal(roundStatus(state).scopes[0].attempts.current, 2);
});

test('two non-goal planning refusals bind different prompts before a human answers', async t => {
  const f = await fixture(t, { authorize: false });
  await seedPlanning(f, 6);
  const launches = evaluator(f);
  const propose = async subject => {
    await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\n' + subject + '\n## Scope\nTests\n## Findings log\n');
    await assert.rejects(f.request('planning.review', { artifact: 'brief', configuration: reviewConfig }), /reached round 6/);
    return scope(f, 'planning:brief');
  };
  const b = await propose('B');
  await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nC\n## Scope\nTests\n## Findings log\n');
  for (const choice of ['continue', 'split', 'redesign']) await assert.rejects(answer(f, b, choice), /Stale/);
  assert.equal((await scope(f, 'planning:brief')).round, 6);
  const c = await propose('C');
  assert.notEqual(b.prompt.subject, c.prompt.subject);
  await assert.rejects(answer(f, b), /Stale/);
  assert.equal(launches.length, 0);
});

test('tagged boundary jobs from before round-policy do not consume the first slot', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
  for (let i = 0; i < 12; i++) events.push({ type: 'JOB_STARTED', hash: 'job-' + i, payload: { jobId: String(i), gates: ['review'],
    input: { candidate: { scope: 'SLICE' }, configuration: { reviewerSelection: 'pre-policy' } } } });
  const state = project(events, await retainedRounds({ json: async ref => ref }, events));
  assert.doesNotThrow(() => assertRoundOpen(state, 'slice', 'first'));
  assert.deepEqual(roundStatus(state).scopes, []);
});

test('legacy identical content after an amendment retains its separately charged round and hold', () => {
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
  const count = revision => events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope: 'slice', revision } } });
  for (let i = 1; i <= 6; i++) count(String(i));
  events.push({ type: 'DECIDED', payload: { kind: 'review-rounds', reviewScope: 'slice', choice: 'continue', round: 6 } });
  events.push({ type: 'DECIDED', payload: { kind: 'amend', authority: human } });
  count('6');
  const amended = project(events);
  assert.equal(amended.reviewScopes.slice.revisions.at(-1).originalRound, 1);
  assert.equal(roundStatus(amended).scopes[0].band, 'all-non-low');
  for (let i = 2; i <= 6; i++) count('new-' + i);
  const row = roundStatus(project(events)).scopes[0];
  assert.equal(row.round, 12);
  assert.match(row.handBack, /not qualifying/);
});

test('a refused supervised boundary proposal cannot transfer to a later candidate', async t => {
  const f = await late(t, 6);
  const calls = reviewers(f);
  await assert.rejects(f.request('review.execute', {}), /reached round 6/);
  const first = await scope(f);
  assert.ok(first.prompt.nextRevision);
  await answer(f, first);
  await revise(f, { 'app.js': 'export const answer = 53;\n' }, 'after-grant');
  await assert.rejects(f.request('gate.execute', individual), /round 7 only/);
  await assert.rejects(f.request('review.execute', {}), /round 7 only/);
  assert.equal(calls(), 0);
  assert.notEqual((await scope(f)).prompt.nextRevision, first.prompt.nextRevision);
});

test('a new Warren operation on the same subject cannot erase an earlier interrupted request', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const scope = 'planning:spec';
  const intent = operationId => ({ type: 'WARREN_REVIEW_INTENT', hash: operationId, payload: { kind: 'planning-review', operationId, artifact: 'spec', subject: 'A' } });
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }, intent('one'),
    { type: 'ROUND_COUNTED', hash: 'count', recordedAt: '1', payload: { roundPolicy: { scope, revision: 'A' } } }, intent('two'),
    { type: 'PLANNING_REVIEWED', hash: 'pass', operation: { id: 'two' }, payload: { roundPolicy: ROUND_POLICY, subject: 'A', artifact: 'spec', result: {} } }];
  const state = project(events, await retainedRounds({ json: async ref => ref }, events));
  assert.equal(roundStatus(state).scopes[0].attempts.current, 2);
  assert.throws(() => assertRoundOpen(state, scope, 'A'), /exhausted/);
  const store = { localBytes: async () => Buffer.from('ref'), json: async ref => ref.hash === 'sha256:lost'
    ? { kind: 'planning-review', activity: { startedAt: '2', output: null }, failedAttempt: true, artifact: 'spec', subject: 'A' } : ref };
  const failed = [...events.slice(0, 3), { type: 'OBSERVATION', hash: 'failure', payload: { kind: 'artifact', outcome: 'UNAVAILABLE', links: ['sha256:lost'] } }];
  assert.equal(roundStatus(project(failed, await retainedRounds(store, failed))).scopes[0].attempts.current, 2);
});

test('a clear planning recovery retires the stale next-round refusal from status', async () => {
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const scope = 'planning:spec';
  const events = [{ type: 'STARTED', hash: 'grant', payload: { optionalGates: [], dials: { autonomy: { value: 'goal' } } } }];
  for (let i = 1; i <= 5; i++) events.push({ type: 'ROUND_COUNTED', hash: 'charge' + i, payload: { roundPolicy: { scope, revision: String(i) } } });
  events.push({ type: 'ROUND_CONTINUATION', hash: 'no', payload: { epoch: 0, reviewScope: scope, round: 6, outcome: 'hand-back', kind: 'incomplete', reason: 'stale evidence', revision: '6' } });
  events.push({ type: 'PLANNING_REVIEWED', hash: 'ok', payload: { slot: { round: 5, revision: '5', epoch: 0, scope },
    roundPolicy: ROUND_POLICY, artifact: 'spec', subject: '5', outcome: 'PASS', result: { outcome: 'PASS', findings: [], receipt: {} } } });
  const { AGENT_DECISION_RULE } = await import('../../plugin-src/shared/resources/protocol/current/goal.js');
  events.at(-1).payload.result.agentDecisions = { rule: AGENT_DECISION_RULE, entries: [] };
  const mandate = { goal: "Fixture goal", constraints: [] };
  events[0].payload.dials.autonomy.mandate = mandate;
  Object.assign(events.at(-1).payload.result, { mandate, mandateAssessment: { outcome: "PASS" } });
  const core = { context: { featureHome: '/nonexistent' }, commitments: async () => ({ subject: '5', docs: {} }),
    store: { json: async ref => ref } };
  const status = await reviewBudget(core, project(events), events, { goal: true });
  assert.equal(status.scopes[0].prompt, null);
  assert.equal(status.scopes[0].planningOutcome, 'PASS');
  assert.doesNotMatch(status.advice.join(' '), /stale evidence/);
});

test('a legacy failed planning observation alone prevents displaced spend on activation', async t => {
  const f = await fixture(t, { authorize: false });
  const note = { kind: 'artifact', outcome: 'UNAVAILABLE', reason: 'Planning review attempt (brief) ended without a review record; its retained review activity is linked', links: ['sha256:lost'] };
  await f.core.append((await f.core.state()).state, 'OBSERVATION', note, { id: 'activity_legacy', hash: identity(note) });
  const { database } = await import('../../plugin-src/shared/resources/protocol/current/workflow-database.js');
  await database(f.core.store.area, true, db => db.prepare("UPDATE events SET body='{}' WHERE sequence=1").run());
  await assert.rejects(f.request('run.resume-current', { runId: 'fresh', implementers: ['fixture'] }), /retained review budget/);
});

test('historical regression attribution uses only assessments since the old amendment', async () => {
  const { planningSchedule } = await import('../../plugin-src/shared/resources/protocol/current/delegation.js');
  const finding = { id: 'M1', severity: 'medium', blocking: true, document: 'requirements/design.md' };
  for (const introducedInFirst of [false, true]) {
    const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
    const review = (design, outcome) => {
      const subject = String(events.length), documents = { 'design.md': { hash: design } };
      const result = { outcome, findings: outcome === 'FAIL' ? [finding] : [] };
      events.push({ type: 'PLANNING_REVIEWED', hash: subject, recordedAt: 'same timestamp',
        payload: { roundPolicy: ROUND_POLICY, artifact: 'spec', subject, documents, outcome, result } });
    };
    review('old', 'PASS');
    review('old', introducedInFirst ? 'PASS' : 'FAIL');
    events.push({ type: 'DECIDED', payload: { kind: 'amend', authority: human } });
    review('new', introducedInFirst ? 'FAIL' : 'UNAVAILABLE');
    for (let i = 0; i < 3; i++) review('changed', 'FAIL');
    const state = project(events), cited = state.planningReviews.at(-1);
    const schedule = await planningSchedule({ store: { json: async ref => ref } }, state, 'spec', cited, cited.result);
    assert.equal(schedule.round, 6);
    assert.equal(schedule.outcome, introducedInFirst ? 'PASS' : 'FAIL');
    assert.equal(schedule.blockers.length, introducedInFirst ? 0 : 1);
  }
});

test('standalone legacy charges match only the publication whose activity includes the charge', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const { checkAdmission } = await import('../../plugin-src/shared/resources/protocol/current/round-admission.js');
  const scope = 'planning:design', revision = 'A', store = { json: async ref => ref };
  for (const [startedAt, attempts] of [['1', 1], ['3', 2], [null, 2]]) {
    const events = [{ type: 'STARTED', payload: { optionalGates: [] } },
      { type: 'ROUND_COUNTED', hash: 'charge', recordedAt: '2', payload: { roundPolicy: { scope, revision } } },
      { type: 'PLANNING_REVIEWED', hash: 'result', recordedAt: '4', operation: { id: 'standalone' },
        payload: { roundPolicy: ROUND_POLICY, artifact: 'design', subject: revision, outcome: 'PASS',
          result: { activity: { startedAt, output: {} }, outcome: 'PASS', findings: [] } } }];
    const state = project(events, await retainedRounds(store, events));
    assert.equal(roundStatus(state).scopes[0].attempts.current, attempts);
    const launch = () => checkAdmission({ store }, { state, events }, { scope, revision, epoch: 0, round: 1 });
    if (attempts === 2) await assert.rejects(launch(), /exhausted/);
    else await launch();
  }
});

test('a reserved uncharged final request bars even restoration of the previous revision', async () => {
  const { checkAdmission } = await import('../../plugin-src/shared/resources/protocol/current/round-admission.js');
  const scope = 'planning:design';
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
  for (let round = 1; round <= 11; round++) events.push({ type: 'ROUND_COUNTED', payload: { roundPolicy: { scope, revision: String(round) } } });
  events.push({ type: 'DECIDED', payload: { kind: 'review-rounds', choice: 'continue', reviewScope: scope, round: 11, nextRound: 12 } });
  const slot = { scope, revision: 'B', round: 12, epoch: 0 };
  events.push({ type: 'PLANNING_REVIEW_STARTED', payload: { slot } });
  const view = { state: project(events), events };
  await assert.rejects(checkAdmission({}, view, { ...slot, round: 11, revision: '11' }), /reserved for recovery of revision B/);
  await checkAdmission({}, view, slot);
});

test('a missing completed final result calls for evidence restoration and cannot be relaunched', async () => {
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const { checkAdmission } = await import('../../plugin-src/shared/resources/protocol/current/round-admission.js');
  const scope = 'planning:design', core = { store: { json: async () => { throw new Error('missing result'); } } };
  for (const outcome of ['PASS', 'FAIL']) {
    const events = [{ type: 'STARTED', payload: { optionalGates: [] } }];
    for (let i = 1; i <= 12; i++) events.push({ type: 'PLANNING_REVIEWED', hash: String(i),
      payload: { artifact: 'design', subject: String(i), roundPolicy: ROUND_POLICY, outcome, result: {} } });
    const state = project(events), row = (await reviewBudget(core, state, events)).scopes[0];
    assert.equal(row.recovery, null);
    assert.match(row.handBack, /Restore the retained evidence/);
    assert.doesNotMatch(row.handBack, /bounded recovery/);
    await assert.rejects(checkAdmission(core, { state, events }, { scope, revision: '12', round: 12, epoch: 0 }), /hard ceiling/);
  }
});

test('a failed publication of a legacy repair shares the initial request, including its charge', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const scope = 'planning:brief';
  const failure = id => ({ type: 'OBSERVATION', hash: id, operation: { id: 'activity_' + id },
    payload: { kind: 'artifact', outcome: 'UNAVAILABLE', links: ['sha256:' + id] } });
  const events = [{ type: 'STARTED', payload: { optionalGates: [] } }, failure('first'),
    { type: 'ROUND_COUNTED', hash: 'charge', recordedAt: '3', payload: { roundPolicy: { scope, revision: 'A' } } }, failure('repair_first')];
  const store = { localBytes: async () => Buffer.from('attempt'), json: async ref => ref.hash ? {
    kind: 'planning-review', artifact: 'brief', subject: 'A', failedAttempt: true,
    ...(ref.hash.includes('repair') ? { attempt: 'repair', activity: { startedAt: '2', output: {} } } : {}) } : ref };
  const state = project(events, await retainedRounds(store, events));
  assert.equal(roundStatus(state).scopes[0].attempts.current, 1);
});

test('supervised runs start fenced and earlier stores need a checked resume even with no planning review', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { DATABASE_NAME } = await import('../../plugin-src/shared/resources/protocol/current/workflow-database.js');
  const f = await late(t, 12);
  const { state, events } = await f.core.state();
  const input = { runId: state.runId, implementers: state.implementers, reviewUpgrade: human };
  const db = new DatabaseSync(join(f.core.store.area, DATABASE_NAME));
  t.after(() => db.close());
  const version = () => db.prepare('PRAGMA user_version').get().user_version;
  assert.equal(version(), 2);
  db.exec("DELETE FROM metadata WHERE key='review-admission'; PRAGMA user_version=1");
  assert.equal((await f.request('status')).reviewUpgradeRequired, true);
  assert.equal(version(), 1);
  await assert.rejects(f.request('review.execute'), /Upgrade all clients/);
  await assert.rejects(f.request('run.resume-current', { ...input, runId: 'replacement' }), /active run/);
  await assert.rejects(f.core.store.upgradeReviews(state, 'stale', human), /changed during upgrade/);
  db.exec("INSERT INTO jobs(id,claimed) VALUES ('orphan',1)");
  await assert.rejects(f.request('run.resume-current', input), /outstanding job/);
  db.exec("DELETE FROM jobs WHERE id='orphan'");
  db.exec("CREATE TRIGGER fault BEFORE INSERT ON metadata WHEN NEW.key='review-admission' BEGIN SELECT RAISE(ABORT,'interruption'); END;");
  await assert.rejects(f.request('run.resume-current', input), /interruption/);
  assert.equal(version(), 1);
  db.exec('DROP TRIGGER fault');
  await f.request('run.resume-current', input);
  assert.equal(version(), 2);
  assert.deepEqual((await f.core.state()).events, events);
  assert.equal((await scope(f)).round, 12);
  assert.throws(() => assertRoundOpen(state, 'slice', 'new'), /hard ceiling/);
});

test('loss of input or verdict cannot reopen a completed individual final review', async () => {
  const { retainedRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-replay.js');
  const { checkAdmission } = await import('../../plugin-src/shared/resources/protocol/current/round-admission.js');
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const events = [];
  const push = (type, payload) => events.push({ type, payload, sequence: events.length + 1, hash: 'e' + events.length });
  const slot = round => ({ round, revision: 'r' + round, scope: 'slice', epoch: 0 });
  push('STARTED', { optionalGates: [], dials: { autonomy: { value: 'supervised' } } });
  for (let round = 1; round <= 12; round++) {
    if (round > 6) push('DECIDED', { kind: 'review-rounds', choice: 'continue', reviewScope: 'slice', round: round - 1, nextRound: round });
    for (const provider of ['codex', 'claude-code']) {
      const jobId = provider + round;
      const input = { roundPolicy: slot(round), configuration: { provider, reviewerSelection: 'selected' } };
      push('JOB_STARTED', { jobId, input, gates: ['review'], slot: slot(round) });
      if (provider === 'codex') push('ROUND_COUNTED', { reserved: true, roundPolicy: slot(round) });
      push('JOB_FINISHED', { jobId, results: [{ gate: 'review', outcome: provider === 'codex' ? 'FAIL' : 'PASS' }] });
    }
  }
  for (const missing of [null, events[1].payload.input, events.at(-2).payload.input, events.at(-1).payload.results[0]]) {
    const core = { store: { json: async ref => { if (ref === missing) throw Error('lost'); return ref; } } };
    const state = project(events, await retainedRounds(core.store, events));
    const row = (await reviewBudget(core, state, events)).scopes[0];
    assert.equal(row.recent.at(-1).complete, !missing);
    assert.equal(row.recovery, null);
    await assert.rejects(checkAdmission(core, { state, events }, slot(12)), /hard ceiling/);
  }
});

test('an exhausted design PASS from delegated work cannot authorize a new mandate', async () => {
  const { planningStatus } = await import('../../plugin-src/shared/resources/protocol/current/planning-status.js');
  const scope = 'planning:design', subject = 'd', documents = { 'design.md': { hash: subject } };
  const core = { store: { json: async ref => ref, fingerprint: async name => {
    if (documents[name]) return documents[name];
    throw Object.assign(Error('missing'), { code: 'ENOENT' });
  } } };
  const result = { outcome: 'PASS', findings: [], receipt: { hash: 'receipt' } };
  const entry = { scope, round: 12, revisions: [{ round: 12, revision: subject, event: 'e' }],
    decisions: [{ round: 11, nextRound: 12, choice: 'continue' }] };
  const autonomy = { value: 'delegated' };
  const state = { dialHistory: [], reviewScopes: { [scope]: entry }, dials: { autonomy, rigor: { value: 'full' } },
    planningReviews: [{ event: 'e', artifact: 'design', documents, subject, result, outcome: 'PASS' }] };
  const row = { scope, recent: [{ round: 12, complete: true }], attempts: { next: 0 } };
  await planningStatus(core, state, row);
  assert.equal(row.planningOutcome, 'PASS');
  const read = core.store.json;
  core.store.json = async ref => {
    if (ref === result.receipt) throw Error('receipt lost');
    return read(ref);
  };
  await planningStatus(core, state, row);
  assert.equal(row.planningOutcome, 'UNAVAILABLE');
  core.store.json = read;
  Object.assign(autonomy, { value: 'mandated', mandate: { goal: 'new' } });
  await planningStatus(core, state, row);
  assert.equal(row.planningOutcome, 'UNAVAILABLE');
  Object.assign(result, { mandate: autonomy.mandate, mandateAssessment: { outcome: 'PASS' } });
  await planningStatus(core, state, row);
  assert.equal(row.planningOutcome, 'PASS');
});

test('flat planning counts pause repairs without claiming round six is exhausted or granting it', async () => {
  const { reviewBudget, bindRoundDecision } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const scope = 'planning:spec';
  const events = [{ type: 'STARTED', hash: 'grant', payload: { optionalGates: [], dials: { autonomy: { value: 'goal' } } } }];
  for (let round = 1; round <= 5; round++) {
    const revision = String(round);
    events.push({ type: 'ROUND_COUNTED', hash: 'charge' + round, payload: { roundPolicy: { scope, revision } } });
    const result = { outcome: 'FAIL', findings: [{ id: 'a', blocking: true, severity: 'high' }] };
    events.push({ type: 'PLANNING_REVIEWED', hash: 'review' + round, payload: { slot: { round, revision, epoch: 0, scope },
      roundPolicy: ROUND_POLICY, artifact: 'spec', subject: revision, outcome: 'FAIL', result } });
  }
  const core = { context: { featureHome: '/nonexistent' }, commitments: async () => ({ subject: '5', docs: {} }),
    store: { json: async ref => ref } };
  const budget = await reviewBudget(core, project(events), events, { goal: true });
  const row = budget.scopes[0];
  assert.equal(row.exhausted, false);
  assert.equal(row.attempts.next, 0);
  assert.match(row.handBack, /stopped going down/);
  assert.match(row.prompt.question, /authorize repairs/i);
  assert.doesNotMatch(row.prompt.question, /exhausted/i);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  assert.throws(() => bindRoundDecision(budget, { reviewScope: scope, subject: row.prompt.subject, authority: human, choice: 'continue' }), /authorize repairs/i);
  const replay = () => reviewBudget(core, project(events), events, { goal: true });
  events.push({ type: 'RESUMED', hash: 'ordinary', payload: { authority: human } });
  assert.match((await replay()).scopes[0].handBack, /Stop before repairs/);
  events.push({ type: 'PARKED', hash: 'park', payload: {} }, { type: 'RESUMED', hash: 'resume', payload: { authority: human } });
  const resumed = (await replay()).scopes[0];
  assert.equal(resumed.repairResume, 'resume');
  assert.equal(resumed.prompt.nextRound, null);
  assert.doesNotMatch(resumed.prompt.question, /park|authorize repairs/i);
  assert.match(resumed.prompt.question, /planning.review/);
  events.push({ type: 'ROUND_CONTINUATION', hash: 'proposal', payload: { epoch: 0, reviewScope: scope, round: 6,
    outcome: 'hand-back', kind: 'not-converging', reason: 'Counts unchanged', revision: '6' } });
  core.commitments = async () => ({ subject: '6', docs: {} });
  const proposed = (await replay()).scopes[0];
  assert.equal(proposed.prompt.nextRevision, '6');
  assert.ok(proposed.prompt.choices.includes('continue'));
  assert.equal(proposed.repairResume, undefined);
});

test('held clean planning evidence can be settled after a new goal grant without a repair pause', async () => {
  const { reviewBudget, bindRoundDecision } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const { AGENT_DECISION_RULE } = await import('../../plugin-src/shared/resources/protocol/current/goal.js');
  const scope = 'planning:spec', mandate = { goal: 'Fixture', constraints: [] };
  const autonomy = { value: 'goal', mandate };
  const events = [{ type: 'STARTED', hash: 'grant', payload: { optionalGates: [], dials: { autonomy } } }];
  for (let i = 1; i <= 6; i++) events.push({ type: 'ROUND_COUNTED', hash: 'charge' + i, payload: { roundPolicy: { scope, revision: String(i) } } });
  const result = { outcome: 'PASS', findings: [], receipt: {}, mandate, mandateAssessment: { outcome: 'PASS' },
    agentDecisions: { rule: AGENT_DECISION_RULE, entries: [] } };
  events.push({ type: 'PLANNING_REVIEWED', hash: 'ok', payload: { slot: { round: 6, revision: '6', epoch: 0, scope },
    roundPolicy: ROUND_POLICY, artifact: 'spec', subject: '6', outcome: 'PASS', result } });
  events.push({ type: 'DIAL_SET', hash: 'renewal', payload: { ...autonomy, dial: 'autonomy', actor: 'human', previous: 'goal' } });
  const core = { context: { featureHome: '/nonexistent' }, commitments: async () => ({ subject: '6', docs: {} }), store: { json: async ref => ref } };
  const budget = await reviewBudget(core, project(events), events, { goal: true });
  const row = budget.scopes[0];
  assert.match(row.handBack, /reached round 6/);
  assert.equal(row.repairPause, undefined);
  assert.doesNotMatch(row.prompt.question, /authorize repairs/i);
  const answer = { reviewScope: scope, subject: row.prompt.subject, authority: human, choice: 'continue' };
  bindRoundDecision(budget, answer);
  assert.equal(answer.round, 6);
});
