import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { delimiter, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATABASE_NAME } from '../../plugin-src/shared/resources/protocol/current/workflow-database.js';
import { BASE_CONFIG, fakeTools } from './helpers/code-health-fixture.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { branchWith, candidate, fixture, human, openPr, reviewConfig } from './helpers/lightweight-fixture.js';
import { pairedAdapters, selection } from './helpers/paired-review-fixture.js';
import { seedRounds } from './helpers/round-fixture.js';

const scope = 'feature-final';
const budget = async f => (await f.request('status')).rounds.scopes.find(row => row.scope === scope);
const individual = { gates: ['review'], configuration: reviewConfig };
async function held(t, codeHealth = false) {
  if (codeHealth) {
    const previous = process.env.PATH;
    process.env.PATH = fakeTools().directory + delimiter + previous;
    t.after(() => { process.env.PATH = previous; });
  }
  const files = codeHealth ? { '.habit-hooks/config.toml': BASE_CONFIG, '.habit-hooks/gatereeve/config.toml': 'sensors = []\n' } : {};
  const f = await fixture(t, { rigor: 'full', integration: 'main', codeHealth, files });
  await f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one',
    authority: human, reason: 'Fixture mandate', mandate: { goal: 'Export answer.', constraints: ['Keep the public name.'] } });
  const head = await branchWith(f, 'topic', 'export const answer = 42;\n');
  await candidate(f, 'FEATURE', head);
  openPr(f, 'topic', 'main', head, 'Blocked.\n- Review needs a decision.\n');
  await f.request('candidate.ready', {});
  await f.request('gate.execute', { gates: ['dependency-scan'] });
  const proof = await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'Local fixture', scope: 'The approved criterion' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Fixture verification' },
      ...(codeHealth ? [{ repository: 'app', command: 'node', args: [], purpose: 'code-health' }] : [])] } });
  f.proof = proof.event.payload.results;
  await f.request('review.select', selection());
  await seedRounds(f, 6, scope);
  await assert.rejects(f.request('review.execute', {}), /cannot start round 7/);
  const { prompt } = await budget(f);
  assert.equal(prompt.nextRound, 7);
  f.answer = (subject = prompt.subject) => f.request('human.decide', { kind: 'review-rounds', reviewScope: scope, choice: 'continue',
    subject, authority: { ...human, instruction: 'One pair for this revision only.' },
    reason: 'One attempt per reviewer', consequences: 'No retry' });
  return f;
}

async function park(f) {
  const question = { question: 'Allow another review?', reasonClass: 'judgment',
    options: [{ id: 'retry', label: 'Review', consequences: 'One pair', authorizes: { kind: 'retry' } }],
    recommended: { option: 'retry', reason: 'Review the fixes.' } };
  await f.request('goal.park', { pr: { repository: 'app', number: 12 }, blockers: ['Review needs a decision.'],
    evidence: ['Six rounds charged.'], question });
}

async function restart(f) {
  const core = await CurrentCore.at(f.context);
  core.runtime.gh = f.core.runtime.gh;
  f.core = core;
  f.request = (operation, input = {}, operationId) => core.execute({ operation, input, operationId });
  return pairedAdapters(f);
}

test('a held goal boundary admits one pair only and recovered PASS qualifies for normal acceptance', async t => {
  const f = await held(t, true);
  await park(f);
  await f.answer((await budget(f)).prompt.subject);
  const calls = pairedAdapters(f);
  await assert.rejects(f.request('review.execute', {}), /active goal/iu);
  await f.request('run.continue', { authority: human });
  await assert.rejects(f.request('gate.execute', individual), /one pair/iu);
  const pair = await f.request('review.execute', {}, 'seventh');
  assert.equal(calls(), 2);
  const again = await restart(f);
  assert.equal((await f.request('review.execute', {}, 'seventh')).event.hash, pair.event.hash);
  await assert.rejects(f.request('review.execute', {}, 'again'), /spent/iu);
  assert.equal(again(), 0);
  const context = await f.request('gate.execute', { gates: ['context'] });
  const consumed = [...f.proof, ...pair.event.payload.outcomes.flatMap(o => o.results), ...context.event.payload.results];
  await f.request('gate.execute', { gates: ['packet'], consumed });
  const check = await f.request('milestone.check', { name: 'acceptance' });
  assert.ok(check.allowed, JSON.stringify(check.missing));
  await f.request('milestone.pass', { name: 'acceptance' });
});

test('a failed publication reconnects both exact results without another job', async t => {
  const f = await held(t, true);
  await park(f);
  await f.answer((await budget(f)).prompt.subject);
  const calls = pairedAdapters(f);
  await assert.rejects(f.request('review.execute', {}), /active goal/iu);
  await f.request('run.continue', { authority: human });
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    if (type === 'BOUNDARY_REVIEWED') throw new Error('publication interrupted');
    return append(state, type, ...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'interrupted'), /publication interrupted/);
  assert.equal(calls(), 2);
  const later = await restart(f);
  const review = async () => (await f.request('milestone.check', { name: 'acceptance' })).outcomes.find(row => row.id === 'review');
  assert.equal((await review()).satisfied, false);
  assert.deepEqual((await budget(f)).prompt.choices, ['split', 'redesign']);
  await assert.rejects(f.request('review.execute', {}, 'fresh'), /spent/iu);
  const result = await f.request('review.execute', {}, 'interrupted');
  assert.deepEqual(result.event.payload.outcomes.map(row => row.status), ['completed', 'completed']);
  assert.equal((await review()).satisfied, true);
  assert.equal(later(), 0);
  assert.equal((await budget(f)).round, 7);
});

test('losing the process after reservation consumes both positions even before the first job', async t => {
  const f = await held(t);
  await f.answer();
  const append = f.core.append.bind(f.core);
  f.core.append = async (...args) => {
    const saved = await append(...args);
    if (args[1] === 'REVIEW_ROUND_STARTED') throw new Error('process lost');
    return saved;
  };
  await assert.rejects(f.request('review.execute', {}, 'lost'), /process lost/);
  const later = await restart(f);
  for (const id of ['lost', 'other']) await assert.rejects(f.request('review.execute', {}, id), /spent/iu);
  await assert.rejects(f.request('gate.execute', individual), /one pair/iu);
  await assert.rejects(f.answer(), /stale/iu);
  const row = await budget(f);
  assert.equal(row.round, 6);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  assert.equal(later(), 0);
});

test('an unavailable peer cannot cause automatic retry, reuse, or partial acceptance', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f, { unavailable: 'claude-code' });
  const result = await f.request('review.execute', {}, 'partial');
  assert.equal(calls(), 2);
  assert.deepEqual(result.event.payload.outcomes.map(o => o.attempts.length), [1, 1]);
  const later = await restart(f);
  assert.equal((await budget(f)).round, 7);
  await assert.rejects(f.request('review.execute', {}), /spent/iu);
  const check = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(check.allowed, false);
  assert.equal(check.outcomes.find(o => o.id === 'review').satisfied, false);
  assert.equal(later(), 0);
});

test('competing identical and distinct requests cannot spend a pair twice', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f, { overlap: true });
  const results = await Promise.allSettled(['same', 'same', 'other'].map(id => f.request('review.execute', {}, id)));
  assert.ok(results.some(r => r.status === 'fulfilled'), results.map(r => r.reason?.message).join(', '));
  const { state } = await f.core.state();
  assert.equal(state.reviewRounds.filter(row => row.pairGrant).length, 1);
  assert.equal(calls(), 2);
  assert.equal(state.reviewScopes[scope].round, 7);
});

test('approval upgrades only the same store and a legacy contract cannot be mistaken for a fresh activation', async t => {
  const f = await held(t);
  const store = f.core.store;
  const before = await store.events('run-one');
  const path = join(store.area, DATABASE_NAME);
  const fault = new DatabaseSync(path);
  try {
    fault.exec("CREATE TRIGGER fault BEFORE INSERT ON events WHEN json_extract(NEW.body, '$.type') = 'DECIDED' BEGIN SELECT RAISE(ABORT,'simulated loss'); END;");
    await assert.rejects(f.answer(), /simulated loss/);
    assert.deepEqual(await store.events('run-one'), before);
    fault.exec('DROP TRIGGER fault');
  } finally { fault.close(); }
  assert.equal((await store.inspect()).schemaVersion, 1);
  await f.answer();
  assert.equal((await store.inspect()).schemaVersion, 2);
  assert.deepEqual((await store.events('run-one')).slice(0, before.length), before);
  const db = new DatabaseSync(path);
  try {
    assert.equal(db.prepare("SELECT value FROM metadata WHERE key='contract'").get().value, 'gatereeve/current/8');
    assert.equal(JSON.parse(db.prepare("SELECT value FROM metadata WHERE key='review-admission'").get().value).admission, 'one-pair/1');
    db.exec('PRAGMA user_version = 1');
  } finally { db.close(); }
  await assert.rejects(store.activationHead(), /Unsupported workflow database contract/);
  await assert.rejects(f.core.resume({ runId: 'replacement', implementers: ['another'] }, {}), /Unsupported workflow database contract/);
});

test('a new verification result makes the old prompt and unspent permission stale', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'More local checks', scope: 'Fixture' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Additional check' }] } });
  await assert.rejects(f.answer(), /stale/i);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/iu);
  assert.deepEqual((await budget(f)).prompt.choices, ['split', 'redesign']);
  assert.equal(calls(), 0);
});

test('unpublished results never open the next revision on a zero count', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    if (type === 'BOUNDARY_REVIEWED') throw new Error('lost publication');
    return append(state, type, ...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'unpublished'), /lost publication/);
  const head = await branchWith(f, 'topic', 'export const answer = 42; // later revision\n');
  await candidate(f, 'FEATURE', head, 'later-candidate');
  await assert.rejects(f.request('review.execute', {}, 'next'), /One pair spent/);
  assert.equal(calls(), 2);
  assert.equal((await budget(f)).round, 7);
});

test('outstanding SQLite claim blocks approval and leaves the old store readable', async t => {
  const f = await held(t);
  assert.equal(await f.core.store.claimJob('orphan'), true);
  await assert.rejects(f.answer(), /outstanding job claims/);
  assert.equal((await f.core.store.inspect()).schemaVersion, 1);
  assert.equal((await budget(f)).round, 6);
});

test('a park invalidates older prompts and a later park invalidates unused authority', async t => {
  const f = await held(t, true);
  const calls = pairedAdapters(f);
  await park(f);
  await assert.rejects(f.answer(), /stale/iu);
  await f.answer((await budget(f)).prompt.subject);
  await f.request('run.continue', { authority: human });
  await park(f);
  await f.request('run.continue', { authority: human });
  await assert.rejects(f.request('review.execute', {}), /active goal/iu);
  assert.equal(calls(), 0);
});
