import './helpers/private-scratch.js';
// Outside merges (issue #199; tb-lifecycle-gaps AC1, rubric R1):
// integration.reconcile records a PR merged outside GateReeve as ungoverned,
// and refuses, recording nothing, everything outside its failure model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outsideRun, mergeOnHost, mergedPr, publish, prepare, addRepository, pause, NUMBER } from './helpers/outside-merge-fixture.js';
import { branchWith } from './helpers/lightweight-fixture.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';

test('R1: a merged SLICE PR is recorded with every field; it is not acceptance, authorization or integration proof', async t => {
  const f = await outsideRun(t, { scope: 'SLICE', sliceDelivery: 'hosted' });
  const merge = await mergeOnHost(f.repo, { base: f.integration, head: f.head });
  publish(f.host, mergedPr({ repo: f.repo, head: f.head, merge, base: f.integration }));
  const { state } = await f.core.state();
  const recorded = await f.reconcile({}, 'reconcile');
  const { type, payload } = recorded.event;
  assert.equal(type, 'OUTSIDE_MERGE_RECORDED');
  assert.deepEqual({ ...payload, observedAt: undefined }, { repository: 'app', number: NUMBER, url: `https://github.com/fixture/project/pull/${NUMBER}`, headBranch: 'topic', headSha: f.head,
    baseBranch: f.integration, mergeCommit: merge, mergedAt: payload.mergedAt, candidate: state.candidate, candidateHead: 'equal', supersedes: null,
    delivery: { scope: 'SLICE', repositories: [{ alias: 'app', releaseBranch: f.release }] }, governed: false, reason: 'Merged on GitHub during an outage', observedAt: undefined });
  assert.ok(Number.isFinite(Date.parse(payload.observedAt)));
  // The record satisfies nothing GateReeve governs.
  const check = async name => (await f.request('milestone.check', { name })).missing.join('; ');
  assert.match(await check('acceptance'), /candidate readiness declaration|verification|review/u);
  const merging = await check('merge');
  assert.match(merging, /current human acceptance/u);
  assert.match(merging, /explicit merge authorization/u);
  assert.match(await check('completion'), /current human acceptance/u);
  assert.equal((await f.core.state()).state.integrations.app, undefined, 'no observed integration is recorded');
});

test('R1: the candidate relation is equal, contains or unrelated; a run with no candidate records none', async t => {
  for (const [relation, build] of [
    ['contains', async f => branchWith(f, 'topic', 'export const answer = 43;\n')],
    ['unrelated', async f => { await git(f.repo, ['checkout', '-B', 'topic', f.base]); return branchWith(f, 'topic', 'export const answer = 44;\n'); }],
  ]) {
    const f = await outsideRun(t);
    const head = await build(f);
    const merge = await mergeOnHost(f.repo, { base: f.release, head, squash: true });
    publish(f.host, mergedPr({ repo: f.repo, head, merge, base: f.release }));
    assert.equal((await f.reconcile({}, `reconcile-${relation}`)).event.payload.candidateHead, relation);
  }
  const none = await outsideRun(t, { pinned: false });
  const merge = await mergeOnHost(none.repo, { base: none.release, head: none.head });
  publish(none.host, mergedPr({ repo: none.repo, head: none.head, merge, base: none.release }));
  const { payload } = (await none.reconcile({}, 'reconcile-none')).event;
  assert.deepEqual([payload.candidate, payload.candidateHead, payload.delivery.scope], [null, null, null]);
});

test('R1: an ungoverned INTEGRATED record (no hostedChecks) is superseded; one with hostedChecks refuses', async t => {
  for (const hostedChecks of [undefined, { checks: 'none' }]) {
    const f = await outsideRun(t);
    const merge = await mergeOnHost(f.repo, { base: f.release, head: f.head });
    publish(f.host, mergedPr({ repo: f.repo, head: f.head, merge, base: f.release }));
    const { state } = await f.core.state();
    const observed = await f.core.append(state, 'INTEGRATED', { candidate: state.candidate, repository: 'app', branch: f.release, integrationSha: merge,
      receipt: state.candidate, ...(hostedChecks ? { hostedChecks } : {}) }, { id: `observe-${Boolean(hostedChecks)}`, hash: `sha256:${'d'.repeat(64)}` });
    if (hostedChecks) await assert.rejects(f.reconcile({}, 'governed'), /protected merge already integrated app/u);
    else assert.equal((await f.reconcile({}, 'supersede')).event.payload.supersedes, observed.event.hash);
  }
});

test('R1: every refusal names its condition and records nothing', async t => {
  const f = await outsideRun(t);
  const merge = await mergeOnHost(f.repo, { base: f.release, head: f.head });
  const good = mergedPr({ repo: f.repo, head: f.head, merge, base: f.release });
  const refuses = async (pr, pattern, input = {}) => {
    if (pr) publish(f.host, pr);
    await assert.rejects(f.reconcile(input), pattern);
    assert.equal((await f.events('OUTSIDE_MERGE_RECORDED')).length, 0);
  };
  await refuses({ ...good, state: 'OPEN', mergeCommit: null }, /is OPEN, not merged/u);
  await refuses({ ...good, mergeCommit: null }, /has no merge commit/u);
  await refuses({ ...good, headRefName: 'other' }, /from branch other, not app's current branch topic/u);
  await refuses({ ...good, isCrossRepository: true, headRepositoryOwner: { login: 'someone' } }, /comes from another repository \(someone\/project\)/u);
  await refuses({ ...good, baseRefName: 'develop' }, /merged into develop, which is not app's configured/u);
  await refuses({ ...good, baseRefName: f.integration }, new RegExp(`merged into ${f.integration}, but this FEATURE candidate delivers to ${f.release}`, 'u'));
  const stray = (await git(f.repo, ['commit-tree', `${f.head}^{tree}`, '-m', 'never pushed'])).trim();
  await refuses({ ...good, mergeCommit: { oid: stray } }, /merge commit .* is not on origin\/main/u);
  await refuses({ ...good, mergedAt: '2020-01-01T00:00:00Z' }, /merged at 2020-01-01T00:00:00Z, before this delivery \(run start at /u);
  await refuses(null, /Repository nope is not configured/u, { repository: 'nope' });
  await refuses(null, /needs the merged PR number/u, { number: 0 });
  await refuses(null, /accepts only repository, number and reason/u, { extra: true });
  // GitHub and Git failures refuse.
  publish(f.host, good);
  f.host.fail = 'HTTP 502: Bad Gateway';
  await refuses(null, /GitHub could not report PR #12: HTTP 502/u);
  f.host.fail = null;
  const real = f.core.runtime.git;
  f.core.runtime.git = async (root, args) => { if (args[0] === 'fetch' && String(args[2]).startsWith('refs/heads/')) throw Object.assign(new Error('fetch'), { stderr: 'fatal: unable to access host' }); return git(root, args); };
  await refuses(null, /Could not fetch main: fatal: unable to access host/u);
  f.core.runtime.git = async (root, args) => { if (args[0] === 'fetch' && String(args[2]).startsWith('refs/pull/')) throw Object.assign(new Error('fetch'), { stderr: "fatal: couldn't find remote ref" }); return git(root, args); };
  await refuses(null, /Could not fetch PR #12's head/u);
  f.core.runtime.git = real;
  // Paused, then a duplicate, then a complete run.
  await pause(f);
  await refuses(null, /The run is paused/u);
  await f.request('run.continue', { authority: { kind: 'human-confirmed', instruction: 'Continue.', context: 'Fixture' } }, 'continue');
  assert.equal((await f.reconcile({}, 'first')).event.type, 'OUTSIDE_MERGE_RECORDED');
  await assert.rejects(f.reconcile({}, 'again'), /The run is complete/u);
});

test('R1: a duplicate, an earlier delivery, a repository outside the candidate and a local SLICE refuse', async t => {
  const f = await outsideRun(t, { scope: 'SLICE', sliceDelivery: 'hosted' });
  const merge = await mergeOnHost(f.repo, { base: f.integration, head: f.head });
  publish(f.host, mergedPr({ repo: f.repo, head: f.head, merge, base: f.integration }));
  await f.reconcile({}, 'first');
  await assert.rejects(f.reconcile({}, 'duplicate'), /PR #12 of app is already reconciled/u);
  // A PR merged before this repository's last delivery record (the first outside record) is an earlier delivery.
  publish(f.host, mergedPr({ repo: f.repo, number: 13, head: f.head, merge, base: f.integration, mergedAt: new Date(Date.now() - 60_000).toISOString() }));
  await assert.rejects(f.reconcile({ number: 13 }, 'earlier'), /before this delivery \(last app delivery record at /u);
  const lib = await addRepository(f);
  await assert.rejects(f.reconcile({ repository: lib.alias }, 'outside-candidate'), /Repository lib is not one of the current candidate's repositories/u);
  // Local slice delivery pins the checked-out integration branch.
  const local = await outsideRun(t, { pinned: false, sliceDelivery: 'local' });
  await git(local.repo, ['checkout', '-B', local.integration, local.head]);
  await prepare(local, 'SLICE', [{ alias: 'app', repo: local.repo, head: local.head, base: local.base }]);
  await assert.rejects(local.reconcile({}, 'local'), /Local SLICE delivery uses slice.integrate/u);
  assert.equal((await local.events('OUTSIDE_MERGE_RECORDED')).length, 0);
});
