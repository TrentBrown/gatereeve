import test from 'node:test';
import assert from 'node:assert/strict';
import { retained } from './retained.js';
import { checksFor } from '../server/checks.js';
import { requestsFor } from '../server/authority.js';
import { readable } from '../server/evidence.js';
import { signals } from '../server/history.js';
import { overall } from '../client/gates.js';

test('Markdown credential labels protect values even across formatting', () => {
  for (const line of [
    '**Password**: demo123',
    '__api_key__ = demo123',
    '| `Secret` | demo123 |',
    '**token**:\n  demo123',
    '`password`: `demo123`',
  ])
    assert.doesNotMatch(readable(line), /demo123/);
});
test('supervised round six requires a decision until continuation is recorded', () => {
  const scope = 'feature-final',
    entry = { scope, round: 6, decisions: [], continuations: [], revisions: [{ round: 6, revision: 'r' }] };
  const state = {
    phase: 'IMPLEMENTING',
    dials: { autonomy: { value: 'supervised' } },
    pendingDecisions: [],
    reviewScopes: { [scope]: entry },
  };
  assert.ok(requestsFor(state).some((r) => r.blocking && /feature-final.*6/.test(r.text)));
  entry.decisions.push({ choice: 'continue', nextRound: 7, round: 6 });
  assert.deepEqual(requestsFor(state), []);
});
test('a missing peer cannot verify a repair and establish reopening', async () => {
  const { summary, detail } = await retained(5, { missing: 'second3' });
  assert.equal(detail.rounds[3].count, null);
  assert.ok(!summary.advice.some((a) => a.text.includes('Reopened')));
});
test('Python-only audit failures repeat only for fresh comparable checks', () => {
  function round(number, version, reusedFrom) {
    const row = {
      gate: 'dependency-scan',
      outcome: 'FAIL',
      candidate: 'c',
      trace: String(number),
      dependencyScan: { python: { scanner: 'pip-audit', version }, reusedFrom },
    };
    return {
      number,
      lanes: [{ status: 'PASS' }, { status: 'PASS' }],
      findings: [],
      checks: checksFor('c', new Map([[number, row]]), [], []),
    };
  }
  const a = round(2, '1');
  assert.equal(signals([a, round(3, '1')]).length, 1);
  assert.equal(signals([a, round(3, '2')]).length, 0);
  assert.equal(signals([a, round(3, '1', { result: { hash: '2' } })]).length, 0);
});
test('changed brief supersedes the old passing pair', async () => {
  assert.equal((await retained(7, { renewed: true })).detail.rounds.at(-1).invalidated, true);
});
test('latest selected solo report supersedes its paired lane', async () => {
  const r = (await retained(7, { solo: true })).detail.rounds.at(-1);
  assert.equal(r.lanes.find((l) => l.name === 'first').trace, 'solo');
  assert.equal(r.count, 2);
  assert.ok(r.checks.some((c) => c.historical && c.trace === 'first6'));
});
test('retry without Relay cannot inherit an older PASS', async () => {
  const r = (await retained(5, { missingRelay: true })).detail.rounds.at(-1);
  const health = r.checks.filter((c) => c.name === 'code-health');
  assert.equal(overall(health).status, 'UNAVAILABLE');
  assert.equal(health.at(-1).repo, 'Relay');
});
test('interleaved finishes identify their own result and round', async () => {
  const { log, rounds } = (await retained(5)).detail;
  const ids = log.map((l) => l.id);
  assert.ok(ids.indexOf('startsecond4') < ids.indexOf('eventfirst4'));
  for (const job of ['first4', 'second4', 'retry']) {
    const finish = log.find((l) => l.id === 'event' + job);
    assert.equal(finish.round, rounds[4].id);
    assert.equal(finish.result, job);
    assert.match(log.find((l) => l.id === finish.result).text, /2 retained events/);
    assert.doesNotMatch(JSON.stringify(log), /hidden-command/);
  }
});

import { safe } from '../server/evidence.js';
import { verdictFor } from '../client/rounds.js';
test('redact prefixed environment settings and formatted multiline secrets', () => {
  for (const f of [safe, readable])
    for (const text of [
      'DB_PASSWORD=demo123',
      '**Password**:\r\n demo123',
      'MYSQL_PASSWORD: \n\n `demo123`',
      'CLIENT_SECRET="demo123"',
      'APP_API_KEY: demo123',
    ])
      assert.doesNotMatch(f(text), /demo123/);
});
test('resumed repairs are agent guidance until a separate decision is due', () => {
  const s = { pendingDecisions: [] },
    row = {
      scope: 'feature-final',
      round: 6,
      repairResume: 'resume',
      repairPause: 'Follow instructions',
      prompt: { nextRound: null, question: 'Follow instructions' },
    };
  const requests = () => requestsFor(s, false, false, { scopes: [row] });
  assert.deepEqual(requests(), []);
  row.prompt = { nextRound: 7, question: 'Allow one pair?' };
  assert.equal(requests()[0].blocking, true);
});
test('replacing reviewers invalidates clearance and preserves prior individual reports', async () => {
  const { rounds } = (await retained(7, { changedSelection: true })).detail;
  assert.equal(verdictFor(rounds.at(-1)).verdict, 'Unknown');
});
test('prior selected solo report survives a fresh reviewer selection', async () => {
  const r = (await retained(7, { solo: true, changedSelection: true })).detail.rounds.at(-1);
  assert.equal(r.count, 2);
  assert.equal(r.lanes[0].trace, 'solo');
});
test('failed retry retains its start candidate even when input bytes are unavailable', async () => {
  const r = (await retained(7, { failedRetry: true, missing: 'inputfailedRetry' })).detail.rounds.at(-1);
  assert.equal(verdictFor(r).verdict, 'Blocked');
  assert.equal(r.checks.find((c) => c.trace === 'failedRetry').status, 'FAIL');
});
test('carried health links to the actual measurement without a fresh recheck', async () => {
  const r = (await retained(7, { retainedHealth: true })).detail.rounds.at(-1);
  const check = r.checks.find((c) => c.parent === 'carry' && c.repo === 'Atlas');
  assert.equal(check.status, 'Reused');
  assert.equal(check.proof, 'verify6-0');
  assert.equal(check.source, r.id);
  assert.equal(check.recheck, undefined);
});
test('a previous pending-pair attempt has its own linked result', async () => {
  const { log, rounds } = (await retained(5, { pending: 'second4' })).detail;
  for (const job of ['first4', 'retry']) {
    assert.equal(log.find((x) => x.id === 'event' + job).result, job);
    assert.equal(log.find((x) => x.id === job).round, rounds[4].id);
  }
});

test('multiline credential blocks hide every scalar line and preserve subsequent prose', () => {
  for (const f of [readable, safe])
    for (const mode of ['|', '>-', '|2-', '>+ # folded', '|+2']) {
      const clean = f(
        'config:\r\n  SECRET_KEY_PASSWORD: ' + mode + '\r\n    canary-one\r\n\r\n    canary-two\r\nVisible',
      );
      assert.doesNotMatch(clean, /canary/);
      assert.match(clean, /Visible/);
    }
});
test('supervised GitHub review refusal needs human attention only until cleared', () => {
  const s = {
    pendingDecisions: [],
    candidate: { hash: 'c' },
    externalBlocker: {
      candidate: { hash: 'c' },
      blocker: 'required-review',
      ownerRepo: 'test/atlas',
      number: 7,
    },
  };
  const [r] = requestsFor(s);
  assert.equal(r.blocking, true);
  assert.match(r.text, /review/i);
  assert.equal(r.url, 'https://github.com/test/atlas/pull/7');
  assert.deepEqual(requestsFor(s, true), []);
  s.candidate.hash = 'next';
  assert.deepEqual(requestsFor(s), []);
});
test('raised rigor invalidates a retained passing light run', async () => {
  const r = (await retained(7, { raised: true })).detail.rounds.at(-1);
  assert.equal(verdictFor(r).verdict, 'Unknown');
});
test('supplemental evidence remains visible without blocking the loop', async () => {
  const r = (await retained(7, { judge: true })).detail.rounds.at(-1);
  assert.equal(r.checks.find((c) => c.name === 'judge').status, 'FAIL');
  assert.equal(verdictFor(r).verdict, 'PASS');
});
test('a missing individual review input cannot reinstate a previous passing pair', async () => {
  const r = (await retained(7, { solo: true, missing: 'inputsolo' })).detail.rounds.at(-1);
  assert.equal(r.count, null);
  assert.notEqual(verdictFor(r).verdict, 'PASS');
  assert.ok(r.checks.some((c) => c.trace === 'solo' && c.status === 'FAIL'));
});
test('a failed health receipt supersedes the acceptance snapshot', () => {
  const rows = ['old', 'new'].flatMap((trace) => [
    { trace, gate: 'verification' },
    { trace: trace + '-0', parent: trace, gate: 'code-health', repo: 'Atlas' },
  ]);
  const results = new Map(
    rows.map((row) => [
      row.trace,
      { ...row, candidate: 'c', outcome: row.trace.startsWith('new') ? 'FAIL' : 'PASS' },
    ]),
  );
  const checks = checksFor('c', results, [{ id: 'verification', result: { hash: 'old' } }], []);
  assert.equal(overall(checks.filter((c) => c.name === 'code-health')).status, 'FAIL');
});

test('credential columns, code fences and nested values are withheld', () => {
  for (const f of [safe, readable])
    for (const body of [
      '| Account | Password |\n|---|---|\n| me | demo123 |\n| you | demo456 |',
      'Password:\n```text\ndemo123\ndemo456\n```',
      'DB_SECRET_KEY: demo123',
      'Authorization:\n  first: demo123\n  other: demo456',
      'Password: |\n  demo123\n  demo456',
      '## Password\n\ndemo123',
      'password: demo123\n  demo456',
    ])
      assert.doesNotMatch(f(body), /demo\d/);
});
