import './helpers/private-scratch.js';
// Round policy (spec AC6, rubric R6; interview D7, D14, D23): one counter per
// review scope, rounds counted for substantive results (#135), preserved across amendments,
// the three schedule bands, the round 6 hand-back, planning and light runs.
import assert from 'node:assert/strict';
import { roundStatus } from '../../plugin-src/shared/resources/protocol/current/round-status.js';
import { test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';
import { eligibleResidualRisk } from '../../plugin-src/shared/resources/protocol/current/autonomous.js';
import { DELEGATED_AUTHORITY } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { scheduledBlocking, roundHandBack, ROUND_POLICY, countRound, roundOf, currentRevision, recordRoundDecision } from '../../plugin-src/shared/resources/protocol/current/round-policy.js';
import { fixture, human, evaluator, reviewConfig, delegate, candidate } from './helpers/lightweight-fixture.js';
import { retainedContractQualifies, REVIEW_CONTRACT_VERSION } from '../../plugin-src/shared/resources/protocol/current/execution.js';
import { planningSchedule } from '../../plugin-src/shared/resources/protocol/current/delegation.js';
import { selection } from './helpers/paired-review-fixture.js';
import { revise, seedRounds, reviewers } from './helpers/round-fixture.js';

const finding = (severity, extra = {}) => ({ blocking: true, ...(severity ? { severity } : {}), ...extra });

test('the schedule: rounds 1-3 block non-low, rounds 4-5 only high and medium regressions, low never', () => {
  for (const round of [1, 2, 3]) {
    for (const severity of ['high', 'medium', undefined]) assert.equal(scheduledBlocking(finding(severity), { round }), true, `${severity} round ${round}`);
    assert.equal(scheduledBlocking(finding('low'), { round, regression: true }), false);
  }
  for (const round of [4, 5, 6, 7]) {
    assert.equal(scheduledBlocking(finding('high'), { round }), true);
    assert.equal(scheduledBlocking(finding('medium'), { round }), false, 'medium non-regression is demoted');
    assert.equal(scheduledBlocking(finding('medium'), { round, regression: true }), true, 'medium regression of the previous fix blocks');
    assert.equal(scheduledBlocking(finding('low'), { round, regression: true }), false, 'a low regression never blocks');
    assert.equal(scheduledBlocking(finding(undefined), { round }), true, 'unrated findings from earlier contracts block as before');
  }
  assert.equal(scheduledBlocking(finding('medium'), { round: null }), true, 'legacy rounds keep the original flag');
  assert.equal(scheduledBlocking({ blocking: false, severity: 'high' }, { round: 1 }), false, 'the reviewer flag stays the in-scope judgment');
});

const H = n => `sha256:${String(n).padStart(64, '0')}`;
function journal(rigor = 'full') {
  let n = 0;
  const events = [];
  const event = (type, payload) => { n++; events.push({ sequence: n, hash: `event-${n}`, recordedAt: new Date(Date.parse('2026-11-24T00:00:00Z') + n * 1000).toISOString(), type, payload }); };
  event('STARTED', { featureId: 'feature', implementers: ['implementer'], optionalGates: [], dials: {
    rigor: { value: rigor, source: 'explicit', actor: 'human', authority: human, reason: 'Fixture' }, autonomy: { value: 'supervised', source: 'built-in', actor: null } } });
  const reviewed = (scope, revision, marked = true) => event('BOUNDARY_REVIEWED', { candidate: { hash: H(revision) }, selection: 'selection', round: H(900 + n), outcomes: [],
    ...(marked ? { roundPolicy: { policy: ROUND_POLICY, scope, revision: H(revision) } } : {}) });
  return { events, event, reviewed };
}

test('one counter per scope: revisions count once, legacy rounds do not, amendments preserve spend and integration closes the slice', () => {
  const { events, event, reviewed } = journal();
  reviewed('slice', 1, false); // Executed before this policy: not counted (spec AC11).
  reviewed('slice', 1); reviewed('slice', 1); reviewed('slice', 2); reviewed('feature-final', 3);
  event('PLANNING_REVIEWED', { artifact: 'spec', subject: H(10), documents: {}, outcome: 'FAIL', result: { hash: H(11) }, evaluator: {}, roundPolicy: ROUND_POLICY });
  event('PLANNING_REVIEWED', { artifact: 'spec', subject: H(12), documents: {}, outcome: 'FAIL', result: { hash: H(13) }, evaluator: {}, roundPolicy: ROUND_POLICY });
  event('PLANNING_REVIEWED', { artifact: 'design', subject: H(14), documents: {}, outcome: 'PASS', result: { hash: H(15) }, evaluator: {} });
  let state = project(events);
  assert.deepEqual(Object.fromEntries(Object.entries(state.reviewScopes).map(([key, value]) => [key, value.round])), { slice: 2, 'feature-final': 1, 'planning:spec': 2 });
  event('DECIDED', { kind: 'amend', subject: H(20), authority: { kind: 'autonomous-evaluator', delegation: H(1), evaluation: H(2) }, reason: 'x', consequences: 'y' });
  event('DECIDED', { kind: 'authorize-implementation', subject: H(21), authority: human, reason: 'x', consequences: 'y' });
  state = project(events);
  assert.equal(state.reviewScopes.slice.round, 2, 'neither an autonomous amendment nor a full-rigor authorization resets rounds');
  event('DECIDED', { kind: 'amend', subject: H(22), authority: human, reason: 'Human-approved amendment', consequences: 'y' });
  state = project(events);
  assert.equal(state.reviewScopes.slice.round, 2);
  assert.equal(state.reviewScopes['planning:spec'].round, 2);
  assert.deepEqual(state.reviewScopeHistory, []);
  reviewed('slice', 4); reviewed('feature-final', 5);
  event('CANDIDATE', { hash: H(4) });
  event('INTEGRATED', { scope: 'SLICE', repository: 'app', repositories: ['app', 'other'], candidate: { hash: H(4) } });
  assert.equal(project(events).reviewScopes.slice.round, 3, 'the first merge leaves the slice open');
  event('INTEGRATED', { scope: 'SLICE', repository: 'other', repositories: ['app', 'other'], candidate: { hash: H(4) } });
  reviewed('slice', 6);
  state = project(events);
  assert.equal(state.reviewScopes.slice.round, 1, 'the next slice PR after integration is a new scope');
  assert.equal(state.reviewScopes['feature-final'].round, 2);
});

test('a round in which every outcome was refused is not counted; earlier events replay unchanged (issue #140)', () => {
  const { events, event } = journal();
  const reviewed = (revision, statuses) => event('BOUNDARY_REVIEWED', { candidate: { hash: H(revision) }, selection: 'selection', round: H(800 + revision),
    outcomes: statuses.map((status, index) => ({ provider: ['codex', 'claude-code'][index], status, results: [{ hash: H(700 + revision * 10 + index), bytes: 1, format: 'json' }], reason: status === 'completed' ? undefined : 'x' })),
    roundPolicy: { policy: ROUND_POLICY, scope: 'slice', revision: H(revision) } });
  reviewed(1, ['unavailable', 'unavailable']); // Recorded before refused existed: counted as before.
  assert.equal(project(events).reviewScopes.slice.round, 1);
  reviewed(2, ['refused', 'refused']);
  assert.equal(project(events).reviewScopes.slice.round, 1, 'No reviewer ran');
  reviewed(3, ['refused', 'provider-failed']);
  assert.equal(project(events).reviewScopes.slice.round, 2, 'A reviewer that ran and failed still counts');
  reviewed(4, ['completed', 'refused']);
  assert.equal(project(events).reviewScopes.slice.round, 3);
  const state = project(events);
  assert.deepEqual(state.boundaryReviewHistory[0].outcomes.map(row => row.status), ['unavailable', 'unavailable'], 'Earlier statuses are read unchanged');
  assert.deepEqual(state.boundaryReviewHistory.map(row => row.outcomes), events.filter(item => item.type === 'BOUNDARY_REVIEWED').map(item => item.payload.outcomes),
    'Every row, including its exact result references, is projected unchanged');
});
test('a light run preserves rounds when the human re-authorizes a changed brief', () => {
  const { events, event, reviewed } = journal('light');
  event('DECIDED', { kind: 'authorize-implementation', subject: H(1), authority: human, reason: 'x', consequences: 'y' });
  reviewed('slice', 1); reviewed('slice', 2);
  event('DECIDED', { kind: 'authorize-implementation', subject: H(1), authority: human, reason: 'Same brief', consequences: 'y' });
  assert.equal(project(events).reviewScopes.slice.round, 2);
  event('DECIDED', { kind: 'authorize-implementation', subject: H(2), authority: human, reason: 'Changed brief', consequences: 'y' });
  assert.equal(project(events).reviewScopes.slice.round, 2);
});

test('round 6 hands back: goal runs park and adjudication is refused', () => {
  const state = { reviewScopes: { slice: { scope: 'slice', round: 6, revisions: [], decisions: [] } } };
  assert.match(roundHandBack(state, 'slice', 6, false), /not qualifying until the human records continue or split or redesign/);
  assert.match(roundHandBack(state, 'slice', 6, true), /goal run records goal\.park/);
  assert.equal(roundHandBack(state, 'slice', 5, false), null);
  const status = roundStatus(state, { goal: true });
  assert.deepEqual(status.scopes.map(row => [row.scope, row.round, row.band]), [['slice', 6, 'hand-back']]);
  assert.match(status.advice.join('\n'), /goal\.park/);
  assert.throws(() => eligibleResidualRisk({ members: [{}, {}], initialEstablished: true, round: { round: 6 } }), /Adjudication at round 6 is refused/);
  state.reviewScopes.slice.decisions.push({ choice: 'continue', round: 6, event: 'decision' });
  assert.match(roundHandBack(state, 'slice', 7, false), /reached round 7/);
});

async function lightRun(t) {
  const f = await fixture(t, { rigor: 'light', files: { 'other.js': 'export const other = 1;\n' } });
  await revise(f, { 'app.js': 'export const answer = 42;\n' }, 'r1');
  await f.request('review.select', selection(), 'select');
  return f;
}
const pair = async f => { const { state } = await f.core.state(); return boundaryReviews(f.core, state, await f.core.store.json(state.candidate)); };

test('status shows the scope round on unpushed local commits, counts an UNAVAILABLE round once and advises raising light rigor at round 4', async t => {
  const f = await lightRun(t);
  const { state } = await f.core.state();
  const head = (await f.core.store.json(state.candidate)).repositories[0].head;
  assert.doesNotMatch(await git(f.repo, ['ls-remote', 'origin']), new RegExp(head), 'the candidate head exists only locally');
  reviewers(f, { unavailable: 'claude-code' });
  await f.request('review.execute', {}, 'round-1');
  let status = await f.request('status');
  assert.deepEqual(status.rounds.scopes.map(row => [row.scope, row.round]), [['slice', 1]], 'an UNAVAILABLE reviewer still makes a round');
  assert.equal((await pair(f)).outcome, 'UNAVAILABLE');
  reviewers(f);
  await f.request('review.execute', {}, 'round-1-recovered');
  status = await f.request('status');
  assert.equal(status.rounds.scopes[0].round, 1, 'a second review of the same revision is the same round');
  assert.equal((await pair(f)).outcome, 'PASS');
  assert.deepEqual(status.rounds.advice, []);
  await seedRounds(f, 2);
  await revise(f, { 'app.js': 'export const answer = 42; // round 4\n' }, 'r4');
  reviewers(f);
  await f.request('review.execute', {}, 'round-4');
  status = await f.request('status');
  assert.equal(status.rounds.scopes[0].round, 4);
  assert.equal(status.rounds.scopes[0].band, 'high-and-medium-regressions');
  assert.match(status.rounds.advice.join('\n'), /Light run review scope slice is at round 4: consider raising rigor/);
});

// Each case: seeded earlier rounds, then one real round on a fix that changes app.js.
const bands = [
  { name: 'round 2 blocks a medium finding', round: 2, codex: [{ path: 'app/other.js', evidence: '[medium] The other export is unused.' }], outcome: 'FAIL' },
  { name: 'round 4 demotes a medium non-regression and a low regression', round: 4,
    codex: [{ path: 'app/other.js', evidence: '[medium] The other export is unused.' }],
    // The low finding never blocked (B1 records it non-blocking), so only the medium one is demoted.
    claude: [{ path: 'app/app.js', evidence: '[low] The fix comment is terse.' }], outcome: 'PASS', demoted: 1 },
  { name: 'round 4 blocks a medium regression of the previous fix', round: 4, codex: [{ path: 'app/app.js', evidence: '[medium] The fix broke the export contract.' }], outcome: 'FAIL' },
  { name: 'round 5 blocks a high finding anywhere', round: 5, codex: [{ path: 'app/other.js', evidence: '[high] The other export leaks data.' }], outcome: 'FAIL' },
];
for (const band of bands) test(`schedule band: ${band.name}`, async t => {
  const f = await lightRun(t);
  await seedRounds(f, band.round - 1);
  await revise(f, { 'app.js': 'export const answer = 42; // fix\n' }, 'fix');
  // A demoting band: the reviewer kept a blocking flag the band no longer
  // allows, while every criterion and responsibility passed.
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  reviewers(f, { findings: { codex: band.codex, ...(band.claude ? { 'claude-code': band.claude } : {}) }, patch: band.demoted ? { codex: passRows } : {} });
  await f.request('review.execute', {}, 'band-round');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, band.round);
  assert.equal(reviewed.outcome, band.outcome, reviewed.summary);
  if (band.demoted) {
    assert.equal(reviewed.members.flatMap(member => member.demotedFindings).length, band.demoted, 'demoted findings stay visible');
    // The demoted reviewer keeps its original FAIL; a low-only FAIL is already PASS (B1).
    assert.ok(reviewed.members.filter(member => member.demotedFindings.length).every(member => member.result.outcome === 'FAIL'), 'original reviewer outcomes are retained');
    assert.ok(reviewed.members.every(member => !member.qualification), 'a demoted concurrent peer FAIL is not newer blocking evidence');
    assert.match(reviewed.summary, /PASS under the round 4 schedule; demoted/);
  }
});

test('round 6 is not qualifying until the human records continue; a seventh revision is refused before then', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 5);
  await revise(f, { 'app.js': 'export const answer = 42; // round 6\n' }, 'r6');
  reviewers(f);
  await f.request('review.execute', {}, 'round-6');
  let reviewed = await pair(f);
  assert.equal(reviewed.round.round, 6);
  assert.equal(reviewed.outcome, 'UNAVAILABLE');
  assert.ok(reviewed.members.every(member => /reached round 6/.test(member.qualification)));
  const review = (await f.request('milestone.check', { name: 'acceptance' })).outcomes.find(row => row.id === 'review');
  assert.equal(review.satisfied, false);
  assert.match((await f.request('status')).rounds.advice.join('\n'), /reached round 6/);
  const { state } = await f.core.state();
  const prompt = (await f.request('status')).rounds.scopes[0].prompt;
  const decide = (choice, operationId, subject = prompt.subject) => f.request('human.decide', { kind: 'review-rounds', reviewScope: 'slice', choice, subject,
    authority: { ...human, instruction: `Round 6: ${choice}.` }, reason: 'Hand-back at round 6', consequences: 'Rounds continue under the round 4-5 band' }, operationId);
  await assert.rejects(decide('stop', 'bad-choice'), /Choose continue or split/);
  await assert.rejects(f.request('human.decide', { kind: 'review-rounds', reviewScope: 'slice', choice: 'continue', subject: state.candidate.hash,
    authority: { kind: DELEGATED_AUTHORITY, delegation: state.candidate.hash, evaluation: state.candidate.hash }, reason: 'x', consequences: 'y' }, 'delegated-choice'), /observed human instruction/);
  await decide('continue', 'continue');
  reviewed = await pair(f);
  assert.equal(reviewed.outcome, 'PASS', reviewed.summary);
});

test('past round 6 a new revision is not reviewed until the human decides', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 6);
  await revise(f, { 'app.js': 'export const answer = 42; // round 7\n' }, 'r7');
  const launches = reviewers(f);
  await assert.rejects(f.request('review.execute', {}, 'round-7'), /reached round 6: the review is not qualifying until the human records continue or split/);
  assert.equal(launches(), 0);
});

test('planning reviews count rounds per document and a delegated decision cannot cite a round 6 review', async t => {
  const f = await fixture(t, { rigor: 'light', authorize: false });
  const delegation = (await delegate(f)).event.hash;
  evaluator(f);
  let last;
  for (let round = 1; round <= 6; round++) {
    const brief = join(f.home, 'brief.md');
    await writeFile(brief, `${await readFile(brief, 'utf8')}- planning round ${round} note\n`);
    last = await f.request('planning.review', { artifact: 'brief', configuration: reviewConfig }, `brief-review-${round}`);
  }
  const status = await f.request('status');
  assert.deepEqual(status.rounds.scopes.map(row => [row.scope, row.round]), [['planning:brief', 6]]);
  await assert.rejects(f.request('human.decide', { kind: 'authorize-implementation', subject: (await f.core.commitments()).subject,
    authority: { kind: DELEGATED_AUTHORITY, delegation, evaluation: last.event.hash }, reason: 'Delegated', consequences: 'May implement' }, 'delegated-authorize'),
  /planning:brief reached round 6/);
});

test('an unrated finding from an earlier contract keeps blocking as recorded in every band', () => {
  const legacy = { id: 'legacy', blocking: true }; // retained before B1: no severity
  for (const round of [1, 4, 5, 7]) assert.equal(scheduledBlocking(legacy, { round }), true, `round ${round}`);
  assert.equal(scheduledBlocking({ ...legacy, blocking: false }, { round: 4 }), false);
});

// Pre-review findings on PR C1 (round policy hardening).
test('rounds 4-5 never demote a FAIL that rests on an independent failure', async t => {
  for (const [label, change] of [
    ['an evidence dimension FAIL', verdict => { verdict.dimensions.find(row => row.name === 'evidence').outcome = 'FAIL'; }],
    ['a criterion FAIL no demoted finding names', verdict => { verdict.criteria[0].outcome = 'FAIL'; verdict.findings[0].criterion = 'gate:review'; }],
    // Round 1 (C1): a failed code or requirements responsibility is not excused either.
    ['a code dimension FAIL', () => {}],
    ['a requirements dimension FAIL', verdict => { verdict.dimensions.find(row => row.name === 'requirements').outcome = 'FAIL'; }],
    ['a criterion FAIL named by the demoted finding', verdict => { verdict.criteria[0].outcome = 'FAIL'; }],
  ]) {
    const f = await lightRun(t);
    await seedRounds(f, 3);
    await revise(f, { 'app.js': 'export const answer = 42; // fix\n' }, 'fix');
    reviewers(f, { findings: { codex: [{ path: 'app/other.js', evidence: '[medium] The other export is unused.' }] }, patch: { codex: change } });
    await f.request('review.execute', {}, 'independent-failure');
    const reviewed = await pair(f);
    assert.equal(reviewed.outcome, 'FAIL', `${label}: ${reviewed.summary}`);
  }
});

test('a medium regression stays blocking in later rounds until it is resolved', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 3);
  await revise(f, { 'app.js': 'export const answer = 42; // fix\n' }, 'r4');
  reviewers(f, { findings: { codex: [{ path: 'app/app.js', evidence: '[medium] The fix broke the export contract.' }] } });
  await f.request('review.execute', {}, 'round-4');
  assert.equal((await pair(f)).outcome, 'FAIL');
  // Round 5 changes an unrelated file; the reviewer keeps the regression present.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r5');
  reviewers(f, { patch: { codex: (verdict, request) => {
    const prior = (request.input.dispositionsRequired ?? []).find(row => row.id.endsWith('codex-finding-0'));
    assert.ok(prior, 'the regression is a required disposition');
    verdict.outcome = 'FAIL'; verdict.dimensions.find(row => row.name === 'code').outcome = 'FAIL';
    verdict.dispositions = [{ id: prior.id, status: 'present', evidence: 'The export contract is still broken.' }];
  } } });
  await f.request('review.execute', {}, 'round-5');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 5);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});

test('returning to an earlier revision is a new round; the counter never moves backwards', () => {
  const state = { reviewScopes: {}, reviewScopeHistory: [] };
  for (const revision of ['A', 'B', 'B', 'C', 'D', 'E', 'F', 'C']) countRound(state, 'slice', revision, {});
  assert.equal(state.reviewScopes.slice.round, 7);
  assert.equal(roundOf(state, 'slice', 'C'), 7, 'the latest review of C is round 7, not its earlier round 3');
  assert.equal(currentRevision(state, 'slice', 'C'), true);
  assert.equal(currentRevision(state, 'slice', 'F'), false);
  assert.match(roundHandBack(state, 'slice', roundOf(state, 'slice', 'C'), false), /reached round 7/);
});

test('a split ends the scope, so each part starts at round 1', () => {
  const state = { reviewScopes: {}, reviewScopeHistory: [] };
  for (const revision of ['A', 'B', 'C', 'D', 'E', 'F']) countRound(state, 'slice', revision, {});
  recordRoundDecision(state, { reviewScope: 'slice', choice: 'split' }, 'event-split');
  assert.equal(state.reviewScopes.slice, undefined);
  assert.equal(state.reviewScopeHistory.at(-1).closed.reason, 'split');
  countRound(state, 'slice', 'G', {});
  assert.equal(state.reviewScopes.slice.round, 1);
});

test('a regression re-reported under the same ID keeps its original round', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 3);
  await revise(f, { 'app.js': 'export const answer = 42; // fix\n' }, 'r4');
  const regression = [{ path: 'app/app.js', evidence: '[medium] The fix broke the export contract.' }];
  reviewers(f, { findings: { codex: regression } });
  await f.request('review.execute', {}, 'round-4');
  // Round 5 changes an unrelated file; the reviewer reports the same finding again.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r5');
  reviewers(f, { findings: { codex: regression } });
  await f.request('review.execute', {}, 'round-5');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 5);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});

test('an individual selection-tagged review cannot bypass the round 6 hand-back', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 6);
  await revise(f, { 'app.js': 'export const answer = 42; // round 7\n' }, 'r7');
  const launches = reviewers(f);
  const { state } = await f.core.state();
  const reviewer = state.reviewerSelection.selection.reviewers[0];
  await assert.rejects(f.request('gate.execute', { gates: ['review'], configuration: { provider: reviewer.provider, model: reviewer.model,
    reasoningEffort: reviewer.reasoningEffort, reviewerSelection: state.reviewerSelection.event } }, 'individual-round-7'), /reached round 6/);
  assert.equal(launches(), 0);
});

test('successive individual selection-tagged review pairs advance the counter until round 6 hands back', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 4);
  const individualPair = async label => {
    const { state } = await f.core.state();
    for (const reviewer of state.reviewerSelection.selection.reviewers) await f.request('gate.execute', { gates: ['review'], configuration: { provider: reviewer.provider,
      model: reviewer.model, reasoningEffort: reviewer.reasoningEffort, reviewerSelection: state.reviewerSelection.event } }, `${label}-${reviewer.provider}`);
  };
  reviewers(f);
  for (const [round, label] of [[5, 'r5'], [6, 'r6']]) {
    await revise(f, { 'app.js': `export const answer = 42; // ${label}\n` }, label);
    await individualPair(label);
    assert.equal((await f.request('status')).rounds.scopes[0].round, round, `individual reviews of ${label} count round ${round}`);
  }
  assert.equal((await pair(f)).outcome, 'UNAVAILABLE', 'round 6 hands back');
  await revise(f, { 'app.js': 'export const answer = 42; // r7\n' }, 'r7');
  await assert.rejects(individualPair('r7'), /reached round 6/);
});

test('a planning review that fails at the provider charges no round (#135)', async t => {
  const f = await fixture(t, { rigor: 'light', authorize: false });
  await delegate(f);
  f.core.runtime.evaluator = { async describe() { return { provider: 'codex', model: 'fixture', reasoningEffort: 'high' }; },
    async runStage() { throw Object.assign(new Error('codex timed out'), { code: 'AGENT_PROVIDER_TIMEOUT' }); } };
  await assert.rejects(f.request('planning.review', { artifact: 'brief', configuration: reviewConfig }, 'brief-timeout'), /timed out/);
  assert.deepEqual((await f.request('status')).rounds.scopes.map(row => [row.scope, row.round]), [['planning:brief', 0]]);
});

test('a result retained from an earlier review contract keeps its qualification (AC11)', () => {
  assert.equal(retainedContractQualifies({ reviewContract: 'sha256:old' }, 'sha256:new'), true, 'an unversioned earlier result');
  assert.equal(retainedContractQualifies({ reviewContract: 'sha256:old', reviewContractVersion: 'gatereeve-review/earlier' }, 'sha256:new'), true);
  assert.equal(retainedContractQualifies({ reviewContract: 'sha256:same', reviewContractVersion: REVIEW_CONTRACT_VERSION }, 'sha256:same'), true);
  assert.equal(retainedContractQualifies({ reviewContract: 'sha256:old', reviewContractVersion: REVIEW_CONTRACT_VERSION }, 'sha256:new'), false, 'same version, changed rules');
});

// Planning regressions (C1 round 3): a failed round keeps its documents, and a
// fixed-then-reintroduced finding is judged afresh.
const planningState = rounds => {
  const state = { dials: { autonomy: { value: 'mandated' } }, planningReviews: [], reviewScopes: { 'planning:brief': { scope: 'planning:brief', round: rounds.length, revisions: [], decisions: [] } } };
  const results = new Map();
  rounds.forEach((row, index) => {
    const documents = { 'brief.md': { hash: row.doc } }, event = `event-${index + 1}`;
    state.reviewScopes['planning:brief'].revisions.push({ round: index + 1, revision: `subject-${index + 1}`, event, ...(row.failed ? { documents } : {}) });
    if (!row.failed) { state.planningReviews.push({ artifact: 'brief', subject: `subject-${index + 1}`, event, documents, result: { hash: `result-${index + 1}` } }); results.set(`result-${index + 1}`, { outcome: row.outcome ?? 'FAIL', findings: row.findings ?? [] }); }
    // A retry of the same revision (same subject, same round) with its own result.
    if (row.retry) { state.planningReviews.push({ artifact: 'brief', subject: `subject-${index + 1}`, event: `${event}-retry`, documents, result: { hash: `retry-${index + 1}` } }); results.set(`retry-${index + 1}`, { outcome: row.retry.outcome, findings: row.retry.findings ?? [] });
      state.reviewScopes['planning:brief'].revisions.at(-1).event = `${event}-retry`; }
  });
  const core = { store: { json: async ref => results.get(ref.hash) } };
  return { state, core };
};
const medium = id => ({ id, document: 'requirements/brief.md', evidence: 'e', blocking: true, severity: 'medium', failureScenario: 'a -> b', classId: 'c', classStatement: 's' });
const scheduleAt = async (rounds, findings) => {
  const { state, core } = planningState(rounds);
  const last = state.reviewScopes['planning:brief'].revisions.at(-1);
  const cited = { event: last.event, subject: last.revision, documents: { 'brief.md': { hash: rounds.at(-1).doc } } };
  state.planningReviews.push({ artifact: 'brief', subject: last.revision, event: last.event, documents: cited.documents, result: { hash: 'current' } });
  return planningSchedule(core, state, 'brief', cited, { outcome: 'FAIL', findings });
};

test('a planning round that failed at the provider keeps the regression baseline', async () => {
  // Round 3 timed out on doc v3; round 4 changed the document and raised a medium finding.
  const schedule = await scheduleAt([{ doc: 'v1' }, { doc: 'v2' }, { doc: 'v3', failed: true }, { doc: 'v4' }], [medium('M1')]);
  assert.equal(schedule.round, 4);
  assert.deepEqual(schedule.blockers.map(row => row.id), ['M1'], 'a medium regression blocks in round 4');
  assert.equal(schedule.outcome, 'FAIL');
  // Unchanged since the failed round: not a regression, so it is demoted.
  assert.equal((await scheduleAt([{ doc: 'v1' }, { doc: 'v2' }, { doc: 'v3', failed: true }, { doc: 'v3' }], [medium('M1')])).outcome, 'PASS');
});

test('a planning finding fixed and later reintroduced is judged afresh', async () => {
  // M1 raised in round 1 (never a regression), fixed in round 2, reintroduced by the round-4 change.
  const schedule = await scheduleAt([{ doc: 'v1', findings: [medium('M1')] }, { doc: 'v2', findings: [] }, { doc: 'v2' }, { doc: 'v4' }], [medium('M1')]);
  assert.deepEqual(schedule.blockers.map(row => row.id), ['M1']);
  // Still present since round 1 without a fix: it keeps its round-1 status and is demoted.
  const kept = await scheduleAt([{ doc: 'v1', findings: [medium('M1')] }, { doc: 'v2', findings: [medium('M1')] }, { doc: 'v3', findings: [medium('M1')] }, { doc: 'v4' }], [medium('M1')]);
  assert.equal(kept.outcome, 'PASS');
});

test('a completed UNAVAILABLE planning review never clears a regression', async () => {
  // M1 is a regression raised in round 2; round 3 is UNAVAILABLE with no findings; round 4 reports M1 on an unchanged document.
  const schedule = await scheduleAt([{ doc: 'v1' }, { doc: 'v2', findings: [medium('M1')] }, { doc: 'v2', outcome: 'UNAVAILABLE' }, { doc: 'v2' }], [medium('M1')]);
  assert.deepEqual(schedule.blockers.map(row => row.id), ['M1']);
  assert.equal(schedule.outcome, 'FAIL');
});

test('a resolved boundary finding reintroduced by the fix is judged afresh as a regression', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 1);
  const finding = [{ path: 'app/app.js', evidence: '[medium] The export contract is broken.' }];
  await revise(f, { 'app.js': 'export const answer = 42; // r2\n' }, 'r2');
  reviewers(f, { findings: { codex: finding } });
  await f.request('review.execute', {}, 'round-2');
  await revise(f, { 'app.js': 'export const answer = 42; // r3\n' }, 'r3');
  const resolve = (verdict, request) => {
    const prior = (request.input.dispositionsRequired ?? []).find(row => row.id.endsWith('codex-finding-0'));
    verdict.dispositions = [{ id: prior.id, status: 'resolved', evidence: 'The contract is restored.' }];
  };
  reviewers(f, { patch: { codex: resolve, 'claude-code': resolve } });
  await f.request('review.execute', {}, 'round-3');
  assert.equal((await pair(f)).outcome, 'PASS');
  // Round 4's fix touches app.js again and the reviewer reports the same ID with passing rows.
  await revise(f, { 'app.js': 'export const answer = 42; // r4\n' }, 'r4');
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  reviewers(f, { findings: { codex: finding }, patch: { codex: passRows } });
  await f.request('review.execute', {}, 'round-4');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 4);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});

test('a reintroduced boundary finding stays a regression in the round after its reintroduction', async t => {
  // Raised in round 1 (no regression paths), resolved by both peers in round 2,
  // reintroduced by the round-4 change and still present in round 5: the
  // round-2 resolution must stay in history so round 5 judges it from round 4.
  const f = await lightRun(t);
  const finding = [{ path: 'app/app.js', evidence: '[medium] The export contract is broken.' }];
  reviewers(f, { findings: { codex: finding } });
  await f.request('review.execute', {}, 'round-1');
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r2');
  const resolve = (verdict, request) => {
    const prior = (request.input.dispositionsRequired ?? []).find(row => row.id.endsWith('codex-finding-0'));
    verdict.dispositions = [{ id: prior.id, status: 'resolved', evidence: 'The contract is restored.' }];
  };
  reviewers(f, { patch: { codex: resolve, 'claude-code': resolve } });
  await f.request('review.execute', {}, 'round-2');
  assert.equal((await pair(f)).outcome, 'PASS');
  await revise(f, { 'other.js': 'export const other = 3;\n' }, 'r3');
  reviewers(f);
  await f.request('review.execute', {}, 'round-3');
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  await revise(f, { 'app.js': 'export const answer = 42; // r4\n' }, 'r4');
  reviewers(f, { findings: { codex: finding }, patch: { codex: passRows } });
  await f.request('review.execute', {}, 'round-4');
  assert.equal((await pair(f)).outcome, 'FAIL');
  // Round 5's incomplete fix leaves the reintroduced finding present.
  await revise(f, { 'app.js': 'export const answer = 42; // r5\n' }, 'r5');
  reviewers(f, { findings: { codex: finding }, patch: { codex: passRows } });
  await f.request('review.execute', {}, 'round-5');
  const reviewed = await pair(f);
  // The fixture's round-3 verdicts are both contract-rejected (they omit the
  // reconsidered history), so that round charges nothing (#135): the
  // 'round-5' review is counted as round 4, in the same narrowed band.
  assert.equal(reviewed.round.round, 4);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});

test('a reintroduced boundary finding keeps its reintroducing round through later present dispositions', async t => {
  // Raised in round 1, resolved in round 2, reintroduced by the round-3 change
  // to app.js, then marked present in rounds 4 and 5 whose fixes touch only
  // other.js: the round-3 re-report stays in history, so it stays a regression.
  const f = await lightRun(t);
  const finding = [{ path: 'app/app.js', evidence: '[medium] The export contract is broken.' }];
  reviewers(f, { findings: { codex: finding } });
  await f.request('review.execute', {}, 'round-1');
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r2');
  const mark = status => (verdict, request) => {
    const prior = (request.input.dispositionsRequired ?? []).find(row => row.id.endsWith('codex-finding-0'));
    verdict.dispositions = [{ id: prior.id, status, evidence: `The finding is ${status}.` }];
  };
  reviewers(f, { patch: { codex: mark('resolved'), 'claude-code': mark('resolved') } });
  await f.request('review.execute', {}, 'round-2');
  assert.equal((await pair(f)).outcome, 'PASS');
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  await revise(f, { 'app.js': 'export const answer = 42; // r3\n' }, 'r3');
  reviewers(f, { findings: { codex: finding }, patch: { codex: passRows } });
  await f.request('review.execute', {}, 'round-3');
  assert.equal((await pair(f)).outcome, 'FAIL');
  const present = (verdict, request) => { passRows(verdict); mark('present')(verdict, request); verdict.outcome = 'FAIL'; };
  for (const [round, value] of [[4, 3], [5, 4]]) {
    await revise(f, { 'other.js': `export const other = ${value + 1};\n` }, `r${round}`);
    reviewers(f, { patch: { codex: present } });
    await f.request('review.execute', {}, `round-${round}`);
    const reviewed = await pair(f);
    assert.equal(reviewed.round.round, round);
    assert.equal(reviewed.outcome, 'FAIL', `round ${round}: ${reviewed.summary}`);
  }
});

test('a planning review of a new revision past round 6 is refused before any provider launch', async t => {
  const f = await fixture(t, { rigor: 'light', authorize: false });
  await delegate(f);
  evaluator(f);
  for (let round = 1; round <= 6; round++) {
    const brief = join(f.home, 'brief.md');
    await writeFile(brief, `${await readFile(brief, 'utf8')}- planning round ${round} note\n`);
    await f.request('planning.review', { artifact: 'brief', configuration: reviewConfig }, `brief-review-${round}`);
  }
  let launches = 0;
  const run = f.core.runtime.evaluator.runStage.bind(f.core.runtime.evaluator);
  f.core.runtime.evaluator.runStage = async request => { launches++; return run(request); };
  const brief = join(f.home, 'brief.md');
  await writeFile(brief, `${await readFile(brief, 'utf8')}- planning round 7 note\n`);
  await assert.rejects(f.request('planning.review', { artifact: 'brief', configuration: reviewConfig }, 'brief-review-7'), /reached round 6/);
  assert.equal(launches, 0);
});

test('a same-revision planning retry that is UNAVAILABLE keeps the regression found earlier in that round', async () => {
  // Round 4 raises regression M1 on a changed document; its retry is UNAVAILABLE; round 5 leaves the document unchanged.
  const schedule = await scheduleAt([{ doc: 'v1' }, { doc: 'v2' }, { doc: 'v3' }, { doc: 'v4', findings: [medium('M1')], retry: { outcome: 'UNAVAILABLE' } }, { doc: 'v4' }], [medium('M1')]);
  assert.equal(schedule.round, 5);
  assert.deepEqual(schedule.blockers.map(row => row.id), ['M1']);
});

test('a restored earlier revision is qualified as the next round, never its old one', async t => {
  const f = await lightRun(t);
  reviewers(f);
  await f.request('review.execute', {}, 'round-1');
  assert.equal((await pair(f)).outcome, 'PASS', 'round 1 passes on this revision');
  // Five later rounds are counted on other revisions without a human decision;
  // the round-1 revision's retained pair must not qualify past the hand-back.
  await seedRounds(f, 5);
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 7);
  assert.equal(reviewed.outcome, 'UNAVAILABLE', reviewed.summary);
  assert.ok(reviewed.members.every(member => /reached round 7/.test(member.qualification ?? '')));
});

test('when peers disagree whether a regression was resolved, it keeps blocking', async t => {
  const f = await lightRun(t);
  await seedRounds(f, 2);
  const regression = [{ path: 'app/app.js', evidence: '[medium] The fix broke the export contract.' }];
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  const dispose = status => (verdict, request) => {
    const prior = (request.input.dispositionsRequired ?? []).find(row => row.id.endsWith('codex-finding-0'));
    verdict.dispositions = [{ id: prior.id, status, evidence: `Reviewer says ${status}.` }];
    if (status === 'present') { verdict.outcome = 'FAIL'; verdict.dimensions.find(row => row.name === 'code').outcome = 'FAIL'; }
  };
  // Round 3 raises the regression on app.js, which the round-3 fix changed.
  await revise(f, { 'app.js': 'export const answer = 42; // r3\n' }, 'r3');
  reviewers(f, { findings: { codex: regression } });
  await f.request('review.execute', {}, 'round-3');
  // Round 4 changes another file; codex keeps it present, claude calls it resolved.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r4');
  reviewers(f, { patch: { codex: dispose('present'), 'claude-code': dispose('resolved') } });
  await f.request('review.execute', {}, 'round-4');
  // Round 5 changes another file again; codex reports the same finding with passing rows.
  await revise(f, { 'other.js': 'export const other = 3;\n' }, 'r5');
  reviewers(f, { findings: { codex: regression }, patch: { codex: passRows, 'claude-code': dispose('resolved') } });
  await f.request('review.execute', {}, 'round-5');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 5);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});

// Issue #134: a peer that re-reports a regression as a finding (not through a
// `present` disposition) keeps it present for its round, so the other peer's
// `resolved` or `unsupported` cannot clear its origin, in either processing
// order; and two individual selection-tagged reviews of one revision are one round.
const peerReReport = [
  { name: 'codex re-reports, claude resolves (paired)', reReporter: 'codex', closer: 'claude-code', status: 'resolved' },
  { name: 'claude re-reports, codex resolves (paired)', reReporter: 'claude-code', closer: 'codex', status: 'resolved' },
  { name: 'codex re-reports, claude calls it unsupported (paired)', reReporter: 'codex', closer: 'claude-code', status: 'unsupported' },
  { name: 'individual reviews: the resolving peer first', reReporter: 'codex', closer: 'claude-code', status: 'resolved', individual: ['claude-code', 'codex'] },
  { name: 'individual reviews: the re-reporting peer first', reReporter: 'codex', closer: 'claude-code', status: 'resolved', individual: ['codex', 'claude-code'] },
];
for (const variant of peerReReport) test(`a peer's re-report keeps a regression's origin (#134): ${variant.name}`, async t => {
  const f = await lightRun(t);
  await seedRounds(f, 2);
  const F = 'codex/codex-finding-0';
  const regression = [{ path: 'app/app.js', evidence: '[medium] The fix broke the export contract.' }];
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  const close = status => (verdict, request) => {
    verdict.dispositions = [{ id: F, status, evidence: `Reviewer says ${status}.` }];
    if ((request.input.dispositionsRequired ?? []).some(row => row.id === F && row.reason === 'reconsider')) verdict.historyAssessment = { affected: [F], carryForwardReason: 'No other closures.' };
  };
  // Round 3 raises the regression on app.js, which the round-3 fix changed.
  await revise(f, { 'app.js': 'export const answer = 42; // r3\n' }, 'r3');
  reviewers(f, { findings: { codex: regression } });
  await f.request('review.execute', {}, 'round-3');
  // Round 4 changes another file; one peer re-reports F as a finding, the other closes it.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r4');
  reviewers(f, { findings: { [variant.reReporter]: regression.map(row => ({ ...row, id: F })) }, patch: { [variant.closer]: close(variant.status) } });
  if (variant.individual) {
    const { state } = await f.core.state();
    for (const provider of variant.individual) {
      const reviewer = state.reviewerSelection.selection.reviewers.find(row => row.provider === provider);
      await f.request('gate.execute', { gates: ['review'], configuration: { provider: reviewer.provider, model: reviewer.model,
        reasoningEffort: reviewer.reasoningEffort, reviewerSelection: state.reviewerSelection.event } }, `round-4-${provider}`);
    }
    assert.equal((await f.request('status')).rounds.scopes[0].round, 4, 'two individual reviews of one revision are one round');
  } else await f.request('review.execute', {}, 'round-4');
  // Round 5 changes another file again; codex FAILs on F with every row passing.
  await revise(f, { 'other.js': 'export const other = 3;\n' }, 'r5');
  reviewers(f, { findings: { codex: regression.map(row => ({ ...row, id: F })) }, patch: { codex: passRows, 'claude-code': close('resolved') } });
  await f.request('review.execute', {}, 'round-5');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 5);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});

// Review round 1 finding CR-1: the round that first raised a finding can still
// close it. A re-review of the same revision is the same round, so the first
// raise must not count as a peer's re-report.
test('a same-revision re-review can close a finding its round raised', async t => {
  const f = await lightRun(t);
  const F = 'codex/codex-finding-0';
  reviewers(f, { findings: { codex: [{ path: 'app/app.js', evidence: '[medium] The export is wrong.' }] } });
  await f.request('review.execute', {}, 'round-1');
  assert.equal((await pair(f)).outcome, 'FAIL');
  const unsupported = (verdict, request) => {
    if (!(request.input.dispositionsRequired ?? []).some(row => row.id === F)) return;
    verdict.dispositions = [{ id: F, status: 'unsupported', evidence: 'The rebuttal holds: the export is intended.' }];
  };
  reviewers(f, { patch: { codex: unsupported, 'claude-code': unsupported } });
  await f.request('review.execute', {}, 'round-1-rereview');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 1, 'the same revision is the same round');
  assert.equal(reviewed.outcome, 'PASS', reviewed.summary);
  // The next round's reviewers owe nothing for the closed finding, and its
  // history (the raise and both closures) does not reopen it.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r2');
  // The reviewers carry the closure forward: the change does not affect F.
  const reconsider = (verdict, request) => {
    if ((request.input.dispositionsRequired ?? []).some(row => row.id === F && row.reason === 'reconsider')) verdict.historyAssessment = { affected: [], carryForwardReason: 'other.js does not touch the rebutted export.' };
  };
  reviewers(f, { patch: { codex: reconsider, 'claude-code': reconsider } });
  await f.request('review.execute', {}, 'round-2');
  const next = await pair(f);
  assert.equal(next.round.round, 2);
  assert.equal(next.outcome, 'PASS', next.summary);
  assert.ok(next.members.every(member => !member.qualification), next.members.map(member => member.qualification).join('; '));
});

// Review round 2 findings CR2-1 and CR2-2: within one round (one revision),
// each provider's latest report is its perspective, so a same-revision
// dispute re-review supersedes the earlier execution, and a re-report in a
// re-review counts as present in either processing order.
test('a same-revision dispute re-review closes a finding an earlier execution of the round kept present', async t => {
  const f = await lightRun(t);
  const F = 'codex/codex-finding-0';
  const finding = [{ path: 'app/app.js', evidence: '[medium] The export is wrong.' }];
  reviewers(f, { findings: { codex: finding } });
  await f.request('review.execute', {}, 'round-1');
  // Round 2: codex re-reports F and claude marks it present.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r2');
  const present = verdict => { verdict.outcome = 'FAIL'; verdict.dimensions.find(row => row.name === 'code').outcome = 'FAIL';
    verdict.dispositions = [{ id: F, status: 'present', evidence: 'Still wrong.' }]; };
  reviewers(f, { findings: { codex: finding.map(row => ({ ...row, id: F })) }, patch: { 'claude-code': present } });
  await f.request('review.execute', {}, 'round-2');
  assert.equal((await pair(f)).outcome, 'FAIL');
  // The implementer disputes F; both reviewers accept the rebuttal on the same revision.
  const unsupported = (verdict, request) => {
    if ((request.input.dispositionsRequired ?? []).some(row => row.id === F)) verdict.dispositions = [{ id: F, status: 'unsupported', evidence: 'The rebuttal holds.' }];
  };
  reviewers(f, { patch: { codex: unsupported, 'claude-code': unsupported } });
  await f.request('review.execute', {}, 'round-2-dispute');
  const disputed = await pair(f);
  assert.equal(disputed.round.round, 2);
  assert.equal(disputed.outcome, 'PASS', disputed.summary);
  // Round 3 carries the closure forward without reopening it.
  await revise(f, { 'other.js': 'export const other = 3;\n' }, 'r3');
  const carry = (verdict, request) => {
    if ((request.input.dispositionsRequired ?? []).some(row => row.id === F && row.reason === 'reconsider')) verdict.historyAssessment = { affected: [], carryForwardReason: 'other.js does not touch the export.' };
  };
  reviewers(f, { patch: { codex: carry, 'claude-code': carry } });
  await f.request('review.execute', {}, 'round-3');
  const next = await pair(f);
  assert.equal(next.outcome, 'PASS', next.summary);
  assert.ok(next.members.every(member => !member.qualification), next.members.map(member => member.qualification).join('; '));
});

for (const order of [['claude-code', 'codex'], ['codex', 'claude-code']]) test(`a re-report in a same-revision re-review keeps a regression open (${order.join(' then ')})`, async t => {
  const f = await lightRun(t);
  await seedRounds(f, 3);
  const F = 'codex/codex-finding-0';
  const regression = [{ path: 'app/app.js', evidence: '[medium] The fix broke the export contract.' }];
  await revise(f, { 'app.js': 'export const answer = 42; // r4\n' }, 'r4');
  reviewers(f, { findings: { codex: regression } });
  await f.request('review.execute', {}, 'round-4');
  // Same revision: codex re-reports F, claude calls it unsupported, as individual reviews in this order.
  const unsupported = verdict => { verdict.dispositions = [{ id: F, status: 'unsupported', evidence: 'Reviewer says unsupported.' }]; };
  reviewers(f, { findings: { codex: regression.map(row => ({ ...row, id: F })) }, patch: { 'claude-code': unsupported } });
  const { state } = await f.core.state();
  for (const provider of order) {
    const reviewer = state.reviewerSelection.selection.reviewers.find(row => row.provider === provider);
    await f.request('gate.execute', { gates: ['review'], configuration: { provider: reviewer.provider, model: reviewer.model,
      reasoningEffort: reviewer.reasoningEffort, reviewerSelection: state.reviewerSelection.event } }, `round-4-rereview-${provider}`);
  }
  // Round 5 changes another file; codex FAILs on F with every row passing.
  await revise(f, { 'other.js': 'export const other = 2;\n' }, 'r5');
  const passRows = verdict => { verdict.dimensions.forEach(row => { row.outcome = 'PASS'; }); verdict.criteria.forEach(row => { row.outcome = 'PASS'; }); };
  const close = (verdict, request) => {
    verdict.dispositions = [{ id: F, status: 'resolved', evidence: 'Reviewer says resolved.' }];
    if ((request.input.dispositionsRequired ?? []).some(row => row.id === F && row.reason === 'reconsider')) verdict.historyAssessment = { affected: [F], carryForwardReason: 'No other closures.' };
  };
  reviewers(f, { findings: { codex: regression.map(row => ({ ...row, id: F })) }, patch: { codex: passRows, 'claude-code': close } });
  await f.request('review.execute', {}, 'round-5');
  const reviewed = await pair(f);
  assert.equal(reviewed.round.round, 5);
  assert.equal(reviewed.outcome, 'FAIL', reviewed.summary);
});
