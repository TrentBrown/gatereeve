import './helpers/private-scratch.js';
// #247 AC4: every workload transport surface rides out a coordinator handoff
// within a bounded window, and retries only a request that never reached a host.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { leaseRequest, readLeaseWithin } from '../../plugin-src/shared/resources/protocol/current/warren-lease-retry.js';
import { workloadCheckpointConfig, awaitWarrenDelivery } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-runtime.js';
import { reviewTransportClient } from '../../plugin-src/shared/resources/protocol/current/warren-review-transport.js';
import { reviewRequestIdentity } from '../../plugin-src/shared/resources/protocol/current/warren-review-request.js';

const workflowId = 'wf-' + '2'.repeat(32), writer = { runId: 'run_fixture', requestId: 'dispatch' };
const HASH = identity('prior');
const lease = (port, token, route = '/v1/checkpoint') => ({ schemaVersion: 1, endpoint: `http://127.0.0.1:${port}${route}`, token, workflowId, writer });
const refusal = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
const ok = () => new Response('{}', { status: 200 });

// A port nothing listens on, and a host that answers with `handler`.
async function deadPort() { const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r)); const { port } = server.address(); await new Promise(r => server.close(r)); return port; }
async function host(t, token, handler) {
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(handler(req)));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  return server.address().port;
}
async function scratch(t) { const root = await realpath(await mkdtemp(join(tmpdir(), 'warren-retry-'))); t.after(() => rm(root, { recursive: true, force: true })); return root; }

test('leaseRequest retries only undelivered requests, with the same workload, within the window', async () => {
  const a = lease(1, 'a'.repeat(64)), b = lease(2, 'b'.repeat(64)), seen = [];
  const attempt = results => current => { seen.push(current.token[0]); const next = results.shift(); if (next instanceof Error) throw next; return next; };
  assert.equal((await leaseRequest({ lease: a, reload: async () => b, windowSeconds: 10 }, attempt([refusal(), ok()]))).status, 200);
  assert.deepEqual(seen.splice(0), ['a', 'b'], 'a refused connection retries with the reloaded lease');
  assert.equal((await leaseRequest({ lease: a, reload: async () => b, windowSeconds: 10 }, attempt([new Response('', { status: 401 }), ok()]))).status, 200);
  assert.deepEqual(seen.splice(0), ['a', 'b'], 'a 401 under a rotated token retries');
  assert.equal((await leaseRequest({ lease: a, reload: async () => a, windowSeconds: 10 }, attempt([new Response('', { status: 401 })]))).status, 401, 'an unchanged token keeps the 401');
  assert.equal((await leaseRequest({ lease: a, reload: async () => b, windowSeconds: 10 }, attempt([new Response('', { status: 409 })]))).status, 409, 'a rejection is not retried');
  assert.deepEqual(seen.splice(0), ['a', 'a']);
  await assert.rejects(leaseRequest({ lease: a, reload: async () => ({ ...b, writer: { ...writer, runId: 'other' } }), windowSeconds: 10 }, attempt([refusal()])), /different workload/);
  await assert.rejects(leaseRequest({ lease: a, reload: async () => b, windowSeconds: 10 }, attempt([Object.assign(new Error('reset'), { code: 'ECONNRESET' })])), /reset/, 'an ambiguous failure is not retried');
  const started = Date.now();
  await assert.rejects(leaseRequest({ lease: a, reload: async () => b, windowSeconds: 1 }, () => { throw refusal(); }), /fetch failed/);
  assert.ok(Date.now() - started < 4000, 'the window bounds the wait');
  seen.length = 0;
  await assert.rejects(leaseRequest({ lease: a }, attempt([refusal()])), /fetch failed/, 'without reload there is one attempt');
  assert.deepEqual(seen, ['a']);
});

test('a missing lease file is waited for within the window, then reported', async t => {
  const root = await scratch(t), path = join(root, 'checkpoint.json');
  const port = await host(t, 'c'.repeat(64), () => ({ schemaVersion: 1, prior: HASH, histories: {} }));
  setTimeout(() => writeFile(path, JSON.stringify({ lease: lease(port, 'c'.repeat(64)), options: { runId: 'run-one', storeId: 'store', storeKey: 'd'.repeat(64) } }), { mode: 0o600 }), 300);
  const { client } = await workloadCheckpointConfig(path, { windowSeconds: 10 });
  assert.deepEqual((await client.status()).histories, {});
  await assert.rejects(readLeaseWithin(() => workloadCheckpointConfig(join(root, 'absent.json'), { windowSeconds: 0 }), { windowSeconds: 1 }), /ENOENT/);
});

test('awaitWarrenDelivery reconnects to a successor lease after a refused connection', async t => {
  const root = await scratch(t), path = join(root, 'checkpoint.json'), options = { runId: 'run-one', storeId: 'store', storeKey: 'd'.repeat(64) };
  const eventId = identity('handoff'), commit = 'e'.repeat(40);
  const port = await host(t, 'f'.repeat(64), () => ({ schemaVersion: 1, prior: HASH, acknowledgement: { eventId, commit, checkpointId: HASH } }));
  await writeFile(path, JSON.stringify({ lease: lease(await deadPort(), '9'.repeat(64)), options }), { mode: 0o600 });
  setTimeout(() => writeFile(path, JSON.stringify({ lease: lease(port, 'f'.repeat(64)), options }), { mode: 0o600 }), 500);
  assert.deepEqual(await awaitWarrenDelivery({ leasePath: path, eventId, commit, timeoutSeconds: 5, reconnect: { windowSeconds: 10 } }), { eventId, commit, checkpointId: HASH });
});

test('a native review intent retries a refused connection and a rotated token', async t => {
  const descriptor = provider => ({ provider, model: 'fixture', reasoningEffort: 'high', selfValidation: false });
  const review = (port, token) => ({ ...lease(port, token, '/v1/native-review'), descriptors: { codex: descriptor('codex'), 'claude-code': descriptor('claude-code') } });
  const request = { repositoryPath: '/fixture', prompt: 'review' }, intent = { eventId: identity('intent'), requestDigest: reviewRequestIdentity(request) };
  const port = await host(t, '7'.repeat(64), () => ({ schemaVersion: 1, ...intent, status: 'completed', launched: false, result: { outcome: 'PASS' } }));
  // Refused: the successor's lease appears while the workload waits.
  let current = review(await deadPort(), '7'.repeat(64));
  setTimeout(() => { current = review(port, '7'.repeat(64)); }, 300);
  let client = reviewTransportClient(current, { reload: async () => current, reconnect: { windowSeconds: 10 } });
  assert.deepEqual(await client.adapters.codex.runStage(request, { warrenIntent: intent }), { outcome: 'PASS' });
  // 401: the lease file already holds the successor's token.
  client = reviewTransportClient(review(port, '6'.repeat(64)), { reload: async () => review(port, '7'.repeat(64)), reconnect: { windowSeconds: 10 } });
  assert.deepEqual(await client.adapters['claude-code'].runStage(request, { warrenIntent: intent }), { outcome: 'PASS' });
  client = reviewTransportClient(review(port, '6'.repeat(64)), { reload: async () => review(port, '6'.repeat(64)), reconnect: { windowSeconds: 10 } });
  await assert.rejects(client.adapters.codex.runStage(request, { warrenIntent: intent }), /HTTP 401/);
});
