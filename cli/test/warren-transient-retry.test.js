import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BAD_GATEWAY, ghError, fakeGh, openWindow } from './helpers/fake-gh.js';
import { transientGitHubFailure, readGitHubJson, readGitHubPages, retriedRead, withTransientReadRetry, TransientGitHubReadError }
  from '../../plugin-src/shared/resources/protocol/current/github-read.js';
import { fetchValidationRun } from '../../plugin-src/shared/resources/protocol/current/validation-scope.js';
import { warrenPublicationGithub } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';

// #255: the read transports mark transient failures; inside a coordinator
// retry window only the failed read is reissued, within the deadline.
const PULLS = ['api', 'repos/example/project/pulls?state=all'];

test('the classifier marks 5xx, network, timeout and truncated-JSON failures and never a 4xx', () => {
  for (const error of [ghError(BAD_GATEWAY), ghError('gh: Service Unavailable (HTTP 503)'), ghError('unexpected end of JSON input'),
    ghError('error connecting to api.github.com'), ghError('read tcp: connection reset by peer'), ghError('dial tcp: lookup api.github.com: no such host'),
    ghError('net/http: TLS handshake timeout'), ghError('Post "https://api.github.com/graphql": unexpected EOF'), ghError('read: ETIMEDOUT'),
    ghError('dial tcp 140.82.112.6:443: connect: connection timed out'), ghError('dial tcp 140.82.112.6:443: connect: connection refused'),
    ghError('connect ECONNREFUSED 140.82.112.6:443'), ghError('read tcp: connection reset by peer (ECONNRESET)'),
    // One case per remaining alternative of the network pattern.
    ghError('read tcp 10.0.0.2:51234->140.82.112.6:443: i/o timeout'), ghError('dial tcp: lookup api.github.com: EAI_AGAIN'),
    ghError('write ECONNABORTED'), ghError('connect EHOSTUNREACH 140.82.112.6:443'), ghError('connect ENETUNREACH 140.82.112.6:443'),
    ghError('write EPIPE'), ghError('read: connection closed by remote host'), ghError('http: server closed idle connection'),
    ghError('net/http: timeout awaiting response headers'), ghError('write: connection aborted'), ghError('connect: network is unreachable'),
    ghError('net/http: request canceled (Client.Timeout exceeded while awaiting headers)'), ghError('context deadline exceeded'), ghError('write: broken pipe'),
    Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM' })])
    assert.equal(transientGitHubFailure(error), true, error.message);
  for (const error of [ghError('gh: Bad credentials (HTTP 401)'), ghError('gh: Not Found (HTTP 404)'), ghError('gh: API rate limit exceeded (HTTP 403)'),
    ghError('gh: Too Many Requests (HTTP 429)'), ghError('gh: Validation Failed (HTTP 422)'), ghError('gh: HTTP 404 after unexpected EOF'),
    Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }), new Error('Delivered source changed'), null])
    assert.equal(transientGitHubFailure(error), false, String(error?.message));
});

test('outside a retry window a transient read is marked, keeps its message and is not reissued', async () => {
  const gh = fakeGh({ pulls: [ghError(BAD_GATEWAY), '[]'] });
  await assert.rejects(readGitHubJson(PULLS, { exec: gh.exec }), error => error instanceof TransientGitHubReadError && error.transient === true
    && error.message === 'Command failed: gh api …\n' + BAD_GATEWAY && error.cause.stderr === BAD_GATEWAY);
  for (const body of ['', '{"check_runs":[']) {
    const empty = fakeGh({ 'check-runs': [body] });
    await assert.rejects(readGitHubJson(['api', 'repos/example/project/commits/e/check-runs'], { exec: empty.exec }), { transient: true, name: 'TransientGitHubReadError' });
    assert.equal(empty.calls.length, 1);
  }
  // Paginated reads: an empty body, a truncated page, a page without its list
  // and pages short of total_count are all marked.
  for (const body of ['', '{"total_count":1,"items":[{"id":1}', '{"total_count":1}', '{"total_count":2,"items":[{"id":1}]}']) {
    const pages = fakeGh({ jobs: [body] });
    await assert.rejects(readGitHubPages('repos/example/project/actions/runs/1/attempts/1/jobs', 'jobs', { exec: pages.exec }), { transient: true }, body);
    assert.equal(pages.calls.length, 1);
  }
  assert.equal(gh.calls.length, 1);
});

test('inside a window a 502 and an empty or truncated body are reissued in place and recorded', async () => {
  const events = [], gh = fakeGh({ pulls: [ghError(BAD_GATEWAY), '[]'], 'check-runs': ['', '{"check_runs":[', ghError('unexpected end of JSON input'), '{"ok":true}'] });
  await withTransientReadRetry(openWindow(events), async () => {
    assert.deepEqual(await readGitHubJson(['api', 'repos/example/project/pulls?state=all&head=x'], { exec: gh.exec }), []);
    assert.deepEqual(await readGitHubJson(['api', 'repos/example/project/commits/e/check-runs?filter=latest'], { exec: gh.exec }), { ok: true });
  });
  assert.equal(gh.calls.length, 6);
  assert.deepEqual(events.map(event => [event.phase, event.read, event.attempt, event.delayMs]), [
    ['transient-retry', 'repos/example/project/pulls', 1, 5000], ['transient-retry', 'repos/example/project/commits/e/check-runs', 1, 5000],
    ['transient-retry', 'repos/example/project/commits/e/check-runs', 2, 10000], ['transient-retry', 'repos/example/project/commits/e/check-runs', 3, 20000]]);
  assert.ok(events.every(event => event.limit === 5));
  assert.deepEqual(events.map(event => event.error), ['Command failed: gh api …\n' + BAD_GATEWAY, 'Unexpected end of JSON input',
    'Unexpected end of JSON input', 'Command failed: gh api …\nunexpected end of JSON input']);
  // A long message is recorded as its first 300 characters.
  const long = [], noisy = fakeGh({ pulls: [ghError(BAD_GATEWAY + ' ' + 'x'.repeat(400)), '[]'] });
  await withTransientReadRetry(openWindow(long), () => readGitHubJson(PULLS, { exec: noisy.exec }));
  assert.equal(long[0].error, ('Command failed: gh api …\n' + BAD_GATEWAY + ' ' + 'x'.repeat(400)).slice(0, 300));
});

test('a 4xx fails closed at once; a persistent failure stops after five retries; no retry outlives the deadline', async () => {
  for (const stderr of ['gh: Not Found (HTTP 404)', 'gh: Bad credentials (HTTP 401)', 'gh: API rate limit exceeded (HTTP 403)', 'gh: Too Many Requests (HTTP 429)']) {
    const events = [], gh = fakeGh({ pulls: [ghError(stderr), '[]'] });
    await withTransientReadRetry(openWindow(events), () => assert.rejects(readGitHubJson(PULLS, { exec: gh.exec }),
      error => error.transient === undefined && error.message.includes(stderr)));
    assert.equal(gh.calls.length, 1); assert.deepEqual(events, []);
  }
  // Eligibility is reassessed after each attempt: a 404 after a 502 stops at once.
  const turned = [], flip = fakeGh({ pulls: [ghError(BAD_GATEWAY), ghError('gh: Not Found (HTTP 404)'), '[]'] });
  await withTransientReadRetry(openWindow(turned), () => assert.rejects(readGitHubJson(PULLS, { exec: flip.exec }),
    error => error.message === 'After 1 transient retries: Command failed: gh api …\ngh: Not Found (HTTP 404)' && error.transient === undefined));
  assert.equal(flip.calls.length, 2); assert.equal(turned.length, 1);
  const events = [], down = fakeGh({ pulls: [ghError(BAD_GATEWAY)] });
  await withTransientReadRetry(openWindow(events), () => assert.rejects(readGitHubJson(PULLS, { exec: down.exec }),
    error => error.message === 'After 5 transient retries: Command failed: gh api …\n' + BAD_GATEWAY && error.transientRetries === 5));
  assert.equal(down.calls.length, 6); assert.deepEqual(events.map(event => event.delayMs), [5000, 10000, 20000, 40000, 60000]);
  // Pause plus the read's 30-second timeout must end before the deadline.
  const near = [], tight = fakeGh({ pulls: [ghError(BAD_GATEWAY)] });
  await withTransientReadRetry(openWindow(near, Date.now() + 38000), () => assert.rejects(readGitHubJson(PULLS, { exec: tight.exec }), /^Error: After 1 transient retries/u));
  assert.equal(tight.calls.length, 2); assert.equal(near.length, 1);
  const none = [], late = fakeGh({ pulls: [ghError(BAD_GATEWAY), '[]'] });
  await withTransientReadRetry(openWindow(none, Date.now() + 20000), () => assert.rejects(readGitHubJson(PULLS, { exec: late.exec }), { transient: true }));
  assert.equal(late.calls.length, 1); assert.deepEqual(none, []);
  // A reissued read that hangs is abandoned at the deadline.
  let reads = 0;
  await withTransientReadRetry(openWindow([], Date.now() + 150), () => assert.rejects(
    retriedRead(() => ++reads === 1 ? Promise.reject(new TransientGitHubReadError(ghError(BAD_GATEWAY))) : new Promise(() => {}), 'hang', { firstDelayMs: 1, timeoutMs: 1 }),
    /After 1 transient retries: Retried GitHub read did not finish before the coordinator deadline/u));
  assert.equal(reads, 2);
});

test('each read call has its own budget: a later independent read starts again at 5 s and 5 retries', async () => {
  const events = [], gh = fakeGh({ pulls: [ghError(BAD_GATEWAY), ghError(BAD_GATEWAY), ghError(BAD_GATEWAY), ghError(BAD_GATEWAY), '[]', ghError(BAD_GATEWAY),
    ghError(BAD_GATEWAY), ghError(BAD_GATEWAY), ghError(BAD_GATEWAY), ghError(BAD_GATEWAY), '[]'] });
  await withTransientReadRetry(openWindow(events), async () => {
    assert.deepEqual(await readGitHubJson(PULLS, { exec: gh.exec }), []);
    assert.deepEqual(await readGitHubJson(PULLS, { exec: gh.exec }), []);
  });
  assert.equal(gh.calls.length, 11);
  assert.deepEqual(events.map(event => [event.attempt, event.delayMs]), [[1, 5000], [2, 10000], [3, 20000], [4, 40000],
    [1, 5000], [2, 10000], [3, 20000], [4, 40000], [5, 60000]]);
});

test('the finalization adapter reissues each read branch, including a truncated JSON body, and never a write', async () => {
  const events = [], reads = [], writes = [];
  const run = async (_root, args) => {
    if (args.includes('PATCH')) { writes.push(args); throw new TransientGitHubReadError(ghError(BAD_GATEWAY)); }
    reads.push(args[0] + ' ' + args[1]);
    if (reads.filter(read => read === args[0] + ' ' + args[1]).length === 1) throw ghError(BAD_GATEWAY);
    return reads.filter(read => read === args[0] + ' ' + args[1]).length === 2 && args.includes('--json') ? '[{"number":' : '[]';
  };
  const github = warrenPublicationGithub('example/project', 2, run);
  await withTransientReadRetry(openWindow(events), async () => {
    for (const args of [['pr', 'view', '2', '--repo', 'example/project', '--json', 'body'], ['api', 'repos/example/project/pulls/2'],
      ['api', '--method', 'GET', 'repos/example/project/pulls/2/files'],
      ['issue', 'list', '--repo', 'example/project', '--state', 'open', '--limit', '100', '--json', 'number,url,body']])
      assert.equal(await github('/tmp', args), '[]');
    await assert.rejects(github('/tmp', ['pr', 'edit', '2', '--repo', 'example/project', '--body', 'summary']), /GitHub refused the scoped PR-body publication/u);
  });
  // A `--json` read that returns a truncated body is reissued too.
  assert.equal(reads.length, 10); assert.equal(writes.length, 1);
  assert.deepEqual(events.map(event => [event.read, event.attempt]), [['gh pr view', 1], ['gh pr view', 2], ['repos/example/project/pulls/2', 1],
    ['repos/example/project/pulls/2/files', 1], ['gh issue list', 1], ['gh issue list', 2]]);
});

test('core Verification run reads recover inside a window before any result is recorded', async () => {
  const events = [], gh = fakeGh({ '/jobs': ['{"total_count":1,"items":[{"id":11,"na', '{"total_count":1,"items":[{"id":11,"name":"Pilot tests"}]}\n'],
    'attempts/1': [ghError(BAD_GATEWAY), '{"id":1,"status":"completed"}'] });
  const observed = await withTransientReadRetry(openWindow(events), () => fetchValidationRun('example/project', '1', '1', gh.exec));
  assert.deepEqual(observed, { id: 1, status: 'completed', jobs: [{ id: 11, name: 'Pilot tests' }] });
  assert.deepEqual(events.map(event => event.read).sort(), ['repos/example/project/actions/runs/1/attempts/1', 'repos/example/project/actions/runs/1/attempts/1/jobs']);
});

test('after the pause the reissue is re-admitted on the clock, and a closed window stops reissuing', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-07T12:00:00Z') });
  const late = [], slow = fakeGh({ pulls: [ghError(BAD_GATEWAY), '[]'] });
  // Admitted at +0 (5 s + 30 s < 40 s), but the pause overran by 10 s.
  const window = { ...openWindow(late, Date.now() + 40000), wait: async () => { t.mock.timers.tick(15000); } };
  await withTransientReadRetry(window, () => assert.rejects(readGitHubJson(PULLS, { exec: slow.exec }), { transient: true }));
  // The refused reissue is not reported as a retry, and the error is unprefixed.
  assert.equal(slow.calls.length, 1); assert.deepEqual(late, []);
  const closing = [], sibling = fakeGh({ pulls: [ghError(BAD_GATEWAY), '[]'] });
  const owner = { ...openWindow(closing), closed: false };
  owner.wait = async () => { owner.closed = true; };
  await withTransientReadRetry(owner, () => assert.rejects(readGitHubJson(PULLS, { exec: sibling.exec }), { transient: true }));
  assert.equal(sibling.calls.length, 1);
});
