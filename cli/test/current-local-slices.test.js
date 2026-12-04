import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, gates, human, delegate } from './helpers/lightweight-fixture.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { evaluatorInstructions } from '../../plugin-src/shared/resources/protocol/current/execution.js';

const hostedFile = { '.github/workflows/ci.yml': 'name: CI\non: pull_request\njobs: {}\n' };
test('only core-pinned local SLICE changes CI planning instructions; hosted/FEATURE retain their contract', () => {
  const hosted = evaluatorInstructions({ scope: 'SLICE' });
  assert.match(hosted, /hosted CI jobs planned for after convergence must cover/);
  assert.equal(evaluatorInstructions({ scope: 'FEATURE', sliceDelivery: 'local' }), hosted);
  const local = evaluatorInstructions({ scope: 'SLICE', sliceDelivery: 'local' });
  assert.match(local, /Do not require runner\.validation\.ciRequiredChecks or a hosted run at this slice/);
  assert.doesNotMatch(local, /an absent or too narrow plan is an evidence finding/);
  assert.match(local, /focused tests of every changed source area/);
});
async function localFixture(t, { rigor = 'full', sliceDelivery = null, ...options } = {}) {
  const f = await fixture(t, { rigor, integration: 'topic', release: 'main', sliceDelivery, files: hostedFile, ...options });
  // Actual Git repository and bare backup remote are local fixtures. This
  // transport double reports the configured GitHub identity, while Git push
  // and ls-remote really operate on the fixture-only bare repo via insteadOf.
  f.core.runtime.git = async (root, args) => args[0] === 'remote' && args[1] === 'get-url'
    ? 'https://github.com/fixture/project.git\n' : git(root, args);
  f.gh.protection.topic = false;
  return f;
}
async function change(f, code) {
  await writeFile(join(f.repo, 'app.js'), code);
  await git(f.repo, ['add', 'app.js']); await git(f.repo, ['commit', '-m', 'local change']);
  return (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
}
async function prepare(f, base, head, suffix = '', scope = 'SLICE') {
  return f.request('candidate.prepare', { repositories: [{ alias: 'app', base, head }], scope, criteria: f.criteria }, `candidate-${suffix}`);
}
async function accept(f, suffix = '') {
  const { state } = await f.core.state();
  return f.request('human.decide', { kind: 'accept', subject: state.candidate.hash, authority: human, reason: 'Accept verified local slice', consequences: 'Checkpoint accepted' }, `accept-${suffix}`);
}
async function checkpoint(f, suffix = '') {
  const { state } = await f.core.state();
  return f.request('slice.integrate', { candidate: state.candidate.hash }, `integrate-${suffix}`);
}

test('new runs default to local, explicit hosted is retained, and historical STARTED without policy is hosted', async t => {
  for (const rigor of ['full','light']) {
    const f = await localFixture(t, { rigor });
    const { state, events } = await f.core.state();
    assert.equal(state.sliceDelivery, 'local');
    const legacy = structuredClone(events);
    delete legacy[0].payload.sliceDelivery;
    assert.equal(project(legacy).sliceDelivery, 'hosted');
    await assert.rejects(f.request('run.resume-current', { implementers: ['implementer-one'], sliceDelivery: 'hosted' }), /preserve the recorded slice delivery policy/);
    const hosted = await localFixture(t, { rigor, sliceDelivery: 'hosted' });
    assert.equal((await hosted.core.state()).state.sliceDelivery, 'hosted');
  }
});

test('two independently qualified local slices use the previous accepted commit and never need PR/hosted CI; final FEATURE still does', async t => {
  const f = await localFixture(t);
  const first = await change(f, 'export const answer = 42;\n');
  await prepare(f, f.base, first, 'one');
  await assert.rejects(checkpoint(f, 'missing'), /acceptance is blocked/);
  await gates(f, '-one');
  const check = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(check.allowed, true, check.missing.join('; '));
  await assert.rejects(checkpoint(f, 'no-authority'), /explicit candidate acceptance/);
  await accept(f, 'one');
  const result = await checkpoint(f, 'one');
  let { state } = await f.core.state();
  assert.equal(state.localSlices.length, 1);
  assert.equal(state.localSlices[0].repositories[0].head, first);
  const receipt = await f.core.store.json(state.localSlices[0].receipt);
  const shown = await f.request('slice.read', { checkpoint: state.localSlices[0].id });
  assert.deepEqual(shown.receipt, receipt);
  assert.ok(receipt.outcomes.find(row => row.id === 'review').reviews.length === 2);
  assert.equal(receipt.candidate.hash, state.localSlices[0].candidate.hash);
  assert.equal(result.event.type, 'LOCAL_SLICE_INTEGRATED');
  assert.equal((await checkpoint(f, 'one')).event.hash, result.event.hash);
  await assert.rejects(f.request('merge.prepare', { repository: 'app', number: 1 }), /local.*SLICE/i);
  assert.equal(f.gh.calls.length, 0);
  const second = await change(f, 'export const answer = 42; // second slice\n');
  await assert.rejects(prepare(f, f.base, second, 'stale-base'), /previous accepted checkpoint/);
  await prepare(f, first, second, 'two');
  await gates(f, '-two'); await accept(f, 'two'); await checkpoint(f, 'two');
  ({ state } = await f.core.state());
  assert.deepEqual(state.localSlices.map(row => row.repositories[0].head), [first,second]);
  assert.equal(state.localSlices[1].repositories[0].base, first);
  // Remote integration ref has not been changed by either local checkpoint.
  assert.match(await git(f.repo, ['ls-remote','origin','refs/heads/topic']), new RegExp(f.base));
  await prepare(f, f.base, second, 'feature', 'FEATURE');
  await gates(f, '-feature');
  const final = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(final.allowed, false);
  assert.match(final.missing.join('; '), /hosted CI.*exact candidate head/);
});

test('delivery resumption and direct operation replay refuse accepted checkpoints with missing proof', async t => {
  const f = await localFixture(t);
  const head = await change(f, 'export const answer = 42;\n');
  await prepare(f, f.base, head, 'resume'); await gates(f, '-resume'); await accept(f, 'resume');
  const integrated = await checkpoint(f, 'resume');
  const slice = (await f.core.state()).state.localSlices[0];
  const request = { checkpoint: slice.id, repository: 'app' };
  const tagged = await f.request('slice.tag', request, 'resume-tag');
  const backed = await f.request('slice.backup', { ...request, authority: human }, 'resume-backup');
  assert.equal((await checkpoint(f, 'resume')).event.hash, integrated.event.hash);
  assert.equal((await f.request('slice.tag', request, 'resume-tag')).event.hash, tagged.event.hash);
  assert.equal((await f.request('slice.backup', { ...request, authority: human }, 'resume-backup')).event.hash, backed.event.hash);
  const history = await f.request('database.history', { kind: 'integration' });
  assert.equal(history.length, 3);
  for (const event of [integrated.event, tagged.event, backed.event]) {
    const retained = history.find(row => row.id === event.hash);
    assert.ok(retained);
    assert.deepEqual(retained.body, { type: event.type, ...event.payload });
  }
  const intact = await f.request('delivery.resume', {}, 'resume-intact');
  assert.equal(intact.status, 'waiting');
  assert.equal(intact.checkpoint, slice.id);
  await rm(join(f.core.store.area, 'objects', slice.receipt.hash.slice(7)));
  const unavailable = await f.request('delivery.resume', {}, 'resume-unavailable');
  assert.equal(unavailable.status, 'needs-attention');
  assert.equal(unavailable.nextAction, 'slice.read');
  assert.match(unavailable.reason, /checkpoint evidence is unavailable/u);
  const proofError = /ENOENT|missing|object|retain|integrity/iu;
  await assert.rejects(checkpoint(f, 'resume'), proofError);
  await assert.rejects(f.request('slice.tag', request, 'resume-tag'), proofError);
  await assert.rejects(f.request('slice.backup', { ...request, authority: human }, 'resume-backup'), proofError);
  assert.equal((await f.request('database.history', { kind: 'integration' })).length, 3, 'historical observations remain; no new reference or passage');
});

test('candidate source changes, wrong scope and unauthorized directions refuse local integration', async t => {
  const f = await localFixture(t);
  const first = await change(f, 'export const answer = 42;\n');
  await prepare(f, f.base, first, 'one'); await gates(f,'-a'); await accept(f,'a');
  await change(f, 'export const answer = 43;\n');
  await assert.rejects(checkpoint(f,'changed'), /source changed/i);
  await git(f.repo, ['checkout','-b','development-local']);
  const other = (await git(f.repo, ['rev-parse','HEAD'])).trim();
  await assert.rejects(prepare(f, f.base, other, 'forbidden'), /feature\/integration branch/);
  assert.equal((await f.core.state()).state.localSlices.length, 0);
});

test('same-tree amended commit requires fresh exact local verification and paired review', async t => {
  const f = await localFixture(t);
  const head = await change(f, 'export const answer = 42;\n');
  await prepare(f, f.base, head, 'prior'); await gates(f, '-prior'); await accept(f, 'prior');
  await git(f.repo, ['commit', '--amend', '-m', 'same tree different commit']);
  const amended = (await git(f.repo, ['rev-parse','HEAD'])).trim();
  assert.notEqual(amended, head);
  assert.equal((await git(f.repo, ['rev-parse', `${head}^{tree}`])).trim(), (await git(f.repo, ['rev-parse', `${amended}^{tree}`])).trim());
  await prepare(f, f.base, amended, 'amended'); await f.request('candidate.ready');
  const check = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(check.allowed, false);
  assert.match(check.missing.join('; '), /verification|review/);
  await assert.rejects(checkpoint(f, 'amended'), /acceptance is blocked/);
  assert.equal((await f.core.state()).state.localSlices.length, 0);
});

test('delegate integrates locally with all required proof and protection, never into a release branch', async t => {
  const f = await localFixture(t, { rigor: 'light' });
  const head = await change(f, 'export const answer = 42;\n');
  await prepare(f, f.base, head, 'delegated'); await gates(f,'-d');
  await delegate(f);
  // Protection loss must refuse even though local proof qualifies.
  f.gh.protection.main = false;
  await assert.rejects(checkpoint(f,'lost'), /protection/);
  assert.equal((await f.core.state()).state.localSlices.length,0);
});

test('current delegated grant and protection qualify a local checkpoint without a hosted PR', async t => {
  const f = await localFixture(t, { rigor: 'light' });
  const head = await change(f, 'export const answer = 42;\n');
  await prepare(f, f.base, head, 'delegated'); await gates(f,'-delegated');
  await delegate(f);
  await checkpoint(f,'delegated');
  const {state} = await f.core.state();
  assert.equal(state.localSlices[0].authorization.kind,'delegated-evaluator');
  assert.equal(state.localSlices[0].repositories[0].head,head);
  assert.equal(f.gh.calls.length,0);
});

test('annotated tag and explicit backup identify exact accepted SHA, refuse unaccepted/protected destinations', async t => {
  const f = await localFixture(t);
  const head = await change(f,'export const answer = 42;\n');
  await prepare(f,f.base,head,'ref');
  await assert.rejects(f.request('slice.tag',{checkpoint:'sha256:'+'a'.repeat(64),repository:'app'}), /accepted local slice/);
  await gates(f,'-ref'); await accept(f,'ref'); await checkpoint(f,'ref');
  const slice = (await f.core.state()).state.localSlices[0];
  const request = {checkpoint:slice.id,repository:'app'};
  const tagged = await f.request('slice.tag',request,'tag');
  const {ref}=tagged.event.payload;
  assert.equal((await git(f.repo,['cat-file','-t',ref])).trim(),'tag');
  assert.equal((await git(f.repo,['rev-parse',`${ref}^{commit}`])).trim(),head);
  assert.equal((await f.request('slice.tag',request,'tag')).event.hash,tagged.event.hash);
  await assert.rejects(f.request('slice.backup',request), /human authority/i);
  f.gh.protection.topic=true;
  await assert.rejects(f.request('slice.backup',{...request,authority:human},'protected'), /protected or unverified/);
  f.gh.protection.topic=false;
  // An absent branch has no verifiable protection state. Do not attempt to
  // create it even when the caller has explicit authority to back up.
  await git(f.root, ['--git-dir', join(f.root, 'host.git'), 'update-ref', '-d', 'refs/heads/topic']);
  await assert.rejects(f.request('slice.backup',{...request,authority:human},'absent'), /protection is unverified/);
  assert.equal((await git(f.repo,['ls-remote','origin','refs/heads/topic'])).trim(),'');
  await git(f.root, ['--git-dir', join(f.root, 'host.git'), 'update-ref', 'refs/heads/topic', f.base]);
  const originalGit = f.core.runtime.git;
  let lost = true;
  f.core.runtime.git = async (root,args) => {
    const result = await originalGit(root,args);
    if (args[0] === 'push' && lost) { lost = false; throw new Error('Fixture lost response after successful push'); }
    return result;
  };
  await assert.rejects(f.request('slice.backup',{...request,authority:human},'backup'), /lost response/);
  assert.equal((await f.core.state()).state.localSliceReferences.filter(row=>row.kind==='backup').length,0);
  const backed=await f.request('slice.backup',{...request,authority:human},'backup');
  assert.equal(backed.event.payload.head,head);
  assert.match(await git(f.repo,['ls-remote','origin','refs/heads/topic']),new RegExp(head));
  assert.match(await git(f.repo,['ls-remote','origin','refs/heads/main']),new RegExp(f.base));
  assert.equal((await f.request('slice.backup',{...request,authority:human},'backup')).event.hash,backed.event.hash);
});

test('managed full-feature handoff permits exact local convergence only; hosted CI remains mandatory for acceptance',async t=>{
  let f=await localFixture(t);
  const mandate={goal:'One fixture feature',constraints:['No merge']};
  await f.request('run.set-dial',{dial:'autonomy',value:'goal',actor:'human',runId:'run-one',authority:human,reason:'Fixture grant',mandate},'goal');
  let head=await change(f,'export const answer = 42;\n');
  await prepare(f,f.base,head,'handoff','FEATURE');
  await assert.rejects(f.request('warren.handoff',{},'outside'),/scoped admitted workload/);
  await gates(f,'-unplanned');
  f.core.runtime.warrenCheckpoint={flush:async()=>{}};
  f.core.runtime.warrenReview={}; // Handoff policy fixture, not a real transport receipt.
  await assert.rejects(f.request('warren.handoff',{},'unplanned'),error=>error.details?.missing.some(text=>text.includes('explicit hosted CI plan')));
  f=await localFixture(t);
  await f.request('run.set-dial',{dial:'autonomy',value:'goal',actor:'human',runId:'run-one',authority:human,reason:'Fixture grant',mandate},'goal');
  head=await change(f,'export const answer = 42;\n');
  await prepare(f,f.base,head,'handoff','FEATURE');
  await gates(f,'-planned',{ciRequiredChecks:['test']});
  f.core.runtime.warrenCheckpoint={flush:async()=>{}};f.core.runtime.warrenReview={retainBoundary:async()=>null}; // Local policy fixture only.
  const ordinary=await f.request('milestone.check',{name:'acceptance'});
  assert.equal(ordinary.allowed,false);
  assert.match(ordinary.missing.join('; '),/hosted CI.*exact candidate head/);
  const handoff=await f.request('warren.handoff',{},'handoff');
  assert.equal(handoff.event.type,'WARREN_DELIVERY_READY');
  assert.equal(handoff.event.payload.commit,head);
  assert.equal(handoff.event.payload.hostedCiPending,true);
  assert.equal(handoff.state.phase,'IMPLEMENTING');
  assert.equal(handoff.state.goalReady,null);
  assert.equal((await f.request('warren.handoff',{},'handoff')).event.hash,handoff.event.hash);
  const acceptance=await f.request('milestone.check',{name:'acceptance'});
  assert.equal(acceptance.allowed,false);
  assert.equal(f.gh.calls.length,0,'handoff never publishes or merges');
  // A content-identical new commit can ordinarily reuse dependency proof,
  // but the managed host requires an exact candidate runner result.
  await git(f.repo,['commit','--allow-empty','-m','New candidate identity']);
  const sameTreeHead=(await git(f.repo,['rev-parse','HEAD'])).trim();
  await prepare(f,f.base,sameTreeHead,'same-tree','FEATURE');
  await gates(f,'-same-tree',{ciRequiredChecks:['test'],skipDependencyScan:true});
  await assert.rejects(f.request('warren.handoff',{},'stale-scan'),
    error=>error.details?.missing.some(text=>text.includes('fresh exact-candidate dependency-scan')));
  await f.request('gate.execute',{gates:['dependency-scan']},'fresh-scan');
  assert.equal((await f.request('warren.handoff',{},'fresh-handoff')).event.payload.commit,sameTreeHead);
  // A new candidate invalidates the old exact handoff even if its operation ID is reused.
  const next=await change(f,'export const answer = 42; // changed after handoff\n');
  await prepare(f,f.base,next,'new','FEATURE');
  await assert.rejects(f.request('warren.handoff',{},'handoff'),/no longer current/);
});
