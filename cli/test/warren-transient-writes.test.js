import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { human, deliveredOperatorFixture } from './helpers/warren-delivered-fixture.js';
import { BAD_GATEWAY, ghError, openWindow, retries } from './helpers/fake-gh.js';
import { withTransientReadRetry, TransientGitHubReadError } from '../../plugin-src/shared/resources/protocol/current/github-read.js';
import { warrenPublicationGithub } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { publishWarrenBlockedDraft } from '../../plugin-src/shared/resources/protocol/current/warren-ci-host.js';

// #255: inside the coordinator's retry window no write is ever reissued, even
// when it fails with an error marked transient: the Warren dispatch, the PR
// body PATCH, `gh pr ready` and `gh issue create` are each issued once.
const coordinate = (f, overrides, events) => f.run({ wait: async () => {}, ...overrides }, { timeoutSeconds: 600, onObserved: event => events.push(event) });

test('a failed Warren dispatch inside the coordinator is posted once and not retried', async t => {
  const f = await deliveredOperatorFixture(t, 'ci'), events = [];
  f.ledger.extendContinuationAllowance(f.id, 'grant', { previousAllowance: 0, newAllowance: 1, checkpointId: f.checkpoint.checkpointId, authority: human });
  let posts = 0;
  f.host.client.dispatch = async (_request, _key, beforePost) => { beforePost(); posts++; throw new TransientGitHubReadError(ghError(BAD_GATEWAY)); };
  const result = await coordinate(f, {}, events);
  assert.equal(posts, 1); assert.deepEqual(retries(events), []);
  assert.equal(result.ready, false); assert.equal(result.phase, 'dispatch-pending');
});

test('the blocked-draft PR body PATCH and `gh pr ready --undo` are issued once inside a window', async t => {
  const f = await deliveredOperatorFixture(t, 'ci');
  const endpoint = 'repos/example/project/pulls/2';
  for (const failing of ['PATCH', 'ready']) {
    const events = [], writes = [];
    let pr = { number: 2, state: 'open', merged: false, draft: false, body: 'Original',
      head: { sha: f.proof.commit, ref: f.proof.branch, repo: { full_name: 'example/project' } },
      base: { ref: 'main', sha: f.proof.target, repo: { full_name: 'example/project' } } };
    const run = async (_root, args) => {
      if (args[0] === 'api' && args.length === 2 && args[1] === endpoint) return JSON.stringify(pr);
      writes.push(args[0] === 'pr' ? 'ready' : 'PATCH');
      if (writes.at(-1) === failing) throw new TransientGitHubReadError(ghError(BAD_GATEWAY));
      if (args.includes('PATCH')) pr = { ...pr, body: args.at(-1).slice('body='.length) };
      return '';
    };
    const observe = async () => ({ ...(await f.observeBlocked()), state: {} });
    await withTransientReadRetry(openWindow(events), () => assert.rejects(
      publishWarrenBlockedDraft({ ...f.host, workflowId: f.id, blockers: ['Hosted CI failed'] }, { observe, run }), /HTTP 502/u));
    assert.deepEqual(writes, failing === 'PATCH' ? ['PATCH'] : ['PATCH', 'ready']);
    assert.deepEqual(retries(events), []);
  }
});

test('a failed follow-up `gh issue create` through the finalization adapter is issued once', async () => {
  const events = [], calls = [];
  const run = async (_root, args) => { calls.push(args[1]); throw new TransientGitHubReadError(ghError(BAD_GATEWAY)); };
  const github = warrenPublicationGithub('example/project', 2, run);
  const body = 'Follow-up\n<!-- gatereeve-follow-up:' + 'a'.repeat(64) + ' -->';
  await withTransientReadRetry(openWindow(events), () => assert.rejects(
    github('/tmp', ['issue', 'create', '--repo', 'example/project', '--title', 'Follow-up', '--body', body]), /HTTP 502/u));
  assert.deepEqual(calls, ['create']); assert.deepEqual(events, []);
});

test('inside the coordinator a failed blocked-draft write is reported, not retried, and the handback stands', async t => {
  const f = await deliveredOperatorFixture(t, 'ci'), events = [];
  let publishes = 0;
  const publishBlocked = async () => { publishes++; throw new TransientGitHubReadError(ghError(BAD_GATEWAY)); };
  const result = await coordinate(f, { discover: async () => { throw new Error('Forge unavailable'); }, publishBlocked }, events);
  assert.equal(publishes, 1); assert.deepEqual(retries(events), []);
  assert.equal(result.ready, false); assert.equal(result.phase, 'blocked-ci-unavailable');
  assert.match(result.blockedDraftUnavailable, /HTTP 502/u); assert.ok(result.handback);
});

test('the blocked-draft PR read is reissued after a 502 or a truncated body; its edits are not', async t => {
  const f = await deliveredOperatorFixture(t, 'ci'), events = [], writes = [], reads = [];
  let pr = { number: 2, state: 'open', merged: false, draft: true, body: 'Original',
    head: { sha: f.proof.commit, ref: f.proof.branch, repo: { full_name: 'example/project' } },
    base: { ref: 'main', sha: f.proof.target, repo: { full_name: 'example/project' } } };
  const run = async (_root, args) => {
    if (args[0] === 'api' && args.length === 2) {
      reads.push(args[1]);
      if (reads.length === 1) throw ghError(BAD_GATEWAY);
      return reads.length === 2 ? '{"number":2,' : JSON.stringify(pr);
    }
    writes.push(args.join(' ')); pr = { ...pr, body: args.at(-1).slice('body='.length) }; return '';
  };
  const observe = async () => ({ ...(await f.observeBlocked()), state: {} });
  const receipt = await withTransientReadRetry(openWindow(events), () =>
    publishWarrenBlockedDraft({ ...f.host, workflowId: f.id, blockers: ['Hosted CI failed'] }, { observe, run }));
  assert.equal(receipt.draft, true); assert.equal(writes.length, 1);
  assert.deepEqual(retries(events).map(event => [event.read, event.attempt]), [['repos/example/project/pulls/2', 1], ['repos/example/project/pulls/2', 2]]);
});
