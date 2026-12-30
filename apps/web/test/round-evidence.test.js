import test from 'node:test';
import assert from 'node:assert/strict';
import { attention } from '../server/authority.js';
import { checksFor } from '../server/checks.js';
import { bind } from '../server/binding.js';
import { verdictFor, loopLabel } from '../client/verdict.js';
import {
  policyTimeline,
  roundAuthority,
} from '../../../plugin-src/shared/resources/protocol/current/observer-round.js';

const event = (hash, type, payload = {}) => ({ hash, type, payload });
const first = { event: 'charge1', round: 1, candidate: { hash: 'a' } };
const second = { event: 'charge2', round: 2, candidate: { hash: 'b' } };
const start = event('start', 'STARTED', { optionalGates: ['code-health'], codeHealth: {} });
const waiver = {
  kind: 'waive',
  gates: ['review'],
  subject: 'a',
  observed: { review: { outcome: 'FAIL', waived: true } },
};
const old = [
  start,
  event('first', 'REVIEWERS_SELECTED'),
  event('pin', 'CANDIDATE', first.candidate),
  event('charge1', 'ROUND_COUNTED'),
  event('pair', 'BOUNDARY_REVIEWED'),
];
const newer = [
  event('change', 'DECIDED', { kind: 'opt-out-code-health' }),
  event('next', 'CANDIDATE', second.candidate),
  event('second', 'REVIEWERS_SELECTED'),
  event('charge2', 'ROUND_COUNTED'),
  event('closed', 'INTEGRATED'),
];
function projectRevision(events, rev, closed) {
  const state = { candidate: second.candidate, optionalGates: [], reviewerSelection: { event: 'second' } };
  const entry = { revisions: [first, second], closed: closed ? { event: 'closed' } : undefined };
  const proof = roundAuthority(
    { events, state, policies: policyTimeline(events) },
    entry,
    rev,
    rev.candidate,
  );
  const health = { name: 'code-health', required: true, status: 'FAIL', obligation: 'Required' };
  const round = {
    ...proof,
    checks: [health, ...checksFor(rev.candidate.hash, new Map(), proof.outcomes, [])],
    lanes: [],
  };
  const selection = round.policy?.selection;
  bind(state, [], [round]);
  return { round, health, selection };
}
test('policy is frozen per revision, while acceptance includes decisions between verdict and replacement', () => {
  for (const closed of [true, false])
    for (const decisions of [
      [event('all', 'DECIDED', { ...waiver, actions: ['accept'] })],
      [event('waive', 'DECIDED', waiver), event('accept', 'DECIDED', { kind: 'accept', subject: 'a' })],
      [
        event('accept', 'MILESTONE', {
          name: 'acceptance',
          candidate: first.candidate,
          outcomes: [{ id: 'review', exception: true, required: true }],
        }),
      ],
    ]) {
      const events = [...old, ...decisions, ...newer];
      const a = projectRevision(events, first, closed);
      const b = projectRevision(events, second, closed);
      assert.equal(a.selection, 'first');
      assert.equal(a.health.obligation, 'Required');
      assert.ok(a.round.required.includes('code-health'));
      assert.equal(b.health.obligation, 'Inactive');
      assert.equal(a.round.checks.find((x) => x.name === 'review')?.status, 'Accepted exception');
      assert.ok(!b.round.checks.some((x) => x.name === 'review'));
    }
});
test('later exceptions on a reused pin cannot rewrite a prior round', () => {
  const events = [
    ...old,
    ...newer,
    event('again', 'CANDIDATE', first.candidate),
    event('new', 'DECIDED', { ...waiver, actions: ['accept'] }),
  ];
  assert.equal(projectRevision(events, first, true).round.outcomes.length, 0);
});
test('a satisfied adjudication is distinct from both a waiver and unanimous review', () => {
  const adjudication = { event: 'judgment', pair: 'pair' };
  const outcome = {
    id: 'review',
    outcome: 'FAIL',
    required: true,
    satisfied: true,
    adjudication,
    reviewPair: 'pair',
  };
  const lanes = [{ status: 'FAIL' }, { status: 'PASS' }];
  const project = (proof, flags = {}) => {
    const checks = [{ name: 'verification', status: 'PASS' }, ...checksFor('a', new Map(), [proof], [])];
    return verdictFor({ lanes, checks, qualified: true, count: 1, ...flags });
  };
  const result = project(outcome);
  assert.equal(result.verdict, 'Adjudicated');
  assert.ok(result.cleared && !result.blocked);
  assert.match(loopLabel({}, result.verdict), /adjudicat/i);
  assert.equal(lanes[0].status, 'FAIL');
  const blocked = project(outcome, {
    checks: [...checksFor('a', new Map(), [outcome], []), { name: 'verification', status: 'FAIL' }],
  });
  assert.ok(blocked.blocked && !blocked.cleared);
  assert.doesNotMatch(
    JSON.stringify(
      checksFor(
        'a',
        new Map(),
        [{ ...outcome, adjudication: { ...adjudication, reason: 'private note' } }],
        [],
      ),
    ),
    /private note/,
  );
  for (const patch of [{ qualified: false }, { pending: true }, { invalidated: true }])
    assert.ok(!project(outcome, patch).cleared);
  for (const patch of [{ satisfied: false }, { adjudication: null }, { reviewPair: 'other' }])
    assert.ok(!project({ ...outcome, ...patch }).cleared);
});
test('completion keeps human decisions visible through archive, without duplicating high priority work', () => {
  for (const value of ['supervised', 'delegated', 'mandated', 'goal']) {
    const state = {
      phase: 'INTEGRATED',
      pendingDecisions: [],
      dials: { autonomy: { value } },
      releaseTarget: true,
      followUps: { undecided: ['low', 'high'], openHigh: ['high'] },
    };
    const options = { merged: true, budget: { scopes: [] } };
    const requests = attention(state, options).requests;
    assert.equal(requests.length, ['supervised', 'delegated'].includes(value) ? 2 : 1);
    assert.ok(requests.every((r) => r.blocking && /completion/i.test(r.text)));
    assert.equal(requests.filter((r) => r.text.includes('high')).length, 1);
    for (const change of [
      { phase: 'COMPLETE' },
      { closure: { kind: 'outside-merge' } },
      { followUps: { undecided: [], openHigh: [] } },
    ])
      assert.deepEqual(attention({ ...state, ...change }, options).requests, []);
  }
});
