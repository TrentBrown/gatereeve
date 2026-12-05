import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';
import { selection, prepared, pairedAdapters } from './helpers/paired-review-fixture.js';
import { human } from './helpers/lightweight-fixture.js';
import { fixture, candidate } from './helpers/lightweight-fixture.js';

// #214 part 1: a findings-scoped human waiver of `review` resolves blocking
// findings that the current reviewers re-report as retained (`present`),
// matched by stable finding identity and never broadened.

const outcome = async f => (await f.request('milestone.check', { name: 'acceptance' })).outcomes.find(item => item.id === 'review');
const waive = (f, operationId, findings, actions) => f.core.state().then(({ state }) => f.request('human.decide', {
  kind: 'waive', subject: state.candidate.hash, gates: ['review'], findings, ...(actions ? { actions } : {}),
  authority: { ...human, instruction: 'Waive exactly the named review findings for this candidate and accept it.' },
  reason: 'Deferred to a follow-up issue', consequences: 'The named findings ship as accepted risk' }, operationId));

// One original blocking finding from a reviewer, then both current reviewers
// retain it as `present` without raising anything new.
async function retained(t, { extra = false } = {}) {
  const f = await prepared(t);
  await f.request('candidate.ready', {}, 'ready');
  pairedAdapters(f, { blocking: ['claude-code'] });
  await f.request('review.execute', {}, 'initial');
  let state = (await f.core.state()).state;
  const original = await boundaryReviews(f.core, state, await f.core.store.json(state.candidate));
  const findingId = original.members.find(member => member.result.findings.length).result.findings[0].id;
  pairedAdapters(f, { present: [findingId] });
  if (extra) for (const adapter of Object.values(f.core.runtime.evaluators)) {
    const run = adapter.runStage.bind(adapter);
    adapter.runStage = async request => {
      const result = await run(request);
      for (const verdict of result.output.verdicts) verdict.findings = [{ id: 'fresh-defect', classId: 'other', classStatement: 'A second fixture defect class',
        severity: 'high', failureScenario: 'Other fixture input -> wrong output', criterion: request.input.criteria[0], path: 'app/app.js', evidence: 'Newly observed.', blocking: true }];
      const { sha256Digest } = await import('../../plugin-src/shared/resources/protocol/agent-workflow.js');
      result.receipt.digests.output = sha256Digest(result.output);
      return result;
    };
  }
  await f.request('review.execute', {}, 'follow-up');
  state = (await f.core.state()).state;
  const pair = await boundaryReviews(f.core, state, await f.core.store.json(state.candidate));
  assert.equal(pair.outcome, 'FAIL');
  assert.ok(pair.members.every(member => member.result.findings.every(finding => finding.id !== findingId)), 'The finding is retained, not newly raised');
  assert.ok(pair.members.every(member => member.materialFindings.some(row => row.id === findingId)));
  const current = [...new Set(pair.members.flatMap(member => member.materialFindings.map(row => row.id)))];
  return { f, findingId, current };
}

test('a findings-scoped review waiver naming a retained present finding resolves it at acceptance and at revalidation', async t => {
  const { f, findingId, current } = await retained(t);
  assert.deepEqual(current, [findingId]);
  assert.equal((await outcome(f)).satisfied, false);
  await waive(f, 'waive-retained', [findingId], ['accept']);
  const review = await outcome(f);
  assert.equal(review.satisfied, true);
  assert.equal(review.outcome, 'FAIL', 'The raw outcome is preserved');
  assert.deepEqual(review.exception.findings, [findingId]);
  const passed = await f.request('milestone.pass', { name: 'acceptance' }, 'acceptance');
  const recorded = passed.event.payload.outcomes.find(item => item.id === 'review');
  assert.equal(recorded.outcome, 'FAIL');
  assert.deepEqual(recorded.exception.findings, [findingId]);
});

test('a findings-scoped review waiver that omits a current blocking finding, new or retained, does not apply', async t => {
  const { f, findingId, current } = await retained(t, { extra: true });
  assert.equal(current.length, 3, 'The retained finding plus each reviewer\'s new finding');
  const fresh = current.filter(id => id !== findingId);
  await waive(f, 'waive-only-retained', [findingId]);
  assert.equal((await outcome(f)).satisfied, false, 'New findings are not covered by naming the retained one');
  await waive(f, 'waive-only-new', fresh);
  assert.equal((await outcome(f)).satisfied, false, 'The retained finding is not covered by naming the new ones');
  await assert.rejects(waive(f, 'waive-only-new-accept', fresh, ['accept']), /Required review proof is missing/);
  await waive(f, 'waive-all', current, ['accept']);
  assert.equal((await outcome(f)).satisfied, true);
  await f.request('milestone.pass', { name: 'acceptance' }, 'acceptance');
});

test('a findings-scoped review waiver never covers an UNAVAILABLE reviewer', async t => {
  const { f, findingId } = await retained(t);
  pairedAdapters(f, { unavailable: 'codex', present: [findingId] });
  await f.request('review.execute', {}, 'unavailable');
  const state = (await f.core.state()).state;
  const pair = await boundaryReviews(f.core, state, await f.core.store.json(state.candidate), new Map(), true);
  assert.ok(pair.members.some(member => member.result.outcome === 'UNAVAILABLE'));
  assert.equal(pair.outcome, 'FAIL', 'The peer FAIL makes the pair FAIL beside the UNAVAILABLE member');
  await assert.rejects(waive(f, 'waive-unavailable-accept', [findingId], ['accept']), /Required review proof is missing/);
  await waive(f, 'waive-unavailable', [findingId]);
  const review = await outcome(f);
  assert.equal(review.satisfied, false);
  assert.equal(review.exception, null);
  await assert.rejects(f.request('milestone.pass', { name: 'acceptance' }, 'acceptance'));
});

test('a findings-scoped review waiver never covers a missing reviewer', async t => {
  const f = await fixture(t);
  await candidate(f, 'SLICE', f.base);
  await f.request('gate.execute', { gates: ['dependency-scan'] }, 'dependency-scan');
  await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'Offline fixture', scope: 'Constant export' },
    checks: [{ repository: 'app', command: process.execPath, args: ['--input-type=module', '-e', "import { answer } from './app.js'; if(answer !== 41) process.exit(1)"], purpose: 'Verify fixture export' }],
  } }, 'verify');
  await f.request('review.select', selection(), 'select');
  await f.request('candidate.ready', {}, 'ready');
  pairedAdapters(f, { blocking: ['codex'] });
  const selected = (await f.core.state()).state.reviewerSelection;
  // Only one selected perspective ever runs: the other has no current result.
  const only = await f.request('gate.execute', { gates: ['review'], configuration: { provider: 'codex', model: 'fixture', reviewerSelection: selected.event } }, 'codex-only');
  const findingId = (await f.core.store.json(only.event.payload.results[0])).findings[0].id;
  await assert.rejects(waive(f, 'waive-missing-accept', [findingId], ['accept']), /Required review proof is missing/);
  await waive(f, 'waive-missing', [findingId]);
  const review = await outcome(f);
  assert.equal(review.satisfied, false);
  assert.equal(review.exception, null);
});
