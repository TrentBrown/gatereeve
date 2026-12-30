import test from 'node:test';
import assert from 'node:assert/strict';
import { retained } from './retained.js';
import { analyze, signals } from '../server/history.js';
import { installed } from '../server/catalog.js';
import { requestsFor } from '../server/observe.js';
import { readable } from '../server/evidence.js';
test('review jobs, retry, paired proof, repair, pending lane and missing report', async () => {
  const { rounds } = (await retained(7)).detail;
  assert.deepEqual(
    rounds.map((r) => r.count),
    [6, 4, 2, 2, 3, 1, 0],
  );
  const r = rounds[4];
  assert.equal(r.findings.find((x) => x.state === 'Reopened').reports.length, 2);
  assert.equal(r.checks.filter((c) => c.historical).length, 1);
  assert.match(r.checks[0].output, /DEMO-37.*archive/);
  assert.equal(rounds[6].checks[0].source, rounds[5].id);
  const waiting = (await retained(6, { pending: 'second5' })).detail;
  assert.equal(waiting.rounds[5].count, null);
  assert.deepEqual(
    waiting.rounds[5].lanes.map((l) => l.status),
    ['PASS', 'Pending'],
  );
  assert.equal(waiting.advice.length, 2);
  assert.equal((await retained(5, { missing: 'second4' })).detail.rounds[4].count, null);
  assert.equal((await retained(7, { missing: 'first0' })).detail.rounds[0].count, null);
});
test('contradictory evidence receives no repair credit in either order', () => {
  const lanes = [
    { status: 'PASS', items: [{ key: 'shared', state: 'Verified', blocking: false }] },
    { status: 'FAIL', items: [{ key: 'shared', blocking: true }] },
  ];
  for (const pair of [lanes, lanes.toReversed()]) {
    const [r] = analyze([{ lanes: pair }]);
    assert.equal(r.count, null);
    assert.equal(r.findings[0].state, 'Disputed');
    assert.deepEqual(signals([r]), []);
  }
});
test('respect current subjects, actual parked reason and installed binaries', () => {
  const state = {
    pendingDecisions: [{ decision: { kind: 'accept', subject: 'old' } }],
    candidate: { hash: 'new' },
    decisions: [],
    park: { record: { question: 'Which branch?' }, blockers: ['Unclear target'] },
  };
  assert.deepEqual(
    requestsFor(state).map((x) => x.text),
    ['Which branch? · Unclear target'],
  );
  assert.match(installed(undefined, [], '').find((x) => x.name === 'review').config, /absent/);
  assert.equal(
    readable('Token policy · sha256:' + 'a'.repeat(64)),
    'Token policy · sha256:' + 'a'.repeat(64),
  );
  assert.equal(readable('Token=example'), '[withheld]');
});
