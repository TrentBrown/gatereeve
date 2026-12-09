import './helpers/private-scratch.js';
// Rounds are charged only for substantive results (spec AC5, rubric R5;
// issue #135): a contract-valid reviewer verdict, whatever its outcome.
// Provider failures and verdicts still invalid after the repair charge
// nothing; earlier events replay unchanged.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { ROUND_POLICY } from '../../plugin-src/shared/resources/protocol/current/round-policy.js';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { fixture, human } from './helpers/lightweight-fixture.js';
import { selection } from './helpers/paired-review-fixture.js';
import { revise, reviewers, seedRounds } from './helpers/round-fixture.js';

const H = n => `sha256:${String(n).padStart(64, '0')}`;
async function lightRun(t) {
  const f = await fixture(t, { rigor: 'light', files: { 'other.js': 'export const other = 1;\n' } });
  await revise(f, { 'app.js': 'export const answer = 42;\n' }, 'r1');
  await f.request('review.select', selection(), 'select');
  return f;
}
const sliceRound = async f => (await f.request('status')).rounds.scopes.find(row => row.scope === 'slice')?.round ?? 0;
const tagged = async (f, provider = 'codex') => {
  const { state } = await f.core.state();
  const reviewer = state.reviewerSelection.selection.reviewers.find(row => row.provider === provider);
  return { gates: ['review'], configuration: { provider, model: reviewer.model, reasoningEffort: reviewer.reasoningEffort, reviewerSelection: state.reviewerSelection.event } };
};
// Every codex answer omits the failure scenario, so its repair fails too.
function invalidCodex(f) {
  const adapter = f.core.runtime.evaluators.codex;
  const run = adapter.runStage.bind(adapter);
  adapter.runStage = async request => {
    const result = await run(request);
    for (const verdict of result.output.verdicts) verdict.findings = [{ id: 'advisory', classId: 'c', classStatement: 'C', severity: 'low', criterion: 'brief', path: 'app/app.js', evidence: 'E', blocking: false }];
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
}

test('R5: an individual tagged review that fails at the provider, or stays invalid after repair, charges no round', async t => {
  const f = await lightRun(t);
  reviewers(f, { unavailable: 'codex' });
  await f.request('gate.execute', await tagged(f), 'provider-failed');
  assert.equal(await sliceRound(f), 0, 'a provider failure charges nothing');
  reviewers(f); invalidCodex(f);
  const repaired = await f.request('gate.execute', await tagged(f), 'invalid-after-repair');
  assert.equal(repaired.repairs.length, 1);
  assert.equal(await sliceRound(f), 0, 'a verdict still invalid after the repair charges nothing');
  reviewers(f, { patch: { codex: verdict => { verdict.outcome = 'UNAVAILABLE'; verdict.dimensions.forEach(row => { row.outcome = 'UNAVAILABLE'; }); } } });
  await f.request('gate.execute', await tagged(f), 'reviewer-unavailable');
  assert.equal(await sliceRound(f), 1, 'a reviewer-reported UNAVAILABLE is substantive');
});

test('R5: a repaired verdict adds no round; a valid verdict counts once', async t => {
  const f = await lightRun(t);
  reviewers(f);
  const adapter = f.core.runtime.evaluators.codex;
  const run = adapter.runStage.bind(adapter);
  adapter.runStage = async request => {
    const result = await run(request);
    for (const verdict of result.output.verdicts) verdict.findings = [{ id: 'advisory', classId: 'c', classStatement: 'C', severity: 'low', criterion: 'brief', path: 'app/app.js', evidence: 'E', blocking: false,
      ...(request.input.repair ? { failureScenario: 'A reader -> no runtime effect' } : {}) }];
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
  const done = await f.request('gate.execute', await tagged(f), 'repaired');
  assert.equal(done.repairs.length, 1);
  assert.equal(await sliceRound(f), 1);
  await f.request('gate.execute', await tagged(f, 'claude-code'), 'peer');
  assert.equal(await sliceRound(f), 1, 'the same revision is the same round');
});

test('R5: a paired round with both reviewers failed at the provider is not counted and carries the marker', async t => {
  const f = await lightRun(t);
  reviewers(f);
  for (const adapter of Object.values(f.core.runtime.evaluators)) adapter.runStage = async () => { throw new Error('Provider unavailable'); };
  const done = await f.request('review.execute', {}, 'both-failed');
  assert.equal(done.event.payload.roundCharge, 'substantive');
  assert.ok(done.event.payload.outcomes.every(row => row.status === 'provider-failed'), JSON.stringify(done.event.payload.outcomes.map(row => row.status)));
  assert.equal(await sliceRound(f), 0);
  reviewers(f, { unavailable: 'claude-code' });
  await f.request('review.execute', {}, 'one-completed');
  assert.equal(await sliceRound(f), 1, 'one completed reviewer makes the round, once');
});

test('R5: earlier events replay unchanged: an unmarked all-failed round and a launch-time count still count', () => {
  let n = 0;
  const events = [];
  const event = (type, payload) => { n++; events.push({ sequence: n, hash: `event-${n}`, recordedAt: new Date(Date.parse('2026-12-01T00:00:00Z') + n * 1000).toISOString(), type, payload }); };
  event('STARTED', { featureId: 'feature', implementers: ['implementer'], optionalGates: [], dials: {
    rigor: { value: 'full', source: 'explicit', actor: 'human', authority: human, reason: 'Fixture' }, autonomy: { value: 'supervised', source: 'built-in', actor: null } } });
  const outcomes = ['provider-failed', 'provider-failed'].map((status, index) => ({ provider: ['codex', 'claude-code'][index], status, results: [], reason: 'x' }));
  const reviewed = (revision, extra = {}) => event('BOUNDARY_REVIEWED', { candidate: { hash: H(revision) }, selection: 'selection', round: H(800 + revision), outcomes,
    roundPolicy: { policy: ROUND_POLICY, scope: 'slice', revision: H(revision) }, ...extra });
  reviewed(1);
  assert.equal(project(events).reviewScopes.slice.round, 1, 'an unmarked earlier round counts as before');
  reviewed(2, { roundCharge: 'substantive' });
  assert.equal(project(events).reviewScopes.slice.round, 1, 'a marked round without a substantive result does not');
  event('ROUND_COUNTED', { roundPolicy: { policy: ROUND_POLICY, scope: 'slice', revision: H(3) }, candidate: { hash: H(3) }, after: 1 });
  assert.equal(project(events).reviewScopes.slice.round, 2, 'a retained launch-time count still counts');
  reviewed(4, { roundCharge: 'substantive', outcomes: [{ ...outcomes[0], status: 'could-not-assess' }, outcomes[1]] });
  assert.equal(project(events).reviewScopes.slice.round, 3);
});

test('R5: past round 5 a new revision is still refused before any reviewer launches', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 6);
  await revise(f, { 'app.js': 'export const answer = 42; // round 7\n' }, 'r7');
  const launches = reviewers(f);
  await assert.rejects(f.request('gate.execute', await tagged(f), 'round-7'), /reached round 6/);
  assert.equal(launches(), 0);
});
