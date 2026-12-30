import test from 'node:test';
import assert from 'node:assert/strict';
import { atlas } from './atlas.js';
import { analyze, signals } from '../server/history.js';
test('two reports, four mentions, three blockers, two advisories', () => {
  const { rounds } = atlas().detail;
  assert.deepEqual(
    rounds.map((r) => r.count),
    [6, 4, 2, 2, 3, 1, 0],
  );
  assert.equal(rounds[4].findings.find((x) => x.state === 'Reopened').reports.length, 2);
  assert.equal(atlas(5).summary.advice.length, 2);
  assert.deepEqual(atlas(6).summary.advice, []);
  rounds[4].lanes[0].items[0].key = null;
  assert.equal(analyze(rounds)[4].count, null);
  rounds[3].lanes.pop();
  assert.equal(analyze(rounds)[3].count, null);
});
test('warning needs comparable failures, separate from review count', () => {
  const r = atlas(5).detail.rounds;
  r[3].checks[2].status = 'FAIL';
  assert.equal(signals(r).length, 3);
  r[3].scope = 'slice';
  assert.equal(signals(r).length, 0);
});
