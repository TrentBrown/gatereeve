import './helpers/private-scratch.js';
// Outside merges close the run or let it move on (issue #199;
// tb-lifecycle-gaps AC2, AC3; rubric R2, R3).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outsideRun, mergeOnHost, mergedPr, publish, prepare, addRepository, NUMBER } from './helpers/outside-merge-fixture.js';
import { deliveryStatus } from '../../plugin-src/shared/resources/protocol/current/delivery-guidance.js';
import { observeIntegration } from '../../plugin-src/shared/resources/protocol/current/actions.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';

const ENTRY = { cli: '/usr/local/bin/gatereeve', adapter: '/plugin/resources/protocol/plugin-adapter.js' };
const next = async f => (await deliveryStatus(f.core, await f.request('status'), { events: await f.events(), entry: ENTRY, cwd: f.repo })).next;
async function mergeAndReconcile(f, { repo = f.repo, head = f.head, base, number = NUMBER, alias = 'app', name = 'project' }, operationId) {
  const merge = await mergeOnHost(repo, { base, head, number });
  publish(f.host, mergedPr({ repo, head, merge, base, number, name }));
  return f.reconcile({ repository: alias, number }, operationId);
}
const after = (events, type, hash) => events.slice(events.findIndex(event => event.hash === hash) + 1).some(event => event.type === type);

test('R2, R3: a FEATURE outside merge closes the run: COMPLETE, ungoverned closure, cleanup, no completion milestone, reported everywhere', async t => {
  const f = await outsideRun(t);
  const recorded = await mergeAndReconcile(f, { base: f.release }, 'reconcile');
  const status = await f.request('status');
  assert.equal(status.phase, 'COMPLETE');
  assert.deepEqual({ ...status.closure, at: undefined }, { kind: 'outside-merge', governed: false, event: recorded.event.hash, at: undefined,
    merges: [{ repository: 'app', number: NUMBER, url: `https://github.com/fixture/project/pull/${NUMBER}`, event: recorded.event.hash }] });
  assert.deepEqual(status.outsideMerges.map(item => [item.repository, item.number, item.governed]), [['app', NUMBER, false]]);
  const events = await f.events();
  assert.ok(after(events, 'SOURCE_CLEANUP', recorded.event.hash), 'owned source cleanup runs as after completion');
  assert.equal(events.some(event => event.type === 'MILESTONE' && event.payload.name === 'completion'), false, 'no completion milestone');
  // Reporting: hosted next, the completion check and a completion attempt name the ungoverned closure.
  const step = await next(f);
  assert.equal(step.step, 'closed');
  assert.match(step.label ?? step.description ?? JSON.stringify(step), /Closed by an outside, ungoverned merge \(app PR #12\); no governed completion is recorded/u);
  const completion = await f.request('milestone.check', { name: 'completion' });
  assert.deepEqual([completion.allowed, completion.missing], [false, ['Closed by an outside, ungoverned merge (app PR #12); no governed completion is recorded.']]);
  await assert.rejects(f.request('milestone.pass', { name: 'completion' }, 'complete'), /Closed by an outside, ungoverned merge/u);
  // A closed run refuses later state changes as a complete run does.
  await assert.rejects(f.request('run.set-dial', { dial: 'rigor', value: 'full', actor: 'agent', reason: 'Later change' }, 'dial'), /after completion/u);
  assert.match((await f.request('milestone.check', { name: 'acceptance' })).missing.join('; '), /feature is complete/u);
  // The closure stays terminal: a later observation is refused, and a recorded one cannot reopen the run (review round 2).
  await assert.rejects(observeIntegration(f.core, { repository: 'app', branch: f.release }, { id: 'late-observe', hash: `sha256:${'a'.repeat(64)}` }), /closed through an outside, ungoverned merge/u);
  const { state } = await f.core.state();
  await f.core.append(state, 'INTEGRATED', { candidate: state.candidate, repository: 'app', branch: f.release, integrationSha: f.head, receipt: state.candidate }, { id: 'late-record', hash: `sha256:${'b'.repeat(64)}` });
  const later = await f.request('status');
  assert.deepEqual([later.phase, later.closure.event], ['COMPLETE', recorded.event.hash]);
});

test('R2: with no candidate, a release merge closes the run and an integration merge leaves next unchanged', async t => {
  const closes = await outsideRun(t, { pinned: false });
  await mergeAndReconcile(closes, { base: closes.release }, 'release');
  assert.equal((await closes.request('status')).phase, 'COMPLETE');
  const open = await outsideRun(t, { pinned: false });
  const before = (await next(open)).step;
  await mergeAndReconcile(open, { base: open.integration }, 'integration');
  const status = await open.request('status');
  assert.deepEqual([status.phase, status.closure ?? null, before, (await next(open)).step], ['IMPLEMENTING', null, 'prepare', 'prepare']);
});

test('R2: a SLICE outside merge moves on to the next slice, with distinct branches and with integration equal to release', async t => {
  for (const branches of [{}, { integration: 'main', release: 'main' }]) {
    const f = await outsideRun(t, { scope: 'SLICE', sliceDelivery: 'hosted', ...branches });
    // An open slice review scope (one counted round), as a reviewed slice has.
    const { state } = await f.core.state();
    await f.core.append(state, 'ROUND_COUNTED', { roundPolicy: { scope: 'slice', revision: state.candidate.hash, round: 1 }, candidate: state.candidate },
      { id: 'round-one', hash: `sha256:${'9'.repeat(64)}` });
    assert.ok((await f.request('status')).reviewScopes.slice);
    await mergeAndReconcile(f, { base: f.integration }, 'slice');
    const status = await f.request('status');
    assert.equal(status.closure ?? null, null, JSON.stringify(branches));
    assert.notEqual(status.phase, 'COMPLETE');
    // The slice's review scope is closed, as after a governed merge (review F2).
    assert.equal(status.reviewScopes.slice, undefined);
    assert.equal(status.reviewScopeHistory.at(-1)?.closed?.reason, 'integrated');
    const step = await next(f);
    assert.equal(step.step, 'next-slice', JSON.stringify(branches));
    // The next slice starts from the outside merge commit (review F1).
    const merge = status.outsideMerges.at(-1).mergeCommit;
    assert.ok(JSON.stringify(step.input ?? step.request ?? step.command).includes(merge), 'the next slice base is the outside merge commit');
    assert.equal(step.operation ?? step.request?.operation ?? 'candidate.prepare', 'candidate.prepare');
    assert.match(JSON.stringify(step.commands ?? step.command), /candidate|prepare/u);
  }
});

test('R2: an earlier candidate\'s outside merge does not count toward a later FEATURE delivery', async t => {
  const f = await outsideRun(t, { scope: 'SLICE', sliceDelivery: 'hosted' });
  await mergeAndReconcile(f, { base: f.integration }, 'slice');
  await prepare(f, 'FEATURE', undefined, 'candidate-feature');
  assert.equal((await f.request('status')).closure ?? null, null, 'the slice record belongs to the earlier candidate');
  await mergeAndReconcile(f, { base: f.release, number: 13 }, 'feature');
  assert.equal((await f.request('status')).phase, 'COMPLETE');
});

test('R2: two repositories: one outside stays open with it done; an ungoverned INTEGRATED does not close; the governed last merge closes and cleans up', async t => {
  const f = await outsideRun(t, { pinned: false });
  const lib = await addRepository(f);
  await prepare(f, 'FEATURE', [{ alias: 'app', repo: f.repo, head: f.head, base: f.base }, { alias: 'lib', repo: lib.repo, head: lib.head, base: lib.base }], 'candidate-two');
  // An open review scope stays open while one of the two repositories is still pending (review round 4).
  const counted = (await f.core.state()).state;
  await f.core.append(counted, 'ROUND_COUNTED', { roundPolicy: { scope: 'slice', revision: counted.candidate.hash, round: 1 }, candidate: counted.candidate }, { id: 'round-two-repos', hash: `sha256:${'8'.repeat(64)}` });
  // A published summary and a goal-ready record no longer describe the delivery once a PR merges outside (review round 3).
  const before = (await f.core.state()).state;
  const published = await f.core.append(before, 'REVIEW_PUBLISHED', { repository: 'lib', candidate: before.candidate.hash, number: NUMBER, head: lib.head, receiptDigest: 'sha256:' + 'e'.repeat(64) }, { id: 'published', hash: `sha256:${'c'.repeat(64)}` });
  await f.core.append(published.state, 'GOAL_READY', { candidate: before.candidate.hash, repository: 'lib', number: NUMBER, head: lib.head }, { id: 'goal-ready', hash: `sha256:${'d'.repeat(64)}` });
  assert.ok((await f.request('status')).goalReady);
  await mergeAndReconcile(f, { repo: lib.repo, head: lib.head, base: f.release, alias: 'lib', name: 'lib' }, 'lib');
  const invalidated = await f.request('status');
  assert.deepEqual([invalidated.goalReady, invalidated.publications], [null, []]);
  assert.ok(invalidated.reviewScopes.slice, 'the review scope stays open until every repository is merged');
  // One repository merged outside: the run stays open (per-repository steps:
  // current-delivery-guidance.test.js).
  assert.equal((await f.request('status')).closure ?? null, null);
  // Its checkout moves after the merge: next says to restore it, with the exact command (review round 2).
  await git(lib.repo, ['checkout', '-q', '--detach', lib.base]);
  const restore = await next(f);
  assert.deepEqual([restore.step, restore.commands], ['restore', [`git -C '${lib.repo}' checkout --detach ${lib.head}`]]);
  await git(lib.repo, ['checkout', '-q', '--detach', lib.head]);
  assert.notEqual((await next(f)).step, 'restore');
  // app merges on the host; an observation without hostedChecks is not governed and does not close.
  await mergeOnHost(f.repo, { base: f.release, head: f.head });
  const { state } = await f.core.state();
  await f.core.append(state, 'INTEGRATED', { candidate: state.candidate, repository: 'app', branch: f.release, integrationSha: f.head, receipt: state.candidate },
    { id: 'manual-observe', hash: `sha256:${'e'.repeat(64)}` });
  assert.equal((await f.request('status')).closure ?? null, null, 'an ungoverned INTEGRATED does not count');
  // The protected merge's own observation (with hostedChecks) completes the delivery and closes the run.
  const governed = await observeIntegration(f.core, { repository: 'app', branch: f.release, hostedChecks: { checks: 'none' } }, { id: 'governed-observe', hash: `sha256:${'f'.repeat(64)}` });
  const status = await f.request('status');
  assert.deepEqual([status.phase, status.closure.event, status.closure.governed], ['COMPLETE', governed.event.hash, false]);
  assert.ok(after(await f.events(), 'SOURCE_CLEANUP', governed.event.hash), 'cleanup runs after the governed closing merge');
});

test('R3: in an open two-repository run, status reports a superseded ungoverned integration as merged outside', async t => {
  const f = await outsideRun(t, { pinned: false });
  const lib = await addRepository(f);
  await prepare(f, 'FEATURE', [{ alias: 'app', repo: f.repo, head: f.head, base: f.base }, { alias: 'lib', repo: lib.repo, head: lib.head, base: lib.base }], 'candidate-two');
  const merge = await mergeOnHost(f.repo, { base: f.release, head: f.head });
  const { state } = await f.core.state();
  const observed = await f.core.append(state, 'INTEGRATED', { candidate: state.candidate, repository: 'app', branch: f.release, integrationSha: merge, receipt: state.candidate },
    { id: 'manual-observe', hash: `sha256:${'e'.repeat(64)}` });
  publish(f.host, mergedPr({ repo: f.repo, head: f.head, merge, base: f.release }));
  const recorded = await f.reconcile({}, 'supersede');
  const status = await f.request('status');
  assert.equal(status.closure ?? null, null, 'lib is not merged yet');
  assert.deepEqual([status.integrations.app.governed, status.integrations.app.supersededBy], [false, recorded.event.hash]);
  assert.deepEqual(status.outsideMerges.map(item => [item.repository, item.governed, item.supersedes]), [['app', false, observed.event.hash]]);
});
