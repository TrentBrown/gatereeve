import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../plugin-src/shared/resources/storage/run-stores.js';
import { WarrenLifecycle, workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';

const human = { kind:'human-confirmed', instruction:'Admit this bounded test workflow.', context:'Test fixture only' };
const hash = text => identity(text);
const admission = (allowance=2, issueId='issue-one', featureId='tb-issue-'+issueId) => {
  const stable={tracker:'github',host:'github.com',repositoryId:'repo-one',issueId,number:1};
  const snapshot={stable,repository:'example/project',title:'Fixture',body:'Test',state:'open',updatedAt:'2026-12-02T00:00:00Z'};
  const p={schemaVersion:1,kind:'gatereeve-issue-preparation',featureId,repository:'example/project',
    issue:{schemaVersion:1,stable,snapshot,snapshotId:identity(snapshot)},
    source:{branch:featureId,target:'main',head:'a'.repeat(40),base:'b'.repeat(40)},
    artifacts:Object.fromEntries(['design.md','spec.md','issue-preparation.json'].map(name=>[name,{hash:hash(name),path:'docs/'+name,bytes:10}])),
    authority:{runId:'run-one',store:{storeId:'store-'+featureId,storeKey:storeKeyFor('github.com/example/project',featureId)},approvals:{design:hash('design'),spec:hash('spec'),validation:{hash:hash('validation')}}}};
  const preparation={...p,preparationId:identity(p)};
  return {preparation,warren:{instanceId:'playpen-fixture',projectId:'prj_fixture'},package:{version:'0.1.0',digest:hash('package')},
    mandate:{goal:'One fixture PR',constraints:['No merge']},authority:human,continuationAllowance:allowance};
};
const observe = id => ({instanceId:'playpen-fixture',projectId:'prj_fixture',runId:id});
const remedy = (failure='ci',progress='checkpoint',remediable=true) => ({failure:hash(failure),progress:hash(progress),remedy:'Changed bounded remedy',remediable});
async function fixture(t) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-lifecycle-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test('admission identity and finite allowance are pinned; no competing logical workflow for one issue',async t=>{
  const root=await fixture(t);const ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const a=admission();const initial=ledger.registerVerified(a);
  assert.equal(ledger.registerVerified(a).workflowId,initial.workflowId);
  assert.throws(()=>ledger.registerVerified(admission(3)),/different logical workflow/);
  assert.throws(()=>ledger.registerVerified(admission(2,'another-issue',a.preparation.featureId)),/another logical workflow/);
  assert.throws(()=>workflowAdmission({...a,continuationAllowance:Infinity}),/finite/);
  assert.throws(()=>workflowAdmission({...a,preparation:{...a.preparation,featureId:'wrong'}}),/does not match/);
});
test('lost dispatch response remains ambiguous across restart; same-operation replay is not new work',async t=>{
  const root=await fixture(t);let ledger=new WarrenLifecycle(root);
  const {workflowId:id}=ledger.registerVerified(admission());
  assert.equal(ledger.reserve(id,'dispatch-1').replayed,false);
  ledger.close();ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  assert.equal(ledger.reserve(id,'dispatch-1').replayed,true);
  assert.throws(()=>ledger.reserve(id,'dispatch-2'),/ambiguous/);
  assert.throws(()=>ledger.observe(id,'wrong-run','dispatch-1',{...observe('run_1'),projectId:'other'}),/does not match/);
  const first=ledger.observe(id,'observe-1','dispatch-1',observe('run_1'));
  assert.equal(first.state.active,'run_1');
  assert.equal(ledger.reserve(id,'dispatch-1').state.active,'run_1');
  assert.equal(ledger.status(id).lifecycle.workloads.length,1);
  assert.equal(ledger.observe(id,'observe-1','dispatch-1',observe('run_1')).replayed,true);
  assert.throws(()=>ledger.observe(id,'observe-1','dispatch-1',observe('run_2')),/reused/);
});
test('continuation allowance counts only observed distinct workload once, parks when exhausted',async t=>{
  const root=await fixture(t);const ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(admission(1));
  ledger.reserve(id,'initial');ledger.observe(id,'observe-1','initial',observe('run_1'));ledger.ended(id,'done-1','run_1','failed');
  ledger.reserve(id,'continue-1',remedy());
  assert.equal(ledger.status(id).lifecycle.continuations,0);
  ledger.observe(id,'observe-2','continue-1',observe('run_2'));
  ledger.observe(id,'observe-2','continue-1',observe('run_2'));
  assert.equal(ledger.status(id).lifecycle.continuations,1);
  ledger.ended(id,'done-2','run_2','failed');
  const parked=ledger.reserve(id,'continue-2',remedy('next','new'));
  assert.equal(parked.state.phase,'parked');assert.match(parked.state.blocker,/exhausted/);assert.equal(parked.state.pending,null);
});
test('non-remediable and no-progress failures park despite remaining allowance',async t=>{
  const root=await fixture(t);const ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(admission(5));
  ledger.reserve(id,'initial');ledger.observe(id,'observe-1','initial',observe('run_1'));ledger.ended(id,'done-1','run_1','failed');
  ledger.reserve(id,'continue-1',remedy());ledger.observe(id,'observe-2','continue-1',observe('run_2'));ledger.ended(id,'done-2','run_2','failed');
  const parked=ledger.reserve(id,'continue-2',remedy());
  assert.match(parked.state.blocker,/no retained progress|without retained progress/);
  assert.equal(parked.state.continuations,1);
  const other=ledger.registerVerified(admission(5,'other')).workflowId;
  ledger.reserve(other,'initial');ledger.observe(other,'observe-1','initial',observe('run_3'));ledger.ended(other,'done-1','run_3','failed');
  assert.match(ledger.reserve(other,'continue',remedy('external','checkpoint',false)).state.blocker,/non-remediable/);
});
test('cancellation wins pending dispatch race; no competing writer or resumed work until reconciled',async t=>{
  const root=await fixture(t);const ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(admission());
  ledger.reserve(id,'initial');
  ledger.cancel(id,'cancel',human);
  assert.throws(()=>ledger.reserve(id,'later'),/cancelled/);
  assert.throws(()=>ledger.resume(id,'resume-too-soon',human),/Reconcile/);
  assert.equal(ledger.observe(id,'observed','initial',observe('run_1')).state.phase,'cancelled');
  ledger.ended(id,'ended','run_1','cancelled');
  assert.equal(ledger.resume(id,'resume',human).state.phase,'workload-ended');
  assert.throws(()=>ledger.ended(id,'wrong-terminal','run_1','succeeded'),/does not match/);
});
test('versioned correlation retains distinct event and candidate identities without granting acceptance',async t=>{
  const root=await fixture(t);const a=admission();const ledger=new WarrenLifecycle(root);
  const {workflowId:id}=ledger.registerVerified(a);
  ledger.reserve(id,'initial');ledger.observe(id,'observe','initial',observe('run_1'));
  const record={warrenRunId:'run_1',storeId:a.preparation.authority.store.storeId,storeKey:a.preparation.authority.store.storeKey,
    workflowRunId:a.preparation.authority.runId,eventId:hash('event'),jobId:'job-one',attemptId:'attempt-one',candidateSha:'e'.repeat(40),
    gateOutcome:'PASS',deliveryOutcome:null};
  ledger.correlate(id,'correlate-1',record);
  ledger.correlate(id,'correlate-1',record);
  assert.throws(()=>ledger.correlate(id,'correlate-bad',{...record,storeId:'other'}),/same authoritative store/);
  assert.throws(()=>ledger.correlate(id,'correlate-conflict',{...record,gateOutcome:'FAIL'}),/different facts/);
  ledger.close();
  const readOnly=new WarrenLifecycle(root,{readOnly:true});t.after(()=>readOnly.close());
  const result=readOnly.status(id);
  assert.equal(result.correlation.length,1);
  assert.equal(result.correlation[0].schemaVersion,1);
  assert.equal(result.correlation[0].eventId,record.eventId);
  assert.equal(result.correlation[0].instanceId,'playpen-fixture');
  assert.equal(result.lifecycle.phase,'running'); // A projection cannot accept.
  assert.equal(result.lifecycle.workloads[0].execution,'active');
});
