import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, realpath, rm, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepWarren } from '../../plugin-src/shared/resources/protocol/current/warren-sweep.js';
import { answerFromCli } from '../../plugin-src/shared/resources/protocol/current/warren-answer.js';
import { parkRetryContinuations } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { answerRemedy } from '../../plugin-src/shared/resources/protocol/current/warren-answer.js';
import { resumer, acquireSweepLock, controllerLive, coordinatorSpawner, amendmentFor, sweepRedactor, runSweepCommand }
  from '../../plugin-src/shared/resources/protocol/current/warren-sweep-host.js';
import { runLoggedCoordinator, COORDINATOR_LOG_ENTRY } from '../../plugin-src/shared/resources/protocol/current/warren-coordinator-log.js';
import { currentPark } from '../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { slackSender, warrenQuestionsClient, hostRedactor } from '../../plugin-src/shared/resources/protocol/current/warren-questions.js';
import { withStandardOptions } from '../../plugin-src/shared/resources/protocol/current/warren-park.js';
import { parkLine } from '../src/commands/warren.js';
import { ledgerFixture, fakeQuestions, fakeGithub, fakeSlack, simulateResume } from './helpers/warren-park-fixture.js';

const secret = parts => parts.join('');
// What an admitted dispatch leaves in the ledger: a reserved pending workload.
const admit = fx => fx.ledger.change(fx.workflowId, 'admit-' + Math.random().toString(36).slice(2), { kind: 'fake-admit' }, state => { state.pending = { requestId: 'r', submission: 'reserved' }; });
function harness(fx, over = {}) {
  const calls = { resume: [], cancel: [], spawn: [] };
  const deps = { questions: fakeQuestions(), github: fakeGithub(), slack: fakeSlack(), calls,
    cancel: async ({ workflowId, operationId, human }) => { calls.cancel.push(human); fx.ledger.cancel(workflowId, operationId, human); },
    resume: async args => { calls.resume.push(args); simulateResume(fx.ledger, args.workflowId, String(calls.resume.length)); return { kind: args.fragment.kind, summary: 'resumed', coordinate: true }; },
    controllerLive: async () => true, spawnCoordinator: async id => { calls.spawn.push(id); }, checkpointPark: async () => null, amendmentFor: async () => null, ...over };
  let clock = Date.parse('2026-12-05T09:00:00Z');
  return { deps, calls, now: () => clock, advance: ms => { clock += ms; }, run: (options = {}) => sweepWarren({ ledger: fx.ledger, deps, now: () => clock, ...options }) };
}
const park = fx => currentPark(fx.ledger.status(fx.workflowId).lifecycle);
const lastQuestion = h => [...h.deps.questions.rows.values()].at(-1);
function failing(target, method, times) {
  const original = target[method].bind(target);
  let left = times;
  target[method] = async (...args) => { if (left-- > 0) throw new Error(`${method} down`); return original(...args); };
}

test('a failed answer outcome or follow-up comment is retried by a later sweep (review F1)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'extend-2' });
  failing(h.deps.questions, 'outcome', 1);
  h.deps.github.failPost = true;
  await h.run();
  assert.equal(h.calls.resume.length, 1, 'the effect runs once');
  assert.equal(lastQuestion(h).outcomes.length, 0);
  h.deps.github.failPost = false;
  await h.run(); await h.run();
  assert.equal(h.calls.resume.length, 1, 'never resumed twice');
  assert.equal(lastQuestion(h).outcomes.filter(item => item.key === 'answer').length, 1);
  assert.equal(h.deps.github.comments.filter(row => row.body.includes(':answer -->')).length, 1);
});

test('a failed rejection outcome is retried (review F2)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  const q = lastQuestion(h);
  q.state = 'answered'; q.answer = { optionId: 'nope', note: null, labels: [], revision: 1, answeredAt: 't' };
  failing(h.deps.questions, 'outcome', 1);
  await h.run(); await h.run();
  assert.ok(h.deps.questions.rows.get(q.id).outcomes.some(item => item.key === 'rejection-1'));
});

test('the amendment outcome is retried even when its comment was sent (review F3)', async t => {
  const fx = await ledgerFixture(t);
  let amend = null;
  const h = harness(fx, { amendmentFor: async () => amend });
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'amend', note: 'Add CSV.' });
  await h.run();
  amend = { diff: '+ CSV' };
  failing(h.deps.questions, 'outcome', 1);
  await h.run(); await h.run();
  assert.equal(h.deps.questions.rows.get('q1').outcomes.filter(item => item.key === 'amendment').length, 1);
  assert.equal(h.deps.github.comments.filter(row => row.body.includes(':amendment -->')).length, 1);
});

test('after a CLI answer the inbox question is withdrawn only once its outcome is recorded (review F4)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  h.deps.questions.isAvailable = false;
  await answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'extend-2', questions: h.deps.questions, redact: v => v });
  h.deps.questions.isAvailable = true;
  failing(h.deps.questions, 'outcome', 1);
  await h.run();
  assert.equal(lastQuestion(h).state, 'open', 'no withdrawal before the outcome');
  await h.run();
  assert.equal(lastQuestion(h).state, 'withdrawn');
  assert.ok(lastQuestion(h).outcomes.some(item => item.key === 'answered-elsewhere'));
});

test('a Slack timeout is uncertain and never retried; a refused connection is a retryable failure (review F5)', async () => {
  const timeout = slackSender({ token: 'x', userId: 'U123', fetcher: async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); } });
  assert.deepEqual(await timeout('hi'), { status: 'uncertain', reason: 'timeout' });
  const refused = slackSender({ token: 'x', userId: 'U123', fetcher: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal((await refused('hi')).status, 'failed');
});

test('the sweep stays within its budget when channel calls are slow and defers the rest (review F6, R18)', async t => {
  const fx = await ledgerFixture(t);
  for (let i = 2; i <= 6; i++) await ledgerFixture(t, { issueId: `issue-${i}`, root: fx.root });
  const h = harness(fx);
  const slow = target => { for (const key of ['create', 'available']) { const fn = target[key].bind(target); target[key] = async (...a) => { h.advance(14000); return fn(...a); }; } };
  slow(h.deps.questions);
  const post = h.deps.github.post.bind(h.deps.github); h.deps.github.post = async (...a) => { h.advance(14000); return post(...a); };
  const start = h.now();
  const result = await h.run({ budgetMs: 120000 });
  assert.ok(h.now() - start <= 120000, `elapsed ${h.now() - start}`);
  assert.equal(result.incomplete, true);
  const second = await h.run({ budgetMs: 600000 });
  assert.equal(second.incomplete, false);
  assert.equal(h.deps.github.comments.length, 6, 'every park is eventually posted exactly once');
});

test('a delivered-PR retry that re-parks with the same handback is asked again as a new occurrence (review PH-R1)', async t => {
  const fx = await ledgerFixture(t, { parked: false, allowance: 1 });
  const handback = { runId: 'run_issue-one', checkpointId: fx.ledger.status(fx.workflowId).lifecycle.checkpoint.checkpointId, blockers: ['No exact governed delivery'] };
  fx.ledger.recordHandback(fx.workflowId, 'hb-1', handback);
  const h = harness(fx, { resume: async args => ({ kind: args.fragment.kind, summary: 'coordination retried', coordinate: true }) });
  await h.run();
  const first = park(fx);
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'retry' });
  await h.run();
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.handback, null, 'the answered handback is consumed');
  fx.ledger.recordHandback(fx.workflowId, 'hb-2', handback);
  await h.run();
  const second = park(fx);
  assert.notEqual(second.parkId, first.parkId);
  assert.equal(second.baseParkId, first.parkId);
  assert.equal(h.deps.questions.rows.size, 2, 'the recurring park is asked again');
});

test('an allowance extension is recorded once, so a failed dispatch can be retried (review PH-R2)', async t => {
  const fx = await ledgerFixture(t, { allowance: 0 });
  let attempts = 0;
  const resume = resumer({ ledger: fx.ledger }, { continueEnd: async () => { if (attempts++ === 0) throw new Error('Warren down'); admit(fx); } });
  const args = { workflowId: fx.workflowId, park: { parkId: 'sha256:' + 'c'.repeat(64) }, fragment: { kind: 'extend-allowance', by: 2 },
    answer: { authority: { kind: 'human-confirmed', instruction: 'Extend', context: 'c' }, remedy: 'r' } };
  const lifecycle = fx.ledger.status(fx.workflowId).lifecycle;
  fx.ledger.change(fx.workflowId, 'seed-park', { kind: 'seed-park' }, state => { state.parks = [{ parkId: args.park.parkId, reports: [], rejections: [], posts: {} }]; });
  await assert.rejects(resume(args), /Warren down/);
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.allowance, lifecycle.allowance + 2);
  await resume(args);
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.allowance, lifecycle.allowance + 2, 'not extended twice');
});

test('the CLI refuses a second answer when the inbox question is already answered (review PH-R3)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'extend-2' });
  await assert.rejects(answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'cancel', questions: h.deps.questions, redact: v => v }), /already answered/);
});

test('coordinator logs are written through host redaction (review PH-R4, R21)', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'coordinator-log-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const warrenToken = secret(['warren-', 'operator-', 'token-1234567890']);
  const slackToken = secret(['xo', 'xb-2222222222-fixturevalue']);
  await writeFile(join(root, 'token.json'), JSON.stringify({ token: warrenToken }));
  await writeFile(join(root, 'host.json'), JSON.stringify({ tokenFile: join(root, 'token.json'), ledgerRoot: join(root, 'ledger'), policyFile: join(root, 'policy.json') }));
  const launch = (_node, args, options) => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    assert.equal(options.env.SLACK_BOT_TOKEN, undefined, 'the child never sees the Slack token');
    queueMicrotask(() => {
      child.stdout.end(`using ${warrenToken} at ${join(root, 'token.json')}\n`);
      child.stderr.end(`slack ${slackToken} ghp_${'C'.repeat(36)}`);
      setTimeout(() => child.emit('close', 0), 5);
    });
    assert.deepEqual(args.slice(1, 6), ['warren', 'coordinate', 'wf-1', '--host-config', join(root, 'host.json')]);
    return child;
  };
  const logPath = join(root, 'coordinate.log');
  await runLoggedCoordinator({ nodePath: 'node', cli: 'cli.js', workflowId: 'wf-1', hostConfig: join(root, 'host.json'), logPath,
    env: { SLACK_BOT_TOKEN: slackToken, PATH: process.env.PATH }, launch });
  const log = await readFile(logPath, 'utf8');
  for (const value of [warrenToken, slackToken, join(root, 'token.json'), 'ghp_C']) assert.ok(!log.includes(value), value.slice(0, 8));
  assert.match(log, /\[redacted\]/u); assert.match(log, /coordinator exited 0/u);
  const launched = [];
  const spawnCoordinator = coordinatorSpawner({ cli: 'cli.js', hostConfig: '/h.json', logRoot: join(root, 'logs'), launch: (node, args, options) => {
    launched.push({ args, options }); return { unref() {} }; } });
  await spawnCoordinator('wf-2');
  assert.equal(launched[0].args[0], COORDINATOR_LOG_ENTRY);
  assert.equal(launched[0].options.detached, true);
});

test('sweep lock, controller liveness, amendment diff, redactor and the sweep command (review PH-R6)', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sweep-host-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = await acquireSweepLock(root);
  assert.ok(first);
  assert.equal(await acquireSweepLock(root), null, 'a live sweep holds the lock');
  await first.release();
  await writeFile(join(root, 'sweep.lock'), '999999');
  const replaced = await acquireSweepLock(root);
  assert.ok(replaced, 'a dead owner is replaced'); await replaced.release();
  const leases = join(root, 'mount', 'leases'); await mkdir(leases, { recursive: true });
  assert.equal(await controllerLive(leases), false, 'no lock: no controller');
  await writeFile(join(root, 'mount', 'controller.lock'), String(process.pid));
  assert.equal(await controllerLive(leases), true);
  await writeFile(join(root, 'mount', 'controller.lock'), '999999');
  assert.equal(await controllerLive(leases), false);
  const spec = { before: { hash: 'sha256:' + '1'.repeat(64), bytes: 3 }, after: { hash: 'sha256:' + '2'.repeat(64), bytes: 3 } };
  const store = { events: async () => [{ type: 'DECIDED', hash: 'sha256:e', payload: { kind: 'amend', authority: { context: 'Warren question q7 answer revision 1' },
    previousDocuments: { 'spec.md': spec.before }, documents: { 'spec.md': spec.after } } }],
  get: async ref => Buffer.from(ref.hash === spec.before.hash ? 'a\nb' : 'a\nc') };
  const diff = await amendmentFor({ checkpoint: { directory: root } }, { preparation: { authority: { runId: 'r' } } },
    { parkId: 'p', answer: { questionId: 'q7' } }, { openStore: () => store });
  assert.equal(diff.diff, '- b\n+ c');
  assert.equal(await amendmentFor({ checkpoint: { directory: root } }, { preparation: { authority: { runId: 'r' } } }, { parkId: 'p', answer: { questionId: 'q8' } }, { openStore: () => store }), null);
  const host = { credentialToken: 'warren-token-value', config: { tokenFile: '/srv/t.json', policyFile: '/srv/p.json', ledgerRoot: root, checkpointRoot: '/srv/c', dataRoot: '/srv/d', baseUrl: 'https://warren.example/' } };
  const redact = sweepRedactor(host, { SLACK_BOT_TOKEN: 'slack-env-value', GH_TOKEN: 'gh-env-value' });
  assert.equal(redact('a warren-token-value slack-env-value gh-env-value /srv/t.json'), 'a [redacted] [redacted] [redacted] <private-path>');
  const fx = await ledgerFixture(t, { parked: false });
  const ran = await runSweepCommand({ ...host, ledger: fx.ledger, leaseDirectory: leases, config: { ...host.config, ledgerRoot: fx.root } },
    { cli: 'cli.js', hostConfig: '/h.json', budgetSeconds: 60 });
  assert.equal(ran.sweep, 'complete');
});

test('the questions client reports the inbox unavailable without the capability (review PH-R7)', async () => {
  const response = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  const without = warrenQuestionsClient({ baseUrl: 'https://warren.example/', token: 't', fetcher: async () => response({ capabilities: { governedDelivery: true } }) });
  assert.equal(await without.available(), false);
  const withIt = warrenQuestionsClient({ baseUrl: 'https://warren.example/', token: 't', fetcher: async () => response({ capabilities: { questions: true } }) });
  assert.equal(await withIt.available(), true);
});

test('no seeded secret reaches any surface across park, notify, amend, amendment-recorded and digest (spec R21)', async t => {
  const secrets = { slack: secret(['xo', 'xb-3333333333-fixturevalue']), warren: secret(['warren-', 'operator-', 'token-555555']),
    github: secret(['gh', 'p_', 'D'.repeat(36)]), aws: secret(['AK', 'IA', 'E'.repeat(16)]) };
  const paths = ['/srv/private/token.json', '/srv/private/policy.json'];
  // The production redactor, with a secret seeded through an ordinary environment variable.
  secrets.env = secret(['env-', 'service-', 'credential-4444']);
  const redact = sweepRedactor({ credentialToken: secrets.warren, config: { tokenFile: paths[0], policyFile: paths[1] } },
    { SLACK_BOT_TOKEN: secrets.slack, BILLING_SERVICE_API_KEY: secrets.env });
  const all = [...Object.values(secrets), ...paths];
  // An external handback, so the seeded agent question is the park asked.
  const fx = await ledgerFixture(t, { allowance: 1, parked: false });
  fx.ledger.recordHandback(fx.workflowId, 'hb-r21', { runId: 'run_issue-one', checkpointId: fx.ledger.status(fx.workflowId).lifecycle.checkpoint.checkpointId, blockers: ['No exact governed delivery'] });
  let amend = null;
  const h = harness(fx, { amendmentFor: async () => amend,
    checkpointPark: async () => ({ record: { question: `Blocked reading ${paths[0]}`, context: { blockers: [`saw ${secrets.github} and ${secrets.aws} with ${secrets.env}`], evidence: [] },
      options: withStandardOptions([{ id: 'retry', label: 'Retry', consequences: `uses ${secrets.warren}`, authorizes: { kind: 'retry' } }]),
      recommended: { option: 'retry', reason: 'r' }, reasonClass: 'external', classifiedBy: 'agent', parkId: 'sha256:' + 'f'.repeat(64) } }) });
  const out = [];
  const run = async () => out.push(JSON.stringify(await sweepWarren({ ledger: fx.ledger, deps: h.deps, now: h.now, redact })));
  await run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'amend', note: `rotate ${paths[1]} now` });
  await run();
  amend = { diff: `+ secret ${secrets.slack}` };
  await run();
  h.advance(30 * 3600000);
  const other = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root });
  await run();
  h.advance(30 * 3600000);
  await run();
  const surfaces = JSON.stringify([...h.deps.questions.rows.values()].map(({ answer: _human, ...row }) => row)) + JSON.stringify(h.deps.github.comments)
    + JSON.stringify(h.deps.slack.messages) + JSON.stringify(h.calls.resume) + out.join('')
    + JSON.stringify(fx.ledger.db.prepare('SELECT state FROM workflows').all()) + JSON.stringify(fx.ledger.db.prepare('SELECT body FROM operations').all())
    + JSON.stringify(fx.ledger.db.prepare('SELECT body FROM host_records').all());
  // The detached coordinator log of the same cycle, through the same host secrets.
  const logRoot = await realpath(await mkdtemp(join(tmpdir(), 'r21-log-')));
  t.after(() => rm(logRoot, { recursive: true, force: true }));
  await writeFile(join(logRoot, 'token.json'), JSON.stringify({ token: secrets.warren }));
  await writeFile(join(logRoot, 'host.json'), JSON.stringify({ tokenFile: join(logRoot, 'token.json'), ledgerRoot: fx.root }));
  const launch = () => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    queueMicrotask(() => { child.stdout.end(`token ${secrets.warren} env ${secrets.env} slack ${secrets.slack}\n`); child.stderr.end(`aws ${secrets.aws}`); setTimeout(() => child.emit('close', 0), 5); });
    return child; };
  await runLoggedCoordinator({ nodePath: 'node', cli: 'cli.js', workflowId: fx.workflowId, hostConfig: join(logRoot, 'host.json'), logPath: join(logRoot, 'c.log'),
    env: { SLACK_BOT_TOKEN: secrets.slack, BILLING_SERVICE_API_KEY: secrets.env }, launch });
  const coordinatorLog = await readFile(join(logRoot, 'c.log'), 'utf8');
  for (const value of all) assert.ok(!(surfaces + coordinatorLog).includes(value), `leaked ${value.slice(0, 8)}`);
  assert.match(surfaces, /\[redacted:github-token\]/u); assert.match(surfaces, /\[redacted\]/u); assert.match(coordinatorLog, /\[redacted\]/u);
  const answered = fx.ledger.status(fx.workflowId).lifecycle.parks[0];
  const resumed = h.calls.resume.find(call => call.answer?.fragment?.kind === 'amend');
  assert.equal(resumed.answer.authority.instruction, `Amend the requirements: rotate <private-path> now`, 'the instruction is the redacted note exactly');
  const { digest } = await import('../../plugin-src/shared/resources/protocol/current/contracts.js');
  assert.equal(answered.answer.noteDigest, digest(Buffer.from(`rotate ${paths[1]} now`, 'utf8')), 'the digest binds the unredacted note');
  assert.ok(h.deps.github.comments.some(row => row.body.includes(':amendment -->')), 'the amendment-recorded comment was produced');
  assert.ok(h.deps.slack.messages.some(text => text.startsWith('GateReeve open questions:')), 'the digest was produced');
  assert.equal(currentPark(fx.ledger.status(other.workflowId).lifecycle).answer, null, 'another workflow never inherits an answer through a shared park ID');
});

test('the warren status command formats each park line (review PH-R6)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  assert.match(parkLine(park(fx)), /^Park [0-9a-f]{12}: authority \(host\) open: The workflow used its whole continuation allowance/u);
  assert.match(parkLine({ ...park(fx), reclassifiedAs: 'false-block', answer: { optionId: 'retry' } }), /authority -> false-block \(host\) answered: retry/u);
});

test('a transient resume failure keeps the answer for the next sweep; only a not-applicable answer is rejected (review N1)', async t => {
  const fx = await ledgerFixture(t);
  let fail = true;
  const h = harness(fx, { resume: async args => { if (fail) throw new Error('Warren HTTP 503'); simulateResume(fx.ledger, args.workflowId, 'ok'); return { kind: args.fragment.kind, summary: 'ok', coordinate: true }; } });
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'extend-2' });
  const failed = await h.run();
  assert.equal(failed.failures.length, 1, 'the transient failure is reported');
  assert.equal(park(fx).rejections.length, 0, 'no rejection');
  assert.equal(park(fx).answer.optionId, 'extend-2', 'the answer is kept');
  fail = false;
  await h.run();
  assert.equal(park(fx).effect.kind, 'extend-allowance');
  const two = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root });
  const notApplicable = Object.assign(new Error('cannot start a continuation'), { code: 'ANSWER_NOT_APPLICABLE' });
  const h2 = harness(two, { resume: async () => { throw notApplicable; } });
  await h2.run();
  await h2.deps.questions.answer(lastQuestion(h2).id, { optionId: 'extend-2' });
  await h2.run();
  assert.equal(currentPark(two.ledger.status(two.workflowId).lifecycle).rejections.length, 1);
});

test('a park left for T3 is not re-asked while its blocker persists (review CR2-1)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'handle-in-t3' });
  await h.run(); await h.run(); await h.run();
  assert.equal(h.deps.questions.rows.size, 1, 'no new question');
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.parks.length, 1);
  assert.equal(park(fx).closed.reason, 'handle-in-t3');
});

test('a policy auto-extension whose dispatch failed is retried with the recorded extension, never asked (review CR2-3)', async t => {
  const { recordPolicySnapshot } = await import('../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js');
  const fx = await ledgerFixture(t, { allowance: 0 });
  recordPolicySnapshot(fx.ledger, fx.workflowId, { digest: 'sha256:' + '8'.repeat(64), policy: { schemaVersion: 1,
    authority: { instruction: 'Extend.', context: 'Trent' }, continuationAllowance: { autoExtendBy: 2, maxTotal: 4 } } });
  let attempts = 0;
  const resume = resumer({ ledger: fx.ledger }, { continueEnd: async () => { if (attempts++ === 0) throw new Error('Warren down'); simulateResume(fx.ledger, fx.workflowId, 'x'); admit(fx); } });
  const h = harness(fx, { resume: args => resume(args).then(effect => effect) });
  await h.run();
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.allowance, 2, 'extended once');
  await h.run();
  assert.equal(attempts, 2, 'the dispatch is retried');
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.allowance, 2, 'not extended again');
  assert.equal(h.deps.questions.rows.size, 0, 'never asked');
});

test('a resolved park queues its withdrawal and retries it (review N2, CR2-4)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  simulateResume(fx.ledger, fx.workflowId, 'elsewhere');
  failing(h.deps.questions, 'withdraw', 1);
  await h.run();
  assert.equal(park(fx).closed.reason, 'resolved elsewhere');
  assert.equal(lastQuestion(h).state, 'open', 'the first withdrawal failed');
  await h.run();
  assert.equal(lastQuestion(h).state, 'withdrawn');
  assert.equal(lastQuestion(h).withdrawal.by, 'controller');
});

test('each report channel fails on its own; only a withdrawal waits for its outcome (review CR2-2)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  h.deps.questions.isAvailable = false;
  await answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'extend-2', questions: h.deps.questions, redact: v => v });
  h.deps.questions.isAvailable = true;
  failing(h.deps.questions, 'outcome', 5);
  await h.run();
  assert.equal(h.deps.github.comments.filter(row => row.body.includes(':answer -->')).length, 1, 'the GitHub comment is not blocked by the Warren outcome');
  assert.equal(lastQuestion(h).state, 'open', 'the withdrawal waits for its outcome');
});

test('values of secret-named environment variables are redacted (review N3)', () => {
  const custom = secret(['custom-', 'api-', 'value-9876']);
  const redact = sweepRedactor({ credentialToken: 'tok-value-1', config: {} }, { MY_SERVICE_API_KEY: custom, DEPLOY_PASSWORD: 'pw-value-12345', PATH: '/usr/bin' });
  assert.equal(redact(`k=${custom} p=pw-value-12345 path=/usr/bin`), 'k=[redacted] p=[redacted] path=/usr/bin');
});

test('a continuation the ledger refuses is recorded as refused, never as dispatched (review CR3-1, CR4)', async t => {
  const fx = await ledgerFixture(t, { allowance: 1, parked: false });
  const parkId = 'sha256:' + 'd'.repeat(64);
  fx.ledger.change(fx.workflowId, 'seed-park-d', { kind: 'seed-park' }, state => { state.parks = [{ parkId, reports: [], rejections: [], posts: {} }]; });
  const resume = resumer({ ledger: fx.ledger }, { continueEnd: async () => {} });
  const effect = await resume({ workflowId: fx.workflowId, park: { parkId }, fragment: { kind: 'retry' }, answer: null,
    policyAuthority: { kind: 'human-confirmed', instruction: 'Go', context: 'c' } });
  assert.equal(effect.refused, true);
  assert.equal(effect.coordinate, false);
  assert.match(effect.summary, /refused the continuation/u);
});

// The real ledger reservation stands in for Warren dispatch: reserve is the
// admission step continueWarrenAfterEnd performs before any POST.
const failure = { failure: 'sha256:' + '1'.repeat(64), progress: 'sha256:' + '2'.repeat(64), remediable: true };
const reserving = fx => async ({ requestId, remedy, answer }) => { fx.ledger.reserve(fx.workflowId, requestId, { ...failure, remedy, ...(answer ? { answer } : {}) }); };
async function afterOneContinuation(t, allowance) {
  const fx = await ledgerFixture(t, { allowance, parked: false });
  fx.ledger.reserve(fx.workflowId, 'c1', { ...failure, remedy: 'first' });
  fx.ledger.observe(fx.workflowId, 'o2', 'c1', { instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: 'run_2' });
  fx.ledger.ended(fx.workflowId, 'e2', 'run_2', 'failed');
  return fx;
}

test('an answer refused for lack of allowance is carried by the explicit extension that follows (review R4-1, CR4-1, new-1)', async t => {
  const fx = await afterOneContinuation(t, 1);
  const lifecycle = fx.ledger.status(fx.workflowId).lifecycle;
  fx.ledger.recordHandback(fx.workflowId, 'hb', { runId: 'run_2', checkpointId: lifecycle.checkpoint.checkpointId, blockers: ['No exact governed delivery'] });
  const h = harness(fx, { resume: resumer({ ledger: fx.ledger }, { continueEnd: reserving(fx) }) });
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'direction', note: 'Use the smaller fixture.' });
  await h.run();
  let state = fx.ledger.status(fx.workflowId).lifecycle;
  assert.equal(state.allowance, 1, 'Retry or direction never grants an extension by itself');
  assert.equal(state.blocker, 'continuation allowance exhausted');
  assert.equal(state.parks[0].effect.refused, true);
  assert.equal(state.parks[0].closed.reason, 'continuation refused');
  await h.run();
  const allowancePark = park(fx);
  assert.equal(allowancePark.record.cause, 'allowance-exhausted', 'the ledger asks the explicit extension question');
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'extend-2' });
  await h.run();
  state = fx.ledger.status(fx.workflowId).lifecycle;
  assert.equal(state.allowance, 3);
  assert.ok(state.pending, 'the continuation is admitted');
  assert.match(state.pending.continuation.answer.remedy, /Use the smaller fixture/u, 'the refused direction is carried on');
  assert.equal(state.parks[0].carriedBy, allowancePark.parkId);
});

test('a policy auto-extension refused by the repeated-failure guard asks the judgment question, never loops (review R4-2, CR4-2)', async t => {
  const { recordPolicySnapshot } = await import('../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js');
  const fx = await afterOneContinuation(t, 1);
  fx.ledger.reserve(fx.workflowId, 'c2', { ...failure, remedy: 'second' });
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.blocker, 'continuation allowance exhausted');
  recordPolicySnapshot(fx.ledger, fx.workflowId, { digest: 'sha256:' + '6'.repeat(64), policy: { schemaVersion: 1,
    authority: { instruction: 'Extend.', context: 'Trent' }, continuationAllowance: { autoExtendBy: 2, maxTotal: 3 } } });
  const h = harness(fx, { resume: resumer({ ledger: fx.ledger }, { continueEnd: reserving(fx) }) });
  const first = await h.run();
  assert.equal(first.failures.length, 0, 'no failing sweep');
  const lifecycle = fx.ledger.status(fx.workflowId).lifecycle;
  assert.equal(lifecycle.allowance, 3);
  assert.equal(lifecycle.blocker, 'repeated failure without retained progress');
  assert.equal(lifecycle.parks[0].closed.reason, 'policy auto-extension');
  await h.run();
  const second = park(fx);
  assert.equal(second.record.reasonClass, 'judgment', 'the repeated failure is asked as a judgment question');
  assert.equal(h.deps.questions.rows.size, 1);
});

test('a carried answer survives a transient dispatch failure after the extension (review new-4, CR6-1)', async t => {
  const fx = await afterOneContinuation(t, 1);
  const lifecycle = fx.ledger.status(fx.workflowId).lifecycle;
  fx.ledger.recordHandback(fx.workflowId, 'hb', { runId: 'run_2', checkpointId: lifecycle.checkpoint.checkpointId, blockers: ['No exact governed delivery'] });
  let down = false;
  const reserve = reserving(fx);
  const h = harness(fx, { resume: resumer({ ledger: fx.ledger }, { continueEnd: async args => { if (down) throw new Error('Warren unreachable'); return reserve(args); } }) });
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'direction', note: 'Keep this direction.' });
  await h.run(); await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'extend-2' });
  down = true;
  const failed = await h.run();
  assert.equal(failed.failures.length, 1);
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.parks[0].carriedBy, undefined, 'not carried before admission');
  down = false;
  await h.run();
  const state = fx.ledger.status(fx.workflowId).lifecycle;
  assert.match(state.pending.continuation.answer.remedy, /Keep this direction/u);
  assert.equal(state.allowance, 3, 'extended once');
});

test('an exhausted allowance is asked as the extension question even with an answered agent park in the checkpoint (review CR6-2)', async t => {
  const fx = await ledgerFixture(t);
  const agent = { record: { question: 'Agent question?', context: { blockers: ['agent blocker'], evidence: [] },
    options: withStandardOptions([{ id: 'retry', label: 'Retry', consequences: 'c', authorizes: { kind: 'retry' } }]),
    recommended: { option: 'retry', reason: 'r' }, reasonClass: 'judgment', classifiedBy: 'agent', parkId: 'sha256:' + 'a'.repeat(64) } };
  const h = harness(fx, { checkpointPark: async () => agent });
  await h.run();
  assert.equal(park(fx).record.cause, 'allowance-exhausted');
  assert.ok(park(fx).record.options.some(option => option.authorizes.kind === 'extend-allowance'));
});

test('a cancel answer whose reports failed still delivers them after the workflow is terminal (review codex/F1)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(lastQuestion(h).id, { optionId: 'cancel' });
  failing(h.deps.questions, 'outcome', 1);
  h.deps.github.failPost = true;
  await h.run();
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.cancelled, true);
  assert.equal(lastQuestion(h).outcomes.length, 0, 'the first flush failed');
  h.deps.github.failPost = false;
  await h.run(); await h.run();
  assert.equal(lastQuestion(h).outcomes.filter(item => item.key === 'answer').length, 1);
  assert.equal(h.deps.github.comments.filter(row => row.body.includes(':answer -->')).length, 1);
});

test('a delivered-PR Retry is marked for its run.continue at host finalization (review codex/F2)', async t => {
  const fx = await ledgerFixture(t, { parked: false, allowance: 1 });
  const { lifecycle } = fx.ledger.status(fx.workflowId);
  fx.ledger.change(fx.workflowId, 'fake-delivered', { kind: 'fake-delivered' }, state => {
    state.workloads.at(-1).delivery = { result: { outcome: 'delivered', commit: 'c'.repeat(40) } };
  });
  const parkId = 'sha256:' + 'e'.repeat(64);
  const authority = { kind: 'human-confirmed', instruction: 'Retry', context: 'Warren question q1' };
  const resume = resumer({ ledger: fx.ledger }, { observeBlocked: async () => null });
  const effect = await resume({ workflowId: fx.workflowId, park: { parkId }, fragment: { kind: 'retry' }, answer: { authority, remedy: 'r' } });
  assert.equal(effect.deliveredRetry, true);
  assert.match(effect.summary, /run\.continue is recorded at host finalization/u);
  const parks = [{ parkId, answer: { optionId: 'retry' }, effect: { ...effect, authority } }, { parkId: 'sha256:' + 'f'.repeat(64), answer: { optionId: 'direction' }, effect: { kind: 'direction', authority } }];
  const continuations = parkRetryContinuations({ ...lifecycle, parks });
  assert.deepEqual(continuations, [{ operationId: 'park-retry-continue-' + parkId.slice(7, 23), authority }]);
});

test('the continuation remedy names the park, so a CLI amendment is matched (review CR8-2)', () => {
  const text = answerRemedy({ note: 'Narrow R3', questionId: null, revision: 'cli-1', parkId: 'sha256:' + 'a'.repeat(64) },
    { id: 'amend', label: 'Amend', authorizes: { kind: 'amend' } });
  assert.match(text, /park sha256:a{64}/u);
  assert.match(text, /CLI answer <revision> for park <park id>/u);
});
