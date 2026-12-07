import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { impliedPark } from '../../plugin-src/shared/resources/protocol/current/warren-sweep-notify.js';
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
  ledger.beginDispatch(id,'submit','initial');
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
    dispatch:async (request,_key,beforePost)=>{beforePost();
      count++;
      assert.ok(request.prompt.includes('"model":"sonnet"'));assert.ok(request.prompt.includes('"model":"gpt-6.2-sol"'));
      row={id:'run_fixture' ,projectId:request.project,prompt:request.prompt,ref:request.ref,baseCommit:request.baseCommit,
        branch:request.targetBranch,deliveryMode:'governed',state:'running'};
      throw Error('Fixture lost response');
    }};
  // The sandbox mount preflight (#249) has its own tests; these fixtures have no host clone.
  const options={ledger,workflowId,requestId:'dispatch',client,tracker,bootstrapConfig,mounts:async()=>{}};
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

// Fixture replaces only external Warren/GitHub observations. The operator,
// durable lifecycle ledger, reservation, replay, admission checks and dispatch
// binding are real. No external run or PR is created.
async function deliveredOperatorFixture(t, scenario){
  const root=await fixture(t),a=admission(0),ledger=new WarrenLifecycle(root);t.after(()=>ledger.close());
  const validation=workflowAdmission(a);
  const {workflowId:id}=ledger.registerVerified(a,{schemaVersion:1,kind:'warren-admission-proof',admissionId:validation.admissionId,
    preparationId:a.preparation.preparationId,native:{receipts:[
      {provider:'claude-code',result:{receipt:{provider:{id:'claude-code',model:'sonnet',reasoningEffort:'high'}}}},
      {provider:'codex',result:{receipt:{provider:{id:'codex',model:'gpt-6.2-sol',reasoningEffort:'high'}}}}
    ]}});
  const {storeId,storeKey}=a.preparation.authority.store,runId=a.preparation.authority.runId;
  const initial=hash('operator-initial'),eventId=hash('operator-handoff'),writer={runId:'run_delivered',requestId:'start'};
  const gen=(name,history)=>({storeId,storeKey,runId,checkpointId:hash(name),transferId:hash(name+'-transfer'),directory:root,histories:{[runId]:history}});
  const seed=gen('seed',[initial]),checkpoint=gen('local',[initial,eventId]);
  ledger.seedCheckpoint(id,'seed',seed);ledger.reserve(id,'start');ledger.observe(id,'observe','start',observe(writer.runId));
  ledger.publishCheckpoint(id,'publish',writer,seed.checkpointId,checkpoint,[{warrenRunId:writer.runId,storeId,storeKey,workflowRunId:runId,eventId,jobId:null,attemptId:null,candidateSha:'e'.repeat(40),gateOutcome:null,deliveryOutcome:null}]);
  const proof={schemaVersion:1,kind:'warren-qualified-local-handoff',workflowId:id,runId:writer.runId,checkpointId:checkpoint.checkpointId,eventId,candidate:{hash:hash('feature')},commit:'e'.repeat(40),branch:a.preparation.source.branch,targetBranch:'main',target:a.preparation.source.base};
  const authorization={commit:proof.commit,branch:proof.branch,openPr:true,expectedRemoteSha:a.preparation.source.head},now='2026-12-03T00:00:00Z';
  ledger.reserveDelivery(id,'authorize',writer,proof,authorization);
  const old={id:writer.runId,projectId:a.warren.projectId,branch:proof.branch,deliveryMode:'governed',state:'running',agentEndedAt:null,deliveryAuthorization:{...authorization,authorizedAt:now}};
  ledger.acknowledgeDelivery(id,'ack',writer,old);
  Object.assign(old,{state:'succeeded',reapedAt:now,deliveryResult:{outcome:'delivered',branch:proof.branch,commit:proof.commit,tree:'c'.repeat(40),headAtFinalize:proof.commit,headMatchesCommit:true,expectedRemoteSha:authorization.expectedRemoteSha,at:now}});
  await reconcileWarrenDelivery({ledger,workflowId:id,writer,client:{run:async()=>({run:old})}});
  const pr={number:2,url:'https://github.com/example/project/pull/2',head:proof.commit,target:'main',state:'open'};
  const failingJob={id:11,name:'Pilot tests',status:'completed',conclusion:'failure',steps:[{name:'Marker step',status:'completed',conclusion:'failure'}]};
  const individual={kind:'warren-hosted-ci-observation',workflowId:id,checkpointId:proof.checkpointId,candidate:proof.candidate,commit:proof.commit,pullRequest:pr,run:'1',attempt:'1',ready:false,outcome:'not-qualified',blocker:'Required CI failed',observed:{status:'completed',conclusion:'failure',jobs:[failingJob]}};
  const set={kind:'warren-hosted-ci-set',workflowId:id,checkpointId:proof.checkpointId,candidate:proof.candidate,commit:proof.commit,pullRequest:pr,ready:false,outcome:'not-qualified',blocker:'Required CI failed',pending:false,failed:[{run:'1',attempt:'1'}],uncovered:[],rows:[{run:'1',attempt:'1',jobs:[failingJob]}],checks:{checks:[{id:11,name:'Pilot tests',conclusion:'failure'}],statuses:[]}};
  const target=scenario==='target'?'d'.repeat(40):proof.target;
  const tracker={observeProtection:async()=>({name:'main',protected:true,sha:target}),observeBranch:async()=>proof.commit,
    observeFastForward:async(_repo,from,to)=>({from,to,ancestor:true})};
  const calls=[],rows=[old];
  const client={instance:async()=>({capabilities:{governedDelivery:true}}),project:async()=>({project:{id:a.warren.projectId,gitUrl:'https://github.com/example/project.git',defaultBranch:'main'}}),
    runs:async()=>rows,run:async runId=>({run:rows.find(row=>row.id===runId)}),
    dispatch:async (request,_key,beforePost)=>{beforePost();calls.push(request);const row={id:'run_continued',projectId:request.project,branch:proof.branch,ref:request.ref,baseCommit:request.baseCommit,prompt:request.prompt,state:'running',deliveryMode:'governed'};rows.push(row);return {run:row}}};
  const host={ledger,config:{...a.warren,package:a.package},client,tracker,mounts:async()=>{},
    bootstrapConfig:{nodePath:'/opt/node/bin/node',packageRoot:'/opt/gatereeve/package',leaseDirectory:'/opt/gatereeve/lease'}};
  const observeBlocked=async()=>({admission:ledger.status(id).admission,lifecycle:ledger.status(id).lifecycle,proof,pr,currentTarget:target});
  const observeSet=async()=>set,observeAttempt=async()=>individual,progress=async()=>hash('retained-source-progress');
  const {coordinateWarrenOperator,continueWarrenAfterTargetDrift,continueWarrenAfterCi,discoverWarrenHostedCi}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const requests=[],drafts=[];
  const io={observeBlocked,observeAttempt,observeSet,
    discover:options=>discoverWarrenHostedCi({...options,tracker},{observeDelivery:observeBlocked,observeSet}),
    continueTarget:options=>{requests.push(options.requestId);return continueWarrenAfterTargetDrift({...options,tracker},{observeBlocked,progress})},
    continueCi:options=>{requests.push(options.requestId);return continueWarrenAfterCi(options,{observeAttempt,observeSet,observeBlocked,progress})},
    serve:async()=>{const state=ledger.status(id).lifecycle,run=rows.at(-1);assert.equal(state.active,run.id);
      Object.assign(run,{state:'failed',reapedAt:now,deliveryAuthorization:null,deliveryResult:{outcome:'withheld',reason:'run_failed',commit:null,branch:proof.branch,at:now}});
      ledger.observeDelivery(id,'continuation-withheld',run.id,run);ledger.ended(id,'continuation-ended',run.id,'failed')},
    finalize:()=>assert.fail('No failed or drifted PR may be accepted'),
    publishBlocked:async({blockers})=>{const receipt={kind:'warren-blocked-draft',workflowId:id,checkpointId:ledger.status(id).lifecycle.checkpoint.checkpointId,head:proof.commit,pr:pr.number,url:pr.url,draft:true,blockers,bodyDigest:hash(blockers)};drafts.push(receipt);return receipt}};
  const policy={workflowId:id,failedJob:failingJob.name,failedStep:failingJob.steps[0].name,remedy:'Add readiness marker'};
  const run=(overrides={})=>coordinateWarrenOperator({host,workflowId:id,policy,timeoutSeconds:2}, {...io,...overrides});
  return {id,ledger,checkpoint,proof,pr,run,host,requests,calls,drafts,observeBlocked,io};
}

for(const scenario of ['ci','target'])test('automatic '+scenario+' park can resume after a new human allowance without replaying the exhausted reservation',async t=>{
  const f=await deliveredOperatorFixture(t,scenario);
  const blocked=await f.run();
  assert.equal(blocked.ready,false);assert.equal(blocked.blocker,'continuation allowance exhausted');
  assert.equal(f.ledger.status(f.id).lifecycle.continuations,0);assert.equal(f.calls.length,0);
  assert.equal(blocked.blockedDraft.head,f.proof.commit);
  f.ledger.extendContinuationAllowance(f.id,'operator-human-extend',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const recovered=await f.run();
  assert.equal(f.requests.length,2);assert.notEqual(f.requests[0],f.requests[1]);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].baseCommit,f.proof.commit);
  assert.equal(f.calls[0].targetBranch,f.proof.branch);assert.deepEqual(f.calls[0].delivery,{mode:'governed'});
  assert.equal(f.ledger.status(f.id).lifecycle.continuations,1);
  assert.equal(recovered.ready,false);assert.equal(recovered.blockedDraft.head,f.proof.commit);
  assert.equal(recovered.handback.runId,'run_continued');assert.equal(f.ledger.status(f.id).lifecycle.active,null);
});

test('delivered coordinator preserves exact existing draft and hands back on unavailable or pending hosted CI',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  const unavailable=await f.run({discover:async()=>{throw Error('Forge unavailable')}});
  assert.equal(unavailable.phase,'blocked-ci-unavailable');assert.equal(unavailable.blockedDraft.head,f.proof.commit);assert.equal(f.calls.length,0);
  const pending=await f.run({discover:async()=>({pending:true}),wait:async()=>new Promise(resolve=>setTimeout(resolve,2100))});
  assert.equal(pending.phase,'observation-timeout');assert.equal(pending.blockedDraft.head,f.proof.commit);
  assert.equal(f.calls.length,0);assert.equal(f.ledger.status(f.id).lifecycle.continuations,0);
});

test('delivered coordinator finalizes only a complete qualified hosted set and does not dispatch for unrelated failure',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  const red=await f.io.discover({host:f.host,workflowId:f.id});
  const unrelated={...red,checks:{checks:[...red.checks.checks,{id:99,name:'Unrelated external check',conclusion:'failure'}],statuses:[]}};
  const blocked=await f.run({discover:async()=>unrelated});
  assert.equal(blocked.phase,'blocked-ci');assert.equal(f.calls.length,0);
  // The handback keeps the phase, so the park sweep asks the CI question (#224 review CR8-1).
  const parked=f.ledger.status(f.id);assert.equal(parked.lifecycle.handback.phase,'blocked-ci');
  const green={...red,blocker:null,failed:[],rows:[{run:'1',attempt:'2',jobs:[{id:11,name:'Pilot tests',status:'completed',conclusion:'success'}]}],
    checks:{checks:[{id:11,name:'Pilot tests',conclusion:'success'}],statuses:[]},outcome:'observed-passing',scope:null};
  let finalized=0;
  const ready=await f.run({discover:async()=>green,finalize:async()=>{finalized++;return {ready:true,head:f.proof.commit}}});
  assert.deepEqual(ready,{ready:true,head:f.proof.commit});assert.equal(finalized,1);assert.equal(f.calls.length,0);
});

test('automatic CI remedy refuses a partial match among failed jobs or steps in the same run',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const red=await f.io.discover({host:f.host,workflowId:f.id}),individual=await f.io.observeAttempt();
  const job=individual.observed.jobs[0],other={...job,id:12,name:'Other required tests'};
  const multiple={...red,rows:[{...red.rows[0],jobs:[job,other]}],checks:{checks:[...red.checks.checks,{id:12,name:other.name,conclusion:'failure'}],statuses:[]}};
  const denied=await f.run({discover:async()=>multiple,observeAttempt:async()=>({...individual,observed:{...individual.observed,jobs:[job,other]}})});
  assert.equal(denied.phase,'blocked-ci');assert.equal(f.calls.length,0);assert.equal(f.requests.length,0);
  // A known failing job and step reach the park sweep as the CI question (#224 review CR8-1).
  const parked=f.ledger.status(f.id);assert.equal(parked.lifecycle.handback.phase,'blocked-ci');
  const implied=await impliedPark({deps:{checkpointPark:async()=>null}},f.id,parked.admission,parked.lifecycle);
  assert.equal(implied.cause,'ci');assert.equal(implied.reasonClass,'authority');assert.equal(implied.recommended.option,'remedy-ci');
  assert.deepEqual(parked.lifecycle.handback.ci,{failedJob:'Pilot tests',failedStep:'Marker step'});
  const extraStep={...job,steps:[...job.steps,{name:'Unrelated failed step',status:'completed',conclusion:'failure'}]};
  const steps=await f.run({discover:async()=>({...red,rows:[{...red.rows[0],jobs:[extraStep]}]}),observeAttempt:async()=>({...individual,observed:{...individual.observed,jobs:[extraStep]}})});
  assert.equal(steps.phase,'blocked-ci');assert.equal(f.calls.length,0);assert.equal(f.ledger.status(f.id).lifecycle.continuations,0);
});

test('automatic CI reobserves a stale later attempt and durably hands back an unavailable later observation',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const red=await f.io.discover({host:f.host,workflowId:f.id});
  const unavailable=await f.run({observeAttempt:async()=>{throw Error('Later forge observation unavailable')}});
  assert.equal(unavailable.phase,'blocked-ci-unavailable');assert.equal(unavailable.handback.runId,f.proof.runId);
  assert.equal(unavailable.blockedDraft.head,f.proof.commit);assert.equal(f.calls.length,0);
  const green={...red,blocker:null,failed:[],rows:[{run:'1',attempt:'2',jobs:[{id:11,name:'Pilot tests',status:'completed',conclusion:'success'}]}],
    checks:{checks:[{id:11,name:'Pilot tests',conclusion:'success'}],statuses:[]},outcome:'observed-passing',scope:null};
  let reads=0,attempts=0;
  const ready=await f.run({discover:async()=>++reads===1?red:green,continueCi:async()=>{attempts++;throw Error('Requested CI failure is not current on the complete exact-head inventory; reobserve before continuing')},wait:async()=>{},finalize:async()=>({ready:true})});
  assert.equal(ready.ready,true);assert.equal(reads,2);assert.equal(attempts,1);assert.equal(f.calls.length,0);
});

for(const scenario of ['ci','target'])test('ambiguous automatic '+scenario+' dispatch names its exact pending request and never redispatches',async t=>{
  const f=await deliveredOperatorFixture(t,scenario);f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const dispatch=f.host.client.dispatch;f.host.client.dispatch=async (...args)=>{await dispatch(...args);throw Error('Fixture response lost')};
  const pending=await f.run();assert.equal(pending.phase,'dispatch-pending');assert.equal(pending.pendingRequestId,f.requests[0]);
  assert.equal(f.calls.length,1);assert.equal(f.ledger.status(f.id).lifecycle.continuations,0);
  const again=await f.run();assert.equal(again.pendingRequestId,pending.pendingRequestId);assert.equal(f.calls.length,1);
});

test('cancel wins the durable reserve-to-POST gap without sending or spending allowance',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const dispatch=f.host.client.dispatch;
  f.host.client.dispatch=async (...args)=>{
    assert.equal(f.ledger.status(f.id).lifecycle.pending.submission,'reserved');
    f.ledger.cancel(f.id,'cancel-before-post',human);
    return dispatch(...args);
  };
  const stopped=await f.run();
  const state=f.ledger.status(f.id).lifecycle;
  assert.equal(stopped.phase,'cancelled');assert.equal(state.cancelled,true);
  assert.equal(state.pending,null);assert.equal(state.active,null);
  assert.equal(f.calls.length,0);assert.equal(state.continuations,0);
});

test('a claimed submission observed after cancellation is immediately revoked and cancelled',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const dispatch=f.host.client.dispatch,actions=[];
  f.host.client.dispatch=async (...args)=>{
    const response=await dispatch(...args);
    assert.equal(f.ledger.status(f.id).lifecycle.pending.submission,'submitted');
    f.ledger.cancel(f.id,'cancel-in-flight',human);
    return response;
  };
  f.host.client.revokeDeliveryAuthorization=async id=>{actions.push(['revoke',id]);};
  f.host.client.cancel=async id=>{actions.push(['cancel',id]);};
  const stopped=await f.run();
  assert.equal(stopped.phase,'cancelled');assert.equal(stopped.active,'run_continued');
  assert.equal(f.calls.length,1);
  assert(actions.some(a=>a[0]==='revoke'&&a[1]==='run_continued'));
  assert(actions.some(a=>a[0]==='cancel'&&a[1]==='run_continued'));
  assert.equal(f.ledger.status(f.id).lifecycle.cancelled,true);
  assert.equal(f.ledger.status(f.id).lifecycle.pending,null);
});

test('concurrent same-request continuation callers submit at most one POST',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  let arrivals=0,release;const barrier=new Promise(resolve=>{release=resolve});
  const inventory=f.host.client.runs;
  f.host.client.runs=async (...args)=>{
    const snapshot=await inventory(...args);
    if(++arrivals<=2){if(arrivals===2)release();await barrier;}
    return snapshot;
  };
  const request={host:f.host,workflowId:f.id,requestId:'same-request',run:'1',attempt:'1',remedy:'Add readiness marker'};
  const results=await Promise.allSettled([f.io.continueCi(request),f.io.continueCi(request)]);
  assert.equal(f.calls.length,1);assert.equal(f.ledger.status(f.id).lifecycle.continuations,1);
  assert(results.some(r=>r.status==='fulfilled'));
});

test('known-unsent exact request recovers after pre-POST interruption without a second intent',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;
  f.host.client.dispatch=async()=>{throw Error('Capability unavailable before claim')};
  const result=await f.run();
  assert.equal(result.phase,'dispatch-pending');
  const pending=f.ledger.status(f.id).lifecycle.pending;
  assert.equal(pending.submission,'reserved');assert.equal(f.calls.length,0);
  f.host.client.dispatch=send;
  const resumed=await f.run();
  assert.equal(f.calls.length,1);assert.equal(f.ledger.status(f.id).lifecycle.continuations,1);
  assert.equal(f.ledger.status(f.id).lifecycle.workloads.at(-1).requestId,pending.requestId);
  assert.equal(resumed.ready,false);
});

test('explicit cancel and resume of a known-unsent automatic request permits a fresh epoch',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;
  f.host.client.dispatch=async()=>{throw Error('Capability unavailable before claim')};
  await f.run();const pending=f.ledger.status(f.id).lifecycle.pending;
  f.ledger.cancel(f.id,'cancel-known-unsent',human);f.ledger.resume(f.id,'resume-known-unsent',human);
  f.host.client.dispatch=send;await f.run();
  assert.equal(f.calls.length,1);assert.notEqual(f.ledger.status(f.id).lifecycle.workloads.at(-1).requestId,pending.requestId);
  assert.equal(f.ledger.status(f.id).lifecycle.continuations,1);
});

test('recurring exact handback restores current blockers and draft receipt instead of replaying old status',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  const red=await f.io.discover({host:f.host,workflowId:f.id});
  const make=(id,name)=>({...red,blocker:name,checks:{checks:[...red.checks.checks,{id,name,conclusion:'failure'}],statuses:[]}});
  const a=make(91,'Unknown A'),b=make(92,'Unknown B');
  await f.run({discover:async()=>a});await f.run({discover:async()=>b});
  const again=await f.run({discover:async()=>a});
  const latest=f.ledger.status(f.id).lifecycle;
  assert.deepEqual(latest.handback,again.handback);
  assert.deepEqual(latest.blockedDraft,again.blockedDraft);
  assert.deepEqual(latest.handback.blockers,['Unknown A']);
  assert.equal(f.calls.length,0);
});

// #212 R14: green A, red B, green A on one delivered head records A as the
// latest set, keeps every observation, and repeats of the latest are no-ops.
test('a recurring hosted set becomes the latest observation again, with history kept and repeats idempotent',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  const red=await f.io.discover({host:f.host,workflowId:f.id});
  const greenA={...red,blocker:null,failed:[],rows:[{run:'1',attempt:'2',jobs:[{id:11,name:'Pilot tests',status:'completed',conclusion:'success'}]}],
    checks:{checks:[{id:11,name:'Pilot tests',conclusion:'success'}],statuses:[]},outcome:'observed-passing',scope:null};
  const redB={...red,checks:{checks:[...red.checks.checks,{id:92,name:'Unknown B',conclusion:'failure'}],statuses:[]},blocker:'Unknown B'};
  // Finalize records the same observation through its production helper
  // right after the coordinator did, within one pass.
  const {recordLatestHostedSet}=await import('../../plugin-src/shared/resources/protocol/current/warren-hosted-sets.js');
  const {finalizeWarrenHost}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {warrenRecordedStatus}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  // The production finalize records the same observation right after the
  // coordinator did, within one pass. Its later host steps are outside this
  // fixture, so it stops there; the recording has already happened.
  const stopped=[];
  const finalize=async()=>{
    const before=(f.ledger.status(f.id).lifecycle.hostedSets??[]).length;
    await finalizeWarrenHost({ledger:f.ledger,workflowId:f.id,client:f.host.client,tracker:f.host.tracker},{observeSet:async()=>structuredClone(greenA)})
      .catch(error=>stopped.push(error.message));
    assert.equal((f.ledger.status(f.id).lifecycle.hostedSets??[]).length,before,'Finalize records nothing new for the latest set');
    return {ready:true,head:f.proof.commit};
  };
  const sets=()=>f.ledger.status(f.id).lifecycle.hostedSets??[];
  assert.deepEqual(await f.run({discover:async()=>greenA,finalize}),{ready:true,head:f.proof.commit});
  assert.equal(sets().length,1,'The coordinator-then-finalize pair records one entry');
  await f.run({discover:async()=>redB});
  assert.equal(sets().length,2);
  assert.deepEqual(await f.run({discover:async()=>greenA,finalize}),{ready:true,head:f.proof.commit});
  assert.equal(sets().length,3,'The recurring set is appended, not replayed');
  assert.deepEqual(sets().map(row=>row.blocker),[null,'Unknown B',null]);
  assert.deepEqual(sets().at(-1).rows,greenA.rows);
  assert.equal(recordLatestHostedSet(f.ledger,f.id,structuredClone(greenA)).unchanged,true);
  assert.equal(sets().length,3,'Observing the current latest set again records nothing');
  // A longer alternation keeps appending: a set's position is part of its identity.
  await f.run({discover:async()=>redB});await f.run({discover:async()=>greenA,finalize});
  assert.equal(sets().length,5);assert.equal(sets().at(-1).blocker,null);
  // Finalize alone records a set that differs from the latest one.
  await f.run({discover:async()=>redB});assert.equal(sets().length,6);
  await finalizeWarrenHost({ledger:f.ledger,workflowId:f.id,client:f.host.client,tracker:f.host.tracker},{observeSet:async()=>structuredClone(greenA)})
    .catch(error=>stopped.push(error.message));
  assert.equal(sets().length,7,'Finalize appends the recurring set itself');assert.equal(sets().at(-1).blocker,null);
  // Explicit finalize calls alone, with no coordinator: green A, red B, green A.
  const explicit=observation=>finalizeWarrenHost({ledger:f.ledger,workflowId:f.id,client:f.host.client,tracker:f.host.tracker},{observeSet:async()=>structuredClone(observation)});
  const redFinal=await explicit(redB);
  assert.equal(redFinal.ready,false);assert.equal(sets().length,8,'A red set observed by finalize is recorded before it returns');assert.equal(sets().at(-1).blocker,'Unknown B');
  assert.equal((await explicit(redB)).ready,false);assert.equal(sets().length,8,'Repeating the red set records nothing');
  await explicit(greenA).catch(error=>stopped.push(error.message));
  assert.equal(sets().length,9);assert.equal(sets().at(-1).blocker,null);
  // A pending observation is not a completed set and is not recorded.
  assert.equal((await explicit({...redB,pending:true,blocker:'Pending'})).ready,false);assert.equal(sets().length,9);
  const status=await warrenRecordedStatus(f.ledger,f.id,{retainedState:async()=>({runId:'fixture',phase:'IMPLEMENTING',eventCount:1,candidate:null,localSlices:[],goalReady:null})});
  assert.deepEqual(status.workflow.latestHostedSet.rows,greenA.rows,'Status reports green A as the latest hosted set');
  assert.equal(stopped.length,5,'Each finalize pass reached its host steps after recording');
  // The fixture's checkpoint is not a real retained store, so finalize stops at
  // its next host step, reading that store, after recording the set.
  assert.ok(stopped.every(message=>message==='Current run is not initialized'),stopped.join('; '));
});

for(const explicit of [false,true])test('known-unsent CI intent is discarded when exact CI turns green ('+(explicit?'explicit retry':'coordinator')+')',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;f.host.client.dispatch=async()=>{throw Error('Unavailable before claim')};
  await f.run();const pending=f.ledger.status(f.id).lifecycle.pending;
  assert.equal(pending.submission,'reserved');
  const red=await f.io.observeSet();
  const green={...red,blocker:null,failed:[],rows:[{run:'1',attempt:'2',jobs:[{id:12,name:'Pilot tests',status:'completed',conclusion:'success'}]}],
    checks:{checks:[{id:12,name:'Pilot tests',conclusion:'success'}],statuses:[]},outcome:'observed-passing',ready:false};
  const observeSet=async options=>{assert.equal(options.allowKnownUnsent,pending.requestId);return green};
  f.host.client.dispatch=send;
  if(explicit){
    const {continueWarrenAfterCi}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
    await continueWarrenAfterCi({host:f.host,workflowId:f.id,requestId:pending.requestId,run:'1',attempt:'1',remedy:'Add readiness marker'},{observeSet,observeBlocked:f.observeBlocked});
  }else{
    const result=await f.run({observeSet,discover:async()=>green,finalize:async()=>({ready:true})});
    assert.equal(result.ready,true);
  }
  const state=f.ledger.status(f.id).lifecycle;
  assert.equal(state.pending,null);assert.equal(state.continuations,0);assert.equal(f.calls.length,0);
});

test('known-unsent target refresh is discarded when the target observation changes',async t=>{
  const f=await deliveredOperatorFixture(t,'target');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;f.host.client.dispatch=async()=>{throw Error('Unavailable before claim')};
  await f.run();const pending=f.ledger.status(f.id).lifecycle.pending;
  assert.equal(pending.submission,'reserved');f.host.client.dispatch=send;
  const {continueWarrenAfterTargetDrift}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  await continueWarrenAfterTargetDrift({host:f.host,workflowId:f.id,requestId:pending.requestId,tracker:f.host.tracker},{
    observeBlocked:async options=>{assert.equal(options.allowKnownUnsent,pending.requestId);return {...await f.observeBlocked(),currentTarget:f.proof.target}}});
  const state=f.ledger.status(f.id).lifecycle;
  assert.equal(state.pending,null);assert.equal(state.continuations,0);assert.equal(f.calls.length,0);
});

test('same core ready event clears each current handback but never a newer generation',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  const {clearWarrenReadyHandback}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const record=(id,blocker)=>f.ledger.recordHandback(f.id,id,{runId:f.proof.runId,checkpointId:f.checkpoint.checkpointId,blockers:[blocker]});
  const clear=state=>clearWarrenReadyHandback(f.ledger,f.id,state,hash('same-ready-event'),f.checkpoint.checkpointId,f.proof.commit);
  record('first-handback','CI failed');
  const first=f.ledger.status(f.id).lifecycle;clear(first);
  assert.equal(f.ledger.status(f.id).lifecycle.handback,null);
  record('second-handback','CI failed');
  const second=f.ledger.status(f.id).lifecycle;clear(second);
  assert.equal(f.ledger.status(f.id).lifecycle.handback,null);
  record('third-handback','CI failed');
  const third=f.ledger.status(f.id).lifecycle;record('fourth-handback','Other failure');
  assert.throws(()=>clear(third),/current exact core-ready generation/);
  assert.deepEqual(f.ledger.status(f.id).lifecycle.handback.blockers,['Other failure']);
});

test('known-unsent reservation stays unsent while fresh CI is pending',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;f.host.client.dispatch=async()=>{throw Error('Unavailable before claim')};
  await f.run();const pending=f.ledger.status(f.id).lifecycle.pending;
  f.host.client.dispatch=send;
  const red=await f.io.observeSet();
  const result=await f.run({observeSet:async()=>({...red,pending:true})});
  assert.equal(result.phase,'dispatch-pending');
  assert.deepEqual(f.ledger.status(f.id).lifecycle.pending,pending);
  assert.equal(f.calls.length,0);
});

test('reserved known-unsent CI is superseded by a changed protected release target',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;f.host.client.dispatch=async()=>{throw Error('Unavailable before claim')};
  await f.run();const pending=f.ledger.status(f.id).lifecycle.pending;
  f.host.client.dispatch=send;
  const {continueWarrenAfterCi}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  await continueWarrenAfterCi({host:f.host,workflowId:f.id,requestId:pending.requestId,run:'1',attempt:'1',remedy:'Add readiness marker'},{
    observeBlocked:async options=>{assert.equal(options.allowKnownUnsent,pending.requestId);return {...await f.observeBlocked(),currentTarget:'d'.repeat(40)}},
    observeSet:async()=>assert.fail('Old-target CI cannot be reobserved')});
  const state=f.ledger.status(f.id).lifecycle;
  assert.equal(state.pending,null);assert.equal(state.continuations,0);assert.equal(f.calls.length,0);
});

for(const explicit of [true,false])test('current multi-run failure keeps explicit unsent intent, not an automatic one ('+explicit+')',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;f.host.client.dispatch=async()=>{throw Error('Unavailable before claim')};
  const red=await f.io.observeSet(),other={run:'2',attempt:'1',jobs:[{...red.rows[0].jobs[0],id:12,name:'Other job'}]};
  const multiple={...red,failed:[...red.failed,{run:'2',attempt:'1'}],rows:[...red.rows,other],checks:{checks:[...red.checks.checks,{id:12,name:'Other job',conclusion:'failure'}],statuses:[]}};
  const {continueWarrenAfterCi}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const manual={host:f.host,workflowId:f.id,requestId:'manual-retry',run:'1',attempt:'1',remedy:'Add readiness marker'};
  const deps={observeAttempt:f.io.observeAttempt,observeSet:async()=>multiple,observeBlocked:f.observeBlocked,progress:async()=>hash('manual-progress')};
  if(explicit)await assert.rejects(continueWarrenAfterCi(manual,deps),/Unavailable before claim/);
  else await f.run();
  const pending=f.ledger.status(f.id).lifecycle.pending;assert.equal(pending.submission,'reserved');
  assert.equal(pending.continuation.ciTrigger,explicit?'explicit':'automatic');
  f.host.client.dispatch=send;
  // For an automatic intent, even entering the explicit resume route cannot
  // weaken the original stricter policy.
  await continueWarrenAfterCi({...manual,requestId:pending.requestId},deps);
  const state=f.ledger.status(f.id).lifecycle;
  assert.equal(state.pending,null);assert.equal(state.continuations,explicit?1:0);
  assert.equal(f.calls.length,explicit?1:0);
});

test('green exact CI finalizes an exhausted parked workflow without a new allowance or stale blocker',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  const blocked=await f.run();assert.equal(blocked.blocker,'continuation allowance exhausted');
  const red=await f.io.observeSet();
  const green={...red,blocker:null,failed:[],rows:[{run:'1',attempt:'2',jobs:[{id:12,name:'Pilot tests',status:'completed',conclusion:'success'}]}],
    checks:{checks:[{id:12,name:'Pilot tests',conclusion:'success'}],statuses:[]},outcome:'observed-passing'};
  const {clearWarrenReadyHandback}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const result=await f.run({discover:async()=>green,finalize:async()=>{
    clearWarrenReadyHandback(f.ledger,f.id,f.ledger.status(f.id).lifecycle,hash('ready-event'),f.checkpoint.checkpointId,f.proof.commit);
    return {ready:true};
  }});
  assert.equal(result.ready,true);
  const state=f.ledger.status(f.id).lifecycle;
  assert.equal(state.phase,'workload-ended');assert.equal(state.blocker,null);assert.equal(state.handback,null);assert.equal(state.blockedDraft,null);
  assert.equal(state.allowance,0);assert.equal(f.calls.length,0);
  assert.equal((await f.run({discover:async()=>green,finalize:async()=>({ready:true})})).ready,true);
});

test('a protected target change between CI revalidation and dispatch blocks the unsent POST',async t=>{
  const f=await deliveredOperatorFixture(t,'ci');
  f.ledger.extendContinuationAllowance(f.id,'grant',{previousAllowance:0,newAllowance:1,checkpointId:f.checkpoint.checkpointId,authority:human});
  const send=f.host.client.dispatch;f.host.client.dispatch=async()=>{throw Error('Unavailable before claim')};
  await f.run();const pending=f.ledger.status(f.id).lifecycle.pending;
  f.host.client.dispatch=send;
  const result=await f.run({observeSet:async()=>{
    f.host.tracker.observeProtection=async()=>({name:'main',protected:true,sha:'d'.repeat(40)});
    return f.io.observeSet();
  }});
  assert.equal(result.phase,'dispatch-pending');assert.match(result.blocker,/target changed/);
  assert.equal(f.ledger.status(f.id).lifecycle.pending.requestId,pending.requestId);assert.equal(f.calls.length,0);
});
