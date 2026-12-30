import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { request } from 'node:http';
import { service } from '../server/http.js';
import { change, preferences } from '../server/prefs.js';
import { safe } from '../server/evidence.js';
import { organized } from '../client/overview.js';
import { atlas } from './atlas.js';

test('single identity on all routes, exact methods, origin-bound preferences, no path parameter', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'web-test-'));
  const prefs = preferences(join(dir, 'prefs'));
  const socketPath = join(dir, 'app.sock'),
    origin = 'https://operator.test';
  const server = service({
    origin,
    identity: 'operator',
    prefs,
    observe: async () => ({ projects: [atlas().summary] }),
  });
  server.listen(socketPath);
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  assert.equal(server.address(), socketPath);
  function send(path, identity, body, source = origin) {
    return new Promise((resolve, reject) => {
      const headers = { host: 'operator.test', origin: source, 'content-type': 'application/json' };
      if (identity) headers['Tailscale-User-Login'] = identity;
      request({ socketPath, path, headers, method: body ? 'POST' : 'GET' }, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
        .on('error', reject)
        .end(body && JSON.stringify(body));
    });
  }
  for (const path of ['/', '/app.js', '/app.css', '/observe', '/observe?id=atlas', '/preferences']) {
    // The fixture peer is out of band. At the trusted socket boundary a browser
    // claim must never take precedence, including on real preference writes.
    for (const peer of [null, 'other']) {
      const ingress = (clientHeaders, authenticatedPeer) => {
        const headers = { ...clientHeaders };
        for (const key of Object.keys(headers))
          if (key.toLowerCase() === 'tailscale-user-login') delete headers[key];
        if (authenticatedPeer) headers['Tailscale-User-Login'] = authenticatedPeer;
        return send(
          path,
          headers['Tailscale-User-Login'],
          path === '/preferences' ? { action: 'pin', value: true, id: 'atlas' } : undefined,
        );
      };
      assert.equal(await ingress({ 'Tailscale-User-Login': 'operator' }, peer), 403);
    }
  }
  const item = { action: 'pin', value: true, id: 'atlas' };
  assert.equal(await send('/observe', 'operator'), 200);
  assert.equal(await send('/observe', null), 403);
  assert.equal(await send('/preferences', 'operator', item, 'https://other.test'), 403);
  assert.equal(await send('/preferences', 'operator', item), 200);
  assert.equal(await send('/preferences', 'operator', { ...item, action: 'execute' }), 400);
  assert.equal(await send('/apply', 'operator', item), 404);
  assert.equal(await send('/etc/passwd', 'operator'), 404);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'prefs'))).projects.atlas, { pin: true });
});
test('manual restore survives until a new merge, separate context patches', () => {
  const projects = [
    { id: 'atlas', run: 'one', merge: 'merge1' },
    { id: 'relay', run: 'two' },
  ];
  const prefs = { order: [], projects: {} };
  const patch = (id, action, value) => change(prefs, projects, { id, action, value });
  patch('atlas', 'archive', false);
  assert.equal(organized(projects, prefs)[0].archived, false);
  projects[0].merge = 'merge2';
  assert.equal(organized(projects, prefs)[0].archived, true);
  patch('atlas', 'context', { run: 'one', round: 'a' });
  patch('relay', 'context', { run: 'two', view: 'Files' });
  assert.throws(() => patch('atlas', 'context', { run: 'old' }));
  assert.throws(() => patch('atlas', 'context', { run: 'one', body: 'bad' }));
  patch('atlas', 'move', 1);
  assert.equal(organized(projects, prefs)[1].state.context.round, 'a');
});
test('sensitive text is withheld', () => {
  for (const seed of [
    'Authorization: example',
    'password=example',
    'api_key=example',
    'postgres://alice:example@db/app',
    'ghp_example',
    'op://example',
  ])
    assert.doesNotMatch(safe(seed), /example/);
});

test('only explicit project and run links are contextual, never reply targets', async () => {
  const { linksFor, requestsFor } = await import('../server/observe.js');
  const urls = [
    'https://github.com/sample/repo/pull/7',
    'https://code.example.ts.net/threads/abc',
    'https://github.com.example.com/sample/repo/pull/7',
    'https://github.com/sample/repo/pull/7?token=hidden',
    'file:///etc/passwd',
    'javascript:alert()',
  ];
  const links = urls.map((url) => ({ url, project: 'a', run: 'a1' }));
  assert.deepEqual(
    linksFor(links, 'a', 'a1').map((l) => l.url),
    urls.slice(0, 2),
  );
  assert.deepEqual(linksFor(links, 'a', 'b'), []);
  const s = {
    pendingDecisions: [{ decision: { kind: 'accept', subject: 'new' } }],
    decisions: [],
    reportTarget: links[0],
    goalReady: true,
    candidate: { hash: 'new' },
    publications: [{ ownerRepo: 'sample/repo', candidate: 'new', number: 7 }],
  };
  assert.deepEqual(
    requestsFor(s, false, true).map((r) => r.url),
    [undefined, urls[0]],
  );
  assert.equal(requestsFor(s, true).length, 1);
});
