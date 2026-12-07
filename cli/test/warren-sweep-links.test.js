import './helpers/private-scratch.js';
// #241 (a killed sweep's Slack send) and #248 (park links that open off-host).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sweepWarren } from '../../plugin-src/shared/resources/protocol/current/warren-sweep.js';
import { currentPark, questionKey } from '../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { slackSender, warrenQuestionsClient, consoleOrigin } from '../../plugin-src/shared/resources/protocol/current/warren-questions.js';
import { ledgerFixture, fakeQuestions, fakeGithub, fakeSlack } from './helpers/warren-park-fixture.js';

function harness(fx, over = {}) {
  const deps = { questions: fakeQuestions(), github: fakeGithub(), slack: fakeSlack(), cancel: async () => {}, resume: async () => ({}),
    controllerLive: async () => true, spawnCoordinator: async () => {}, checkpointPark: async () => null, amendmentFor: async () => null, ...over };
  let clock = Date.parse('2026-12-06T09:00:00Z');
  return { deps, run: () => sweepWarren({ ledger: fx.ledger, deps, now: () => clock }), advance: ms => { clock += ms; } };
}
const slackPost = fx => { const park = currentPark(fx.ledger.status(fx.workflowId).lifecycle); return park.posts[questionKey(park)].slack; };
// A sweep killed at a point in the Slack send: before the request, or after it started.
const killed = (stage) => async (text, { beforeSend } = {}) => { if (stage === 'after') await beforeSend(); throw new Error('sweep killed'); };

test('a two-step Slack pending left by a killed sweep is retried and counted (#241)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx, { slack: killed('before') });
  await h.run();
  assert.deepEqual([slackPost(fx).status, slackPost(fx).twoStep, slackPost(fx).attempts], ['pending', true, 1]);
  h.deps.slack = fakeSlack();
  await h.run(); await h.run();
  assert.equal(h.deps.slack.messages.length, 1, 'sent exactly once on the retry');
  assert.deepEqual([slackPost(fx).status, slackPost(fx).attempts], ['sent', 2]);
});

test('a send that may have happened is recorded uncertain, never resent (#241)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx, { slack: killed('after') });
  await h.run();
  assert.equal(slackPost(fx).status, 'sending');
  h.deps.slack = fakeSlack();
  await h.run(); await h.run();
  assert.equal(h.deps.slack.messages.length, 0);
  assert.deepEqual([slackPost(fx).status, slackPost(fx).reason], ['uncertain', 'interrupted']);
  // A pending written by an earlier version carries no marker: it may have been sent.
  const legacy = await ledgerFixture(t, { issueId: 'issue-legacy', root: fx.root }), l = harness(legacy, { slack: killed('before') });
  await l.run();
  legacy.ledger.change(legacy.workflowId, 'legacy-pending', { kind: 'fixture-legacy' }, state => { delete state.parks.at(-1).posts[questionKey(state.parks.at(-1))].slack.twoStep; });
  l.deps.slack = fakeSlack();
  await l.run();
  assert.equal(l.deps.slack.messages.length, 0);
  assert.deepEqual([slackPost(legacy).status, slackPost(legacy).reason], ['uncertain', 'interrupted']);
  const unconfigured = await ledgerFixture(t, { issueId: 'issue-unconfigured', root: fx.root }), u = harness(unconfigured, { slack: fakeSlack(['not-configured']) });
  await u.run(); await u.run();
  assert.equal(u.deps.slack.messages.length, 1, 'not-configured is not retried');
});

test('the Slack sender runs beforeSend right before the request, and not when unconfigured (#241)', async () => {
  const order = [];
  const send = slackSender({ token: 'x', userId: 'U123', fetcher: async () => { order.push('request'); return { ok: true, json: async () => ({ ok: true }) }; } });
  assert.deepEqual(await send('hi', { beforeSend: () => order.push('before') }), { status: 'sent' });
  assert.deepEqual(order, ['before', 'request']);
  const none = slackSender({ token: '', userId: '' });
  assert.deepEqual(await none('hi', { beforeSend: () => order.push('unexpected') }), { status: 'not-configured' });
  assert.deepEqual(order, ['before', 'request']);
});

test('page links use consoleUrl, a non-loopback baseUrl, or nothing (#248)', () => {
  const page = options => warrenQuestionsClient({ token: 't', ...options }).pageUrl('qst_1');
  assert.equal(page({ baseUrl: 'http://127.0.0.1:8090', consoleUrl: 'https://playpen.tail.example' }), 'https://playpen.tail.example/questions/qst_1');
  assert.equal(page({ baseUrl: 'https://warren.example' }), 'https://warren.example/questions/qst_1');
  assert.equal(page({ baseUrl: 'http://127.0.0.1:8090' }), null);
  assert.equal(page({ baseUrl: 'http://localhost:8090' }), null);
  for (const loopback of ['https://127.0.0.2', 'https://127.1.2.3:8443', 'https://[::1]', 'https://[::ffff:127.0.0.1]', 'https://[0:0:0:0:0:0:0:1]', 'https://warren.localhost', 'https://localhost.', 'https://warren.localhost..', 'https://127.0.0.1.', 'https://0.0.0.0', 'https://[::]'])
    assert.equal(page({ baseUrl: loopback }), null, `review round 3: ${loopback} is loopback`);
  assert.equal(page({ baseUrl: 'https://10.0.0.5' }), 'https://10.0.0.5/questions/qst_1');
  for (const bad of ['http://playpen.tail.example', 'https://127.0.0.1', 'https://localhost:8443', 'https://127.0.0.2', 'https://[::ffff:127.0.0.1]', 'https://a.localhost', 'https://localhost.', 'https://x.example/inbox', 'https://x.example/?a=1', 'https://u:p@x.example', 'not a url', 42])
    assert.throws(() => consoleOrigin(bad), /consoleUrl must be an https origin/u, String(bad));
  assert.equal(consoleOrigin(undefined), null);
});

test('without an external link the comment names the question; Slack and the digest link the comment (#248)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx);
  h.deps.questions.pageUrl = () => null;
  await h.run();
  const park = currentPark(fx.ledger.status(fx.workflowId).lifecycle), warren = park.posts[questionKey(park)].warren;
  assert.deepEqual([warren.status, warren.url, warren.questionId], ['sent', null, 'q1']);
  const comment = h.deps.github.comments[0];
  assert.match(comment.body, /Answer in the Warren inbox:\*\* question `q1`/u);
  assert.match(comment.body, /no external console address/u);
  assert.match(comment.body, /consoleUrl/u);
  assert.match(comment.body, new RegExp(`gatereeve warren answer ${fx.workflowId} --host-config`, 'u'));
  assert.ok(!/127\.0\.0\.1|localhost/u.test(comment.body));
  assert.ok(h.deps.slack.messages[0].endsWith(comment.url), 'Slack links the GitHub comment');
  h.advance(25 * 3600 * 1000);
  await h.run();
  assert.ok(h.deps.slack.messages.at(-1).includes(comment.url), 'the digest links the GitHub comment');
});

test('review round 1 lows: an exhausted two-step pending fails, a recorded loopback link is not reused, the digest always links (#241, #248)', async t => {
  const fx = await ledgerFixture(t), h = harness(fx, { slack: killed('before') });
  await h.run();
  const key = () => questionKey(currentPark(fx.ledger.status(fx.workflowId).lifecycle));
  fx.ledger.change(fx.workflowId, 'exhausted', { kind: 'fixture-exhausted' }, state => { state.parks.at(-1).posts[key()].slack.attempts = 3; });
  h.deps.slack = fakeSlack();
  await h.run();
  assert.deepEqual([slackPost(fx).status, slackPost(fx).reason, h.deps.slack.messages.length], ['failed', 'interrupted', 0]);
  // A link recorded by an earlier version, and a GitHub comment that never posted.
  const old = await ledgerFixture(t, { issueId: 'issue-old-link', root: fx.root }), o = harness(old, { slack: killed('before') });
  o.deps.github.failPost = true; o.deps.questions.pageUrl = () => null;
  await o.run();
  old.ledger.change(old.workflowId, 'old-link', { kind: 'fixture-old-link' }, state => { state.parks.at(-1).posts[questionKey(state.parks.at(-1))].warren.url = 'http://127.0.0.1:8090/questions/q1'; });
  o.deps.slack = fakeSlack();
  await o.run();
  assert.ok(!o.deps.slack.messages[0].includes('127.0.0.1'), 'the loopback link is not reused');
  o.deps.github.failPost = false;
  await o.run();
  const comment = o.deps.github.comments.at(-1).body;
  assert.ok(!comment.includes('127.0.0.1') && /question `q1`/u.test(comment), 'the GitHub comment does not reuse it either');
  assert.ok(o.deps.slack.messages[0].endsWith('/issues/7'), 'Slack falls back to the issue');
  o.advance(25 * 3600 * 1000);
  await o.run();
  const digest = o.deps.slack.messages.at(-1);
  assert.match(digest, /^GateReeve open questions:/u);
  assert.ok(digest.includes('/issues/7') && !digest.includes('127.0.0.1'), 'the digest row links the issue');
});
