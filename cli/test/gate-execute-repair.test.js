import './helpers/private-scratch.js';
// The automatic repair turn on gate.execute and the mandate assessment repair
// (spec AC1, AC2, rubric R1, R2; issues #167, #135).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';
import { human } from './helpers/lightweight-fixture.js';
import { prepared, pairedAdapters } from './helpers/paired-review-fixture.js';

const advisory = (extra = {}) => ({ id: 'advisory', classId: 'constant', classStatement: 'Constant naming', severity: 'low',
  criterion: 'R1', path: 'app/app.js', evidence: 'The constant could use a comment.', blocking: false, ...extra });
const SCENARIO = 'A reader misreads 41 -> wrong mental model, no runtime effect';

// Wrap one provider's fixture adapter: `change(output, request, call)` edits
// each answer; the receipt digest follows the edited output.
function wrap(f, provider, change) {
  const adapter = f.core.runtime.evaluators[provider];
  const run = adapter.runStage.bind(adapter);
  const requests = [];
  adapter.runStage = async request => {
    requests.push(request);
    const result = await run(request);
    await change(result.output, request, requests.length);
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
  return requests;
}
// The first answer omits the failure scenario; a repair supplies it.
const omitThenSupply = (gates = null) => (output, request) => {
  for (const verdict of output.verdicts) if (!gates || gates.includes(verdict.gate)) verdict.findings = [advisory(request.input.repair ? { failureScenario: SCENARIO } : {})];
};
const tagged = async f => {
  const { state } = await f.core.state();
  const reviewer = state.reviewerSelection.selection.reviewers.find(row => row.provider === 'codex');
  return { provider: 'codex', model: reviewer.model, reasoningEffort: reviewer.reasoningEffort, reviewerSelection: state.reviewerSelection.event };
};
const read = (f, refs) => Promise.all(refs.map(ref => f.core.store.json(ref)));

test('R2: a selection-tagged gate.execute review gets exactly one automatic repair and returns the repaired result', async t => {
  const f = await prepared(t, 'full');
  const launches = pairedAdapters(f);
  const requests = wrap(f, 'codex', omitThenSupply());
  const configuration = await tagged(f);
  const done = await f.request('gate.execute', { gates: ['review'], configuration }, 'tagged-review');
  assert.equal(launches(), 2, 'the review once plus one repair turn');
  assert.equal(requests[0].input.repair, null);
  assert.match(requests[1].input.repair.diagnostic, /failureScenario/);
  assert.deepEqual(requests[1].input.configuration ?? null, requests[0].input.configuration ?? null);
  const [repaired] = await read(f, done.results);
  assert.equal(repaired.outcome, 'PASS', repaired.summary);
  assert.equal(repaired.findings[0].failureScenario, SCENARIO);
  const [original] = await read(f, done.repairOf);
  assert.equal(original.outcome, 'UNAVAILABLE');
  assert.equal(original.unavailableReason, 'contract');
  assert.deepEqual(done.event.payload.results, done.repairOf, 'event stays the original execution JOB_FINISHED');
  assert.equal(done.repairs.length, 1);
  assert.equal(done.repairs[0].gate, 'review');
  const input = await f.core.store.json(repaired.input);
  assert.equal(input.configuration.reviewerSelection, configuration.reviewerSelection);
  assert.equal(input.configuration.model, configuration.model);
  // Repeating the operation reconnects: no new launch, the same results.
  const again = await f.request('gate.execute', { gates: ['review'], configuration }, 'tagged-review');
  assert.equal(launches(), 2);
  assert.deepEqual(again.results, done.results);
});

test('R2: an untagged review and an untagged code+spec call are repaired per invalid verdict', async t => {
  const f = await prepared(t, 'full');
  const launches = pairedAdapters(f);
  wrap(f, 'codex', omitThenSupply(['review', 'code']));
  const single = await f.request('gate.execute', { gates: ['review'], configuration: { provider: 'codex', model: 'fixture' } }, 'untagged-review');
  assert.equal(launches(), 2);
  assert.equal((await read(f, single.results))[0].outcome, 'PASS');
  const multi = await f.request('gate.execute', { gates: ['code', 'spec'], configuration: { provider: 'codex', model: 'fixture' } }, 'code-spec');
  assert.equal(launches(), 4, 'code+spec once, then one single-gate repair of code');
  const results = await read(f, multi.results);
  assert.deepEqual(results.map(row => [row.gate, row.outcome]), [['code', 'PASS'], ['spec', 'PASS']]);
  assert.deepEqual(multi.repairs.map(row => row.gate), ['code']);
  assert.equal((await read(f, [multi.event.payload.results[0]]))[0].outcome, 'UNAVAILABLE', 'the original event keeps the original result');
});

test('R2: a malformed answer is re-run once as a whole; an unparseable gate beside an invalid peer is re-run alone', async t => {
  const f = await prepared(t, 'full');
  const launches = pairedAdapters(f);
  const adapter = f.core.runtime.evaluators.codex;
  const run = adapter.runStage.bind(adapter);
  let calls = 0;
  adapter.runStage = async request => {
    calls++;
    if (calls === 1) throw Object.assign(new Error('Reviewer output is not JSON'), { providerFailure: { category: 'malformed-output' } });
    const result = await run(request);
    if (calls === 3) result.output.verdicts = result.output.verdicts.filter(row => row.gate === 'spec').map(row => ({ ...row, findings: [advisory({ criterion: 'R1' })] }));
    if (calls > 3 && request.input.repair) for (const row of result.output.verdicts) row.findings = [advisory({ failureScenario: SCENARIO })];
    result.receipt.digests.output = sha256Digest(result.output);
    return result;
  };
  const whole = await f.request('gate.execute', { gates: ['review'], configuration: { provider: 'codex', model: 'fixture' } }, 'malformed');
  assert.equal(calls, 2, 'the whole request once more');
  assert.equal(whole.repairs[0].gate, 'review');
  assert.equal((await read(f, whole.results))[0].outcome, 'PASS');
  const mixed = await f.request('gate.execute', { gates: ['code', 'spec'], configuration: { provider: 'codex', model: 'fixture' } }, 'mixed');
  assert.equal(calls, 5, 'code+spec, then code alone and spec with repair');
  assert.deepEqual(mixed.repairs.map(row => row.gate).sort(), ['code', 'spec']);
  assert.deepEqual((await read(f, mixed.results)).map(row => [row.gate, row.outcome]), [['code', 'PASS'], ['spec', 'PASS']]);
  assert.ok(launches() >= 0);
});

test('R2: an invalid repair is not repaired again; an explicit repair runs once; runner gates are not repaired', async t => {
  const f = await prepared(t, 'full');
  const launches = pairedAdapters(f);
  // Every answer omits the failure scenario, so the repair fails too.
  wrap(f, 'codex', output => { for (const verdict of output.verdicts) verdict.findings = [advisory()]; });
  const done = await f.request('gate.execute', { gates: ['review'], configuration: await tagged(f) }, 'repair-fails');
  assert.equal(launches(), 2, 'exactly 2 reviewer launches for the gate');
  const [result] = await read(f, done.results);
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.notDeepEqual(done.results, done.repairOf, 'the latest result is the failed repair');
  const explicit = await f.request('gate.execute', { gates: ['review'], configuration: await tagged(f), repair: done.results[0] }, 'explicit-repair');
  assert.equal(launches(), 3, 'an explicit repair runs once with no further repair');
  assert.equal(explicit.repairs, undefined);
  assert.deepEqual(explicit.results, explicit.event.payload.results, 'every gate.execute value names its outcome in results');
  const verified = await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'Offline fixture', scope: 'Constant export' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Fixture' }] } }, 'verify-again');
  assert.equal(launches(), 3);
  assert.equal(verified.repairs, undefined, 'runner gates execute as before');
  assert.deepEqual(verified.results, verified.event.payload.results, 'a runner gate also names its outcome in results');
});

test('R2: an assessment gate (explanation) gets one automatic repair', async t => {
  const f = await prepared(t, 'full');
  const launches = pairedAdapters(f);
  wrap(f, 'codex', omitThenSupply(['explanation']));
  const done = await f.request('gate.execute', { gates: ['explanation'], configuration: { provider: 'codex', model: 'fixture' } }, 'explanation');
  assert.equal(launches(), 2);
  assert.equal(done.repairs.length, 1);
  assert.equal((await read(f, done.results))[0].outcome, 'PASS');
});

test('R1: a goal-run reviewer that omitted the mandate assessment is repaired to a qualifying PASS', async t => {
  const f = await prepared(t);
  await f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one',
    authority: { ...human, instruction: 'Run run-one at goal within this goal and constraints.' }, reason: 'Explicit unattended mandate',
    mandate: { goal: 'Export the constant answer.', constraints: ['Keep the public export named answer.'] } }, 'goal');
  const launches = pairedAdapters(f);
  const requests = wrap(f, 'codex', (output, request) => { if (!request.input.repair) for (const verdict of output.verdicts) delete verdict.mandateAssessment; });
  const done = await f.request('review.execute', {}, 'goal-pair');
  assert.equal(launches(), 3, 'one reviewer once, the other once plus one repair turn');
  assert.match(requests[1].input.repair.diagnostic, /must assess the fixed human mandate/);
  const row = done.event.payload.outcomes.find(item => item.provider === 'codex');
  assert.equal(row.status, 'completed', row.reason);
  const report = await f.core.store.json(row.results[0]);
  assert.equal(report.outcome, 'PASS');
  assert.equal(report.mandateAssessment.outcome, 'PASS');
  assert.deepEqual(row.attempts.map(item => item.kind), ['initial', 'repair']);
  const { state } = await f.core.state();
  const pair = await boundaryReviews(f.core, state, await f.core.store.json(state.candidate));
  assert.equal(pair.outcome, 'PASS', pair.summary);
});
