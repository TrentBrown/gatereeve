import './helpers/private-scratch.js';
import { isolatedTests } from './helpers/isolated-tests.js';
const test = isolatedTests(import.meta.url);
import assert from 'node:assert/strict';
import { delimiter, join } from 'node:path';
import { writeFile, rm } from 'node:fs/promises';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { reviewBudget } from '../../plugin-src/shared/resources/protocol/current/round-status.js';
import { humanRoundDecision, recordAttempt, recordRoundDecision } from '../../plugin-src/shared/resources/protocol/current/round-policy.js';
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
async function prepared(t, codeHealth) {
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
  f.configuration = {
    validation: { kind: 'alternative', reason: 'Local fixture', scope: 'The approved criterion' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Fixture verification' },
      ...(codeHealth ? [{ repository: 'app', command: 'node', args: [], purpose: 'code-health' }] : [])] };
  const proof = await f.request('gate.execute', { gates: ['verification'], configuration: f.configuration });
  f.proof = proof.event.payload.results;
  await f.request('review.select', selection());
  f.firstHead = head;
  return f;
}

async function held(t, codeHealth = false) {
  const f = await prepared(t, codeHealth);
  await seedRounds(f, 6, scope);
  return refused(f);
}

async function refused(f) {
  await assert.rejects(f.request('review.execute', {}), /cannot start round 7/);
  const { prompt } = await budget(f);
  assert.equal(prompt.nextRound, 7);
  assert.equal(prompt.pair.version, 2);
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
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (...args) => {
    const saved = await append(...args);
    if (args[1] === 'REVIEW_ROUND_STARTED') throw new Error('process lost');
    return saved;
  };
  await assert.rejects(f.request('review.execute', {}, 'lost'), /process lost/);
  assert.equal(calls(), 0);
  const later = await restart(f);
  await resumeRun(f);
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

test('approval upgrades the protected store atomically and a legacy contract cannot be mistaken for a fresh activation', async t => {
  const f = await held(t);
  const store = f.core.store;
  const before = await store.events('run-one');
  const path = join(store.area, DATABASE_NAME);
  const fault = new DatabaseSync(path);
  try {
    fault.exec("CREATE TRIGGER fault AFTER UPDATE ON metadata WHEN NEW.key = 'review-admission' BEGIN SELECT RAISE(ABORT,'simulated loss'); END;");
    await assert.rejects(f.answer(), /simulated loss/);
    assert.equal(JSON.parse(fault.prepare("SELECT value FROM metadata WHERE key='review-admission'").get().value).admission, 'review-cutoff/1');
    assert.deepEqual(await store.events('run-one'), before);
    fault.exec('DROP TRIGGER fault');
  } finally { fault.close(); }
  assert.equal((await store.inspect()).schemaVersion, 2);
  await f.answer();
  assert.equal((await store.inspect()).schemaVersion, 2);
  assert.deepEqual((await store.events('run-one')).slice(0, before.length), before);
  const db = new DatabaseSync(path);
  try {
    assert.equal(db.prepare("SELECT value FROM metadata WHERE key='contract'").get().value, 'gatereeve/current/8');
    assert.equal(JSON.parse(db.prepare("SELECT value FROM metadata WHERE key='review-admission'").get().value).admission, 'pair-continuity/1');
    db.exec('PRAGMA user_version = 1');
  } finally { db.close(); }
  await assert.rejects(store.activationHead(), /Unsupported workflow database contract/);
  await assert.rejects(f.core.resume({ runId: 'replacement', implementers: ['another'] }, {}), /Unsupported workflow database contract/);
});

async function refresh(f, id, configuration = f.configuration) {
  const result = await f.request('gate.execute', { gates: ['verification'], configuration, forceVerification: true }, id);
  assert.ok(result.event);
  return result.results[0];
}

test('changed verification needs a single fresh human replacement and preserves both decisions', async t => {
  const f = await held(t);
  const first = await f.answer();
  await verifyAgain(f);
  const calls = await restart(f);
  await assert.rejects(f.answer(), /stale/i);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/iu);
  const { prompt, attempts } = await budget(f);
  assert.equal(prompt.pair.replaces, first.event.hash);
  assert.match(prompt.question, /withdraw.*replace/i);
  const { reviewLines } = await import('../src/commands/current.js');
  const lines = [...reviewLines({ rounds: { limit: 12, scopes: [await budget(f)] } })];
  assert.equal(lines.filter(line => line.includes(prompt.question)).length, 1);
  assert.ok(lines.some(line => line.includes(prompt.subject)));
  assert.equal(calls(), 0);
  const decisions = await Promise.allSettled([f.answer(prompt.subject), f.answer(prompt.subject)]);
  assert.equal(decisions.filter(row => row.status === 'fulfilled').length, 1);
  await assert.rejects(f.answer(prompt.subject), /stale/i);
  const row = await budget(f);
  assert.deepEqual(row.attempts, attempts);
  const granted = (await f.core.state()).state.reviewScopes[scope].decisions;
  assert.deepEqual(granted.map(item => item.event), [first.event.hash, row.pending.event]);
  assert.equal(granted[1].pair.replaces, first.event.hash);
  await assert.rejects(f.request('review.execute', { consumed: f.proof }), /current approved verification/);
  await f.request('review.execute', {}, 'replacement');
  assert.equal(calls(), 2);
  const { state } = await f.core.state();
  assert.equal(state.reviewRounds.at(-1).pairGrant, row.pending.event);
  assert.equal(state.reviewAttempts[scope][7], 2);
  await assert.rejects(f.request('review.execute', {}, 'extra'), /spent/);
});

test('a real PATH change before the answer withholds consent until verification passes', async t => {
  const f = await held(t);
  const previous = process.env.PATH;
  t.after(() => { process.env.PATH = previous; });
  process.env.PATH = '/opt/new-tools:' + previous;
  await assert.rejects(f.answer(), /stale/i);
  let row = await budget(f);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  assert.match(row.handBack, /rerun verification/i);
  const failed = structuredClone(f.configuration);
  failed.checks[0].args = ['-e', 'process.exit(1)'];
  await refresh(f, 'failed', failed);
  row = await budget(f);
  assert.equal(row.prompt.pair, undefined);
  await assert.rejects(f.answer(row.prompt.subject), /not passing/);
  assert.equal((await f.core.state()).state.reviewScopes[scope].decisions.length, 0);
  const fresh = await refresh(f, 'passing');
  const { prompt } = await budget(f);
  assert.match(prompt.question, /equivalent clean local/i);
  assert.equal(prompt.pair.verification.hash, fresh.hash);
  assert.deepEqual((await f.answer(prompt.subject)).event.payload.pair, prompt.pair);
});

test('a disclosed equivalent rerun freezes the latest verification for both jobs and provider recovery', async t => {
  const f = await held(t);
  const original = await f.answer();
  await assert.rejects(f.request('gate.execute', { ...individual, forceVerification: true }), /verification only/);
  const next = await refresh(f, 'repeat');
  assert.notEqual(next.hash, f.proof[0].hash);
  assert.equal((await refresh(f, 'repeat')).hash, next.hash);
  const calls = await restart(f);
  const row = await budget(f);
  assert.equal(row.verificationRefresh?.verification.hash, next.hash, JSON.stringify(row.prompt));
  await assert.rejects(f.request('review.execute', { consumed: f.proof }), /current approved verification/);
  assert.equal(calls(), 0);
  const launched = pairedAdapters(f, { unavailable: 'claude-code' });
  await f.request('review.execute', {}, 'repeat-pair');
  const { state } = await f.core.state();
  const start = state.reviewRounds.at(-1);
  assert.equal(start.pairGrant, original.event.hash);
  assert.deepEqual(start.refresh, row.verificationRefresh);
  const { reviewLines } = await import('../src/commands/current.js');
  assert.ok([...reviewLines({ rounds: { limit: 12, scopes: [row] } })].some(line => line.includes(next.hash)));
  assert.equal(launched(), 2);
  for (const job of Object.values(state.jobs).filter(job => job.pairGrant))
    assert.deepEqual((await f.core.store.json(job.input)).consumed, [next]);
  const { provider, subject } = (await budget(f)).providerRecovery[0];
  const later = await restart(f);
  await f.request('review.recover', { provider, subject, authority: human }, 'recover');
  assert.equal(later(), 1);
  assert.equal((await f.core.state()).state.reviewAttempts[scope][7], 3);
});

test('legacy v2 permissions never gain refresh consent and can be replaced offline after restart', async t => {
  const f = await held(t);
  const { prompt } = await budget(f);
  const { verification, refreshPolicy, planning, ...pair } = prompt.pair;
  const prior = { kind: 'review-rounds', choice: 'continue', authority: human, reviewScope: scope,
    round: 6, nextRound: 7, nextRevision: prompt.nextRevision, pair };
  const old = await f.core.append((await f.core.state()).state, 'DECIDED', prior, { id: 'legacy', hash: identity(prior) });
  await refresh(f, 'legacy-repeat');
  const calls = await restart(f);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/);
  const replacement = (await budget(f)).prompt;
  assert.equal(replacement.pair.replaces, old.event.hash);
  await f.answer(replacement.subject);
  await f.request('review.execute', {}, 'renewed');
  assert.equal(calls(), 2);
});

test('an intervening failure precludes automatic refresh even after an identical clean pass', async t => {
  const f = await held(t);
  await f.answer();
  const failed = structuredClone(f.configuration);
  failed.checks[0].args = ['-e', 'process.exit(1)'];
  await refresh(f, 'failure', failed);
  assert.deepEqual((await budget(f)).prompt.choices, ['split', 'redesign']);
  await refresh(f, 'clean');
  assert.ok((await budget(f)).prompt.pair.replaces);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/);
});

test('a changed candidate needs a fresh proposal before it can receive a pair', async t => {
  const f = await held(t);
  const calls = pairedAdapters(f);
  const first = (await budget(f)).prompt;
  const head = await branchWith(f, 'topic', 'export const answer = 42; // changed proposal\n');
  await candidate(f, 'FEATURE', head, 'replacement');
  await f.request('candidate.ready', {});
  await f.request('gate.execute', { gates: ['dependency-scan'] });
  await verifyAgain(f);
  const stale = (await budget(f)).prompt;
  assert.deepEqual(stale.choices, ['split', 'redesign']);
  assert.equal(stale.pair, undefined);
  assert.equal(stale.nextRevision, null);
  assert.match(stale.question, /propos.*current revision/i);
  const { currentSnapshot } = await import('../../plugin-src/shared/resources/protocol/current/adapter.js');
  const { delivery } = await currentSnapshot(f.context, {}, { entryPoints: { adapter: 'adapter.js', cli: null } });
  assert.equal(delivery.next.step, 'review-handback');
  assert.equal(delivery.next.label, stale.question);
  await assert.rejects(f.answer(first.subject), /stale/i);
  await assert.rejects(f.answer(stale.subject), /propos.*current revision/i);
  await refused(f);
  const fresh = (await budget(f)).prompt;
  assert.notEqual(fresh.nextRevision, first.nextRevision);
  assert.notEqual(fresh.subject, stale.subject);
  await f.answer();
  assert.equal((await budget(f)).pending.nextRevision, fresh.nextRevision);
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

test('outstanding SQLite claim blocks approval without exposing the store to older clients', async t => {
  const f = await held(t);
  assert.equal(await f.core.store.claimJob('orphan'), true);
  await assert.rejects(f.answer(), /outstanding job claims/);
  assert.equal((await f.core.store.inspect()).schemaVersion, 2);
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

async function verifyAgain(f) {
  return f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'Local fixture', scope: 'A second check' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Extra evidence' }] } });
}

test('restoring a passing revision cannot hide an unpublished pair in convergence or acceptance', async t => {
  const f = await prepared(t, false);
  const calls = pairedAdapters(f);
  const first = await f.request('review.execute', {}, 'first');
  const context = await f.request('gate.execute', { gates: ['context'] });
  const consumed = [...f.proof, ...first.event.payload.outcomes.flatMap(o => o.results), ...context.event.payload.results];
  await f.request('gate.execute', { gates: ['packet'], consumed });
  assert.equal((await f.request('milestone.check', { name: 'acceptance' })).allowed, true);
  await seedRounds(f, 5, scope);
  const next = await branchWith(f, 'topic', 'export const answer = 42; // new revision\n');
  await candidate(f, 'FEATURE', next, 'new');
  await f.request('candidate.ready', {});
  await f.request('gate.execute', { gates: ['dependency-scan'] });
  await verifyAgain(f);
  await refused(f);
  await f.answer();
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    if (type === 'BOUNDARY_REVIEWED') throw new Error('lost publication');
    return append(state, type, ...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'unpublished'), /lost publication/);
  assert.equal(calls(), 4);
  assert.equal((await git(f.repo, ['remote', 'get-url', 'origin'])).trim(), join(f.root, 'host.git'));
  await git(f.repo, ['checkout', '-B', 'topic', f.firstHead]);
  await git(f.repo, ['push', '--force', 'origin', 'HEAD:refs/heads/topic']);
  await candidate(f, 'FEATURE', f.firstHead, 'restore');
  await f.request('candidate.ready', {});
  await assert.rejects(f.request('review.execute', {}, 'eighth'), /One pair spent/);
  const row = await budget(f);
  assert.equal(row.continuation.outcome, 'hand-back');
  assert.equal(row.recent.at(-1).complete, false);
  assert.match(row.handBack, /unpublished.*No relaunch/);
  const check = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(check.allowed, false);
  assert.equal(check.outcomes.find(o => o.id === 'review').satisfied, false);
  await assert.rejects(f.request('milestone.pass', { name: 'acceptance' }));
  assert.equal(calls(), 4);
});

test('edits to agent decisions invalidate both a question and an unspent answer', async t => {
  const f = await held(t, true);
  const calls = pairedAdapters(f);
  const edit = text => writeFile(join(f.home, 'scratchpad.md'), `# Decisions\n\n## Approach\n\n**Answered by:** agent\n\n${text}\n`);
  await edit('First decision');
  await assert.rejects(f.answer(), /stale/i);
  await f.answer((await budget(f)).prompt.subject);
  await edit('New decision');
  await assert.rejects(f.request('review.execute', {}), /decisions changed/i);
  assert.deepEqual((await budget(f)).prompt.choices, ['split', 'redesign']);
  assert.equal(calls(), 0);
});

test('a new verification after reservation stops both initial jobs without reopening the pair', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    const saved = await append(state, type, ...args);
    if (type === 'REVIEW_ROUND_STARTED') await verifyAgain(f);
    return saved;
  };
  const pair = await f.request('review.execute', {}, 'late-evidence');
  for (const outcome of pair.event.payload.outcomes) assert.match(outcome.reason, /evidence changed after reservation/);
  await assert.rejects(f.request('review.execute', {}, 'other'), /spent/i);
  assert.equal(calls(), 0);
});

test('a pending pair blocks supplemental jobs, while completed publication releases the restriction', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const assess = gate => f.request('gate.execute', { gates: [gate], configuration: reviewConfig });
  for (const gate of ['code', 'spec', 'judge']) await assert.rejects(assess(gate), /No extra reviewer jobs/);
  assert.equal(calls(), 0);
  await f.request('review.execute', {}, 'only');
  assert.equal(calls(), 2);
  await assess('code');
  assert.equal(calls(), 3);
});

test('a confirmed abandonment settles a claim without making its job launchable again', async t => {
  const f = await held(t);
  const { state } = await f.core.state();
  const jobId = 'c'.repeat(64);
  const job = { jobId, input: state.candidate, gates: ['verification'], owner: { processId: process.pid, processStartedAt: 'exited' } };
  await f.core.append(state, 'JOB_STARTED', job, { id: 'start_' + jobId, hash: identity(job) });
  assert.equal(await f.core.store.claimJob(jobId), true);
  await f.request('job.abandon', { jobId, reason: 'Fixture process exited' });
  assert.equal((await f.core.store.inspect()).openJobs, 0);
  const calls = await restart(f);
  await f.answer((await budget(f)).prompt.subject);
  await f.request('review.execute', {});
  assert.equal(calls(), 2);
  assert.equal(await f.core.store.claimJob(jobId), false);
  assert.ok((await f.core.state()).state.jobs[jobId].abandoned);
});

test('an intermediate goal approval lacking current pins retains only historical qualification', async () => {
  for (const pair of [undefined, { version: 1 }]) {
    const entry = { round: 6, decisions: [], revisions: [] };
    const state = { reviewScopes: { [scope]: entry }, dials: { autonomy: { value: 'goal' } } };
    recordRoundDecision(state, { reviewScope: scope, choice: 'continue', round: 6, nextRound: 7, nextRevision: 'B', pair }, 'earlier');
    assert.equal(humanRoundDecision(state, scope, 7, 'B'), null);
    state.dials.autonomy.value = 'supervised';
    assert.equal(humanRoundDecision(state, scope, 7, 'B'), null);
    entry.round = 7;
    entry.revisions.push({ round: 7, revision: 'B' });
    assert.equal(humanRoundDecision(state, scope, 7, 'B').event, 'earlier');
  }
});

async function retainOldGrant(f) {
  const { prompt } = await budget(f);
  const value = { kind: 'review-rounds', choice: 'continue', authority: human, reviewScope: scope,
    round: 6, nextRound: 7, nextRevision: prompt.nextRevision, pair: { ...prompt.pair, version: 1 } };
  delete value.pair.decisions;
  await f.core.append((await f.core.state()).state, 'DECIDED', value, { id: 'old-decision', hash: identity(value) });
  const db = new DatabaseSync(join(f.core.store.area, DATABASE_NAME));
  try {
    db.prepare("UPDATE metadata SET value=? WHERE key='review-admission'").run(JSON.stringify({ admission: 'one-pair/1' }));
  } finally { db.close(); }
}

test('a prior writer’s unused grant needs a fresh answer and cannot be used as an individual launch', async t => {
  const f = await held(t);
  await retainOldGrant(f);
  await f.request('run.resume-current', { runId: 'run-one', implementers: ['implementer-one'], reviewUpgrade: human });
  const calls = await restart(f);
  await assert.rejects(f.request('gate.execute', individual), /cannot start round 7/);
  const row = await budget(f);
  assert.equal(row.pending, null);
  assert.equal(row.prompt.pair.version, 2);
  await f.answer(row.prompt.subject);
  await f.request('review.execute', {}, 'authorized');
  assert.equal(calls(), 2);
  assert.equal((await budget(f)).round, 7);
});

test('a decision edited after the reservation cannot enter either reviewer packet', async t => {
  const f = await held(t, true);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    const result = await append(state, type, ...args);
    if (type === 'REVIEW_ROUND_STARTED')
      await writeFile(join(f.home, 'scratchpad.md'), '# Decisions\n\n## Approach\n\n**Answered by:** agent\n\nLate change.\n');
    return result;
  };
  const pair = await f.request('review.execute', {}, 'changed');
  assert.equal(pair.event.payload.outcomes.length, 2);
  for (const outcome of pair.event.payload.outcomes) assert.match(outcome.reason, /agent decisions/i);
  assert.equal(calls(), 0);
});

test('an unused old goal grant cannot override a fresh supervised answer after handback', async t => {
  const f = await held(t);
  await retainOldGrant(f);
  await f.request('run.resume-current', { runId: 'run-one', implementers: ['implementer-one'], reviewUpgrade: human });
  const calls = await restart(f);
  await f.request('run.set-dial', { dial: 'autonomy', value: 'supervised', actor: 'human',
    authority: human, reason: 'Return control to the fixture operator' });
  await assert.rejects(f.request('review.execute', {}), /round 7 only/);
  assert.equal(calls(), 0);
  const row = await budget(f);
  assert.equal(row.pending, null);
  await f.answer(row.prompt.subject);
  const result = await f.request('review.execute', {}, 'supervised');
  assert.deepEqual(result.event.payload.outcomes.map(o => o.status), ['completed', 'completed']);
  assert.equal(calls(), 2);
  assert.equal((await budget(f)).round, 7);
});

async function interruptedPair(t, count = 6, extra = {}) {
  const f = await prepared(t, true);
  await seedRounds(f, count, scope);
  await assert.rejects(f.request('review.execute', {}), /cannot start round|round 12/i);
  const prompt = (await budget(f)).prompt;
  await f.request('human.decide', { kind: 'review-rounds', reviewScope: scope, choice: 'continue',
    subject: prompt.subject, authority: human, reason: 'one pair', consequences: 'no retries' });
  const calls = pairedAdapters(f, { unavailable: 'claude-code', ...extra });
  const first = await f.request('review.execute', {}, 'original');
  assert.equal(calls(), 2);
  const row = await budget(f);
  assert.equal(row.round, count + 1);
  assert.deepEqual(row.providerRecovery.map(o => o.provider), ['claude-code']);
  const { provider, subject } = row.providerRecovery[0];
  const { reviewLines } = await import("../src/commands/current.js");
  const lines = [...reviewLines({ rounds: { limit: 12, scopes: [row] } })];
  assert.ok(lines.some(line => line.includes("review.recover") && line.includes(provider) && line.includes(subject)));
  assert.notEqual(row.prompt.subject, subject);
  return { f, first, approval: { provider, subject, authority: human } };
}

test('human recovery preserves a completed peer, repeats one unavailable assessment and qualifies in the same round', async t => {
  const { f, first, approval } = await interruptedPair(t);
  const calls = await restart(f);
  await assert.rejects(f.request('review.recover', { provider: approval.provider, subject: approval.subject, preauthorized: true }), /preauthorized/);
  for (const patch of [{ authority: undefined }, { provider: 'codex' }, { subject: 'stale' },
    { originalInput: { configuration: { model: 'other' } } }]) {
    await assert.rejects(f.request('review.recover', { ...approval, ...patch }));
  }
  assert.equal(calls(), 0);
  const recovered = await f.request('review.recover', approval, 'recover-once');
  assert.equal(calls(), 1);
  const { state, events } = await f.core.state();
  assert.equal(events.filter(e => e.type === 'REVIEW_ROUND_STARTED').length, 1);
  assert.equal(state.reviewScopes[scope].round, 7);
  assert.equal(state.reviewAttempts[scope][7], 3);
  assert.equal(state.boundaryReviewHistory.length, 7);
  const outcomes = state.boundaryReviewHistory.at(-1).outcomes;
  assert.deepEqual(outcomes.find(o => o.provider === 'codex'), first.event.payload.outcomes.find(o => o.provider === 'codex'));
  assert.deepEqual(outcomes.find(o => o.provider === approval.provider).attempts.map(a => a.kind), ['initial', 'recovery']);
  assert.equal((await f.request('review.recover', approval, 'recover-once')).event.hash, recovered.event.hash);
  await assert.rejects(f.request('review.recover', approval, 'another'));
  await assert.rejects(f.request('review.execute', {}, 'new-pair'), /spent/i);
  assert.equal(calls(), 1);
  const context = await f.request('gate.execute', { gates: ['context'] });
  const consumed = [...f.proof, ...outcomes.flatMap(o => o.results), ...context.event.payload.results];
  await f.request('gate.execute', { gates: ['packet'], consumed });
  const check = await f.request('milestone.check', { name: 'acceptance' });
  assert.ok(check.allowed, JSON.stringify(check.missing));
});

test('changing the evidence after a failed pair invalidates recovery before launch', async t => {
  const { f, approval } = await interruptedPair(t);
  await verifyAgain(f);
  const calls = await restart(f);
  await assert.rejects(f.request('review.recover', approval), /stale recovery/);
  assert.equal(calls(), 0);
  assert.equal((await budget(f)).providerRecovery, undefined);
});

test('simultaneous requests and a second outage consume at most one new attempt, including after restart', async t => {
  const { f, approval } = await interruptedPair(t);
  const calls = pairedAdapters(f, { unavailable: approval.provider });
  const attempts = await Promise.allSettled(['a', 'b'].map(id => f.request('review.recover', approval, id)));
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  assert.equal(calls(), 1);
  const next = await restart(f);
  await assert.rejects(f.request('review.recover', approval, 'c'));
  assert.equal(next(), 0);
  const row = await budget(f);
  assert.equal(row.providerRecovery, undefined);
  assert.equal(row.round, 7);
  assert.match(row.handBack, /spent/);
});

test('a recovery at twelve retains the peer failure and cannot open round thirteen', async t => {
  const { f, approval, first } = await interruptedPair(t, 11, { blocking: ['codex'] });
  const calls = await restart(f);
  await f.request('review.recover', approval, 'last');
  const { state } = await f.core.state();
  const outcome = rows => rows.find(row => row.provider === 'codex');
  assert.deepEqual(outcome(state.boundaryReviewHistory.at(-1).outcomes), outcome(first.event.payload.outcomes));
  const status = await budget(f);
  assert.equal(status.round, 12);
  assert.equal(status.spentRevision, status.recent.at(-1).revision);
  await assert.rejects(f.request('review.execute', {}, 'thirteen'));
  assert.equal(calls(), 1);
});

test('a new candidate record for the same revision keeps a completed final pair, never a different revision', async t => {
  const { f, approval } = await interruptedPair(t, 11);
  await restart(f);
  await f.request('review.recover', approval, 'recover-at-twelve');
  const { state } = await f.core.state();
  const { checkPairEvidence } = await import('../../plugin-src/shared/resources/protocol/current/one-pair.js');
  const pair = state.boundaryReviewHistory.at(-1);
  await candidate(f, 'FEATURE', f.firstHead, 'fresh-record');
  const { state: refreshed } = await f.core.state();
  assert.notEqual(refreshed.candidate.hash, state.candidate.hash);
  const { boundaryReviews } = await import('../../plugin-src/shared/resources/protocol/current/boundary-review.js');
  const result = await boundaryReviews(f.core, refreshed, await f.core.store.json(refreshed.candidate));
  assert.equal(result.outcome, 'PASS', result.summary);
  const { members } = result;
  const changed = structuredClone(members);
  changed[0].consumed = [{ hash: identity('different proof') }];
  checkPairEvidence(refreshed, pair.roundPolicy, changed);
  assert.ok(changed.every(m => m.qualification));
  checkPairEvidence(refreshed, pair.roundPolicy, members);
  assert.ok(members.every(m => !m.qualification));
  checkPairEvidence(refreshed, { ...pair.roundPolicy, revision: identity('new content') }, members);
  assert.ok(members.every(m => m.qualification));
});

test('oversized provider recovery preserves the original grant, peer and remaining recovery', async t => {
  const f = await held(t, true);
  await f.answer();
  const calls = pairedAdapters(f, { unavailable: 'claude-code' });
  const provider = 'claude-code';
  const adapter = f.core.runtime.evaluators[provider];
  const { executeGates } = await import('../../plugin-src/shared/resources/protocol/current/execution.js');
  const { MAX_PROMPT_CHARACTERS_LIMIT } = await import('../../plugin-src/shared/resources/protocol/local-agent-adapters.js');
  const { state, events } = await f.core.state();
  const { modelProvider, reason, ...configuration } = state.reviewerSelection.selection.reviewers.find(row => row.provider === provider);
  configuration.reviewerSelection = state.reviewerSelection.event;
  const tracker = join(f.home,'tracker.md');
  await writeFile(tracker,'x');
  const measure = () => executeGates(f.core,{gates:['review'],configuration},{id:'preview'},
    { state,events,adapter,onePair:true,initialEstablished:false,preflight:true });
  const initial = await measure();
  // Near the cap the inline risk packet moves to evidence/risk.json.
  // Account for that change before testing the exact recovery boundary.
  const offset = MAX_PROMPT_CHARACTERS_LIMIT-initial+1;
  await writeFile(tracker,'x'.repeat(offset));
  const remaining = MAX_PROMPT_CHARACTERS_LIMIT - await measure();
  await writeFile(tracker,'x'.repeat(offset+remaining));
  assert.equal(await measure(), MAX_PROMPT_CHARACTERS_LIMIT);
  await f.request('review.execute', {}, 'at-limit');
  assert.equal(calls(),2);
  const snapshot = await f.core.state();
  const option = (await budget(f)).providerRecovery.find(o=>o.provider===provider);
  const approval = {provider,subject:option.subject,authority:human};
  adapter.selfValidation = true;
  await assert.rejects(f.request('review.recover',approval,'too-large'), /prompt.*524288/i);
  assert.equal(calls(),2);
  assert.equal((await f.core.state()).events.length,snapshot.events.length);
  assert.deepEqual((await budget(f)).providerRecovery,[option]);
});

test('verification wins a race with reservation and the losing request cannot spend the replacement', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (...args) => {
    if (args[1] === 'REVIEW_ROUND_STARTED') {
      f.core.append = append;
      await verifyAgain(f);
    }
    return append(...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'racing'), /Concurrent update/);
  assert.equal(calls(), 0);
  const row = await budget(f);
  assert.equal(row.attempts.next, 0);
  assert.ok(row.prompt.pair.replaces);
  await f.answer(row.prompt.subject);
  await f.request('review.execute', {}, 'fresh-request');
  assert.equal(calls(), 2);
  assert.equal((await f.core.state()).state.reviewRounds.length, 1);
});

test('after one job starts a replacement cannot reopen either slot even across a crash and new verification', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  let started = false;
  f.core.append = async (...args) => {
    if (args[1] === 'JOB_STARTED' && args[2].pairGrant) {
      if (started) throw new Error('second slot interrupted');
      started = true;
    }
    if (args[1] === 'BOUNDARY_REVIEWED') throw new Error('publication interrupted');
    return append(...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'half'), /publication interrupted/);
  assert.equal(calls(), 1);
  const later = await restart(f);
  await verifyAgain(f);
  const row = await budget(f);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  await assert.rejects(f.answer(row.prompt.subject), /spent/i);
  for (const id of ['half', 'another']) await assert.rejects(f.request('review.execute', {}, id), /spent/i);
  const { state } = await f.core.state();
  assert.equal(state.reviewAttempts[scope][7], 1);
  assert.equal(state.reviewRounds.length, 1);
  assert.equal(later(), 0);
});

test('changed output bytes on identical successful commands require a fresh decision', async t => {
  const f = await prepared(t);
  const output = join(f.root, 'check-output');
  const configuration = structuredClone(f.configuration);
  configuration.checks[0].args = ['-e', 'process.stdout.write(require("fs").readFileSync(process.argv[1]))', output];
  await writeFile(output, 'one');
  await refresh(f, 'before', configuration);
  await seedRounds(f, 6, scope);
  await refused(f);
  await f.answer();
  await writeFile(output, 'two');
  await refresh(f, 'after', configuration);
  assert.ok((await budget(f)).prompt.pair.replaces);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/);
});

test('a preflight PATH change leaves the approval unspent and recoverable', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const previous = process.env.PATH;
  t.after(() => { process.env.PATH = previous; });
  const put = f.core.store.put.bind(f.core.store);
  f.core.store.put = async (value, ...args) => {
    const saved = await put(value, ...args);
    if (String(value).includes('"kind":"boundary-review-baseline"')) process.env.PATH = '/opt/new-tools:' + previous;
    return saved;
  };
  await assert.rejects(f.request('review.execute', {}, 'late-drift'), /verification/i);
  assert.equal(calls(), 0);
  assert.equal((await f.core.state()).state.reviewRounds.length, 0);
  await refresh(f, 'changed-environment');
  assert.ok((await budget(f)).prompt.pair.replaces);
});

test('a superseding implementation decision with identical commitments invalidates a proposed pair', async t => {
  const f = await held(t);
  const { subject } = await f.core.commitments();
  await f.request('human.decide', { kind: 'amend', actions: ['authorize-implementation'], previousSubject: subject,
    subject, authority: human, reason: 'Renew implementation', consequences: 'New candidate required' });
  assert.equal((await budget(f)).prompt.pair, undefined);
  await assert.rejects(f.answer(), /stale/i);
});

test('an intervening planning assessment blocks automatic refresh', async t => {
  const f = await held(t);
  const grant = await f.answer();
  const { state } = await f.core.state();
  const result = await f.core.store.putJson({ kind: 'planning-review', outcome: 'FAIL', findings: [] });
  const payload = { artifact: 'spec', subject: state.specValidation.spec.hash, result, outcome: 'FAIL' };
  await f.core.append(state, 'PLANNING_REVIEWED', payload, { id: 'later-planning', hash: identity(payload) });
  await refresh(f, 'repeat-after-planning');
  assert.equal((await budget(f)).prompt.pair.replaces, grant.event.hash);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/i);
});

test('a lost original receipt allows fresh verification but cannot silently carry approval', async t => {
  const f = await held(t);
  const grant = await f.answer();
  await rm(join(f.core.store.area, 'objects', f.proof[0].hash.slice(7)));
  const calls = await restart(f);
  assert.equal((await budget(f)).prompt.pair, undefined);
  await refresh(f, 'after-loss');
  const { prompt } = await budget(f);
  assert.equal(prompt.pair.replaces, grant.event.hash);
  await f.answer(prompt.subject);
  await f.request('review.execute', {}, 'after-loss-pair');
  assert.equal(calls(), 2);
});

test('a previous supervised attempt reserves revision 12 without spending its later bounded approval', async t => {
  const f = await prepared(t, false);
  await seedRounds(f, 11, scope);
  await assert.rejects(f.request('review.execute', {}), /round 12/i);
  const { prompt } = await budget(f);
  const grant = await f.request('human.decide', { kind: 'review-rounds', reviewScope: scope, choice: 'continue',
    subject: prompt.subject, authority: human, reason: 'one pair', consequences: 'no retries' });
  await verifyAgain(f);
  const { state, events } = await f.core.state();
  // Project an earlier non-substantive supervised attempt on the same revision.
  const slot = { scope, round: 12, revision: prompt.nextRevision };
  recordAttempt(state, slot);
  const current = async () => (await reviewBudget(f.core, state, events, { goal: true })).scopes.find(row => row.scope === scope);
  const row = await current();
  assert.equal(row.prompt.pair.replaces, grant.event.hash);
  assert.equal(row.prompt.nextRound, 12);
  assert.equal(row.prompt.nextRevision, slot.revision);
  assert.equal(state.reviewAttempts[scope][12], 1);
  while (state.reviewAttempts[scope][12] < 12) recordAttempt(state, slot);
  assert.deepEqual((await current()).prompt.choices, ['split', 'redesign']);
});

test('a new specification validation blocks automatic refresh even with unchanged documents', async t => {
  const f = await held(t);
  const grant = await f.answer();
  await f.request('spec.validate', {}, 'new-validation');
  await refresh(f, 'repeat-after-validation');
  const row = await budget(f);
  assert.equal(row.verificationRefresh, undefined);
  assert.equal(row.prompt.pair.replaces, grant.event.hash);
  await assert.rejects(f.request('review.execute', {}), /evidence changed/i);
});

async function changeDuringPreparation(t, change, expected) {
  const f = await held(t);
  await f.answer();
  await refresh(f, 'repeat-before-change');
  assert.ok((await budget(f)).verificationRefresh);
  const calls = pairedAdapters(f);
  const put = f.core.store.put.bind(f.core.store);
  let injected = false;
  f.core.store.put = async (bytes, ...args) => {
    const ref = await put(bytes, ...args);
    if (typeof bytes === 'string' && bytes.startsWith('{"kind":"boundary-review-baseline"')) {
      injected = true;
      await change(f);
    }
    return ref;
  };
  await assert.rejects(f.request('review.execute', {}, 'drift-during-preparation'), expected);
  assert.ok(injected);
  assert.equal(calls(), 0);
  assert.equal((await f.core.state()).state.reviewRounds.length, 0);
  assert.equal((await budget(f)).attempts.next, 0);
  return f;
}

test('losing the original proof during preparation leaves the pair unused', async t => {
  const f = await changeDuringPreparation(t, f => rm(join(f.core.store.area, 'objects', f.proof[0].hash.slice(7))), /evidence changed/i);
  assert.ok((await budget(f)).prompt.pair.replaces);
});

test('editing an agent decision during preparation leaves the pair unused', async t => {
  const f = await changeDuringPreparation(t, f => writeFile(join(f.home, 'scratchpad.md'),
    '# Decisions\n\n## Approach\n\n**Answered by:** agent\n\nDuring preparation.\n'), /decisions changed/i);
  assert.deepEqual((await budget(f)).prompt.choices, ['split', 'redesign']);
});

test('an open planning start blocks pair approval until its matching publication', async t => {
  const f = await held(t);
  const { state } = await f.core.state();
  const slot = { scope: 'planning:spec', round: 1, epoch: 0, revision: state.specValidation.spec.hash };
  const payload = { slot, request: 'running' };
  const start = await f.core.append(state, 'PLANNING_REVIEW_STARTED', payload, { id: 'planning-start', hash: identity(payload) });
  const row = await budget(f);
  assert.equal(row.prompt.pair, undefined);
  assert.match(row.prompt.question, /planning:spec.*unsettled/i);
  await assert.rejects(f.answer(), /stale/i);
  const result = await f.core.store.putJson({ kind: 'planning-review', outcome: 'PASS', findings: [] });
  const publish = { start: start.event.hash, slot, artifact: 'spec', subject: slot.revision, outcome: 'PASS', result };
  await f.core.append(start.state, 'PLANNING_REVIEWED', publish, { id: 'running', hash: identity(publish) });
  await f.answer((await budget(f)).prompt.subject);
  assert.equal((await budget(f)).pending.nextRound, 7);
});

for (const first of ['resume', 'verification']) {
  test('clearing the approved park preserves equivalent refresh with ' + first + ' first', async t => {
    const f = await held(t);
    await park(f);
    const grant = await f.answer((await budget(f)).prompt.subject);
    const resume = () => f.request('run.continue', { authority: human });
    if (first === 'resume') await resume();
    const latest = await refresh(f, 'park-verification');
    if (first === 'verification') {
      await assert.rejects(f.request('review.execute', {}), /active goal/iu);
      await resume();
    }
    const calls = await restart(f);
    assert.equal((await budget(f)).verificationRefresh?.verification.hash, latest.hash);
    await f.request('review.execute', {}, 'after-resume');
    const { state } = await f.core.state();
    assert.equal(state.reviewRounds.at(-1).pairGrant, grant.event.hash);
    assert.equal(calls(), 2);
  });
}

test('planning admission waits only through publication of a reserved pair', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const { checkAdmission } = await import('../../plugin-src/shared/resources/protocol/current/round-admission.js');
  const slot = { scope: 'planning:spec', round: 1, epoch: 0, revision: 'spec' };
  const append = f.core.append.bind(f.core);
  let checked = false;
  f.core.append = async (state, type, ...args) => {
    const saved = await append(state, type, ...args);
    if (type === 'REVIEW_ROUND_STARTED') {
      await assert.rejects(checkAdmission(f.core, await f.core.state(), slot), /Finish the reserved pair/);
      checked = true;
    }
    return saved;
  };
  await f.request('review.execute', {}, 'reserved-with-planning');
  assert.ok(checked);
  assert.equal(calls(), 2);
  await checkAdmission(f.core, await f.core.state(), slot);
});

test('validated identical reselection preserves approval, changed direction invalidates it', async t => {
  const f = await held(t);
  const prior = (await f.core.state()).state.reviewerSelection.event;
  await f.answer();
  const repeated = await f.request('review.select', selection());
  assert.equal(repeated.state.reviewerSelection.event, prior);
  assert.equal(repeated.reused, true);
  await f.request('review.select', { ...selection(), previous: prior, instruction: 'Change review direction' });
  await assert.rejects(f.request('review.execute', {}), /selection|approval|one pair/iu);
});

test('recovery subject tolerates a report but new evidence invalidates it', async t => {
  const { f, approval } = await interruptedPair(t);
  const state = (await f.core.state()).state;
  await f.core.append(state, 'REPORTED', { summary: 'Progress' }, { id: 'progress-only', hash: identity({}) });
  assert.equal((await budget(f)).providerRecovery[0].subject, approval.subject);
  await f.request('report.target', { target: 't3:thread', title: 'Recovery progress' });
  await f.request('decision.ask', { kind: 'review-rounds', subject: approval.subject, question: 'Recover this provider?' });
  assert.equal((await budget(f)).providerRecovery[0].subject, approval.subject);
  await f.request('spec.validate', {});
  await assert.rejects(f.request('review.recover', approval), /stale recovery/);
});

const resumeRun = f => f.request('run.resume-current', { runId: 'run-one', implementers: ['implementer-one'] });

test('resumption publishes the retained pair once with a non-default original request and no launches', async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    if (type === 'BOUNDARY_REVIEWED') throw new Error('publication interrupted');
    return append(state, type, ...args);
  };
  const input = { configuration: { timeoutSeconds: 210 } };
  await assert.rejects(f.request('review.execute', input, 'publish-resume'), /publication interrupted/);
  assert.equal(calls(), 2);
  const later = await restart(f);
  await Promise.allSettled([resumeRun(f), resumeRun(f)]);
  await resumeRun(f);
  const { events } = await f.core.state();
  assert.equal(events.filter(row => row.type === 'BOUNDARY_REVIEWED' && row.operation.id === 'publish-resume').length, 1);
  assert.equal(later(), 0);
});

for (const obstacle of ['missing receipt', 'missing baseline', 'failed verification'])
test('resumption leaves publication pending after ' + obstacle, async t => {
  const f = await held(t);
  await f.answer();
  const calls = pairedAdapters(f);
  const append = f.core.append.bind(f.core);
  f.core.append = async (state, type, ...args) => {
    if (type === 'BOUNDARY_REVIEWED') throw new Error('interrupted');
    return append(state, type, ...args);
  };
  await assert.rejects(f.request('review.execute', {}, 'lost-publication'), /interrupted/);
  assert.equal(calls(), 2);
  const later = await restart(f);
  if (obstacle === 'missing baseline') {
    const { state } = await f.core.state();
    await rm(join(f.core.store.area, 'objects', state.reviewRounds.at(-1).baseline.hash.slice(7)));
  } else if (obstacle === 'missing receipt') {
    const job = Object.values((await f.core.state()).state.jobs).find(job => job.pairGrant && job.finished);
    const result = await f.core.store.json(job.results[0]);
    await rm(join(f.core.store.area, 'objects', result.receipt.hash.slice(7)));
  } else {
    const failed = structuredClone(f.configuration);
    failed.checks[0].args = ['-e', 'process.exit(1)'];
    await refresh(f, 'failed-on-resume', failed);
  }
  await resumeRun(f);
  assert.equal((await f.core.state()).events.some(row => row.type === 'BOUNDARY_REVIEWED'
    && row.operation.id === 'lost-publication'), false);
  assert.equal(later(), 0);
});

test('startup consent recovers only a proven native spawn failure once on its named slot', async t => {
  const f = await held(t);
  const provider = 'claude-code';
  const { prompt } = await budget(f);
  const option = prompt.startupOptions.find(item => item.provider === provider);
  await f.request('human.decide', { kind: 'review-rounds', reviewScope: scope, choice: 'continue', subject: option.subject,
    authority: { ...human, instruction: option.question + ' Yes.' }, reason: 'Allow startup recovery', consequences: 'One extra attempt' });
  pairedAdapters(f);
  const { runAgentProcess } = await import('../../plugin-src/shared/resources/protocol/local-agent-adapters.js');
  Object.assign(f.core.runtime.evaluators[provider], { reportsSpawn: true, runStage(_, hooks) {
    return runAgentProcess(join(f.repo, 'absent'), [], { cwd: f.repo, input: '', timeoutSeconds: 10, onSpawn: hooks.onSpawn });
  } });
  const first = await f.request('review.execute', { configuration: { timeoutSeconds: 90 } }, 'missing-binary');
  const failed = first.event.payload.outcomes.find(row => row.provider === provider);
  assert.equal(failed.spawnFailure, 'ENOENT', JSON.stringify(failed));
  const [recovery] = (await budget(f)).providerRecovery;
  assert.equal(recovery.preauthorized, true);
  const request = { provider, subject: recovery.subject, preauthorized: true };
  const calls = await restart(f);
  await assert.rejects(f.request('review.recover', { ...request, provider: 'codex' }));
  await f.request('review.recover', request, 'startup');
  await assert.rejects(f.request('review.recover', request, 'second'));
  assert.equal(calls(), 1);
  assert.equal((await budget(f)).round, 7);
});

test('the verification start reserves its own execution before an identical caller can claim it', async t => {
  const f = await prepared(t);
  const append = f.core.append.bind(f.core);
  let raced = false;
  f.core.append = async (state, type, payload, operation) => {
    if (type !== 'JOB_STARTED' || payload.gates[0] !== 'verification') return append(state, type, payload, operation);
    const winner = { ...payload, owner: { ...payload.owner, verificationClaim: 'other-owner' } };
    await append(state, type, winner, operation);
    assert.equal(await f.core.store.claimJob(payload.jobId), false, 'old clients cannot acquire the live slot');
    raced = true;
    return append(state, type, payload, operation);
  };
  const result = await f.request('gate.execute', { gates: ['verification'], configuration: f.configuration,
    forceVerification: true }, 'duplicate-owner');
  assert.ok(raced);
  assert.equal(result.status, 'UNAVAILABLE');
  const job = (await f.core.state()).state.jobs[result.jobId];
  assert.equal(job.owner.verificationClaim, 'other-owner');
  assert.ok(!job.finished && !job.abandoned);
});

test('resume settles only a confirmed local dead verification, fencing stale proof', async t => {
  const f = await prepared(t);
  const { state } = await f.core.state();
  const session = Object.values(state.jobs).find(job => job.gates.includes('verification')).owner.session;
  assert.ok(session);
  for (const [index, [pid, witness, gate]] of [[2147483647, session, 'verification'], [process.pid, session, 'verification'],
    [2147483647, 'foreign', 'verification'], [2147483647, session, 'review']].entries()) {
    const jobId = String(index + 1).repeat(64);
    const job = { jobId, input: state.candidate, gates: [gate], owner: { processId: pid, processStartedAt: 'gone', session: witness } };
    if (gate === 'verification') job.owner.verificationClaim = jobId;
    await f.core.append((await f.core.state()).state, 'JOB_STARTED', job, { id: 'start_' + jobId, hash: identity(job) });
  }
  assert.equal((await f.core.store.inspect()).openJobs, 3);
  await resumeRun(f);
  const next = (await f.core.state()).state;
  assert.deepEqual(Object.values(next.jobs).filter(job => job.abandoned).map(job => job.jobId), ['1'.repeat(64)]);
  assert.equal((await f.core.store.inspect()).openJobs, 2);
  assert.equal(await f.core.store.claimJob('1'.repeat(64)), false);
  await assert.rejects(f.core.currentResult(f.proof[0], await f.core.store.json(state.candidate), next), /fresh verification/);
});

test('ambiguous captured encoding cannot carry approval even on apparently identical logs', async t => {
  const f = await prepared(t);
  f.configuration.checks[0].args = ['-e', 'process.stderr.write(Buffer.from([255]))'];
  await refresh(f, 'invalid-utf8');
  await seedRounds(f, 6, scope);
  await refused(f);
  await f.answer();
  await refresh(f, 'another-invalid-utf8');
  assert.ok((await budget(f)).prompt.pair.replaces);
});

test('only declared structured timing may change during equivalent refresh, and both raw logs survive', async t => {
  const f = await prepared(t);
  const check = f.configuration.checks[0];
  check.timing = 'node-tap/1';
  check.args = ['-e', 'console.log("TAP version 13\\nok 1 - sample\\n  ---\\n  duration_ms: "+Date.now()+"\\n  ...\\n1..1\\n# tests 1\\n# pass 1\\n# fail 0\\n# duration_ms "+Date.now())'];
  const before = await refresh(f, 'first-tap');
  await seedRounds(f, 6, scope);
  await refused(f);
  await f.answer();
  await f.request('decision.ask', { kind: 'review-rounds', question: 'Check timing?' });
  await f.request('report.target', { target: 't3:thread', title: 'Verification progress' });
  const after = await refresh(f, 'second-tap');
  const output = async ref => (await f.core.store.json((await f.core.store.json(ref)).runner)).receipts[0].stdout;
  assert.notEqual((await output(before)).hash, (await output(after)).hash);
  assert.ok((await budget(f)).verificationRefresh);
  const { tapTiming } = await import('../../plugin-src/shared/resources/protocol/current/refresh-receipt.js');
  const valid = "TAP version 13\n# Subtest: abc\nok 1 - abc\n  ---\n  duration_ms: 4\n  type: 'test'\n  ...\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 6\n";
  const vary = text => text.replace('duration_ms: 4', 'duration_ms: 9').replace('duration_ms 6', 'duration_ms 2');
  assert.deepEqual(tapTiming(valid), tapTiming(vary(valid)));
  const skip = valid.replace('# Subtest: abc\n', '').replace('abc', 'abc # SKIP disabled');
  assert.notDeepEqual(tapTiming(skip), tapTiming(vary(skip)));
  for (const broken of ['# Subtest: abc\nok 1 - abc\n', '  ...\n', '1..1\n', '# fail 0\n', '# tests 1\n']) {
    const invalid = valid.replace(broken, '');
    assert.notDeepEqual(tapTiming(invalid), tapTiming(vary(invalid)));
  }
  assert.notDeepEqual(tapTiming('duration_ms: 123'), tapTiming('duration_ms: 125'));
  assert.notDeepEqual(tapTiming('TAP version 13\n# tests 1\n# pass 0'), tapTiming('TAP version 13\n# tests 1\n# pass 1'));
});
