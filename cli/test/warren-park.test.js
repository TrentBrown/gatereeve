import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { hostParkRecord, agentParkRecord, validateAgentQuestion, validateFragment, withStandardOptions, FRAGMENT_KINDS }
  from '../../plugin-src/shared/resources/protocol/current/warren-park.js';

const base = { workflowId: 'wf-1', runId: 'run-7', checkpointId: 'cp-3', issue: { repository: 'o/r', number: 224 }, pr: null };
// Spec AC1 handback-cause table: every host-cause row (not the in-workload PARKED row).
const rows = [
  { name: 'allowance', input: { phase: 'parked', blockers: ['continuation allowance exhausted'], allowance: 2 }, reasonClass: 'authority', own: ['extend-2'] },
  { name: 'non-remediable', input: { phase: 'parked', blockers: ['non-remediable failure'] }, reasonClass: 'judgment', own: [] },
  { name: 'repeated', input: { phase: 'parked', blockers: ['repeated failure without retained progress'] }, reasonClass: 'judgment', own: [] },
  { name: 'blocked-ci', input: { phase: 'blocked-ci', blockers: ['Hosted CI failed'], ci: { failedJob: 'test', failedStep: 'npm test' } }, reasonClass: 'authority', own: ['remedy-ci'] },
  ...['blocked-ci-unavailable', 'blocked-delivery', 'blocked-target', 'blocked-finalization', 'observation-timeout'].map(phase =>
    ({ name: phase, input: { phase, blockers: ['External condition'] }, reasonClass: 'external', own: ['retry'] })),
  { name: 'no-delivery', input: { phase: 'workload-ended', blockers: ['No exact governed delivery'] }, reasonClass: 'external', own: ['retry'] },
  { name: 'follow-ups', input: { phase: 'not-ready', blockers: ['Required follow-up decisions remain unresolved: F-1, F-2'] }, reasonClass: 'authority', own: ['accept-risk', 'new-work'] },
];

for (const row of rows) test(`host park record for cause ${row.name} (spec R2)`, () => {
  const record = hostParkRecord({ ...base, ...row.input });
  assert.equal(record.reasonClass, row.reasonClass);
  assert.equal(record.classifiedBy, 'host');
  assert.ok(record.question.length > 0 && record.question.length <= 500);
  assert.deepEqual(record.context.blockers, row.input.blockers);
  assert.equal(record.context.runId, 'run-7');
  assert.equal(record.context.checkpointId, 'cp-3');
  assert.deepEqual(record.context.issue, base.issue);
  assert.ok(record.options.length >= 1 && record.options.length <= 8);
  assert.deepEqual(record.options.slice(0, row.own.length).map(item => item.id), row.own);
  for (const item of record.options) assert.deepEqual(validateFragment(item.authorizes), item.authorizes);
  assert.ok(record.options.some(item => item.id === record.recommended.option), 'recommended names one of the options');
  assert.ok(record.recommended.reason.length > 0);
  assert.equal(hostParkRecord({ ...base, ...row.input }).parkId, record.parkId, 'parkId is stable across rebuilds');
  assert.equal(hostParkRecord({ ...base, ...row.input }).parkId, record.parkId);
});

test('follow-up and CI options carry exact fragments', () => {
  const followUps = hostParkRecord({ ...base, phase: 'not-ready', blockers: ['Required follow-up decisions remain unresolved: F-1, F-2'] });
  assert.deepEqual(followUps.options[0].authorizes, { kind: 'accept-risk', followUps: ['F-1', 'F-2'] });
  const ci = hostParkRecord({ ...base, phase: 'blocked-ci', blockers: ['x'], ci: { failedJob: 'test', failedStep: 'npm test' } });
  assert.deepEqual(ci.options[0].authorizes.ci, { failedJob: 'test', failedStep: 'npm test' });
  assert.notEqual(ci.parkId, hostParkRecord({ ...base, checkpointId: 'cp-4', phase: 'blocked-ci', blockers: ['x'], ci: { failedJob: 'test', failedStep: 'npm test' } }).parkId);
});

test('fragments are validated with exact keys and bounds', () => {
  assert.deepEqual([...FRAGMENT_KINDS].sort(), ['accept-risk', 'amend', 'cancel', 'direction', 'extend-allowance', 'handle-in-t3', 'new-work', 'remedy', 'retry']);
  assert.throws(() => validateFragment({ kind: 'extend-allowance', by: 11 }), /1-10/);
  assert.throws(() => validateFragment({ kind: 'extend-allowance', by: 2, note: 'x' }), /unsupported field/);
  assert.throws(() => validateFragment({ kind: 'remedy', text: '' }), /1-4000/);
  assert.throws(() => validateFragment({ kind: 'accept-risk', followUps: [] }), /1-64/);
  assert.throws(() => validateFragment({ kind: 'code-health-opt-out' }), /not allowed/);
});

test('an agent question is limited to 4 own options and gains the standard options (at most 8)', () => {
  const option = i => ({ id: `o${i}`, label: 'L', consequences: 'C', authorizes: { kind: 'retry' } });
  const four = validateAgentQuestion({ question: 'Q?', reasonClass: 'judgment', options: [1, 2, 3, 4].map(option), recommended: { option: 'o1', reason: 'R' } });
  assert.equal(four.options.length, 8);
  assert.throws(() => validateAgentQuestion({ question: 'Q?', reasonClass: 'judgment', options: [1, 2, 3, 4, 5].map(option), recommended: { option: 'o1', reason: 'R' } }), /1-4 options/);
  assert.throws(() => withStandardOptions([1, 2, 3, 4, 5].map(option)), /at most 4/);
  const record = agentParkRecord({ question: four, scope: { runId: 'r', sequence: 3 }, context: { runId: 'r', blockers: ['b'] } });
  assert.equal(record.classifiedBy, 'agent');
  assert.equal(agentParkRecord({ question: four, scope: { runId: 'r', sequence: 3 }, context: { runId: 'r', blockers: ['b'] } }).parkId, record.parkId);
});
