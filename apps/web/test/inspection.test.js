import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { retained } from './retained.js';
import { installed } from '../server/catalog.js';
import { checksFor } from '../server/checks.js';
import { bind } from '../server/binding.js';
import { requestsFor } from '../server/authority.js';
import { readable } from '../server/evidence.js';
import { signals } from '../server/history.js';
import { change } from '../server/prefs.js';
import { verdictFor } from '../client/rounds.js';
import { overall } from '../client/project.js';
test('R5 groups health by repository, links redacted attempts, and R6 proves the fix', async () => {
  const { detail: d, summary } = await retained(7);
  assert.deepEqual(
    d.rounds.map((r) => r.minutes),
    [12, 16, 14, 19, 18, 15, 13],
  );
  const r = d.rounds[4],
    health = r.checks.filter((c) => c.name === 'code-health');
  assert.deepEqual(
    health.map((c) => [c.repo, c.status]),
    [
      ['Atlas', 'FAIL'],
      ['Relay', 'PASS'],
    ],
  );
  assert.equal(overall(health).status, 'FAIL');
  assert.match(health[0].output, /Complexity/);
  assert.doesNotMatch(health[1].attempt, /Retry/);
  const live = d.rounds[5].checks.find((c) => c.repo === 'Atlas');
  assert.equal(live.status, 'PASS');
  assert.notEqual(live.trace, health[0].trace);
  assert.match(d.rounds[5].checks[0].output, /2\.4\.3/);
  for (const id of ['verify4', 'retry', health[0].trace, health[1].trace])
    assert.equal(d.log.find((l) => l.id === id).round, r.id);
  assert.doesNotMatch(JSON.stringify(d), /hidden-trace/);
  assert.match(d.log.find((l) => l.id === 'retry').title, /first · UNAVAILABLE/);
  const value = { run: d.run, gate: r.checks.find((c) => c.historical).name, round: r.id, trace: 'retry' };
  const saved = change({ projects: {} }, [summary], { id: summary.id, action: 'context', value });
  assert.deepEqual(saved.projects[summary.id].context, value);
  assert.equal(verdictFor(d.rounds.at(-1)).verdict, 'PASS');
  const failed = (n) => ({ ...r, number: n, count: 2, findings: [] });
  assert.ok(signals([failed(4), failed(5)]).some((a) => a.text === 'code-health · Atlas failed twice'));
});
test('Whiteboard absent, required, then explicitly waived', () => {
  const record = () => ({
    count: 0,
    lanes: [{ status: 'PASS' }, { status: 'PASS' }],
    checks: [{ name: 'verification', status: 'PASS' }],
  });
  const r = record();
  bind({ optionalGates: [] }, [], [r]);
  assert.equal(r.checks.find((c) => c.name === 'whiteboard').status, 'Inactive');
  const now = record();
  bind({ optionalGates: ['whiteboard'] }, [], [now]);
  assert.equal(verdictFor(now).verdict, 'Unknown');
  const proof = checksFor(
    'c',
    new Map(),
    [{ id: 'whiteboard', exception: true, required: true, reason: 'Documentation' }],
    [],
  );
  now.checks.push(...proof);
  assert.equal(overall(proof).status, 'Accepted exception');
  assert.equal(verdictFor(now).verdict, 'PASS');
});
test('same evidence survives changes to scanner availability without executing it', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'catalog-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { rounds } = (await retained(7)).detail;
  const scan = () => installed(undefined, rounds, dir).find((c) => c.name === 'dependency-scan');
  const before = scan();
  assert.match(before.config, /vulnicide · absent/);
  await writeFile(join(dir, 'vulnicide'), 'never executed', { mode: 0o700 });
  const after = scan();
  assert.match(after.config, /vulnicide · executable found/);
  assert.equal(before.actual, after.actual);
  assert.match(after.actual, /example 1\.3\.2/);
});
test('retained published PR remains visible when current qualification cannot be determined', () => {
  const state = {
    candidate: { hash: 'c' },
    goalReady: {},
    publications: [{ candidate: 'c', ownerRepo: 'test/atlas', number: 3 }],
    pendingDecisions: [{ decision: { kind: 'waive', subject: 'old' } }],
    decisions: [],
  };
  const [req] = requestsFor(state);
  assert.equal(req.uncertain, true);
  assert.equal(req.url, 'https://github.com/test/atlas/pull/3');
  assert.equal(requestsFor(state, true).length, 0);
  assert.equal(requestsFor(state, false, true)[0].text, 'Review PR #3');
  assert.equal(readable('{"password": "short"}'), '[withheld]');
  const file = 'plugin-src/shared/resources/protocol/current/';
  assert.equal(readable(file), file);
});
