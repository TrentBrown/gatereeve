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
import { overall } from '../client/gates.js';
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
      ['Atlas', 'PASS'],
      ['Relay', 'PASS'],
    ],
  );
  assert.equal(overall(health.slice(0, 2)).status, 'FAIL');
  assert.equal(overall(health).status, 'PASS');
  assert.match(health[0].output, /Oversized/);
  assert.deepEqual(health[0].retested, { round: r.id, trace: health[2].trace });
  assert.deepEqual(health[2].recheck, { round: r.id, trace: health[0].trace });
  assert.match(r.checks[0].output, /Atlas.*Fixed in 2\.4\.3/);
  assert.equal(d.rounds[5].checks[0].recheck.trace, r.checks[0].trace);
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
  const failed = (n) => ({
    ...r,
    checks: health.slice(0, 2).map((c) => ({ ...c, historical: false, proof: c.proof + n })),
    number: n,
    count: 2,
    findings: [],
  });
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

import { liveRows } from '../server/progress.js';
import { lane } from '../server/findings.js';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
test('recovery replaces only the pending lane and links current progress without command text', async () => {
  const { rounds, log } = (await retained(7, { recovery: true })).detail;
  const r = rounds.at(-1);
  assert.equal(rounds.length, 7);
  assert.equal(r.count, null);
  assert.equal(r.lanes.find((l) => l.name === 'first').status, 'Pending');
  const a = {
    job: 'retrying',
    provider: 'first',
    activity: 'run: hidden-command',
    state: 'running',
    elapsedMs: 1500,
    filesRead: 5,
    filesReadBasis: 'commands',
  };
  const rows = liveRows(
    [a, { ...a, job: 'old' }],
    { jobs: { retrying: { slot: { scope: 'feature-final', epoch: 0, round: 7 } } } },
    rounds,
    log,
  );
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /R7.*Command.*5 commands/);
  assert.doesNotMatch(rows[0].text, /hidden-command/);
  assert.equal(rows[0].trace, 'recoveryStart');
  assert.equal(log.find((l) => l.id === 'startsecond6').result, 'second6');
});
test('an unreadable retry, stale authority or repeated evidence never implies a new verdict', async () => {
  const old = (await retained(7, { amended: true })).detail.rounds.at(-1);
  assert.equal(verdictFor(old).verdict, 'Unknown');
  const gap = (await retained(5, { missing: 'recheck4' })).detail.rounds.at(-1);
  assert.equal(overall(gap.checks.filter((c) => c.name === 'verification')).status, 'Unknown');
  const r = {
    scope: 'x',
    count: 1,
    findings: [],
    lanes: [{ status: 'FAIL' }, { status: 'PASS' }],
    checks: [{ name: 'dependency-scan', status: 'FAIL', proof: 'same', rule: 'same' }],
  };
  assert.equal(
    signals([
      { ...r, number: 1 },
      { ...r, number: 2 },
    ]).length,
    0,
  );
});
test('present after resolution retains the original severity, unknown stays unknown', () => {
  const row = { provider: 'codex', results: [{ hash: 'ref' }] };
  const known = new Map([[identity('x'), { blocking: true, classId: 'key' }]]);
  for (const status of ['resolved', 'present']) {
    const report = {
      outcome: 'FAIL',
      findings: [],
      dispositions: [
        { id: 'x', status },
        { id: 'z', status },
      ],
    };
    const result = lane(row, new Map([['ref', report]]), null, known);
    assert.equal(result.items[0].blocking, status === 'present');
    assert.equal(result.items[1].uncertain, status === 'present');
  }
});
test('waivers stay gate-specific, publications supersede and retained preferences remain editable', () => {
  const s = {
    candidate: { hash: 'a' },
    decisions: [{ kind: 'waive', subject: 'a', gates: ['whiteboard'] }],
    pendingDecisions: [{ decision: { kind: 'waive', subject: 'a', gates: ['code-health'] } }],
    publications: [1, 2].map((number) => ({
      candidate: 'a',
      repository: 'app',
      ownerRepo: 'test/app',
      number,
    })),
    goalReady: {},
  };
  assert.deepEqual(
    requestsFor(s).map((r) => r.text),
    [
      'Decision · waive · code-health · Interrupted decision',
      'Last recorded · Review PR #2 · qualification unavailable',
    ],
  );
  const p = { id: 'a', run: 'x', live: false, warning: 'Qualification unavailable' };
  const prefs = change({ projects: {} }, [p], {
    id: 'a',
    action: 'context',
    value: { run: 'x', view: 'Gates' },
  });
  assert.equal(prefs.projects.a.context.view, 'Gates');
  assert.equal(readable('{"session_id":"short"}'), '[withheld]');
  assert.equal(readable('## Risk-based review'), '## Risk-based review');
  for (const name of ['spec', 'judge', 'review'])
    assert.match(installed().find((x) => x.name === name).requires, /Verification/);
});
