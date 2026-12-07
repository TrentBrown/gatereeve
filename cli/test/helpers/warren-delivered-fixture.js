// The delivered-PR Warren operator fixture shared by coordinator tests: a
// workflow with one governed delivered PR and controllable observers.
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../../plugin-src/shared/resources/storage/run-stores.js';
import { reconcileWarrenDelivery } from '../../../plugin-src/shared/resources/protocol/current/warren-delivery-host.js';
import { WarrenLifecycle, workflowAdmission } from '../../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';

export const human = { kind:'human-confirmed', instruction:'Admit this bounded test workflow.', context:'Test fixture only' };
export const hash = text => identity(text);
export const admission = (allowance=2, issueId='issue-one', featureId='tb-issue-'+issueId) => {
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
export const observe = id => ({instanceId:'playpen-fixture',projectId:'prj_fixture',runId:id});
export async function fixture(t) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-lifecycle-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}
export async function deliveredOperatorFixture(t, scenario){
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
  const {coordinateWarrenOperator,continueWarrenAfterTargetDrift,continueWarrenAfterCi,discoverWarrenHostedCi}=await import('../../../plugin-src/shared/resources/protocol/current/warren-operator.js');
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
  const run=(overrides={},options={})=>coordinateWarrenOperator({host,workflowId:id,policy,timeoutSeconds:2,...options}, {...io,...overrides});
  return {id,ledger,checkpoint,proof,pr,run,host,requests,calls,drafts,observeBlocked,io};
}
