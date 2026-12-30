import test from 'node:test';
import assert from 'node:assert/strict';
import { attention } from '../server/authority.js';
import { lane } from '../server/findings.js';
import { analyze, signals, describe } from '../server/history.js';
import { checksFor } from '../server/checks.js';
import { bind } from '../server/binding.js';
import { verdictFor } from '../client/verdict.js';
import {
  policyTimeline,
  recordedAcceptance,
  roundAuthority,
} from '../../../plugin-src/shared/resources/protocol/current/observer-round.js';

test('immediate blockers lead future obligations independently of coverage', () => {
  for (const pending of [false, true])
    for (const high of [false, true])
      for (const missing of [false, true]) {
        const state = {
          phase: 'IMPLEMENTING',
          candidate: { hash: 'pin' },
          decisions: [],
          pendingDecisions: pending ? [{ decision: { kind: 'accept', subject: 'pin' } }] : [],
          followUps: { openHigh: high ? ['issue'] : [], unavailable: missing ? ['missing'] : [] },
          releaseTarget: false,
        };
        const projected = attention(state, { budget: { scopes: [] } });
        assert.deepEqual(
          projected.requests.map((r) => r.blocking),
          [...(pending ? [true] : []), ...(high ? [false] : [])],
        );
        if (pending) assert.match(projected.requests[0].text, /accept/);
        const { summary, detail } = describe({ ...projected, records: [] });
        for (const item of [summary, detail]) assert.equal(Boolean(item.incomplete), missing);
      }
});
function report(name, status) {
  const result = { outcome: 'PASS', findings: [], dispositions: [{ id: 'issue', status, evidence: status }] };
  return lane({ provider: name, results: [{ hash: name }] }, new Map([[name, result]]), null, new Map());
}
test('disagreement never becomes a verified fix or a subsequent reopening, regardless of order', () => {
  for (const disposition of ['present-low', 'unsupported', 'unaffected', 'present', 'resolved']) {
    const pair = [report('one', 'resolved'), report('two', disposition)];
    for (const lanes of [pair, pair.toReversed()]) {
      const key = lanes[0].items[0].key;
      const [a, b] = analyze([
        { scope: 'slice', number: 1, lanes, checks: [] },
        {
          scope: 'slice',
          number: 2,
          checks: [],
          lanes: [
            { status: 'FAIL', items: [{ key, blocking: true }] },
            { status: 'PASS', items: [] },
          ],
        },
      ]);
      const verified = disposition === 'resolved';
      assert.equal(a.findings[0].state, verified ? 'Verified' : 'Disputed');
      assert.equal(a.findings[0].reports.length, 2);
      assert.equal(b.findings[0].state === 'Reopened', verified);
      assert.equal(signals([a, b]).length > 0, verified);
    }
  }
});

const candidate = { hash: 'pin' };
const waive = {
  kind: 'waive',
  gates: ['review'],
  subject: 'pin',
  observed: { review: { outcome: 'FAIL', waived: true } },
};
const decide = (payload) => ({ type: 'DECIDED', payload });
const exception = { id: 'review', outcome: 'FAIL', exception: true, required: true, satisfied: true };
const verify = { name: 'verification', required: true, status: 'PASS' };
function verdict(outcomes, qualified) {
  const checks = [verify, ...checksFor('pin', new Map(), outcomes, [])];
  return verdictFor({ qualified, checks, count: 2, lanes: [{ status: 'FAIL' }, { status: 'FAIL' }] }).verdict;
}
test('both acceptance routes preserve failing lanes, only a matching qualification permits an exception', () => {
  const rev = { event: 'boundary' };
  const entry = { revisions: [rev] };
  for (const events of [
    [decide({ ...waive, actions: ['accept'] })],
    [decide(waive), decide({ kind: 'accept', subject: 'pin' })],
    [{ type: 'MILESTONE', payload: { name: 'acceptance', candidate, outcomes: [exception] } }],
  ]) {
    const ctx = { state: { candidate }, events, policies: new Map() };
    assert.equal(verdict(recordedAcceptance(events, 'pin')), 'Exception');
    assert.equal(verdict(recordedAcceptance(events, 'elsewhere')), 'Blocked');
    assert.equal(verdict(recordedAcceptance([...events, decide({ kind: 'amend' })], 'pin')), 'Blocked');
    for (const allowed of [false, true])
      for (const hash of ['pin', 'elsewhere']) {
        const liveCheck = { candidate: { hash }, allowed, outcomes: [exception] };
        const view = roundAuthority({ ...ctx, liveCheck }, entry, rev, candidate);
        assert.equal(
          verdict(view.outcomes, view.qualified),
          allowed && hash === 'pin' ? 'Exception' : 'Blocked',
        );
      }
    for (const liveCheck of [null, { candidate, allowed: false, outcomes: [] }]) {
      const view = roundAuthority({ ...ctx, liveCheck }, entry, rev, candidate);
      assert.equal(verdict(view.outcomes, view.qualified), 'Blocked');
    }
  }
  assert.equal(verdict(recordedAcceptance([decide(waive)], 'pin')), 'Blocked');
});
test('a closed slice keeps its own obligations and reviewer selection even when it is the only round', () => {
  const events = [
    { type: 'STARTED', payload: { optionalGates: ['code-health'], codeHealth: {} } },
    { type: 'REVIEWERS_SELECTED', hash: 'first' },
    { type: 'INTEGRATED', hash: 'closed' },
    decide({ kind: 'opt-out-code-health' }),
    { type: 'REVIEWERS_SELECTED', hash: 'second' },
  ];
  const state = { candidate, optionalGates: [], reviewerSelection: { event: 'second' } };
  const rev = { event: 'round' };
  const facts = roundAuthority(
    { state, events, policies: policyTimeline(events), liveCheck: null },
    { closed: { event: 'closed' }, revisions: [rev] },
    rev,
    candidate,
  );
  assert.equal(facts.policy.selection, 'first');
  for (const later of [[], [{ lanes: [], checks: [] }]]) {
    const check = { name: 'code-health', status: 'FAIL', required: true, obligation: 'Required' };
    const round = { ...facts, checks: [check], lanes: [] };
    bind(state, [], [round, ...later]);
    assert.equal(check.obligation, 'Required');
    assert.ok(round.required.includes('code-health'));
    assert.equal(verdictFor(round).verdict, 'Blocked');
    if (later.length) assert.ok(!later[0].required.includes('code-health'));
  }
});
