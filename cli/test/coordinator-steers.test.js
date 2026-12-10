import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, human, openPr } from './helpers/lightweight-fixture.js';
import { prepared, pairedAdapters } from './helpers/paired-review-fixture.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { currentSnapshot } from '../../plugin-src/shared/resources/protocol/current/adapter.js';
import { agentDecisions } from '../../plugin-src/shared/resources/protocol/current/goal.js';

// Issue #267: host-recorded steers, the agent's assessment against the
// mandate, the reviewers seeing it, and acceptance blocked until settled.
const mandate = { goal: 'Export the constant answer.', constraints: [] };
const grant = f => f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one',
  authority: { ...human, instruction: 'Run run-one at goal.' }, reason: 'Unattended', mandate }, 'goal');
const snapshot = f => currentSnapshot(f.context, {}, { entryPoints: { adapter: 'adapter.js', cli: 'gatereeve' } });
const managed = f => new CurrentCore(f.context, f.core.store, { warrenCheckpoint: { flush: async () => {}, sourceBindings: [] }, warrenReview: {} });
const steer = (id, extra = {}) => ({ id, runId: 'run_abc', sentAt: '2026-12-08T10:00:00.000Z', principal: 'operator',
  sender: { kind: 'coordinator', coordinatorId: 'crd_0123456789ab', label: 'manager', verification: 'asserted' },
  kind: 'guidance', kindSource: 'declared', body: 'Prefer the smaller diff.', questionId: null, workflowId: null, runWorkflowId: null,
  priority: 'normal', disposition: 'delivered', messageId: 'msg_1', grantQuestionId: null, ...extra });
const observe = (f, steers, id = 'observe') => managed(f).execute({ operation: 'steer.observe', input: { runId: 'run_abc', steers }, operationId: id });
const question = { question: 'Grant the scope change a steer asked for?', reasonClass: 'external', options: [{ id: 'retry', label: 'Continue without it', consequences: 'Keeps the mandate.', authorizes: { kind: 'retry' } }], recommended: { option: 'retry', reason: 'Out of scope.' } };
const missing = async f => (await f.core.check('acceptance')).missing;

test('only the scoped managed workload records host steer records, validated, once each, and unchanged on replay', async t => {
  const f = await fixture(t);
  await assert.rejects(f.request('steer.observe', { runId: 'run_abc', steers: [steer('stc_0123456789ab')] }, 'local'), /only from the host of a scoped managed workload/u);
  for (const bad of [[steer('stc_bad'), /stc_ ID/u], [steer('stc_0123456789ab', { kind: 'chat' }), /known kind/u],
    [steer('stc_0123456789ab', { disposition: 'queued' }), /known kind, kind source and disposition/u], [steer('stc_0123456789ab', { body: '' }), /1 byte to 16 KiB/u],
    [steer('stc_0123456789ab', { body: 'x'.repeat(16 * 1024 + 1) }), /1 byte to 16 KiB/u], [steer('stc_0123456789ab', { body: 'a\u0000b' }), /without NUL/u],
    [steer('stc_0123456789ab', { sender: null }), /asserted sender/u], [steer('stc_0123456789ab', { runId: 'run_other' }), /belong to the named run/u]].entries())
    await assert.rejects(observe(f, [bad[1][0]], `bad-${bad[0]}`), bad[1][1]);
  await assert.rejects(observe(f, [steer('stc_0123456789ab'), steer('stc_0123456789ab')], 'dup'), /once each/u);
  await assert.rejects(managed(f).execute({ operation: 'steer.observe', input: { runId: 'run_abc', steers: Array(501).fill(steer('stc_0123456789ab')) }, operationId: 'many' }), /at most 500/u);
  const first = await observe(f, [steer('stc_0123456789ab'), steer('stc_1123456789ab', { disposition: 'refused', kind: 'scope-change' })]);
  assert.equal(first.event.type, 'STEERS_OBSERVED');
  assert.deepEqual((await f.core.state()).state.observedSteers.map(item => item.id), ['stc_0123456789ab', 'stc_1123456789ab']);
  assert.equal((await observe(f, [steer('stc_0123456789ab')], 'again')).event, null, 'a known record is not recorded twice');
  await assert.rejects(observe(f, [steer('stc_0123456789ab', { body: 'Changed.' })], 'changed'), /differs from its earlier host record/u);
});

test('steer.assess is goal-only, refuses unknown or undelivered steers and conflicts, and replays idempotently', async t => {
  const f = await fixture(t);
  await observe(f, [steer('stc_0123456789ab'), steer('stc_1123456789ab', { disposition: 'failed' }), steer('stc_2123456789ab', { kind: 'scope-change' })]);
  const assess = (input, id) => f.request('steer.assess', input, id);
  await assert.rejects(assess({ steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: 'Fits.' }, 'supervised'), /applies only to a goal run/u);
  await grant(f);
  await assert.rejects(assess({ steerId: 'stc_0123456789ab', assessment: 'maybe', reason: 'x' }, 'a1'), /in-mandate or scope-change/u);
  await assert.rejects(assess({ steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: '' }, 'a2'), /reason/u);
  await assert.rejects(assess({ steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: 'x', body: 'y' }, 'a3'), /exactly steerId, assessment and reason/u);
  await assert.rejects(assess({ steerId: 'stc_9123456789ab', assessment: 'in-mandate', reason: 'x' }, 'a4'), /was not observed/u);
  await assert.rejects(assess({ steerId: 'stc_1123456789ab', assessment: 'in-mandate', reason: 'x' }, 'a5'), /was failed, so it reached nobody/u);
  const recorded = await assess({ steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: 'A smaller diff stays inside the goal.' }, 'a6');
  assert.equal(recorded.event.payload.body, 'Prefer the smaller diff.', 'the body comes from the host record');
  assert.equal(recorded.event.payload.kind, 'guidance');
  assert.equal((await assess({ steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: 'A smaller diff stays inside the goal.' }, 'a7')).event, null);
  await assert.rejects(assess({ steerId: 'stc_0123456789ab', assessment: 'scope-change', reason: 'Changed my mind.' }, 'a8'), /already assessed differently/u);
  const delivered = await assess({ steerId: 'stc_2123456789ab', assessment: 'scope-change', reason: 'A delivered scope change is assessed too.' }, 'a9');
  assert.equal(delivered.event.payload.kind, 'scope-change');
});

test('an unassessed steer blocks acceptance with a steer step; a scope change blocks with a park step until a human continue', async t => {
  const f = await fixture(t);
  await grant(f);
  await observe(f, [steer('stc_0123456789ab'), steer('stc_1123456789ab', { body: 'Also add a CLI flag.' })]);
  assert.ok((await missing(f)).some(item => /steer: stc_0123456789ab \(guidance\) reached the workload and is not assessed/u.test(item)));
  let next = (await snapshot(f)).delivery.next;
  assert.equal(next.step, 'steer');
  assert.deepEqual(next.input, { steerId: 'stc_0123456789ab', assessment: '<in-mandate | scope-change>', reason: '<why>' });
  await f.request('steer.assess', { steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: 'Fits the goal.' }, 'a1');
  await f.request('steer.assess', { steerId: 'stc_1123456789ab', assessment: 'scope-change', reason: 'A CLI flag is outside the goal.' }, 'a2');
  assert.ok(!(await missing(f)).some(item => /stc_0123456789ab/u.test(item)), 'an in-mandate assessment settles its steer');
  assert.ok((await missing(f)).some(item => /steer: stc_1123456789ab asks for a scope change; it must not be applied: record goal.park/u.test(item)));
  next = (await snapshot(f)).delivery.next;
  assert.equal(next.step, 'park');
  assert.equal(next.operation, 'goal.park');
  openPr(f, 'topic', f.release, f.base, 'Blocked: steer stc_1123456789ab asks for a scope change.');
  await f.request('goal.park', { pr: { repository: 'app', number: 12 }, blockers: ['steer stc_1123456789ab asks for a scope change.'], evidence: ['Assessed scope-change.'], question }, 'park');
  assert.ok((await missing(f)).some(item => /the park waits for the human's answer and run.continue/u.test(item)));
  assert.equal((await snapshot(f)).delivery.next.step, 'parked');
  await f.request('run.continue', { authority: { ...human, instruction: 'Declined; carry on without it.' } }, 'continue');
  assert.ok(!(await missing(f)).some(item => /^steer:/u.test(item)), 'the human continue settles the scope change');
});

test('a new assessment makes earlier boundary reviews stop qualifying; the next pair sees it verbatim and the PR summary is unchanged', async t => {
  const f = await prepared(t, 'light', 'FEATURE');
  await git(f.repo, ['switch', '-c', f.integration, f.base]);
  await grant(f);
  await f.request('candidate.ready', {}, 'ready');
  const inputs = [];
  pairedAdapters(f);
  for (const adapter of Object.values(f.core.runtime.evaluators ?? {})) {
    const run = adapter.runStage.bind(adapter);
    adapter.runStage = async request => { inputs.push(request.input); return run(request); };
  }
  await f.request('review.execute', {}, 'reviews-1');
  const stale = /did not assess the current agent decision entries/u;
  assert.ok(!(await missing(f)).some(item => stale.test(item)));
  await observe(f, [steer('stc_0123456789ab')]);
  await f.request('steer.assess', { steerId: 'stc_0123456789ab', assessment: 'in-mandate', reason: 'Fits the goal.' }, 'assess');
  assert.ok((await missing(f)).some(item => stale.test(item)), 'the earlier pair no longer qualifies');
  await f.request('review.execute', {}, 'reviews-2');
  const latest = inputs.slice(-2);
  for (const input of latest) {
    const entry = input.agentDecisions.entries.find(item => item.file === 'warren-steers');
    assert.equal(entry.heading, 'Steer stc_0123456789ab (guidance, assessed in-mandate)');
    assert.match(entry.body, /Sender: coordinator crd_0123456789ab "manager" \(asserted\)/u);
    assert.match(entry.body, /Verbatim steer body:\nPrefer the smaller diff\.$/u);
  }
  assert.ok(!(await missing(f)).some(item => stale.test(item)), 'the new pair assessed it');
  const { state } = await f.core.state();
  assert.equal((await agentDecisions(f.home)).filter(item => item.file === 'warren-steers').length, 0, 'the document-only reader (publication) is unchanged');
  assert.equal((await agentDecisions(f.home, state)).filter(item => item.file === 'warren-steers').length, 1);
  openPr(f, f.integration, f.release, f.base);
  await f.request('review.publish', { repository: 'app', number: 12 }, 'publish');
  assert.doesNotMatch(f.gh.pr.body, /stc_0123456789ab/u, 'the published summary lists documents only');
});

test('steer records refuse an unknown kind source, malformed optional tags and a non-object sender', async t => {
  const f = await fixture(t);
  const cases = [[{ kindSource: 'guessed' }, /known kind, kind source and disposition/u], [{ questionId: 'q'.repeat(201) }, /Steer question must be null or 1-200/u],
    [{ workflowId: 42 }, /Steer workflow must be null or 1-200/u], [{ runWorkflowId: '' }, /Steer run workflow must be null or 1-200/u],
    [{ sender: ['coordinator'] }, /asserted sender/u], [{ runId: '' }, /stc_ ID and run ID/u]];
  for (const [index, [extra, pattern]] of cases.entries()) await assert.rejects(observe(f, [steer('stc_0123456789ab', extra)], `bad-${index}`), pattern);
  assert.equal((await f.core.state()).state.observedSteers.length, 0, 'nothing recorded');
});
