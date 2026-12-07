import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { human, deliveredOperatorFixture } from './helpers/warren-delivered-fixture.js';
import { BAD_GATEWAY, ghError, fakeGh, trackerOn, prRow, retries } from './helpers/fake-gh.js';
import { fetchValidationRun } from '../../plugin-src/shared/resources/protocol/current/validation-scope.js';
import { warrenPublicationGithub } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';

// #255 through coordinateWarrenOperator: the two live failures recover as if
// undisturbed, finalization reads recover without a repeated write, the
// window follows an extended deadline, and non-transient failures still park.
async function remedyFixture(t) {
  const f = await deliveredOperatorFixture(t, 'ci');
  f.ledger.extendContinuationAllowance(f.id, 'grant', { previousAllowance: 0, newAllowance: 1, checkpointId: f.checkpoint.checkpointId, authority: human });
  return f;
}
const coordinate = (f, overrides, events = [], timeoutSeconds = 600) =>
  f.run({ wait: async () => {}, ...overrides }, { timeoutSeconds, onObserved: event => events.push(event) });
const outcome = result => ({ ready: result.ready, phase: result.phase, blocker: result.blocker, handback: result.handback?.blockers });

test('live failure 1: a 502 on the topic-PR read during the CI remedy is retried and the remedy proceeds as if undisturbed', async t => {
  const baseline = await remedyFixture(t), expected = await coordinate(baseline, {});
  const f = await remedyFixture(t), events = [], gh = fakeGh({ pulls: [ghError(BAD_GATEWAY), prRow(f.proof)] }), tracker = trackerOn(gh.exec);
  const observeAttempt = async options => { await tracker.observeTopicPullRequests('example/project', f.proof.branch); return f.io.observeAttempt(options); };
  const result = await coordinate(f, { observeAttempt }, events);
  assert.deepEqual(outcome(result), outcome(expected));
  assert.equal(f.calls.length, 1); assert.equal(baseline.calls.length, 1);
  assert.deepEqual(f.requests, baseline.requests); assert.equal(gh.calls.length, 2);
  assert.deepEqual(retries(events).map(event => [event.read, event.attempt, event.limit, event.delayMs]), [['repos/example/project/pulls', 1, 5, 5000]]);
});

test('live failure 2: an empty check-runs body during CI discovery is retried and discovery reaches the undisturbed result', async t => {
  const baseline = await deliveredOperatorFixture(t, 'ci'), expected = await coordinate(baseline, {});
  const f = await deliveredOperatorFixture(t, 'ci'), events = [];
  const checks = JSON.stringify({ total_count: 1, check_runs: [{ id: 11, name: 'Pilot tests', head_sha: f.proof.commit, status: 'completed', conclusion: 'failure' }] });
  const gh = fakeGh({ 'check-runs': ['', checks], 'status?': [JSON.stringify({ sha: f.proof.commit, total_count: 0, statuses: [] })] }), tracker = trackerOn(gh.exec);
  const discover = async options => { await tracker.observeCommitChecks('example/project', f.proof.commit); return f.io.discover(options); };
  const result = await coordinate(f, { discover }, events);
  assert.deepEqual(outcome(result), outcome(expected));
  assert.deepEqual(retries(events).map(event => [event.read, event.attempt]), [['repos/example/project/commits/' + f.proof.commit + '/check-runs', 1]]);
});

const parkOn = async (t, rows) => {
  const f = await deliveredOperatorFixture(t, 'ci'), events = [], tracker = trackerOn(fakeGh({ pulls: rows(f) }).exec);
  const result = await coordinate(f, { discover: async () => tracker.observeTopicPullRequests('example/project', f.proof.branch) }, events);
  return { result, events };
};

test('a persistent 502 parks after five retries and names them', async t => {
  const { result, events } = await parkOn(t, () => [ghError(BAD_GATEWAY)]);
  assert.equal(result.phase, 'blocked-ci-unavailable');
  assert.match(result.blocker, /^After 5 transient retries: Command failed: gh api …\ngh: Server Error \(HTTP 502\)$/u);
  assert.equal(retries(events).length, 5);
});

// Preserved behaviour: these park at once on main and on the fix alike.
test('a 404 and a delivery identity change still park at once with no retry', async t => {
  const missing = await parkOn(t, () => [ghError('gh: Not Found (HTTP 404)')]);
  assert.equal(missing.result.phase, 'blocked-ci-unavailable');
  assert.match(missing.result.blocker, /^Command failed: gh api …\ngh: Not Found \(HTTP 404\)$/u);
  const moved = await parkOn(t, f => [prRow(f.proof, 'someone/else')]);
  assert.equal(moved.result.phase, 'blocked-ci-unavailable');
  assert.equal(moved.result.blocker, 'GitHub topic PR differs from the admitted repository or branch');
  assert.deepEqual([...retries(missing.events), ...retries(moved.events)], []);
});

test('finalization reads inside the coordinator recover after an earlier write, which is not repeated', async t => {
  const f = await deliveredOperatorFixture(t, 'ci'), events = [], writes = [], seen = new Map();
  const red = await f.io.discover({ host: f.host, workflowId: f.id });
  const green = { ...red, blocker: null, failed: [], rows: [{ run: '1', attempt: '2', jobs: [{ id: 11, name: 'Pilot tests', status: 'completed', conclusion: 'success' }] }],
    checks: { checks: [{ id: 11, name: 'Pilot tests', conclusion: 'success' }], statuses: [] }, outcome: 'observed-passing', scope: null };
  const run = async (_root, args) => {
    if (args.includes('PATCH')) { writes.push(args); return '{}'; }
    const key = args.slice(0, 2).join(' '), count = (seen.get(key) ?? 0) + 1; seen.set(key, count);
    if (count === 1) throw ghError(key === 'issue list' ? 'read tcp: connection reset by peer' : BAD_GATEWAY);
    return '[]';
  };
  const gh = fakeGh({ '/jobs': ['', '{"total_count":1,"items":[{"id":11,"name":"Pilot tests"}]}\n'], 'attempts/2': [ghError('gh: Gateway Timeout (HTTP 504)'), '{"id":1,"status":"completed"}'] });
  const finalize = async () => {
    const github = warrenPublicationGithub('example/project', 2, run);
    await github('/tmp', ['pr', 'edit', '2', '--repo', 'example/project', '--body', 'summary']);
    await github('/tmp', ['api', 'repos/example/project/pulls/2']);
    await github('/tmp', ['issue', 'list', '--repo', 'example/project', '--state', 'open', '--limit', '100', '--json', 'number,url,body']);
    await github('/tmp', ['pr', 'view', '2', '--repo', 'example/project', '--json', 'body']);
    const observed = await fetchValidationRun('example/project', '1', '2', gh.exec);
    return { ready: observed.status === 'completed', head: f.proof.commit };
  };
  const result = await coordinate(f, { discover: async () => green, finalize }, events);
  assert.deepEqual(result, { ready: true, head: f.proof.commit });
  assert.equal(writes.length, 1); assert.equal(f.calls.length, 0);
  assert.deepEqual(retries(events).map(event => event.read).sort(), ['gh issue list', 'gh pr view',
    'repos/example/project/actions/runs/1/attempts/2', 'repos/example/project/actions/runs/1/attempts/2/jobs', 'repos/example/project/pulls/2']);
});

test('after a served workload extends the deadline, a later read retries against the extended deadline', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-07T12:00:00Z') });
  const f = await remedyFixture(t), events = [], gh = fakeGh({ pulls: [ghError(BAD_GATEWAY), prRow(f.proof)] }), tracker = trackerOn(gh.exec);
  // The workload runs for 50 s of a 60 s window; the window then restarts.
  const serve = async options => { t.mock.timers.tick(50000); return f.io.serve(options); };
  const publishBlocked = async options => { await tracker.observeTopicPullRequests('example/project', f.proof.branch); return f.io.publishBlocked(options); };
  const result = await coordinate(f, { serve, publishBlocked }, events, 60);
  assert.equal(result.blockedDraft?.head, f.proof.commit, JSON.stringify(result.blockedDraftUnavailable));
  assert.equal(f.calls.length, 1); assert.equal(gh.calls.length, 2);
  // At +50 s: 5 s pause + 30 s read ends at +85 s, after the first deadline
  // (+60 s) but before the extended one (+110 s).
  assert.deepEqual(retries(events).map(event => [event.read, event.attempt]), [['repos/example/project/pulls', 1]]);
});

test('when the coordinator returns, a sibling read still pausing is not reissued', async t => {
  const f = await deliveredOperatorFixture(t, 'ci'), events = [];
  let release;
  const paused = new Promise(resolve => { release = resolve; });
  const gh = fakeGh({ 'check-runs': [ghError(BAD_GATEWAY), '{}'], 'status?': [ghError('gh: Not Found (HTTP 404)')] }), tracker = trackerOn(gh.exec);
  const result = await coordinate(f, { wait: () => paused, discover: async () => tracker.observeCommitChecks('example/project', f.proof.commit) }, events);
  assert.equal(result.phase, 'blocked-ci-unavailable'); assert.match(result.blocker, /HTTP 404/u);
  release(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(gh.calls.filter(call => call.includes('check-runs')).length, 1);
  assert.equal(retries(events).length, 1);
});
