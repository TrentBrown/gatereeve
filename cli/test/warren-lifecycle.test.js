import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../plugin-src/shared/resources/storage/run-stores.js';
import { dispatchWarrenWorkflow,managedWarrenBootstrap } from '../../plugin-src/shared/resources/protocol/current/warren-controller.js';
import { reconcileWarrenDelivery } from '../../plugin-src/shared/resources/protocol/current/warren-delivery-host.js';
import { awaitWarrenDelivery } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-runtime.js';
import { openCheckpointTransport,checkpointTransportClient } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-transport.js';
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
test('only a new explicit human grant extends an exhausted workflow, without replacing admission or double-counting',async t=>{
  const root=await fixture(t),a=admission(0),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(a),{storeId,storeKey}=a.preparation.authority.store,runId=a.preparation.authority.runId;
  const generation={storeId,storeKey,runId,checkpointId:hash('initial'),transferId:hash('transfer'),directory:root,histories:{[runId]:[hash('start')]}};
  ledger.seedCheckpoint(id,'seed',generation);
  ledger.reserve(id,'initial');ledger.observe(id,'observe','initial',observe('run_1'));
  const grant={previousAllowance:0,newAllowance:1,checkpointId:generation.checkpointId,authority:human};
  assert.throws(()=>ledger.extendContinuationAllowance(id,'active',grant),/reconciled ended/);
  ledger.ended(id,'ended','run_1','failed');
  assert.equal(ledger.reserve(id,'exhausted',remedy()).state.phase,'parked');
  assert.throws(()=>ledger.extendContinuationAllowance(id,'agent',{...grant,authority:{...human,kind:'autonomous'}}),/human instruction/);
  assert.throws(()=>ledger.extendContinuationAllowance(id,'wrong-generation',{...grant,checkpointId:hash('stale')}),/current retained/);
  assert.throws(()=>ledger.extendContinuationAllowance(id,'invalid',{...grant,newAllowance:Infinity}),/finite/);
  const extended=ledger.extendContinuationAllowance(id,'grant',grant);
  assert.equal(extended.state.allowance,1);assert.equal(extended.state.phase,'workload-ended');
  assert.equal(ledger.status(id).admission.continuationAllowance,0);
  assert.equal(ledger.extendContinuationAllowance(id,'grant',grant).replayed,true);
  assert.throws(()=>ledger.extendContinuationAllowance(id,'second-grant',grant),/current retained/);
  ledger.reserve(id,'retry',remedy());ledger.observe(id,'retry-observed','retry',observe('run_2'));
  assert.equal(ledger.status(id).lifecycle.continuations,1);
  ledger.ended(id,'retry-ended','run_2','failed');ledger.cancel(id,'cancel',human);
  assert.throws(()=>ledger.extendContinuationAllowance(id,'after-cancel',{...grant,previousAllowance:1,newAllowance:2}),/reconciled ended/);
  assert.equal(ledger.status(id).lifecycle.continuationGrants.length,1);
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
test('operator cancels the exact live workload only after durable human cancellation latch',async t=>{
  const {cancelWarrenOperator}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const root=await fixture(t),a=admission(),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(a);
  ledger.reserve(id,'dispatch');ledger.observe(id,'observed','dispatch',observe('run_live'));
  const calls=[];
  const host={ledger,config:{...a.warren,package:a.package},client:{
    run:async(runId)=>({run:{id:runId,projectId:a.warren.projectId,deliveryMode:'governed',state:'running'}}),
    revokeDeliveryAuthorization:async(runId)=>{assert.equal(ledger.status(id).lifecycle.cancelled,true);calls.push(['revoke',runId]);},
    cancel:async(runId)=>{assert.equal(ledger.status(id).lifecycle.cancelled,true);calls.push(['cancel',runId]);},
    dispatch:()=>assert.fail('Cancel cannot dispatch')
  }};
  await assert.rejects(cancelWarrenOperator({host,workflowId:id,operationId:'agent',human:{...human,kind:'autonomous'}}),/human instruction/);
  const cancelled=await cancelWarrenOperator({host,workflowId:id,operationId:'human-cancel',human});
  assert.equal(cancelled.state.phase,'cancelled');
  assert.deepEqual(calls,[['revoke','run_live'],['cancel','run_live']]);
  assert.throws(()=>ledger.reserve(id,'later',remedy()),/cancelled/);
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

test('exact delivery intent freezes the current generation, and terminal delivery is not acceptance',async t=>{
  const root=await fixture(t),a=admission(),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(a);
  const {storeId,storeKey}=a.preparation.authority.store,runId=a.preparation.authority.runId;
  const writer={runId:'run_1',requestId:'dispatch'},first=hash('initial'),event=hash('handoff');
  const gen=(checkpoint,history)=>({storeId,storeKey,runId,checkpointId:hash(checkpoint),transferId:hash('transfer-'+checkpoint),
    directory:root,histories:{[runId]:history}});
  const seed=gen('seed',[first]),locked=gen('handoff',[first,event]);
  ledger.seedCheckpoint(id,'seed',seed);
  ledger.reserve(id,'dispatch');ledger.observe(id,'observe','dispatch',observe(writer.runId));
  const correlation={warrenRunId:writer.runId,storeId,storeKey,workflowRunId:runId,eventId:event,jobId:null,
    attemptId:null,candidateSha:'e'.repeat(40),gateOutcome:null,deliveryOutcome:null};
  ledger.publishCheckpoint(id,'publish',writer,seed.checkpointId,locked,[correlation]);
  const proof={schemaVersion:1,kind:'warren-qualified-local-handoff',workflowId:id,runId:writer.runId,
    checkpointId:locked.checkpointId,eventId:event,candidate:{hash:hash('feature')},commit:'e'.repeat(40),branch:a.preparation.source.branch,
    targetBranch:'main',target:a.preparation.source.base};
  const authorization={commit:proof.commit,branch:proof.branch,openPr:true,expectedRemoteSha:a.preparation.source.head};
  assert.throws(()=>ledger.reserveDelivery(id,'wrong-lease',writer,proof,{...authorization,expectedRemoteSha:'f'.repeat(40)}),/lease/);
  assert.throws(()=>ledger.reserveDelivery(id,'wrong-event',writer,{...proof,eventId:first},authorization),/exact qualified/);
  const transport=await openCheckpointTransport({ledger,root,workflowId:id,writer});
  t.after(()=>transport.close());
  const client=checkpointTransportClient(transport.lease);
  assert.equal(await client.delivery(),null);
  ledger.reserveDelivery(id,'reserve-delivery',writer,proof,authorization);
  assert.equal(await client.delivery(),null);
  assert.equal(ledger.reserveDelivery(id,'reserve-delivery',writer,proof,authorization).replayed,true);
  assert.throws(()=>ledger.publishCheckpoint(id,'late',writer,locked.checkpointId,gen('late',[first,event]),[]),/frozen/);
  const now='2026-12-02T23:00:00Z';
  const run={id:writer.runId,projectId:a.warren.projectId,state:'running',agentEndedAt:null,branch:proof.branch,
    deliveryMode:'governed',deliveryAuthorization:{...authorization,authorizedAt:now}};
  assert.throws(()=>ledger.acknowledgeDelivery(id,'bad-ack',writer,{...run,deliveryAuthorization:{...run.deliveryAuthorization,commit:'c'.repeat(40)}}),/exact live/);
  ledger.acknowledgeDelivery(id,'ack',writer,run);
  const expectedAck={eventId:event,commit:proof.commit,checkpointId:locked.checkpointId};
  assert.deepEqual(await client.delivery(),expectedAck);
  const leasePath=join(root,'lease.json');
  await writeFile(leasePath,JSON.stringify({lease:transport.lease,options:{runId,storeId,storeKey}}),{mode:0o600});
  assert.deepEqual(await awaitWarrenDelivery({leasePath,eventId:event,commit:proof.commit,timeoutSeconds:1}),expectedAck);
  await assert.rejects(awaitWarrenDelivery({leasePath,eventId:first,commit:proof.commit,timeoutSeconds:1}),/different handoff/);
  await assert.rejects(awaitWarrenDelivery({leasePath,eventId:event,commit:proof.commit,timeoutSeconds:1801}),/bounded/);
  const result={outcome:'delivered',branch:authorization.branch,commit:authorization.commit,tree:'c'.repeat(40),
    headAtFinalize:authorization.commit,headMatchesCommit:true,expectedRemoteSha:authorization.expectedRemoteSha,at:now};
  const terminal={...run,state:'succeeded',deliveryResult:result,reapedAt:now};
  const observed=await reconcileWarrenDelivery({ledger,workflowId:id,writer,client:{run:async()=>({run:terminal})}});
  assert.equal(observed.execution,'succeeded');
  // Reconcile a terminal observation again without depending on unrelated
  // mutable RunRow fields or a new dispatch.
  const replay=await reconcileWarrenDelivery({ledger,workflowId:id,writer,client:{run:async()=>({run:{...terminal,other:'changed'}})}});
  assert.equal(replay.delivery.result.outcome,'delivered');
  await assert.rejects(client.delivery(),/HTTP 409/);
  const state=ledger.status(id).lifecycle;
  assert.equal(state.phase,'workload-ended');
  assert.equal(state.workloads[0].delivery.result.outcome,'delivered');
  const ciEvent=hash('host-ci'),hostGeneration=gen('host',[first,event,ciEvent]);
  const ciCorrelation={...correlation,eventId:ciEvent,gateOutcome:'PASS'};
  assert.throws(()=>ledger.publishHostFinalCheckpoint(id,'host-wrong-proof',locked.checkpointId,{...proof,commit:'f'.repeat(40)},hostGeneration,[ciCorrelation]),/exact reaped/);
  assert.throws(()=>ledger.publishHostFinalCheckpoint(id,'host-rewrite',locked.checkpointId,proof,gen('bad',[event,first,ciEvent]),[ciCorrelation]),/rewrites/);
  const host=ledger.publishHostFinalCheckpoint(id,'host-ci',locked.checkpointId,proof,hostGeneration,[ciCorrelation]);
  assert.equal(host.state.hostFinalization.handoff,event);assert.equal(host.state.phase,'workload-ended');
  assert.throws(()=>ledger.publishHostFinalCheckpoint(id,'stale-host',locked.checkpointId,proof,hostGeneration,[ciCorrelation]),/changed concurrently/);
  assert.throws(()=>ledger.reserve(id,'unobserved-ci',remedy()),/retained completed failing/);
  const failedCi={kind:'warren-hosted-ci-observation',workflowId:id,checkpointId:proof.checkpointId,candidate:proof.candidate??{hash:hash('feature')},
    commit:proof.commit,pullRequest:{number:1,head:proof.commit,target:'main',state:'open'},run:'1',attempt:'1',ready:false,
    outcome:'not-qualified',blocker:'Required CI failed',observed:{status:'completed',conclusion:'failure',jobs:[{status:'completed',conclusion:'failure'}]}};
  ledger.recordHostedCi(id,'ci-observed',failedCi);
  const drift={kind:'warren-target-drift-observation',workflowId:id,checkpointId:hostGeneration.checkpointId,head:proof.commit,
    oldTarget:proof.target,newTarget:'d'.repeat(40),branch:'main',ancestry:{from:proof.target,to:'d'.repeat(40),ancestor:true}};
  assert.throws(()=>ledger.recordTargetDrift(id,'bad-drift',{...drift,ancestry:{...drift.ancestry,ancestor:false}}),/protected forward refresh/);
  assert.equal(ledger.recordTargetDrift(id,'drift',drift).state.targetDrifts.length,1);
  assert.equal(ledger.recordTargetDrift(id,'drift',drift).replayed,true);
  const pr={number:1,url:'https://github.com/'+a.preparation.repository+'/pull/1',head:proof.commit,target:'main',state:'open'};
  assert.throws(()=>ledger.recordPullRequest(id,'wrong-pr',writer.runId,{...pr,head:'f'.repeat(40)}),/exact governed/);
  assert.deepEqual(ledger.recordPullRequest(id,'actual-pr',writer.runId,pr).state.pullRequest,pr);

  const blocked={kind:'warren-blocked-draft',workflowId:id,checkpointId:hostGeneration.checkpointId,
    head:proof.commit,pr:1,url:'https://github.com/'+a.preparation.repository+'/pull/1',
    blockers:['Required CI failed'],draft:true,bodyDigest:hash('body')};
  assert.throws(()=>ledger.recordBlockedDraft(id,'wrong-block',{...blocked,head:'f'.repeat(40)}),/current exact/);
  ledger.recordBlockedDraft(id,'blocked',blocked);
  assert.equal(ledger.recordBlockedDraft(id,'blocked',blocked).replayed,true);
  assert.deepEqual(ledger.status(id).lifecycle.blockedDraft,blocked);

  const retry={...remedy(),failure:identity(failedCi)};
  ledger.reserve(id,'continue',retry);
  ledger.observe(id,'observe-2','continue',observe('run_2'));
  const writer2={runId:'run_2',requestId:'continue'},nextEvent=hash('next-handoff'),next=gen('next',[first,event,ciEvent,nextEvent]);
  const {warrenContinuationEvidence}=await import('../../plugin-src/shared/resources/protocol/current/warren-continuation-evidence.js');
  const evidence=warrenContinuationEvidence(ledger,id,writer2);
  assert.equal(evidence.ci.commit,proof.commit);assert.equal(evidence.activeRunId,writer2.runId);
  assert.throws(()=>warrenContinuationEvidence(ledger,id,writer),/exact active writer/);
  const nextTransport=await openCheckpointTransport({ledger,root,workflowId:id,writer:writer2});t.after(()=>nextTransport.close());
  assert.deepEqual(await checkpointTransportClient(nextTransport.lease).continuationEvidence(),evidence);

  ledger.publishCheckpoint(id,'publish-2',writer2,hostGeneration.checkpointId,next,[{...correlation,warrenRunId:writer2.runId,eventId:nextEvent}]);
  const proof2={...proof,runId:writer2.runId,checkpointId:next.checkpointId,eventId:nextEvent,commit:'f'.repeat(40)};
  const nextAuth={...authorization,commit:proof2.commit,expectedRemoteSha:authorization.commit};
  assert.throws(()=>ledger.reserveDelivery(id,'second-pr',writer2,proof2,nextAuth),/never open a second PR/);
  ledger.reserveDelivery(id,'reserve-2',writer2,proof2,{...nextAuth,openPr:false});
  ledger.cancel(id,'cancel-2',human);
  assert.throws(()=>ledger.acknowledgeDelivery(id,'ack-2',writer2,{...run,id:'run_2'}),/cancelled/);
});


test('verified whole-workflow dispatch uses fixed bootstrap and reconciles a dropped response without a second POST',async t=>{
  const root=await fixture(t),a=admission(),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const validation=workflowAdmission(a);
  const {workflowId}=ledger.registerVerified(a,{schemaVersion:1,kind:'warren-admission-proof',admissionId:validation.admissionId,
    preparationId:a.preparation.preparationId,native:{receipts:[
      {provider:'claude-code',result:{receipt:{provider:{id:'claude-code',model:'sonnet',reasoningEffort:'high'}}}},
      {provider:'codex',result:{receipt:{provider:{id:'codex',model:'gpt-6.2-sol',reasoningEffort:'high'}}}}
    ]}});
  const {storeId,storeKey}=a.preparation.authority.store,runId=a.preparation.authority.runId;
  ledger.seedCheckpoint(workflowId,'seed',{storeId,storeKey,runId,checkpointId:hash('seed'),transferId:hash('transfer'),
    directory:root,histories:{[runId]:[hash('initial')]}});
  const bootstrapConfig={nodePath:'/opt/node/bin/node',packageRoot:'/opt/gatereeve/package',leaseDirectory:'/opt/gatereeve/lease'};
  const prompt=managedWarrenBootstrap(bootstrapConfig);
  assert.match(prompt,/warren bootstrap/);assert.match(prompt,/await-delivery/);assert.match(prompt,/Do not directly push/);
  assert.throws(()=>managedWarrenBootstrap({...bootstrapConfig,nodePath:'/bin/node;bad'}),/trusted paths/);
  let count=0,row=null;
  const tracker={observeProtection:async()=>({name:'main',protected:true,sha:a.preparation.source.base}),
    observeBranch:async()=>a.preparation.source.head};
  const client={instance:async()=>({capabilities:{governedDelivery:true}}),
    project:async()=>({project:{id:a.warren.projectId,gitUrl:'https://github.com/example/project.git',defaultBranch:'main'}}),
    runs:async()=>row?[row]:[],run:async()=>({run:row}),
    dispatch:async request=>{
      count++;
      assert.ok(request.prompt.includes('"model":"sonnet"'));assert.ok(request.prompt.includes('"model":"gpt-6.2-sol"'));
      row={id:'run_fixture' ,projectId:request.project,prompt:request.prompt,ref:request.ref,baseCommit:request.baseCommit,
        branch:request.targetBranch,deliveryMode:'governed',state:'running'};
      throw Error('Fixture lost response');
    }};
  const options={ledger,workflowId,requestId:'dispatch',client,tracker,bootstrapConfig};
  await assert.rejects(dispatchWarrenWorkflow(options),/lost response/);
  assert.equal(ledger.status(workflowId).lifecycle.pending.requestId,'dispatch');
  const result=await dispatchWarrenWorkflow(options);
  assert.equal(result.state.active,'run_fixture');assert.equal(count,1);
});

test('different exact failed attempts with the same semantic failure class and retained source progress park',async t=>{
  const root=await fixture(t),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(admission(3));
  ledger.reserve(id,'initial');ledger.observe(id,'obs1','initial',observe('run_1'));ledger.ended(id,'done1','run_1','failed');
  const first={...remedy('exact-failure-one','same-tree'),failureClass:hash('same-job-and-step')};
  ledger.reserve(id,'continue1',first);ledger.observe(id,'obs2','continue1',observe('run_2'));ledger.ended(id,'done2','run_2','failed');
  const second={...remedy('exact-failure-two','same-tree'),failureClass:first.failureClass};
  assert.match(ledger.reserve(id,'continue2',second).state.blocker,/repeated failure/);
  assert.equal(ledger.status(id).lifecycle.continuations,1);
});
test('definitive HTTP validation rejection clears only a proven absent reserved dispatch, not its allowance',async t=>{
  const root=await fixture(t),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const {workflowId:id}=ledger.registerVerified(admission());
  ledger.reserve(id,'initial');
  assert.throws(()=>ledger.rejectDispatch(id,'uncertain','initial',{status:502,observedMatches:0}),/definitive/);
  assert.throws(()=>ledger.rejectDispatch(id,'present','initial',{status:400,observedMatches:1}),/definitive/);
  const result=ledger.rejectDispatch(id,'rejected','initial',{status:400,observedMatches:0});
  assert.equal(result.state.pending,null);assert.equal(result.state.phase,'admitted');assert.equal(result.state.continuations,0);
});
