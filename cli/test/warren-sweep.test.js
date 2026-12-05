import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sweepWarren, visitWorkflow } from '../../plugin-src/shared/resources/protocol/current/warren-sweep.js';
import { answerFromCli, answerRecorder } from '../../plugin-src/shared/resources/protocol/current/warren-answer.js';
import { resumer } from '../../plugin-src/shared/resources/protocol/current/warren-sweep-host.js';
import { recordPolicySnapshot, currentPark, hostRecord } from '../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { hostRedactor } from '../../plugin-src/shared/resources/protocol/current/warren-questions.js';
import { ledgerFixture, fakeQuestions, fakeGithub, fakeSlack, simulateResume } from './helpers/warren-park-fixture.js';

function harness(fx, over = {}) {
  const calls = { resume: [], cancel: [], spawn: [] };
  const deps = { questions: fakeQuestions(), github: fakeGithub(), slack: fakeSlack(), calls,
    cancel: async ({ workflowId, operationId, human }) => { calls.cancel.push({ workflowId, human }); fx.ledger.cancel(workflowId, operationId, human); },
    resume: async args => { calls.resume.push(args); simulateResume(fx.ledger, args.workflowId, String(calls.resume.length)); return { kind: args.fragment.kind, summary: `fake ${args.fragment.kind}`, coordinate: true }; },
    controllerLive: async () => true, spawnCoordinator: async workflowId => { calls.spawn.push(workflowId); },
    checkpointPark: async () => null, amendmentFor: async () => null, ...over };
  let clock = Date.parse('2026-12-05T09:00:00Z');
  const now = () => clock;
  const run = (options = {}) => sweepWarren({ ledger: fx.ledger, deps, now, ...options });
  return { deps, calls, run, now, advance: ms => { clock += ms; } };
}
const park = fx => currentPark(fx.ledger.status(fx.workflowId).lifecycle);
const question = h => [...h.deps.questions.rows.values()].at(-1);

test('each channel posts at most once per posted question across repeated sweeps (spec R3)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  for (let i = 0; i < 3; i++) await h.run();
  assert.equal(h.deps.questions.rows.size, 1);
  assert.equal(h.deps.github.comments.length, 1);
  assert.equal(h.deps.slack.messages.length, 1);
  const body = h.deps.github.comments[0].body, record = park(fx).record;
  assert.equal(record.reasonClass, 'authority');
  assert.ok(body.includes(record.question) && body.includes('continuation allowance exhausted'));
  for (const option of record.options) assert.ok(body.includes(option.label), option.label);
  assert.match(body, /\(recommended\)/u);
  assert.match(body, /@example /u);
  assert.ok(body.includes('https://warren.example/questions/q1'), 'the comment links the inbox question');
  assert.ok(h.deps.slack.messages[0].includes('https://warren.example/questions/q1'));
  assert.deepEqual(question(h).labels, [{ id: 'false-block', label: 'This park was a GateReeve false block' }]);
  assert.equal(question(h).options.find(option => option.id === 'direction').noteRequired, true);
});

test('only a failed channel is retried, within the Slack limits (spec R3)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx, { slack: fakeSlack(['failed', 'failed', 'failed', 'sent']) });
  h.deps.github.failPost = true;
  await h.run();
  assert.equal(h.deps.github.comments.length, 0);
  h.deps.github.failPost = false;
  await h.run();
  assert.equal(h.deps.questions.calls.filter(call => call[0] === 'create').length, 1, 'Warren is not reposted');
  assert.equal(h.deps.github.comments.length, 1, 'GitHub is posted on the retry');
  for (let i = 0; i < 4; i++) await h.run();
  assert.equal(h.deps.slack.messages.length, 3, 'failed Slack retried at most 3 times in total');
  const uncertain = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root });
  const u = harness(uncertain, { slack: fakeSlack(['uncertain']) });
  await u.run(); await u.run();
  assert.equal(u.deps.slack.messages.filter(text => text.includes(uncertain.workflowId)).length, 1, 'uncertain is never retried');
});

test('channel failures leave workflow state unchanged; an unavailable inbox gets the fallback command (spec R4)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx, { slack: fakeSlack(['failed', 'failed', 'failed']) });
  h.deps.github.failPost = true; h.deps.questions.isAvailable = false;
  const before = fx.ledger.status(fx.workflowId).lifecycle;
  const result = await h.run();
  assert.equal(result.failures.length, 0, 'the sweep does not abort');
  const after = fx.ledger.status(fx.workflowId).lifecycle;
  for (const key of ['phase', 'blocker', 'handback', 'allowance', 'cancelled', 'active', 'pending', 'workloads'])
    assert.deepEqual(after[key], before[key], key);
  h.deps.github.failPost = false;
  await h.run();
  const body = h.deps.github.comments[0].body;
  assert.match(body, /Warren inbox is unavailable/u);
  assert.match(body, new RegExp(`gatereeve warren answer ${fx.workflowId} --host-config <host.json> --option extend-2`, 'u'));
  assert.ok(!body.includes('warren.example'));
  assert.ok(h.deps.slack.messages.at(-1).includes(h.deps.github.comments[0].url), 'Slack links the GitHub comment');
});

test('inbox answers become human authority and resume once, with one outcome and one follow-up comment (spec R5, R12)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(question(h).id, { optionId: 'extend-2' });
  await h.run(); await h.run();
  assert.equal(h.calls.resume.length, 1);
  const call = h.calls.resume[0];
  assert.equal(call.fragment.kind, 'extend-allowance');
  assert.equal(call.answer.authority.kind, 'human-confirmed');
  assert.equal(call.answer.authority.instruction, 'Extend the allowance by 2');
  assert.match(call.answer.authority.context, /Warren question q1 answer revision 1 at 2026-12-05T10:00:00.000Z on Warren playpen-fixture by operator/u);
  assert.equal(park(fx).effect.kind, 'extend-allowance');
  assert.equal(question(h).outcomes.filter(item => item.key === 'answer').length, 1);
  const follow = h.deps.github.comments.filter(row => row.body.includes(':answer -->'));
  assert.equal(follow.length, 1);
  assert.match(follow[0].body, /```json[\s\S]*continuationAllowance[\s\S]*```/u, 'an allowance answer carries a snippet');
  assert.deepEqual(h.calls.spawn, [fx.workflowId]);
});

test('direction keeps the verbatim note and gets no snippet; cancel and handle-in-t3 use their paths (spec R5, R12)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(question(h).id, { optionId: 'direction', note: 'Use the v2 API.\nKeep the old one.' });
  await h.run();
  assert.equal(h.calls.resume[0].answer.authority.instruction, 'Give direction: Use the v2 API.\nKeep the old one.');
  assert.match(h.calls.resume[0].answer.remedy, /Human note \(verbatim\): """Use the v2 API.\nKeep the old one."""/u);
  assert.ok(!h.deps.github.comments.at(-1).body.includes('```json'));
  const two = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root }), h2 = harness(two);
  await h2.run();
  await h2.deps.questions.answer(question(h2).id, { optionId: 'handle-in-t3' });
  await h2.run();
  assert.equal(park(two).closed.reason, 'handle-in-t3');
  assert.equal(two.ledger.status(two.workflowId).lifecycle.phase, 'parked', 'the workflow stays parked');
  const three = await ledgerFixture(t, { issueId: 'issue-three', root: fx.root }), h3 = harness(three);
  await h3.run();
  await h3.deps.questions.answer(question(h3).id, { optionId: 'cancel' });
  await h3.run();
  assert.equal(three.ledger.status(three.workflowId).lifecycle.cancelled, true);
  assert.equal(h3.calls.cancel[0].human.kind, 'human-confirmed');
});

test('a rejected answer is re-asked up to 3 times, then flagged needs-T3 in the digest (spec R6)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  for (let i = 0; i < 4; i++) {
    const current = question(h);
    current.state = 'answered'; current.answer = { optionId: 'not-an-option', note: null, labels: [], revision: 1, answeredAt: '2026-12-05T10:00:00.000Z' };
    await h.run(); // rejects
    await h.run(); // posts the replacement, if one is due
  }
  const record = park(fx);
  assert.equal(record.rejections.length, 4);
  assert.equal(record.replacements, 3);
  assert.equal(record.needsT3, true);
  assert.equal(h.calls.resume.length, 0, 'no dispatch');
  assert.deepEqual([...h.deps.questions.rows.values()].map(row => row.externalKey), [record.parkId, `${record.parkId}#1`, `${record.parkId}#2`, `${record.parkId}#3`].map(key => `${fx.workflowId}:${key}`));
  assert.ok([...h.deps.questions.rows.values()][0].outcomes.some(item => item.key === 'rejection-1'));
  assert.ok(h.deps.github.comments.some(row => /replaces the earlier question/u.test(row.body)));
  await h.run();
  const digests = h.deps.slack.messages.filter(text => text.startsWith('GateReeve open questions:'));
  assert.equal(digests.length, 1, 'the needs-T3 park is digested once, without waiting 24 hours');
  assert.match(digests[0], /needs T3/u);
});

test('the CLI fallback answers through the inbox when it holds the question, otherwise in the ledger (spec R13)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx), redact = value => value;
  await h.run();
  await assert.rejects(answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'nope', questions: h.deps.questions, redact }), /Unknown option/);
  await assert.rejects(answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'direction', questions: h.deps.questions, redact }), /requires --note/);
  await assert.rejects(answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'direction', note: 'token ' + ['xo', 'xb-1234567890-abcdef'].join(''), questions: h.deps.questions, redact }), /secret pattern/);
  const via = await answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'extend-2', questions: h.deps.questions, redact });
  assert.equal(via.via, 'warren');
  await h.run();
  assert.match(h.calls.resume[0].answer.authority.context, /Warren question q1/u);
  const two = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root }), h2 = harness(two);
  h2.deps.questions.isAvailable = false;
  await h2.run();
  const ledgerOnly = await answerFromCli({ ledger: two.ledger, workflowId: two.workflowId, optionId: 'extend-2', questions: h2.deps.questions, redact, labels: ['false-block'] });
  assert.equal(ledgerOnly.via, 'ledger');
  await assert.rejects(answerFromCli({ ledger: two.ledger, workflowId: two.workflowId, optionId: 'extend-2', questions: h2.deps.questions, redact }), /already has an answer/);
  await h2.run();
  const call = h2.calls.resume.find(item => item.workflowId === two.workflowId);
  assert.match(call.answer.authority.context, /CLI answer cli-[0-9a-f]+ to park sha256:[0-9a-f]+ at .* by host user .* \(actor host-operator, source cli\)/u);
});

test('after a CLI answer, a later sweep withdraws the still-open inbox question as the controller (spec R13)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  h.deps.questions.isAvailable = false;
  await answerFromCli({ ledger: fx.ledger, workflowId: fx.workflowId, optionId: 'extend-2', questions: h.deps.questions, redact: value => value });
  h.deps.questions.isAvailable = true;
  const before = fx.ledger.status(fx.workflowId).lifecycle.phase;
  await h.run();
  assert.equal(question(h).state, 'withdrawn');
  assert.equal(question(h).withdrawal.by, 'controller');
  assert.ok(question(h).outcomes.some(item => item.key === 'answered-elsewhere'));
  assert.equal(h.calls.cancel.length, 0);
  assert.equal(fx.ledger.status(fx.workflowId).lifecycle.cancelled, false);
  assert.ok(before);
});

test('withdrawal, controller recovery and the daily digest (spec R14)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.withdraw(question(h).id, { by: 'controller' });
  await h.run();
  assert.equal(h.calls.cancel.length, 0, 'a controller withdrawal changes nothing');
  const two = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root }), h2 = harness(two);
  await h2.run();
  await h2.deps.questions.withdraw(question(h2).id, { by: 'console', note: 'Not needed any more' });
  await h2.run();
  const cancel = h2.calls.cancel.find(item => item.workflowId === two.workflowId);
  assert.equal(cancel.human.instruction, 'Not needed any more');
  assert.match(cancel.human.context, /Withdrawal of Warren question q1 .* on Warren playpen-fixture by operator/u);
  assert.equal(two.ledger.status(two.workflowId).lifecycle.cancelled, true);
  // Controller recovery: an active workload with a dead controller gets one spawn per sweep.
  const three = await ledgerFixture(t, { issueId: 'issue-three', root: fx.root, parked: false, allowance: 1 });
  three.ledger.reserve(three.workflowId, 'continue-x', { failure: 'sha256:' + '1'.repeat(64), progress: 'sha256:' + '2'.repeat(64), remedy: 'r', remediable: true });
  three.ledger.observe(three.workflowId, 'observe-x', 'continue-x', { instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: 'run_x' });
  let live = false;
  const h3 = harness(three, { controllerLive: async () => live });
  await visitWorkflow({ ledger: three.ledger, deps: h3.deps, redact: v => v, now: h3.now, answerRecord: answerRecorder(v => v) }, three.workflowId);
  assert.deepEqual(h3.calls.spawn, [three.workflowId]);
  live = true;
  await visitWorkflow({ ledger: three.ledger, deps: h3.deps, redact: v => v, now: h3.now, answerRecord: answerRecorder(v => v) }, three.workflowId);
  assert.equal(h3.calls.spawn.length, 1, 'a live owner is left alone');
});

test('the digest is sent at most once a day, oldest first, and skipped with nothing open (spec R14)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  assert.equal(h.deps.slack.messages.length, 1, 'only the park DM');
  h.advance(23 * 3600000);
  await h.run();
  assert.equal(h.deps.slack.messages.length, 1, 'nothing older than 24 hours yet: no digest');
  const second = await ledgerFixture(t, { issueId: 'issue-two', root: fx.root });
  h.advance(2 * 3600000);
  await h.run();
  const digest = h.deps.slack.messages.at(-1);
  assert.match(digest, /^GateReeve open questions:/u);
  assert.ok(digest.includes(fx.workflowId) && !digest.includes(second.workflowId), 'only questions older than 24 hours');
  h.advance(3600000);
  await h.run();
  assert.equal(h.deps.slack.messages.filter(text => text.startsWith('GateReeve open questions:')).length, 1, 'at most once per day');
  const quiet = await ledgerFixture(t, { root: (await import('node:fs/promises')).mkdtemp ? undefined : undefined, issueId: 'quiet-one' });
  const q = harness(quiet);
  await q.run();
  await q.deps.questions.answer(question(q).id, { optionId: 'handle-in-t3' });
  q.advance(48 * 3600000);
  await q.run();
  assert.equal(q.deps.slack.messages.filter(text => text.startsWith('GateReeve open questions:')).length, 0, 'skipped when nothing is open');
});

test('the sweep covers 50 workflows within its budget and resumes unvisited ones first (spec R18)', async t => {
  const fx = await ledgerFixture(t);
  for (let i = 2; i <= 50; i++) await ledgerFixture(t, { issueId: `issue-${i}`, root: fx.root });
  const h = harness(fx);
  const full = await h.run();
  assert.equal(full.visited, 50); assert.equal(full.incomplete, false);
  let tick = 0;
  const slow = harness(fx);
  const now = () => Date.parse('2026-12-06T09:00:00Z') + (tick++) * 1000;
  const partial = await sweepWarren({ ledger: fx.ledger, deps: slow.deps, now, budgetMs: 20000 });
  assert.equal(partial.incomplete, true);
  assert.ok(partial.remaining > 0 && partial.visited + partial.remaining === 50);
  assert.equal(hostRecord(fx.ledger, 'sweep-incomplete').remaining, partial.remaining);
  const pending = hostRecord(fx.ledger, 'sweep-cursor').pending;
  const order = [];
  const tracking = { ...slow.deps, controllerLive: async () => true };
  const original = fx.ledger.status.bind(fx.ledger);
  fx.ledger.status = id => { if (!order.includes(id)) order.push(id); return original(id); };
  await sweepWarren({ ledger: fx.ledger, deps: tracking, now: () => Date.parse('2026-12-06T10:00:00Z') });
  fx.ledger.status = original;
  assert.deepEqual(order.slice(0, pending.length), pending, 'unvisited workflows come first');
});

test('a false-block label reclassifies the park, keeps the original class and still applies the effect (spec R20)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  await h.run();
  await h.deps.questions.answer(question(h).id, { optionId: 'extend-2', labels: ['false-block'] });
  await h.run();
  const record = park(fx);
  assert.equal(record.reclassifiedAs, 'false-block');
  assert.equal(record.record.reasonClass, 'authority');
  assert.equal(h.calls.resume.length, 1);
});

test('no seeded secret reaches a published or stored surface (spec R21)', async t => {
  // Fixture secrets are assembled at runtime so source scanners see no token.
  const secrets = [['xo', 'xb-1111111111-fixtureslackvalue'].join(''), 'warren-operator-token-1234567890', 'ghp_' + 'A'.repeat(36), 'AKIA' + 'B'.repeat(16), '/srv/private/token.json', '/srv/private/policy.json'];
  const redact = hostRedactor({ values: secrets.slice(0, 2), paths: secrets.slice(4) });
  const fx = await ledgerFixture(t), h = harness(fx, { checkpointPark: async () => ({ record: {
    question: 'Blocked reading /srv/private/token.json', context: { blockers: [`Saw ${secrets[2]} and ${secrets[3]} in logs`], evidence: [] },
    options: [{ id: 'retry', label: 'Retry', consequences: 'Uses warren-operator-token-1234567890 again', authorizes: { kind: 'retry' } },
      { id: 'direction', label: 'Give direction', consequences: 'c', authorizes: { kind: 'direction' } }],
    recommended: { option: 'retry', reason: 'r' }, reasonClass: 'external', classifiedBy: 'agent', parkId: 'sha256:' + 'f'.repeat(64) } }) });
  await sweepWarren({ ledger: fx.ledger, deps: h.deps, now: h.now, redact });
  await h.deps.questions.answer(question(h).id, { optionId: 'direction', note: 'Rotate /srv/private/policy.json now' });
  await sweepWarren({ ledger: fx.ledger, deps: h.deps, now: h.now, redact });
  // The answer a human typed into Warren is their own input (screened at entry
  // for secret patterns, spec AC5); every surface GateReeve writes is scanned.
  const surfaces = JSON.stringify([...h.deps.questions.rows.values()].map(({ answer: _human, ...row }) => row)) + JSON.stringify(h.deps.github.comments) + JSON.stringify(h.deps.slack.messages)
    + JSON.stringify(h.calls.resume) + JSON.stringify(fx.ledger.db.prepare('SELECT state FROM workflows').all())
    + JSON.stringify(fx.ledger.db.prepare("SELECT body FROM operations WHERE operation_id NOT LIKE 'park-%'").all());
  for (const secret of secrets) assert.ok(!surfaces.includes(secret), `leaked ${secret.slice(0, 8)}`);
  assert.match(surfaces, /\[redacted:github-token\]|<private-path>|\[redacted\]/u);
  assert.equal(h.calls.resume[0].answer.authority.instruction, 'Give direction: Rotate <private-path> now', 'the instruction is the redacted note exactly');
  assert.match(park(fx).answer.noteDigest, /^sha256:/u);
});

test('a policy snapshot auto-extends an allowance park instead of posting (spec R11)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  recordPolicySnapshot(fx.ledger, fx.workflowId, { digest: 'sha256:' + '9'.repeat(64), policy: { schemaVersion: 1,
    authority: { instruction: 'Extend allowances on Playpen.', context: 'Trent' }, continuationAllowance: { autoExtendBy: 2, maxTotal: 6 } } });
  await h.run();
  assert.equal(h.deps.questions.rows.size, 0, 'no question is posted');
  assert.equal(h.calls.resume[0].fragment.by, 2);
  assert.match(h.calls.resume[0].policyAuthority.context, /host policy file snapshot sha256:9+/u);
  assert.equal(park(fx).closed.reason, 'policy auto-extension');
});

test('the resumer dispatches by workflow state and refreshes the target first for a late answer (spec R5, R7)', async t => {
  const fx = await ledgerFixture(t, { allowance: 1, parked: false }), calls = [];
  const host = { ledger: fx.ledger };
  const answer = { authority: { kind: 'human-confirmed', instruction: 'Retry', context: 'c' }, remedy: 'Retry now.', parkId: 'sha256:' + '3'.repeat(64) };
  const parkRecord = { parkId: answer.parkId };
  // A real dispatch leaves a reserved pending workload; the fakes do the same.
  const pend = () => fx.ledger.change(fx.workflowId, 'pend-' + calls.length, { kind: 'fake-pend', n: calls.length }, state => { state.pending = { requestId: 'r', submission: 'reserved' }; });
  const unpend = () => fx.ledger.change(fx.workflowId, 'unpend-' + calls.length, { kind: 'fake-unpend', n: calls.length }, state => { state.pending = null; });
  const resume = resumer(host, { continueEnd: async args => { calls.push(['end', args.remedy, args.answer]); pend(); }, continueCi: async args => { calls.push(['ci', args]); pend(); },
    continueTarget: async args => { calls.push(['target', args]); pend(); }, observeBlocked: async () => ({ currentTarget: 'new', proof: { target: 'old' } }) });
  const ended = await resume({ workflowId: fx.workflowId, park: parkRecord, fragment: { kind: 'retry' }, answer });
  assert.equal(calls[0][0], 'end'); assert.equal(calls[0][2], answer); assert.equal(ended.coordinate, true);
  unpend();
  // Delivered workload with target drift: the refresh comes first and carries the answer.
  const state = fx.ledger.status(fx.workflowId).lifecycle;
  state.workloads.at(-1).delivery = { result: { outcome: 'delivered', commit: 'c'.repeat(40) } };
  fx.ledger.db.prepare('UPDATE workflows SET state=? WHERE id=?').run(JSON.stringify(state), fx.workflowId);
  const late = await resume({ workflowId: fx.workflowId, park: parkRecord, fragment: { kind: 'direction' }, answer });
  assert.equal(late.targetRefresh, true);
  assert.equal(calls.at(-1)[0], 'target'); assert.equal(calls.at(-1)[1].answer, answer);
  unpend();
  const noDrift = resumer(host, { observeBlocked: async () => ({ currentTarget: 'same', proof: { target: 'same' } }) });
  assert.equal((await noDrift({ workflowId: fx.workflowId, park: parkRecord, fragment: { kind: 'accept-risk', followUps: ['F-1'] }, answer })).finalization, true);
  await assert.rejects(noDrift({ workflowId: fx.workflowId, park: parkRecord, fragment: { kind: 'direction' }, answer }), /cannot start a continuation/);
});
