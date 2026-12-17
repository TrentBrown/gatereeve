import './helpers/private-scratch.js';
// Goal round continuation (issue #230; spec AC1-AC3, rubric R1-R3): in a goal
// run, review rounds 6 to 10 continue without the human while the open
// blocking findings go down; supervised, delegated and mandated runs keep the
// round-6 hand-back.
import assert from 'node:assert/strict';
import { roundStatus } from '../../plugin-src/shared/resources/protocol/current/round-status.js';
import { test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';
import { eligibleResidualRisk } from '../../plugin-src/shared/resources/protocol/current/autonomous.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { roundDecision, roundHandBack, refuseLateAdjudication, assertRoundOpen, ROUND_POLICY } from '../../plugin-src/shared/resources/protocol/current/round-policy.js';
import { continuationOutcome, openBlocking, roundEvidence, GOAL_ROUND_CAP, GOAL_CONTINUATION_POLICY } from '../../plugin-src/shared/resources/protocol/current/goal-continuation-rule.js';
import { fixture, human, evaluator, reviewConfig, openPr } from './helpers/lightweight-fixture.js';
import { selection } from './helpers/paired-review-fixture.js';
import { revise, seedRounds, reviewers } from './helpers/round-fixture.js';

const mandate = { goal: 'Export the constant answer.', constraints: ['Keep the public export named answer.'] };
const goal = { value: 'goal', authority: { ...human, instruction: 'Run run-one at goal within this goal and constraints.' }, mandate };
const complete = (round, blocking) => ({ round, revision: `rev-${round}`, complete: true, blocking });
const incomplete = round => ({ round, revision: `rev-${round}`, complete: false, blocking: null });

test('R1: the continuation rule continues while open blocking findings go down, up to round 10', () => {
  assert.equal(GOAL_ROUND_CAP, 10);
  const rule = (rounds, round) => continuationOutcome(rounds, round);
  assert.equal(rule([complete(4, 0), complete(5, 0)], 6).kind, 'clear');
  // Count 0 in the previous round continues, with or without an earlier round.
  assert.deepEqual([rule([complete(5, 0)], 6).outcome, rule([complete(5, 0)], 6).kind], ['continue', 'clear']);
  assert.match(rule([complete(5, 0)], 6).reason, /round 5 has no open blocking findings/u);
  // A lower count than the latest complete earlier round continues.
  const lower = rule([complete(4, 3), complete(5, 1)], 6);
  assert.deepEqual([lower.outcome, lower.kind], ['continue', 'converging']);
  assert.match(lower.reason, /went down from 3 \(round 4\) to 1 \(round 5\)/u);
  assert.deepEqual(lower.compared, [complete(4, 3), complete(5, 1)]);
  // An equal or a higher count hands back.
  for (const [before, after] of [[2, 2], [1, 3]]) {
    const result = rule([complete(4, before), complete(5, after)], 6);
    assert.deepEqual([result.outcome, result.kind], ['hand-back', 'not-converging']);
    assert.match(result.reason, new RegExp(`findings stopped going down: ${before} open blocking findings in round 4, ${after} in round 5`, 'u'));
  }
  // Round r-1 incomplete hands back as recoverable, even when earlier rounds converged.
  const missing = rule([complete(3, 4), complete(4, 2), incomplete(5)], 6);
  assert.deepEqual([missing.outcome, missing.kind], ['hand-back', 'incomplete']);
  assert.match(missing.reason, /round 5 has no complete review/u);
  assert.equal(rule([complete(4, 2)], 6).kind, 'incomplete', 'a round with no evidence row is incomplete');
  // No complete earlier round to compare a non-zero count with.
  assert.equal(rule([incomplete(4), complete(5, 2)], 6).kind, 'no-baseline');
  // An incomplete earlier round is skipped for the latest complete one.
  const skipped = rule([complete(3, 4), incomplete(4), complete(5, 2)], 6);
  assert.deepEqual([skipped.outcome, skipped.compared.map(row => row.round)], ['continue', [3, 5]]);
  // Round 10 can continue; round 11 hands back at the cap.
  assert.equal(rule([complete(8, 2), complete(9, 1)], 10).outcome, 'continue');
  const capped = rule([complete(9, 1), complete(10, 0)], 11);
  assert.deepEqual([capped.outcome, capped.kind], ['hand-back', 'cap']);
  assert.match(capped.reason, /round 11 is past the goal continuation cap \(round 10\)/u);
});

test('R1: open blocking counts low findings out, present dispositions in, and each round from each provider\'s latest report', () => {
  const known = new Map([['old-high', { id: 'old-high', blocking: true, severity: 'high' }], ['old-low', { id: 'old-low', blocking: true, severity: 'low' }],
    ['old-advice', { id: 'old-advice', blocking: false, severity: 'medium' }]]);
  const report = { outcome: 'FAIL', findings: [{ id: 'a', blocking: true, severity: 'high' }, { id: 'b', blocking: true, severity: 'medium' }, { id: 'c', blocking: true, severity: 'low' },
    { id: 'd', blocking: false, severity: 'high' }, { id: 'e', blocking: true }],
  dispositions: [{ id: 'old-high', status: 'present' }, { id: 'old-low', status: 'present' }, { id: 'old-advice', status: 'present' }, { id: 'old-high', status: 'present' }] };
  assert.equal(openBlocking(report, known), 4, 'a, b, the unrated e and the present old-high; low, non-blocking and duplicate IDs do not count');
  // F27: a present disposition of a finding whose definition is unknown makes the count unknown, never lower.
  assert.equal(openBlocking({ outcome: 'FAIL', findings: [], dispositions: [{ id: 'lost', status: 'present' }] }, known), null);
  assert.deepEqual(roundEvidence(5, 'rev', [{ provider: 'codex', report: { outcome: 'FAIL', findings: [], dispositions: [{ id: 'lost', status: 'present' }] } }, { provider: 'claude-code', report: { outcome: 'PASS', findings: [] } }], known, 2),
    { round: 5, revision: 'rev', complete: false, blocking: null });
  const pass = { outcome: 'PASS', findings: [] };
  // Two providers with PASS/FAIL latest reports: complete; the count is their sum.
  assert.deepEqual(roundEvidence(5, 'rev', [{ provider: 'codex', report }, { provider: 'claude-code', report: pass }], known, 2), { round: 5, revision: 'rev', complete: true, blocking: 4 });
  // A later UNAVAILABLE re-review supersedes the earlier FAIL: incomplete, never a lower count.
  assert.deepEqual(roundEvidence(5, 'rev', [{ provider: 'codex', report }, { provider: 'claude-code', report: pass }, { provider: 'codex', report: { outcome: 'UNAVAILABLE', findings: [] } }], known, 2),
    { round: 5, revision: 'rev', complete: false, blocking: null });
  // A later complete re-review supersedes an earlier UNAVAILABLE.
  assert.equal(roundEvidence(5, 'rev', [{ provider: 'codex', report: { outcome: 'UNAVAILABLE' } }, { provider: 'claude-code', report: pass }, { provider: 'codex', report: pass }], known, 2).complete, true);
  // One provider only, an unreadable report, or an unvalidated verdict is incomplete.
  assert.equal(roundEvidence(5, 'rev', [{ provider: 'codex', report: pass }], known, 2).complete, false);
  assert.equal(roundEvidence(5, 'rev', [{ provider: 'codex', report: pass }, { provider: 'claude-code', report: null }], known, 2).complete, false);
  assert.equal(roundEvidence(5, 'rev', [{ provider: 'codex', report: pass }, { provider: 'claude-code', report: { ...pass, unvalidatedVerdict: {} } }], known, 2).complete, false);
  // A planning round has one reviewer: its latest PASS or FAIL review completes it.
  assert.deepEqual(roundEvidence(5, 'doc', [{ provider: 'planning', report }], known, 1), { round: 5, revision: 'doc', complete: true, blocking: 4 });
  assert.equal(roundEvidence(5, 'doc', [{ provider: 'planning', report }, { provider: 'planning', report: { outcome: 'UNAVAILABLE' } }], known, 1).complete, false);
});

// A projected goal run with one scope at round 5 or 6 and a continuation row.
function goalState({ autonomy = 'goal', round = 6, continuation = null, decisions = [] } = {}) {
  return { dials: { autonomy: { value: autonomy, event: 'grant' } }, reviewScopeHistory: [],
    reviewScopes: { slice: { scope: 'slice', round, revisions: [{ round, revision: 'r' }], decisions, continuations: continuation ? [continuation] : [] } } };
}
const continued = (round = 6, extra = {}) => ({ reviewScope: 'slice', epoch: 0, round, outcome: 'continue', kind: 'converging', reason: 'went down', policy: { id: GOAL_CONTINUATION_POLICY, cap: 10 }, autonomy: 'grant', event: 'c', ...extra });

test('R2/R3: a continue covers only its own round, only under the goal grant that recorded it; a human continue expires', () => {
  const state = goalState({ continuation: continued(6, { revision: 'r' }) });
  assert.equal(roundDecision(state, 'slice', 6).policy, GOAL_CONTINUATION_POLICY);
  assert.equal(roundHandBack(state, 'slice', 6, true, 'r'), null, 'the continued round 6 qualifies for the revision it evaluated');
  // Qualifying another revision (a restored earlier candidate) as round 6 is not covered.
  assert.match(roundHandBack(state, 'slice', 6, true, 'restored'), /reached round 6.*goal\.park/u);
  assert.equal(roundDecision(state, 'slice', 6, 'restored'), null);
  assert.equal(roundDecision(state, 'slice', 7), null, 'round 7 needs its own evaluation');
  assert.equal(roundDecision(goalState({ continuation: continued(6, { outcome: 'hand-back', kind: 'not-converging', reason: 'stopped' }) }), 'slice', 6), null);
  // Any autonomy change voids it: a new goal grant, or leaving goal.
  assert.equal(roundDecision(goalState({ continuation: continued(6, { autonomy: 'earlier-grant' }) }), 'slice', 6), null);
  for (const autonomy of ['supervised', 'delegated', 'mandated']) {
    const left = goalState({ autonomy, continuation: continued(6) });
    assert.equal(roundDecision(left, 'slice', 6), null, autonomy);
    assert.match(roundHandBack(left, 'slice', 6, false), /not qualifying until the human records continue or split/u, autonomy);
  }
  const human = goalState({ round: 7, decisions: [{ choice: 'continue', round: 6, nextRound: 7, event: 'h' }] });
  assert.equal(roundDecision(human, 'slice', 7).event, 'h');
  assert.match(roundHandBack(human, 'slice', 9, true), /reached round 9/u);
  // A goal run may not start round 7 without a decision for round 7.
  assert.throws(() => assertRoundOpen(goalState({ continuation: continued(6) }), 'slice', 'new', true), /cannot start round 7: no goal continuation was recorded for round 7.*goal\.park/u);
  assert.doesNotThrow(() => assertRoundOpen(goalState({ continuation: continued(7, { revision: 'new' }) }), 'slice', 'new', true));
  // A policy continue covers only the revision it evaluated.
  assert.throws(() => assertRoundOpen(goalState({ continuation: continued(7, { revision: 'other' }) }), 'slice', 'new', true), /cannot start round 7/u);
  // Status shows the latest evaluation.
  const status = roundStatus(goalState({ round: 5, continuation: continued(6, { outcome: 'hand-back', kind: 'cap', reason: 'past the cap' }) }), { goal: true });
  assert.deepEqual(status.scopes[0].continuation, { round: 6, outcome: 'hand-back', kind: 'cap', reason: 'past the cap', cap: 10, event: 'c' });
  assert.match(status.advice.join('\n'), /Goal continuation of slice round 6: past the cap/u);
});

// A fake core over in-memory retained objects, for the evidence loaders.
function fakeCore(objects, local = {}) {
  return { store: {
    async json(ref) { const all = { ...objects, ...local }; if (!Object.hasOwn(all, ref.hash)) throw new Error('missing object'); return all[ref.hash]; },
    async localBytes(path) { const hash = `sha256:${path.split('/').at(-1)}`; if (!Object.hasOwn(local, hash)) throw new Error('missing'); return Buffer.from(JSON.stringify(local[hash])); } } };
}
const ref = hash => ({ hash, bytes: 1, format: 'json' });
const boundaryState = jobs => ({ dials: { autonomy: { value: 'goal', event: 'grant' } }, reviewScopeHistory: [],
  reviewScopes: { slice: { scope: 'slice', round: 5, revisions: [4, 5].map(round => ({ round, revision: `rev-${round}` })), decisions: [], continuations: [] } }, jobs });
const reviewInput = (round, provider, history = []) => ({ roundPolicy: { scope: 'slice', epoch: 0, round }, configuration: { provider, reviewerSelection: 'selection' }, history: history.map(ref) });
const passReport = { gate: 'review', outcome: 'PASS', findings: [] };
const failReport = { gate: 'review', outcome: 'FAIL', findings: [{ id: 'x', blocking: true, severity: 'high' }] };

test('R1/F2: boundary rounds count an unreadable result, a result-less job and an unplaceable job as incomplete', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const objects = { 'sha256:i4c': reviewInput(4, 'codex'), 'sha256:i4a': reviewInput(4, 'claude-code'), 'sha256:i5c': reviewInput(5, 'codex'), 'sha256:i5a': reviewInput(5, 'claude-code'),
    'sha256:r4c': failReport, 'sha256:r4a': failReport, 'sha256:r5c': passReport, 'sha256:r5a': passReport };
  const job = (sequence, input, results) => ({ gates: ['review'], finished: true, sequence, input: ref(input), results: results.map(ref) });
  const jobs = { a: job(1, 'sha256:i4c', ['sha256:r4c']), b: job(2, 'sha256:i4a', ['sha256:r4a']), c: job(3, 'sha256:i5c', ['sha256:r5c']), d: job(4, 'sha256:i5a', ['sha256:r5a']) };
  const rows = async (state, extra = {}) => (await scopeRounds(fakeCore({ ...objects, ...extra }), state, [], 'slice')).map(row => [row.round, row.complete, row.blocking]);
  assert.deepEqual(await rows(boundaryState(jobs)), [[4, true, 2], [5, true, 0]]);
  // A later individual review of round 5 whose result is unreadable: incomplete, never the earlier PASS.
  assert.deepEqual(await rows(boundaryState({ ...jobs, e: job(5, 'sha256:i5c', ['sha256:lost']) })), [[4, true, 2], [5, false, null]]);
  // A later job that ended without a result.
  assert.deepEqual(await rows(boundaryState({ ...jobs, e: job(5, 'sha256:i5a', []) })), [[4, true, 2], [5, false, null]]);
  // A review job whose input is unreadable cannot be placed: no round shows convergence.
  assert.deepEqual(await rows(boundaryState({ ...jobs, e: job(5, 'sha256:lost-input', ['sha256:r5c']) })), [[4, false, null], [5, false, null]]);
});

test('R1/F20: a report\'s count uses the findings known when it was made; a later re-report never rewrites it', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const objects = { 'sha256:i3c': reviewInput(3, 'codex'), 'sha256:i3a': reviewInput(3, 'claude-code'), 'sha256:i4c': reviewInput(4, 'codex', ['sha256:r3c']), 'sha256:i4a': reviewInput(4, 'claude-code', ['sha256:r3c']),
    'sha256:i5c': reviewInput(5, 'codex', ['sha256:r3c', 'sha256:r4c']), 'sha256:i5a': reviewInput(5, 'claude-code', ['sha256:r3c', 'sha256:r4c']),
    'sha256:r3c': { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/old', blocking: true, severity: 'high' }] },
    // Round 4: the earlier finding is still present and one more blocks.
    'sha256:r4c': { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/new4', blocking: true, severity: 'high' }], dispositions: [{ id: 'codex/old', status: 'present' }] },
    // Round 5 re-reports the earlier ID as non-blocking and has one other blocker.
    'sha256:r5c': { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/old', blocking: false, severity: 'medium' }, { id: 'codex/new5', blocking: true, severity: 'high' }] },
    'sha256:pass': passReport };
  const job = (sequence, input, result) => ({ gates: ['review'], finished: true, sequence, input: ref(input), results: [ref(result)] });
  const jobs = { a: job(1, 'sha256:i3c', 'sha256:r3c'), b: job(2, 'sha256:i3a', 'sha256:pass'), c: job(3, 'sha256:i4c', 'sha256:r4c'), d: job(4, 'sha256:i4a', 'sha256:pass'),
    e: job(5, 'sha256:i5c', 'sha256:r5c'), f: job(6, 'sha256:i5a', 'sha256:pass') };
  const state = boundaryState(jobs);
  state.reviewScopes.slice.revisions = [3, 4, 5].map(round => ({ round, revision: `rev-${round}` }));
  const rows = await scopeRounds(fakeCore(objects), state, [], 'slice');
  assert.deepEqual(rows.map(row => [row.round, row.blocking]), [[3, 1], [4, 2], [5, 1]]);
  assert.equal(continuationOutcome(rows, 6).outcome, 'continue');
});

test('R1/F26: a peer of the same round never changes how a report\'s present disposition is counted', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  // Both round-5 attempts were given the round-4 history; claude's is a transient retry that starts after codex finished.
  const objects = { 'sha256:i4c': reviewInput(4, 'codex'), 'sha256:i4a': reviewInput(4, 'claude-code'),
    'sha256:i5c': reviewInput(5, 'codex', ['sha256:r4c']), 'sha256:i5a': reviewInput(5, 'claude-code', ['sha256:r4c']),
    'sha256:r4c': { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/x', blocking: true, severity: 'high' }] },
    // Round 5: codex re-reports x as non-blocking; claude marks codex/x present.
    'sha256:r5c': { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/x', blocking: false, severity: 'medium' }] },
    'sha256:r5a': { gate: 'review', outcome: 'FAIL', findings: [], dispositions: [{ id: 'codex/x', status: 'present' }] }, 'sha256:pass': passReport };
  const job = (sequence, finishedSequence, input, result) => ({ gates: ['review'], finished: true, sequence, finishedSequence, input: ref(input), results: [ref(result)] });
  const state = boundaryState({ a: job(1, 2, 'sha256:i4c', 'sha256:r4c'), b: job(1, 3, 'sha256:i4a', 'sha256:pass'),
    c: job(4, 5, 'sha256:i5c', 'sha256:r5c'), d: job(6, 7, 'sha256:i5a', 'sha256:r5a') });
  const rows = await scopeRounds(fakeCore(objects), state, [], 'slice');
  assert.deepEqual(rows.map(row => [row.round, row.blocking]), [[4, 1], [5, 1]], 'claude\'s present x counts against the round-4 definition its history held');
  assert.equal(continuationOutcome(rows, 6).kind, 'not-converging');
});

test('R1/F27: a present disposition whose raising result is unreadable leaves the round incomplete', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const objects = { 'sha256:i4c': reviewInput(4, 'codex', ['sha256:lost']), 'sha256:i4a': reviewInput(4, 'claude-code', ['sha256:lost']),
    'sha256:i5c': reviewInput(5, 'codex', ['sha256:lost']), 'sha256:i5a': reviewInput(5, 'claude-code', ['sha256:lost']), 'sha256:i3c': reviewInput(3, 'codex'),
    'sha256:present': { gate: 'review', outcome: 'FAIL', findings: [], dispositions: [{ id: 'codex/x', status: 'present' }] }, 'sha256:pass': passReport };
  const job = (sequence, input, result) => ({ gates: ['review'], finished: true, sequence, input: ref(input), results: [ref(result)] });
  // The round-3 result that raised x is unreadable.
  const state = boundaryState({ z: job(1, 'sha256:i3c', 'sha256:lost'), a: job(2, 'sha256:i4c', 'sha256:present'), b: job(3, 'sha256:i4a', 'sha256:pass'),
    c: job(4, 'sha256:i5c', 'sha256:present'), d: job(5, 'sha256:i5a', 'sha256:pass') });
  const rows = await scopeRounds(fakeCore(objects), state, [], 'slice');
  assert.deepEqual(rows.map(row => [row.round, row.complete, row.blocking]), [[4, false, null], [5, false, null]]);
  assert.equal(continuationOutcome(rows, 6).kind, 'incomplete');
});

test('R1/F28: the latest definition a reviewer was given governs, and a lost later definition makes the count unknown', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const early = { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/y', blocking: false, severity: 'medium' }] };
  const later = { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/y', blocking: true, severity: 'high' }] };
  const present = { gate: 'review', outcome: 'FAIL', findings: [], dispositions: [{ id: 'codex/y', status: 'present' }] };
  const build = laterReadable => ({ 'sha256:i4c': reviewInput(4, 'codex', ['sha256:early', 'sha256:later']), 'sha256:i4a': reviewInput(4, 'claude-code', ['sha256:early', 'sha256:later']),
    'sha256:i5c': reviewInput(5, 'codex', ['sha256:early', 'sha256:later']), 'sha256:i5a': reviewInput(5, 'claude-code', ['sha256:early', 'sha256:later']),
    'sha256:early': early, ...(laterReadable ? { 'sha256:later': later } : {}), 'sha256:present': present, 'sha256:pass': passReport });
  const job = (sequence, input, result) => ({ gates: ['review'], finished: true, sequence, input: ref(input), results: [ref(result)] });
  const state = boundaryState({ a: job(1, 'sha256:i4c', 'sha256:present'), b: job(2, 'sha256:i4a', 'sha256:pass'), c: job(3, 'sha256:i5c', 'sha256:present'), d: job(4, 'sha256:i5a', 'sha256:pass') });
  assert.deepEqual((await scopeRounds(fakeCore(build(true)), state, [], 'slice')).map(row => [row.round, row.complete, row.blocking]), [[4, true, 1], [5, true, 1]]);
  assert.deepEqual((await scopeRounds(fakeCore(build(false)), state, [], 'slice')).map(row => [row.round, row.complete, row.blocking]), [[4, false, null], [5, false, null]]);
});

test('R1/F29: an unvalidated re-report in the history never overrides a validated definition', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const valid = { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/z', blocking: true, severity: 'high' }] };
  const invalid = { gate: 'review', outcome: 'UNAVAILABLE', findings: [], invalidVerdictContract: true,
    unvalidatedFindings: [{ id: 'codex/z', blocking: false, severity: 'low' }], unvalidatedVerdict: { findings: [{ id: 'codex/z', blocking: false, severity: 'low' }] } };
  const present = { gate: 'review', outcome: 'FAIL', findings: [], dispositions: [{ id: 'codex/z', status: 'present' }] };
  const history = ['sha256:valid', 'sha256:invalid'];
  const objects = { 'sha256:i4c': reviewInput(4, 'codex', history), 'sha256:i4a': reviewInput(4, 'claude-code', history),
    'sha256:i5c': reviewInput(5, 'codex', history), 'sha256:i5a': reviewInput(5, 'claude-code', history),
    'sha256:valid': valid, 'sha256:invalid': invalid, 'sha256:present': present, 'sha256:pass': passReport };
  const job = (sequence, input, result) => ({ gates: ['review'], finished: true, sequence, input: ref(input), results: [ref(result)] });
  const state = boundaryState({ a: job(1, 'sha256:i4c', 'sha256:present'), b: job(2, 'sha256:i4a', 'sha256:pass'), c: job(3, 'sha256:i5c', 'sha256:present'), d: job(4, 'sha256:i5a', 'sha256:pass') });
  assert.deepEqual((await scopeRounds(fakeCore(objects), state, [], 'slice')).map(row => [row.round, row.complete, row.blocking]), [[4, true, 1], [5, true, 1]]);
});

test('R1/F24: present dispositions of findings from an earlier epoch or scope still count', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const earlier = { roundPolicy: { scope: 'slice', epoch: 0, round: 2 }, configuration: { provider: 'codex', reviewerSelection: 'selection' } };
  const at = (round, provider) => ({ roundPolicy: { scope: 'slice', epoch: 1, round }, configuration: { provider, reviewerSelection: 'selection' }, history: [ref('sha256:r0')] });
  const objects = { 'sha256:e0': earlier, 'sha256:r0': { gate: 'review', outcome: 'FAIL', findings: [{ id: 'codex/kept', blocking: true, severity: 'high' }] },
    'sha256:i4c': at(4, 'codex'), 'sha256:i4a': at(4, 'claude-code'), 'sha256:i5c': at(5, 'codex'), 'sha256:i5a': at(5, 'claude-code'),
    'sha256:present': { gate: 'review', outcome: 'FAIL', findings: [], dispositions: [{ id: 'codex/kept', status: 'present' }] }, 'sha256:pass': passReport };
  const job = (sequence, input, result) => ({ gates: ['review'], finished: true, sequence, input: ref(input), results: [ref(result)] });
  const state = boundaryState({ a: job(1, 'sha256:e0', 'sha256:r0'), b: job(2, 'sha256:i4c', 'sha256:present'), c: job(3, 'sha256:i4a', 'sha256:pass'),
    d: job(4, 'sha256:i5c', 'sha256:present'), e: job(5, 'sha256:i5a', 'sha256:pass') });
  // The scope was reset once (epoch 1).
  state.reviewScopeHistory = [{ scope: 'slice', closed: { reason: 'amendment' } }];
  const rows = await scopeRounds(fakeCore(objects), state, [], 'slice');
  assert.deepEqual(rows.map(row => [row.round, row.complete, row.blocking]), [[4, true, 1], [5, true, 1]]);
  assert.equal(continuationOutcome(rows, 6).kind, 'not-converging');
});

test('R1/F1: a launched planning attempt that failed after a completed review leaves its round incomplete', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const state = { dials: { autonomy: { value: 'goal', event: 'grant' } }, reviewScopeHistory: [],
    reviewScopes: { 'planning:spec': { scope: 'planning:spec', round: 5, decisions: [], continuations: [],
      revisions: [{ round: 4, revision: 'doc-4', at: '2026-12-06T00:00:01Z' }, { round: 5, revision: 'doc-5', at: '2026-12-06T00:00:03Z' }] } } };
  const reviewed = (subject, result, at) => ({ type: 'PLANNING_REVIEWED', recordedAt: at, payload: { artifact: 'spec', subject, result: ref(result) } });
  const objects = { 'sha256:p4': { outcome: 'FAIL', findings: [{ id: 'S1', blocking: true, severity: 'high' }, { id: 'S2', blocking: true, severity: 'medium' }] },
    'sha256:p5': { outcome: 'FAIL', findings: [{ id: 'S3', blocking: true, severity: 'high' }] } };
  const events = [reviewed('doc-4', 'sha256:p4', '2026-12-06T00:00:02Z'), reviewed('doc-5', 'sha256:p5', '2026-12-06T00:00:04Z')];
  const rows = async (list, local = {}) => (await scopeRounds(fakeCore(objects, local), state, list, 'planning:spec')).map(row => [row.round, row.complete, row.blocking]);
  assert.deepEqual(await rows(events), [[4, true, 2], [5, true, 1]]);
  const interrupted = { type: 'PLANNING_REVIEW_STARTED', recordedAt: '2026-12-06T00:00:05Z', payload: { slot: { scope: 'planning:spec', revision: 'doc-5' } } };
  assert.deepEqual(await rows([...events, interrupted]), [[4, true, 2], [5, false, null]]);
  const failed = { kind: 'planning-review', failedAttempt: true, artifact: 'spec', subject: 'doc-5', outcome: 'UNAVAILABLE' };
  const observation = { type: 'OBSERVATION', recordedAt: '2026-12-06T00:00:05Z', payload: { kind: 'artifact', outcome: 'UNAVAILABLE', links: ['sha256:attempt'] } };
  assert.deepEqual(await rows([...events, observation], { 'sha256:attempt': failed }), [[4, true, 2], [5, false, null]]);
  // A failed attempt of another document is not this scope's.
  assert.deepEqual(await rows([...events, observation], { 'sha256:attempt': { ...failed, artifact: 'design' } }), [[4, true, 2], [5, true, 1]]);
});

test('R3: adjudication and autonomous planning judgment stay refused in continued rounds', () => {
  for (const round of [6, 7]) {
    assert.throws(() => refuseLateAdjudication(round), new RegExp(`Adjudication at round ${round} is refused`, 'u'));
    assert.throws(() => eligibleResidualRisk({ members: [{}, {}], initialEstablished: true, round: { round, decision: { choice: 'continue', policy: GOAL_CONTINUATION_POLICY } } }), /is refused/u);
  }
});

test('R2: ROUND_CONTINUATION projects only into the open scope of its epoch', () => {
  const H = n => `sha256:${String(n).padStart(64, '0')}`;
  let n = 0; const events = [];
  const event = (type, payload) => { n++; events.push({ sequence: n, hash: `event-${n}`, recordedAt: new Date(Date.parse('2026-12-06T00:00:00Z') + n * 1000).toISOString(), type, payload }); };
  event('STARTED', { featureId: 'feature', implementers: ['implementer'], optionalGates: [], dials: { rigor: { value: 'light', source: 'explicit', actor: 'human', authority: human, reason: 'x' }, autonomy: { value: 'supervised', source: 'built-in', actor: null } } });
  for (let r = 1; r <= 5; r++) event('BOUNDARY_REVIEWED', { candidate: { hash: H(r) }, selection: 's', round: H(100 + r), outcomes: [], roundPolicy: { policy: ROUND_POLICY, scope: 'slice', revision: H(r) } });
  event('ROUND_CONTINUATION', continued(6, { epoch: 1 }));
  event('ROUND_CONTINUATION', continued(6, { reviewScope: 'feature-final' }));
  event('ROUND_CONTINUATION', continued(6));
  const state = project(events);
  assert.deepEqual(state.reviewScopes.slice.continuations.map(row => [row.round, row.epoch, row.event]), [[6, 0, 'event-9']]);
  assert.equal(state.reviewScopes['feature-final'], undefined);
});

// ---- Through the real entry points (light goal run, local commits) ----

async function goalRun(t, autonomy = goal) {
  const f = await fixture(t, { rigor: 'light', ...(autonomy ? { autonomy } : {}), files: { 'other.js': 'export const other = 1;\n' } });
  await revise(f, { 'app.js': 'export const answer = 42;\n' }, 'r1');
  await f.request('review.select', selection(), 'select');
  return f;
}
const finding = (path, severity = 'high') => ({ path, evidence: `app.js line 1 [${severity}]` });
// Each reviewer settles every earlier finding it must disposition as resolved.
const resolve = (verdict, request) => {
  verdict.dispositions = (request.input.dispositionsRequired ?? []).map(row => ({ id: row.id, status: 'resolved', evidence: 'Fixed in this revision.' }));
  verdict.historyAssessment = { affected: [], carryForwardReason: 'Checked every earlier closure against the changed source; none is reintroduced.' };
};
const resolving = { patch: { codex: resolve, 'claude-code': resolve } };
// Run one paired round on a new revision with these per-provider findings.
async function round(f, label, findings = {}, options = {}) {
  await revise(f, { 'app.js': `export const answer = 42; // ${label}\n` }, label);
  const launches = reviewers(f, { findings, ...resolving, ...options });
  const result = await f.request('review.execute', {}, `review-${label}`);
  return { result, launches };
}
const continuations = async f => (await f.core.state()).state.reviewScopes.slice?.continuations ?? [];
const pair = async f => { const { state } = await f.core.state(); return boundaryReviews(f.core, state, await f.core.store.json(state.candidate)); };

test('R2: a converging goal scope records a continue for round 6 that qualifies the round without the human, and round 7 is evaluated again', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 3);
  await round(f, 'r4', { codex: [finding('app.js'), finding('other.js')], 'claude-code': [finding('app.js')] });
  await round(f, 'r5', { codex: [finding('app.js')] });
  const before = (await f.core.state()).state;
  await round(f, 'r6');
  const [record] = await continuations(f);
  const { state } = await f.core.state();
  const reviewed = await f.core.store.json(state.candidate);
  const { contentIdentity } = await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  assert.deepEqual(Object.keys(record).sort(), ['autonomy', 'epoch', 'event', 'evidence', 'kind', 'outcome', 'policy', 'reason', 'reviewScope', 'revision', 'round']);
  assert.deepEqual({ ...record, event: undefined, policy: { ...record.policy, rule: undefined } }, { reviewScope: 'slice', epoch: 0, round: 6, revision: contentIdentity(reviewed),
    outcome: 'continue', kind: 'converging', reason: 'open blocking findings went down from 3 (round 4) to 1 (round 5)',
    policy: { id: GOAL_CONTINUATION_POLICY, cap: GOAL_ROUND_CAP, rule: undefined }, evidence: { compared: [
      { round: 4, revision: before.reviewScopes.slice.revisions[3].revision, complete: true, blocking: 3 },
      { round: 5, revision: before.reviewScopes.slice.revisions[4].revision, complete: true, blocking: 1 }] },
    autonomy: state.dials.autonomy.event, event: undefined });
  assert.match(record.policy.rule, /round r \(6 <= r <= 10\) of a review scope continues without the human/u);
  assert.equal(state.reviewScopes.slice.round, 6);
  const reviewedPair = await pair(f);
  assert.equal(reviewedPair.round.round, 6);
  assert.ok(reviewedPair.members.every(member => !/reached round 6/u.test(member.qualification ?? '')), reviewedPair.summary);
  assert.equal(reviewedPair.round.decision.policy, GOAL_CONTINUATION_POLICY);
  assert.equal(reviewedPair.round.decision.revision, contentIdentity(reviewed), 'the reported decision is the one for the reviewed revision');
  assert.equal((await f.request('status')).rounds.scopes[0].continuation.outcome, 'continue');
  // Round 6 was clean, so round 7 continues under its own record.
  await round(f, 'r7');
  assert.deepEqual((await continuations(f)).map(row => [row.round, row.outcome, row.kind]), [[6, 'continue', 'converging'], [7, 'continue', 'clear']]);
  assert.equal((await f.core.state()).state.reviewScopes.slice.round, 7);
});

async function resumeForRepair(f) {
  const { currentSnapshot } = await import('../../plugin-src/shared/resources/protocol/current/adapter.js');
  const inspect = () => currentSnapshot(f.context, {}, { entryPoints: { adapter: 'adapter.js', cli: null } });
  const paused = await inspect();
  assert.equal(paused.delivery.next.step, 'review-handback');
  const reason = 'Pause before repairing this slice.';
  openPr(f, 'topic', f.release, f.base, reason);
  const question = { question: 'Repair the slice?', reasonClass: 'authority',
    options: [{ id: 'repair', label: 'Repair', consequences: 'Local fixes only', authorizes: { kind: 'remedy', text: 'Local repairs only' } }],
    recommended: { option: 'repair', reason: 'Fix the findings.' } };
  await f.request('goal.park', { pr: { repository: 'app', number: 12 }, blockers: [reason], evidence: ['Flat or rising counts'], question }, 'pause-slice');
  assert.equal((await inspect()).delivery.next.step, 'parked');
  await f.request('run.continue', { authority: { ...human, instruction: 'Repair this slice only.' } }, 'resume-slice');
  const resumed = await inspect();
  assert.equal(resumed.delivery.next.step, 'review-repair');
  assert.equal(resumed.delivery.next.operation, null);
  assert.doesNotMatch(resumed.rounds.advice.join(' '), /Stop before repairs/);
  assert.notEqual(resumed.rounds.scopes[0].prompt.subject, paused.rounds.scopes[0].prompt.subject);
  return inspect;
}

test('a recovered fifth round accepts a later repair resumption without granting review', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 3);
  const findings = { codex: [finding('app.js')] };
  await round(f, 'r4', findings);
  await round(f, 'r5', findings, { unavailable: 'claude-code' });
  reviewers(f, { findings, ...resolving });
  await f.request('review.execute', {}, 'recover-fifth');
  const inspect = await resumeForRepair(f);
  const { rounds } = await inspect();
  const row = rounds.scopes.find(item => item.scope === 'slice');
  assert.equal(row.round, 5);
  assert.deepEqual(row.recent.map(item => item.blocking), [1, 1]);
  assert.equal(row.attempts.next, 0);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  // Only the published recovery belongs to the pre-park assessment.
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const { state, events } = await f.core.state();
  const recovery = events.findLast(e => e.type === 'BOUNDARY_REVIEWED');
  const unfinished = events.filter(e => e !== recovery);
  const later = [...events, { type: 'REVIEW_ROUND_STARTED', hash: 'new-start', payload: {} }];
  for (const history of [unfinished, later]) {
    const replay = await reviewBudget(f.core, state, history, { goal: true });
    assert.equal(replay.scopes.find(item => item.scope === 'slice').repairResume, undefined);
  }
});

test('R2: a non-converging goal scope hands back before any reviewer launches and uses no round; a human continue then resumes it', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 3);
  await round(f, 'r4', { codex: [finding('app.js')] });
  await round(f, 'r5', { codex: [finding('app.js')], 'claude-code': [finding('other.js')] });
  const inspect = await resumeForRepair(f);
  await revise(f, { 'app.js': 'export const answer = 42; // r6\n' }, 'r6');
  const changed = await inspect();
  assert.equal(changed.delivery.next.step, 'review-repair');
  assert.match(changed.delivery.next.label, /proposal/i);
  const launches = reviewers(f, resolving);
  await assert.rejects(f.request('review.execute', {}, 'review-r6'),
    /cannot start round 6: findings stopped going down: 1 open blocking findings in round 4, 2 in round 5\. A goal run records goal\.park/u);
  assert.equal(launches(), 0);
  let { state } = await f.core.state();
  assert.equal(state.reviewScopes.slice.round, 5, 'the refused round is not counted');
  assert.deepEqual(state.reviewScopes.slice.continuations.map(row => [row.round, row.outcome, row.kind]), [[6, 'hand-back', 'not-converging']]);
  // A repeated attempt with unchanged evidence records nothing new.
  await assert.rejects(f.request('review.execute', {}, 'review-r6-again'), /findings stopped going down/u);
  assert.equal((await continuations(f)).length, 1);
  assert.match((await f.request('status')).rounds.advice.join('\n'), /Goal continuation of slice round 6: findings stopped going down/u);
  const proposed = await inspect();
  assert.equal(proposed.delivery.next.step, 'review-handback');
  assert.ok(proposed.rounds.scopes[0].prompt.choices.includes('continue'));
  assert.doesNotMatch(proposed.delivery.next.label, /Stop before repairs/);
  // The human may answer the park although round 6 has not started.
  await f.request('human.decide', { kind: 'review-rounds', reviewScope: 'slice', choice: 'continue', subject: (await f.request('status')).rounds.scopes[0].prompt.subject,
    authority: { ...human, instruction: 'Continue the review.' }, reason: 'Goal park at round 6', consequences: 'Rounds continue' }, 'human-continue');
  ({ state } = await f.core.state());
  assert.deepEqual(state.reviewScopes.slice.decisions.map(row => [row.choice, row.round]), [['continue', 6]]);
  reviewers(f, { findings: { codex: [finding('app.js'), finding('other.js')], 'claude-code': [finding('app.js')] }, ...resolving });
  await f.request('review.execute', {}, 'review-r6-after-human');
  assert.equal((await f.core.state()).state.reviewScopes.slice.round, 6);
  // Re-evaluate immediately. The count rose after the human grant (#292).
  await revise(f, { 'app.js': 'export const answer = 42; // r7\n' }, 'r7');
  const next = reviewers(f, resolving);
  await assert.rejects(f.request('review.execute', {}, 'review-r7'), /cannot start round 7/);
  assert.equal(next(), 0);
  assert.equal((await continuations(f)).length, 2);
});

test('R2: an incomplete round 5 names its recovery; a same-revision re-review completes it and the next attempt continues', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 3);
  await round(f, 'r4', { codex: [finding('app.js')], 'claude-code': [finding('app.js')] });
  await round(f, 'r5', {}, { unavailable: 'claude-code' });
  const r5 = (await f.core.state()).state.candidate;
  await revise(f, { 'app.js': 'export const answer = 42; // r6\n' }, 'r6');
  let launches = reviewers(f, resolving);
  await assert.rejects(f.request('review.execute', {}, 'review-r6'),
    /cannot start round 6: round 5 has no complete review, so convergence cannot be shown\. Re-review the round 5 revision .* then retry; park only if its reviews stay incomplete/u);
  assert.equal(launches(), 0);
  // Recovery: prepare round 5's content again and re-review it (same round).
  const { git } = await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  const { candidate } = await import('./helpers/lightweight-fixture.js');
  await git(f.repo, ['checkout', '-q', 'HEAD~1']);
  await candidate(f, 'SLICE', (await git(f.repo, ['rev-parse', 'HEAD'])).trim(), 'candidate-r5-again');
  assert.equal(identity((await f.core.state()).state.candidate.hash) !== null, true);
  const { deliveryStatus } = await import('../../plugin-src/shared/resources/protocol/current/delivery-guidance.js');
  await f.request('candidate.ready', {}, 'ready-restored');
  const restored = await f.request('status');
  const delivery = await deliveryStatus(f.core, restored, { events: (await f.core.state()).events,
    entry: { cli: '/usr/local/bin/gatereeve' }, cwd: f.repo });
  assert.equal(delivery.next.operation, 'review.execute', delivery.next.label);
  reviewers(f, resolving);
  await f.request('review.execute', {}, 'review-r5-again');
  assert.equal((await f.core.state()).state.reviewScopes.slice.round, 5, 'a same-revision re-review uses no round');
  await git(f.repo, ['checkout', '-q', '-']);
  await revise(f, { 'app.js': 'export const answer = 42; // r6 again\n' }, 'r6b');
  launches = reviewers(f, resolving);
  await f.request('review.execute', {}, 'review-r6b');
  assert.ok(launches() >= 2, 'round 6 reviewers launched');
  assert.deepEqual((await continuations(f)).map(row => [row.round, row.outcome, row.kind]), [[6, 'hand-back', 'incomplete'], [6, 'continue', 'clear']]);
  assert.ok(r5);
});

test('R2: an individual selection-tagged gate.execute review follows the same rule', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 3);
  await round(f, 'r4', { codex: [finding('app.js')] });
  await round(f, 'r5', { codex: [finding('app.js')] });
  await revise(f, { 'app.js': 'export const answer = 42; // r6\n' }, 'r6');
  const launches = reviewers(f, resolving);
  const { state } = await f.core.state();
  const [reviewer] = state.reviewerSelection.selection.reviewers;
  const { modelProvider: _p, reason: _r, ...execution } = reviewer;
  await assert.rejects(f.request('gate.execute', { gates: ['review'], configuration: { ...execution, reviewerSelection: state.reviewerSelection.event } }, 'individual-r6'),
    /cannot start round 6: findings stopped going down/u);
  assert.equal(launches(), 0);
  assert.deepEqual((await continuations(f)).map(row => [row.round, row.outcome]), [[6, 'hand-back']]);
});

test('R2: a goal planning scope continues while its single-review rounds converge', async t => {
  const f = await fixture(t, { rigor: 'light', authorize: false, autonomy: goal });
  evaluator(f, { planning: 'FAIL' });
  // Planning findings: round 4 has two blocking findings, round 5 one, then round 6 continues.
  const counts = [2, 2, 2, 2, 1, 0, 1];
  let call = 0;
  const run = f.core.runtime.evaluator.runStage;
  f.core.runtime.evaluator.runStage = async request => {
    const result = await run(request);
    const count = counts[call++] ?? 0;
    result.output.findings = Array.from({ length: count }, (_, index) => ({ id: `P-${call}-${index}`, document: 'requirements/brief.md', severity: 'high', blocking: true,
      evidence: 'brief line', failureScenario: 'x -> y', classId: 'fixture', classStatement: 'Fixture class' }));
    result.output.outcome = count ? 'FAIL' : 'PASS';
    result.output.mandateAssessment = { outcome: 'PASS', evidence: 'Fixture mandate assessment.' };
    const { sha256Digest } = await import('../../plugin-src/shared/resources/protocol/agent-workflow.js');
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
  const review = async r => {
    const brief = join(f.home, 'brief.md');
    await writeFile(brief, `${await readFile(brief, 'utf8')}- planning round ${r} note\n`);
    await f.request('planning.review', { artifact: 'brief', configuration: reviewConfig }, `brief-review-${r}`);
  };
  for (let r = 1; r <= 6; r++) await review(r);
  const { state } = await f.core.state();
  assert.equal(state.reviewScopes['planning:brief'].round, 6);
  assert.deepEqual(state.reviewScopes['planning:brief'].continuations.map(row => [row.round, row.outcome, row.kind, row.evidence.compared.map(item => item.blocking)]),
    [[6, 'continue', 'converging', [2, 1]]]);
  // Autonomous planning judgment stays refused in the continued rounds 6 and 7 (R3).
  const judge = async label => {
    const now = (await f.core.state()).state;
    return f.request('human.decide', { kind: 'authorize-implementation', subject: (await f.core.commitments()).subject, reason: 'Judgment', consequences: 'May implement',
      authority: { kind: 'autonomous-evaluator', delegation: now.dials.autonomy.event, evaluation: now.planningReviews.at(-1).event,
        judgment: { reason: 'Settle the review', mandateRebuttal: 'none', dispositions: [], evidence: [now.planningReviews.at(-1).result] } } }, label);
  };
  await assert.rejects(judge('judge-6'), /Adjudication at round 6 is refused/u);
  await review(7);
  assert.deepEqual((await f.core.state()).state.reviewScopes['planning:brief'].continuations.map(row => [row.round, row.outcome, row.kind]), [[6, 'continue', 'converging'], [7, 'continue', 'clear']]);
  await assert.rejects(judge('judge-7'), /Adjudication at round 7 is refused/u);
  await assert.rejects(review(8), /cannot start round 8/);
  const prompt = (await f.request('status')).rounds.scopes.find(item => item.scope === 'planning:brief').prompt;
  await f.request('human.decide', { kind: 'review-rounds', reviewScope: 'planning:brief', choice: 'redesign', subject: prompt.subject,
    authority: { ...human, instruction: 'Redesign the brief.' }, reason: 'Change of scope', consequences: 'New assessment required' });
  // Restore the seventh commitment before citing its closed assessment.
  const brief = join(f.home, 'brief.md');
  await writeFile(brief, (await readFile(brief, 'utf8')).replace('- planning round 8 note\n', ''));
  await assert.rejects(judge('judge-old-7'), /needs an independent brief review/);
});

test('R3: supervised, delegated and mandated runs keep the round-6 hand-back and record no continuation', async t => {
  for (const autonomy of [null, { value: 'delegated', authority: { ...human, instruction: 'Delegate run-one.' } }, { value: 'mandated', authority: { ...human, instruction: 'Run run-one mandated.' }, mandate }]) {
    const f = await goalRun(t, autonomy);
    await seedRounds(f, 3);
    await round(f, 'r4', { codex: [finding('app.js')] });
    await round(f, 'r5');
    await round(f, 'r6');
    const reviewed = await pair(f);
    assert.ok(reviewed.members.every(member => /reached round 6: the review is not qualifying until the human records continue or split/u.test(member.qualification)), reviewed.summary);
    assert.deepEqual(await continuations(f), []);
    await revise(f, { 'app.js': 'export const answer = 42; // r7\n' }, 'r7');
    const launches = reviewers(f, resolving);
    await assert.rejects(f.request('review.execute', {}, 'review-r7'), /reached round 6: the review is not qualifying until the human records continue or split/u);
    assert.equal(launches(), 0);
  }
});

test('R2: past round 10 a goal scope is refused at the entry point with the cap reason and a park instruction', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 10);
  await revise(f, { 'app.js': 'export const answer = 42; // r11\n' }, 'r11');
  const launches = reviewers(f, resolving);
  await assert.rejects(f.request('review.execute', {}, 'review-r11'),
    /cannot start round 11: round 11 is past the goal continuation cap \(round 10\)\. A goal run records goal\.park/u);
  assert.equal(launches(), 0);
  const { state } = await f.core.state();
  assert.equal(state.reviewScopes.slice.round, 10);
  assert.deepEqual(state.reviewScopes.slice.continuations.map(row => [row.round, row.outcome, row.kind]), [[11, 'hand-back', 'cap']]);
});

test('R3: after a goal hand-back, a human re-authorization of a changed brief keeps the rounds, and a review waiver is still accepted', async t => {
  const f = await goalRun(t);
  await seedRounds(f, 3);
  await round(f, 'r4', { codex: [finding('app.js')] });
  await round(f, 'r5', { codex: [finding('app.js')] });
  await revise(f, { 'app.js': 'export const answer = 42; // r6\n' }, 'r6');
  reviewers(f, resolving);
  await assert.rejects(f.request('review.execute', {}, 'review-r6'), /findings stopped going down/u);
  // A waiver of the review gate for this candidate is a separate human decision the policy does not block.
  let { state } = await f.core.state();
  const waived = await f.request('human.decide', { kind: 'waive', gates: ['review'], subject: state.candidate.hash,
    authority: { ...human, instruction: 'Waive the review for this candidate.' }, reason: 'Accept the residual review risk', consequences: 'Acceptance without a qualifying review' }, 'waive-review');
  assert.ok(waived.state.decisions.some(row => row.kind === 'waive' && row.gates.includes('review')));
  // The light run's amendment: the human re-authorizes a changed brief, without resetting spend.
  const brief = join(f.home, 'brief.md');
  await writeFile(brief, (await readFile(brief, 'utf8')).replace('app.js only.', 'app.js and other.js only.'));
  await f.request('human.decide', { kind: 'authorize-implementation', subject: (await f.core.commitments()).subject,
    authority: { ...human, instruction: 'The changed brief is right.' }, reason: 'Changed scope', consequences: 'Rounds restart' }, 'reauthorize');
  ({ state } = await f.core.state());
  assert.equal(state.reviewScopes.slice.round, 5);
  await revise(f, { 'app.js': 'export const answer = 42; // after amendment\n' }, 'amended');
  await assert.rejects(f.request('review.execute', {}, 'review-after-amendment'), /findings stopped going down/u);
});

test('a planning recovery withdraws every choice on the previous prompt, including redesign', async t => {
  const f = await fixture(t, { rigor: 'light', authorize: false, autonomy: goal });
  const { sha256Digest } = await import('../../plugin-src/shared/resources/protocol/agent-workflow.js');
  evaluator(f);
  const run = f.core.runtime.evaluator.runStage;
  let calls = 0;
  f.core.runtime.evaluator.runStage = async request => {
    const result = await run(request);
    if (++calls === 5) result.output.outcome = 'UNAVAILABLE';
    result.output.mandateAssessment = { outcome: 'PASS', evidence: 'Within mandate' };
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
  const review = async n => {
    await writeFile(join(f.home, 'brief.md'), '# Brief\n## Goal\nBrief ' + n + '\n## Scope\nTests\n## Findings log\n');
    return f.request('planning.review', { artifact: 'brief', configuration: reviewConfig });
  };
  for (let i = 1; i <= 5; i++) await review(i);
  await assert.rejects(review(6), /cannot start round 6/);
  const budget = async () => (await f.request('status')).rounds.scopes[0];
  const { prompt, scope } = await budget();
  assert.ok(prompt.subject);
  await review(5);
  assert.equal((await budget()).prompt, null);
  for (const choice of ['continue', 'split', 'redesign']) {
    await assert.rejects(f.request('human.decide', { kind: 'review-rounds', choice, reviewScope: scope, subject: prompt.subject,
      authority: human, reason: 'Delayed response', consequences: 'Scope decision' }), /Stale/);
  }
  assert.equal((await budget()).round, 5);
  assert.equal((await budget()).attempts.current, 2);
  assert.equal((await f.core.state()).state.reviewScopeHistory.length, 0);
});

test('overlapping reports follow publication order and incomplete work holds convergence', async () => {
  const { scopeRounds } = await import('../../plugin-src/shared/resources/protocol/current/round-continuation.js');
  const core = fakeCore({ a: reviewInput(4, 'codex'), b: reviewInput(4, 'claude-code'),
    c: reviewInput(5, 'codex'), d: reviewInput(5, 'claude-code'), pass: passReport, fail: failReport });
  const job = (sequence, finishedSequence, input, verdict) => ({ gates: ['review'], sequence, finishedSequence,
    input: ref(input), finished: Boolean(finishedSequence), results: verdict ? [ref(verdict)] : [] });
  const jobs = { prev: job(1, 2, 'a', 'fail'), peer: job(3, 4, 'b', 'pass'), earlier: job(5, 10, 'c', 'fail'),
    later: job(6, 7, 'c', 'pass'), other: job(8, 9, 'd', 'pass') };
  const rows = () => scopeRounds(core, boundaryState(jobs), [], 'slice');
  assert.deepEqual((await rows()).map(row => row.blocking), [1, 1]);
  jobs.earlier = job(5, undefined, 'c');
  assert.equal((await rows()).at(-1).complete, false);
});
