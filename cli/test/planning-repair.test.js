import './helpers/private-scratch.js';
// The automatic repair turn on planning.review (spec AC3, AC5, rubric R3, R5;
// issue #135): one repair attempt for a contract-invalid or unparseable
// output, substance kept, and the round charged only for a valid output.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { planningInstructions } from '../../plugin-src/shared/resources/protocol/current/delegation.js';
import { PLANNING_REPAIR_RULE } from '../../plugin-src/shared/resources/protocol/current/review-repair.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { fixture, human, evaluator } from './helpers/lightweight-fixture.js';

const config = { provider: 'codex', model: 'fixture' };
const finding = (extra = {}) => ({ id: 'P1', document: 'requirements/spec.md', evidence: 'The rubric row R1 has no fail condition.', blocking: true, severity: 'high',
  failureScenario: 'A reviewer reads R1 -> cannot fail it', classId: 'rubric', classStatement: 'A rubric row lacks a fail condition.', ...extra });

// A planning provider whose answers `answer(call, request)` shapes; returns the requests.
function planner(f, answer, { mandate = false } = {}) {
  evaluator(f, { planning: 'FAIL' });
  const base = f.core.runtime.evaluator.runStage;
  const requests = [];
  f.core.runtime.evaluator.runStage = async request => {
    requests.push(request);
    const result = await base(request);
    if (mandate) result.output.mandateAssessment = { outcome: 'PASS', evidence: 'Fixture mandate assessment.' };
    const shaped = await answer(requests.length, request, result.output);
    if (shaped) result.output = shaped;
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
  return requests;
}
const review = (f, id) => f.request('planning.review', { artifact: 'spec', configuration: config }, id);
const round = async f => (await f.request('status')).rounds.scopes.find(row => row.scope === 'planning:spec')?.round ?? 0;

test('R3: an empty finding evidence is repaired once and recorded with repairOf', async t => {
  const f = await fixture(t, { rigor: 'full' });
  const requests = planner(f, (call, request, output) => ({ ...output, findings: [finding(call === 1 ? { evidence: '' } : {})] }));
  const reviewed = await review(f, 'spec-repair');
  assert.equal(requests.length, 2, 'the review once plus one repair turn');
  const [first, second] = requests;
  assert.equal(second.instructions, planningInstructions);
  assert.equal(second.instructions, first.instructions);
  assert.equal(second.snapshotDigest, first.snapshotDigest);
  assert.deepEqual(second.input.documents, first.input.documents);
  assert.deepEqual({ ...second.input, repair: undefined }, { ...first.input, repair: undefined });
  assert.equal(second.input.repair.rule, PLANNING_REPAIR_RULE);
  assert.equal(second.input.repair.original.findings[0].evidence, '', 'the original as returned');
  assert.match(second.input.repair.diagnostic, /evidence/);
  const record = await f.core.store.json(reviewed.event.payload.result);
  assert.equal(second.attemptId, identity({ operation: 'spec-repair', subject: record.subject, documents: record.documents, attempt: 'repair' }));
  assert.equal(first.attemptId, identity({ operation: 'spec-repair', subject: record.subject, documents: record.documents }));
  assert.equal(record.outcome, 'FAIL');
  assert.equal(record.findings[0].evidence, finding().evidence);
  assert.ok(record.repairOf, 'the failed first attempt is named');
  assert.equal((await f.core.store.json(record.repairOf)).failedAttempt, true);
  const { events } = await f.core.state();
  assert.ok(events.some(event => event.type === 'OBSERVATION' && event.payload.links?.[0] === record.repairOf.hash), 'linked by an artifact observation');
  assert.equal(await round(f), 1, 'one round for the valid repaired output');
});

test('R3: a goal-run planning answer that omitted the mandate assessment is repaired by supplying it', async t => {
  const f = await fixture(t, { rigor: 'full' });
  await f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one',
    authority: { ...human, instruction: 'Run run-one at goal.' }, reason: 'Explicit unattended mandate',
    mandate: { goal: 'Export the constant answer.', constraints: ['Keep the public export named answer.'] } }, 'goal');
  const requests = planner(f, (call, request, output) => {
    if (call === 1) { const { mandateAssessment: _omitted, ...rest } = output; return { ...rest, mandateAssessment: null }; }
    return output;
  }, { mandate: true });
  const reviewed = await review(f, 'goal-repair');
  assert.equal(requests.length, 2);
  assert.match(requests[1].input.repair.diagnostic, /mandate assessment/);
  const record = await f.core.store.json(reviewed.event.payload.result);
  assert.equal(record.mandateAssessment.outcome, 'PASS');
});

test('R3: a malformed answer is re-run with repair.original null and recorded', async t => {
  const f = await fixture(t, { rigor: 'full' });
  const requests = planner(f, call => { if (call === 1) throw Object.assign(new Error('Planning output is not JSON'), { providerFailure: { category: 'malformed-output' } }); });
  const reviewed = await review(f, 'malformed');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].input.repair.original, null);
  assert.equal(reviewed.event.type, 'PLANNING_REVIEWED');
});

for (const [name, change] of [
  ['changes a valid outcome', (call, request, output) => call === 1 ? { ...output, findings: [finding({ evidence: '' })] } : { ...output, outcome: 'PASS', findings: [finding({ blocking: false, severity: 'low' })] }],
  ['drops a finding', (call, request, output) => call === 1 ? { ...output, findings: [finding({ evidence: '' })] } : { ...output, findings: [] }],
  ['changes a valid finding field', (call, request, output) => ({ ...output, findings: [finding(call === 1 ? { evidence: '' } : { severity: 'medium' })] })],
]) test(`R3: a repair that ${name} is refused with both attempts retained`, async t => {
  const f = await fixture(t, { rigor: 'full' });
  const requests = planner(f, change);
  await assert.rejects(review(f, 'refused'), /must preserve the assessment|Planning format repair/);
  assert.equal(requests.length, 2);
  const { state, events } = await f.core.state();
  assert.equal(state.planningReviews.length, 0, 'no PLANNING_REVIEWED');
  assert.equal(events.filter(event => event.type === 'OBSERVATION' && event.payload.kind === 'artifact').length, 2, 'both attempts linked');
  assert.equal(await round(f), 0, 'no round for an output still invalid after the repair');
});

test('R3: a planning PASS that reports a blocking finding is not repairable to FAIL', async t => {
  const f = await fixture(t, { rigor: 'full' });
  const requests = planner(f, (call, request, output) => ({ ...output, outcome: call === 1 ? 'PASS' : 'FAIL', findings: [finding()] }));
  await assert.rejects(review(f, 'pass-blocking'), /outcome changed from PASS to FAIL/);
  assert.equal(requests.length, 2);
});

test('R3/R5: a provider timeout gets no repair and charges no round; a valid answer charges one', async t => {
  const f = await fixture(t, { rigor: 'full' });
  const requests = planner(f, () => { throw Object.assign(new Error('codex timed out'), { code: 'AGENT_PROVIDER_TIMEOUT' }); });
  await assert.rejects(review(f, 'timeout'), /timed out/);
  assert.equal(requests.length, 1, 'no repair of a timeout');
  const { state, events } = await f.core.state();
  assert.equal(events.find(row => row.hash === state.planningFailures[0].event).type, 'OBSERVATION');
  assert.equal(await round(f), 0, 'a provider failure charges no round');
  planner(f, (call, request, output) => ({ ...output, findings: [finding()] }));
  await review(f, 'valid');
  assert.equal(await round(f), 1);
});

test('a failed initial attempt is pending during repair, then terminal without approval or another attempt', async t => {
  const f = await fixture(t, { rigor: 'full' });
  const requests = planner(f, async (call, request, output) => {
    if (call === 2) assert.equal((await f.core.state()).state.planningFailures, undefined);
    return { ...output, findings: [finding({ evidence: '' })] };
  });
  await assert.rejects(review(f, 'terminal-failure'));
  assert.equal(requests.length, 2);
  const { state, events } = await f.core.state();
  assert.equal(state.planningFailures.length, 1);
  const terminal = events.find(row => row.hash === state.planningFailures[0].event);
  assert.equal(terminal.type, 'OBSERVATION', 'repair failure settles atomically with the retained activity');
  assert.equal(terminal.payload.links[0], state.planningFailures[0].activity.hash);
  await assert.rejects(f.request('workflow.observe', terminal.payload), /Unsupported workflow observation/);
  assert.equal(state.planningFailures[0].start, state.planningStarts['planning:spec']);
  assert.equal(state.planningFailures[0].outcome, 'UNAVAILABLE');
  assert.equal(events.filter(event => event.type === 'PLANNING_REVIEW_STARTED').length, 1);
  assert.equal(state.planningReviews.length, 0);
});
