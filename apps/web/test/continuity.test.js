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
