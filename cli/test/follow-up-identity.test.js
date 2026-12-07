import './helpers/private-scratch.js';
// Follow-up identity across reused reviewer finding IDs (tb-lifecycle-gaps
// spec AC6, rubric R6; the root cause of #243 and #244). Pure derivation over
// retained reports in journal order.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveReviewRecords } from '../../plugin-src/shared/resources/protocol/current/follow-ups.js';

let sequence = 0;
const ref = name => ({ hash: `sha256:${name}`, bytes: 1, format: 'json' });
// One retained review report; `history` names earlier reports supplied to it.
function report(name, round, findings, { dispositions = [], history = [], provider = 'codex' } = {}) {
  return { ref: ref(name), report: { gate: 'review', findings, dispositions },
    input: { configuration: { provider, model: 'm' }, roundPolicy: { scope: 'feature-final', round, epoch: 0, revision: `rev-${round}` },
      ...(history.length ? { history: history.map(ref) } : {}) }, candidate: null, sequence: sequence++ };
}
const finding = (id, extra = {}) => ({ id, severity: 'medium', blocking: false, classId: 'lost-command-parameters', classStatement: 'Rendering drops inputs.',
  criterion: 'R2', path: 'repository/delivery-hosted.js', failureScenario: 'Merge method dropped.', evidence: 'e', ...extra });
const derive = reports => deriveReviewRecords([{ alias: 'repository' }], reports);
const present = id => ({ id, status: 'present', evidence: 'Still applies.' });

test('R6: a later, different finding reusing a blocking finding\'s ID is its own follow-up; the blocking one is not', () => {
  // The #243 shape: round 1 raises a blocking high; round 4 reuses the ID for an unrelated R9 evidence gap.
  const records = derive([
    report('r1', 1, [finding('codex/F1', { severity: 'high', blocking: true })]),
    report('r4', 4, [finding('codex/F1', { classId: 'missing-bound-summary-verification', classStatement: 'Verification omits the summary check.',
      criterion: 'R9', path: 'repository/docs/pr-state.mjs', failureScenario: 'Summary receipt missing.' })], { history: ['r1'], dispositions: [{ id: 'codex/F1', status: 'resolved', evidence: 'Fixed.' }] }),
  ]);
  assert.equal(records.length, 1, 'only the later, non-blocking finding is a follow-up');
  const [record] = records;
  assert.deepEqual([record.origin.result, record.origin.round, record.finding.classId, record.finding.class, record.finding.criterion, record.finding.path, record.finding.severity, record.finding.failureScenario],
    ['sha256:r4', 4, 'missing-bound-summary-verification', 'Verification omits the summary check.', 'R9', 'repository/docs/pr-state.mjs', 'medium', 'Summary receipt missing.']);
  assert.equal(record.dedupKey, 'review:sha256:r4:codex/F1');
});

test('R6: a `present` or `present-low` continuation with matching class and path stays one follow-up', () => {
  for (const status of ['present', 'present-low']) {
    const records = derive([
      report(`a-${status}`, 1, [finding('codex/F2', { severity: 'low' })]),
      report(`b-${status}`, 2, [finding('codex/F2')], { history: [`a-${status}`], dispositions: [{ id: 'codex/F2', status, evidence: 'Still applies.' }] }),
    ]);
    assert.equal(records.length, 1, status);
    assert.deepEqual([records[0].origin.result, records[0].finding.severity], [`sha256:a-${status}`, 'medium'], `${status}: first origin, latest severity`);
  }
  // A continuation whose latest report blocks is no longer a follow-up.
  const blocked = derive([report('s', 1, [finding('codex/F9', { severity: 'low' })]),
    report('t', 2, [finding('codex/F9', { severity: 'high', blocking: true })], { history: ['s'], dispositions: [present('codex/F9')] })]);
  assert.deepEqual(blocked, []);
});

test('R6: a `present` disposition with a different class or path, or a matching raise with no `present`, is a separate finding', () => {
  const cases = { 'other class': { classId: 'other-class' }, 'other path': { path: 'repository/other.js' } };
  for (const [label, change] of Object.entries(cases)) {
    const records = derive([report(`c-${label}`, 1, [finding('codex/F3')]),
      report(`d-${label}`, 2, [finding('codex/F3', change)], { history: [`c-${label}`], dispositions: [present('codex/F3')] })]);
    assert.equal(records.length, 2, label);
  }
  for (const status of [null, 'resolved', 'unsupported']) {
    const records = derive([report(`e-${status}`, 1, [finding('codex/F4')]),
      report(`f-${status}`, 2, [finding('codex/F4')], { history: [`e-${status}`], dispositions: status ? [{ id: 'codex/F4', status, evidence: 'x' }] : [] })]);
    assert.deepEqual(records.map(record => record.origin.result), [`sha256:e-${status}`, `sha256:f-${status}`], `disposition ${status}`);
  }
});

test('R6: findings without classId or path compare only what both carry', () => {
  const bare = finding('codex/F5', { classId: undefined, path: undefined });
  const records = derive([report('g', 1, [bare]), report('h', 2, [finding('codex/F5', { classId: undefined })], { history: ['g'], dispositions: [present('codex/F5')] })]);
  assert.equal(records.length, 1, 'nothing both carry differs');
  const differs = derive([report('i', 1, [finding('codex/F6', { classId: undefined })]),
    report('j', 2, [finding('codex/F6', { classId: undefined, path: 'repository/x.js' })], { history: ['i'], dispositions: [present('codex/F6')] })]);
  assert.equal(differs.length, 2, 'both carry a path and it differs');
});

test('R6: a disposition and a continuation target the row raised by a report in the supplied history, not a later reuse of the ID', () => {
  // Two earlier rows share ID, class and path: k (round 1) and l (round 2, a fresh reuse without history).
  const k = report('k', 1, [finding('codex/F7', { failureScenario: 'First defect.' })]);
  const l = report('l', 2, [finding('codex/F7', { failureScenario: 'Second defect.' })]);
  // m was shown only k: it resolves k and must leave l open.
  const resolved = derive([k, l, report('m', 3, [], { history: ['k'], dispositions: [{ id: 'codex/F7', status: 'resolved', evidence: 'Fixed.' }] })]);
  assert.deepEqual(resolved.map(record => [record.origin.result, record.fixed]), [['sha256:k', true], ['sha256:l', false]]);
  // n was shown only k and says it is present: the continuation attaches to k.
  const carried = derive([k, l, report('n', 3, [finding('codex/F7', { failureScenario: 'First defect, still.' })], { history: ['k'], dispositions: [present('codex/F7')] })]);
  assert.deepEqual(carried.map(record => [record.origin.result, record.finding.failureScenario]), [['sha256:k', 'First defect, still.'], ['sha256:l', 'Second defect.']]);
});

test('R6: without supplied history, a disposition targets the most recent finding with that ID raised before it', () => {
  const o = report('o', 1, [finding('codex/F8', { failureScenario: 'Older.' })]);
  const p = report('p', 2, [finding('codex/F8', { failureScenario: 'Newer.' })]);
  const records = derive([o, p, report('q', 3, [], { dispositions: [{ id: 'codex/F8', status: 'resolved', evidence: 'Fixed.' }] })]);
  assert.deepEqual(records.map(record => [record.origin.result, record.fixed]), [['sha256:o', false], ['sha256:p', true]]);
  // A history whose reports never raised the ID also falls back.
  const fallback = derive([o, p, report('r', 3, [], { history: ['unrelated'], dispositions: [{ id: 'codex/F8', status: 'resolved', evidence: 'Fixed.' }] })]);
  assert.deepEqual(fallback.map(record => record.fixed), [false, true]);
});

test('R6: after a continuation, a disposition targets the most recently raised eligible finding, not the last created row', () => {
  // u raises F10 (row A); v reuses F10 for another finding (row B); w continues A.
  const u = report('u', 1, [finding('codex/F10', { failureScenario: 'A.' })]);
  const v = report('v', 2, [finding('codex/F10', { failureScenario: 'B.' })]);
  const w = report('w', 3, [finding('codex/F10', { failureScenario: 'A again.' })], { history: ['u'], dispositions: [present('codex/F10')] });
  // x was shown every report: the latest raise of F10 is A's continuation in w.
  const resolved = derive([u, v, w, report('x', 4, [], { history: ['u', 'v', 'w'], dispositions: [{ id: 'codex/F10', status: 'resolved', evidence: 'Fixed.' }] })]);
  assert.deepEqual(resolved.map(record => [record.origin.result, record.fixed]), [['sha256:u', true], ['sha256:v', false]]);
  // Without history the same rule applies.
  const fallback = derive([u, v, w, report('y', 4, [], { dispositions: [{ id: 'codex/F10', status: 'resolved', evidence: 'Fixed.' }] })]);
  assert.deepEqual(fallback.map(record => [record.origin.result, record.fixed]), [['sha256:u', true], ['sha256:v', false]]);
});

test('R6: identity gathered by a continuation binds later continuations', () => {
  // An older report without class or path, continued by one that supplies them,
  // then a `present` raise with another path: a separate finding.
  const old = report('z1', 1, [finding('codex/F11', { classId: undefined, path: undefined })]);
  const filled = report('z2', 2, [finding('codex/F11', { path: 'repository/a.js' })], { history: ['z1'], dispositions: [present('codex/F11')] });
  const other = report('z3', 3, [finding('codex/F11', { path: 'repository/b.js' })], { history: ['z1', 'z2'], dispositions: [present('codex/F11')] });
  assert.deepEqual(derive([old, filled, other]).map(record => record.origin.result), ['sha256:z1', 'sha256:z3']);
  const same = report('z4', 3, [finding('codex/F11', { path: 'repository/a.js' })], { history: ['z1', 'z2'], dispositions: [present('codex/F11')] });
  assert.deepEqual(derive([old, filled, same]).map(record => record.origin.result), ['sha256:z1']);
});

test('R6: a present-low disposition without a re-raise keeps its target as a low follow-up, and reopens a fixed one', () => {
  const blocking = report('pl1', 1, [finding('codex/F12', { severity: 'high', blocking: true })]);
  const lowered = derive([blocking, report('pl2', 2, [finding('codex/F12', { classId: 'another-class' })], { history: ['pl1'], dispositions: [{ id: 'codex/F12', status: 'present-low', evidence: 'Still there, now low.' }] })]);
  const kept = lowered.find(record => record.origin.result === 'sha256:pl1');
  assert.deepEqual([kept?.finding.severity, kept?.reason, kept?.fixed], ['low', 'low', false], 'the earlier finding is a low follow-up');
  assert.equal(lowered.length, 2, 'the different-class raise is its own finding');
  const fixed = [report('pl3', 1, [finding('codex/F13', { severity: 'low' })]), report('pl4', 2, [], { history: ['pl3'], dispositions: [{ id: 'codex/F13', status: 'resolved', evidence: 'Fixed.' }] })];
  assert.equal(derive(fixed)[0].fixed, true);
  const reopened = derive([...fixed, report('pl5', 3, [], { history: ['pl3', 'pl4'], dispositions: [{ id: 'codex/F13', status: 'present-low', evidence: 'Back.' }] })]);
  assert.equal(reopened[0].fixed, false);
});
