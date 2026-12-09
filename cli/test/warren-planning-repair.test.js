import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,realpath,rm,writeFile,readFile,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture,human,evaluator } from './helpers/lightweight-fixture.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { WarrenLifecycle } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { exportWorkflowCheckpoint,retainWarrenCheckpoint } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { retainWarrenSourceBundle } from '../../plugin-src/shared/resources/protocol/current/warren-source-archive.js';
import { openCheckpointTransport } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-transport.js';
import { restoreWarrenWorkload,withWarrenCheckpointRuntime } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-runtime.js';
import { openWarrenReviewTransport } from '../../plugin-src/shared/resources/protocol/current/warren-review-transport.js';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';

// Planning review repair under a managed Warren workload (spec AC4, rubric R4;
// issue #135): the repair turn retains its own intent, and the host rebuilds
// its request from that intent alone.

async function warrenWorkload(t,shapes){
  const f=await fixture(t,{rigor:'full',integration:'main',release:'main',canonicalRemote:true});
  const mandate={goal:'Export the constant answer.',constraints:['Keep public export named answer.']};
  await f.request('run.set-dial',{dial:'autonomy',value:'goal',actor:'human',runId:'run-one',authority:human,reason:'Fixture only',mandate},'goal');
  await f.request('candidate.prepare',{repositories:[{alias:'app',base:f.base,head:f.base,target:f.base}],scope:'FEATURE',criteria:['R1']},'candidate');
  await f.request('candidate.ready',{},'ready');
  const store=f.core.store,options={runId:'run-one',storeId:store.resolved.origin.storeId,storeKey:store.resolved.storeKey};
  const stable={tracker:'github',host:'github.com',repositoryId:'repo-fixture',issueId:'review-fixture',number:1};
  const snapshot={stable,repository:'fixture/project',title:'Synthetic review only',body:'Fixture',state:'open',updatedAt:'2026-12-02T00:00:00Z'};
  const p={schemaVersion:1,kind:'gatereeve-issue-preparation',featureId:'feature',repository:'fixture/project',
    issue:{schemaVersion:1,stable,snapshot,snapshotId:identity(snapshot)},source:{branch:'feature',target:'main',base:f.base,head:f.base},
    authority:{runId:options.runId,store:{storeId:options.storeId,storeKey:options.storeKey},approvals:{design:identity('fixture'),spec:identity('fixture'),validation:{hash:identity('fixture')}}},
    artifacts:Object.fromEntries(['design.md','spec.md','issue-preparation.json'].map(name=>[name,{hash:identity(name)}]))};
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-review-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const ledger=new WarrenLifecycle(join(root,'ledger'));t.after(()=>ledger.close());
  const {workflowId}=ledger.registerVerified({preparation:{...p,preparationId:identity(p)},warren:{instanceId:'test',projectId:'prj_fixture'},
    package:{version:'0.1.0',digest:identity('package')},mandate,authority:human,continuationAllowance:0});
  await retainWarrenCheckpoint({ledger,root,workflowId,operationId:'seed',checkpoint:await exportWorkflowCheckpoint(store.area,options)});
  ledger.reserve(workflowId,'dispatch');ledger.observe(workflowId,'observed','dispatch',{instanceId:'test',projectId:'prj_fixture',runId:'run_fixture'});
  const writer={runId:'run_fixture',requestId:'dispatch'};
  const replica=join(root,'host-view');
  await git(f.repo,['worktree','add','--detach',replica,f.base]);
  t.after(async()=>{await git(f.repo,['worktree','remove',replica]).catch(()=>{})});
  const calls=evaluator(f),base=f.core.runtime.evaluator;
  let waiting=null,entered=null;
  const adapters=Object.fromEntries(['codex','claude-code'].map(provider=>[provider,{
    reportsSpawn:true,selfValidation:true,
    describe:async()=>({...await base.describe(),provider}),
    async runStage(request,hooks){
      const shape=shapes[request.stage.id];
      assert.notEqual(request.repositoryPath,f.repo);
      await hooks.onSpawn();
      if(waiting){
        entered();
        await new Promise((resolve,reject)=>hooks.signal.addEventListener('abort',()=>reject(Error('fixture cancelled')),{once:true}));
      }
      hooks.onPrompt?.('fixture exact prompt');
      hooks.onOutput?.(Buffer.from('fixture stream'));
      if(request.stage.id==='review'){
        assert.match(await readFile(join(request.repositoryPath,'repositories/app/app.js'),'utf8'),/answer/);
        assert.ok(request.selfValidation,'Native boundary retains the existing self-validation tool');
        assert.ok(await readFile(join(request.repositoryPath,'validation/context.json'),'utf8'));
        if(calls.length)assert.ok(request.input.history.length||request.input.historyIndex.total,'Prior review is carried forward');
      } else {
        assert.match(await readFile(join(request.repositoryPath,'requirements/spec.md'),'utf8'),/Acceptance Criteria/);
      }
      const result=await base.runStage(request);
      if(request.input.mandate){
        if(request.stage.id==='planning-review')result.output.mandateAssessment={outcome:'PASS',evidence:'Fixture mandate proof'};
        else for(const row of result.output.verdicts)row.mandateAssessment={outcome:'PASS',evidence:'Fixture mandate proof'};
      }
      if(shape)result.output=shape(result.output,request)??result.output;
      result.receipt.isolation.selfValidation=Boolean(request.selfValidation);
      result.receipt.provider.id=provider;
      result.receipt.provider.contextId=provider+'-independent-fixture';
      result.receipt.digests.output=sha256Digest(result.output);
      return result;
    }
  }]));
  const sourceRoot=join(root,'sources');await mkdir(sourceRoot,{mode:0o700});
  const cp=await openCheckpointTransport({ledger,root,workflowId,writer,retainSource:({candidateRef,candidate})=>retainWarrenSourceBundle({
    root:sourceRoot,workflowId,candidateRef,candidate,repository:{alias:'app',path:replica,remote:'origin'},
    repositoryKey:'github.com/fixture/project',featureId:'feature'
  })});
  const reviewRoot=join(root,'reviews');await mkdir(reviewRoot,{mode:0o700});
  const review=await openWarrenReviewTransport({ledger,root:reviewRoot,workflowId,writer,repository:{alias:'app',path:replica,remote:'origin'},
    adapters,workloadRoot:f.repo});
  t.after(async()=>{await review.close();await cp.close()});
  const leasePath=join(root,'checkpoint.json'),reviewLeasePath=join(root,'review.json'),localRoot=join(root,'workload-store');
  await writeFile(leasePath,JSON.stringify({lease:cp.lease,options}),{mode:0o600});
  await writeFile(reviewLeasePath,JSON.stringify(review.lease),{mode:0o600});
  await restoreWarrenWorkload({leasePath,root:localRoot});
  const scoped={leasePath,reviewLeasePath,root:localRoot};
  const call=(operation,input,operationId)=>withWarrenCheckpointRuntime(scoped,{gh:f.core.runtime.gh},operation,async runtime=>{
    const core=await CurrentCore.at(f.context,runtime,{mode:'write'});
    return core.execute({operation,input,operationId});
  });
  const current=()=>new CurrentStore(ledger.status(workflowId).lifecycle.checkpoint.directory,ledger.status(workflowId).lifecycle.checkpoint.directory);
  const send=(payload,token=review.lease.token)=>fetch(review.lease.endpoint,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(payload)});
  const inWorkload=(operation,work)=>withWarrenCheckpointRuntime(scoped,{gh:f.core.runtime.gh},operation,async runtime=>work(await CurrentCore.at(f.context,runtime,{mode:'write'})));
  return {f,calls,call,current,send,inWorkload};
}

const intents=async w=>(await w.current().events('run-one')).filter(row=>row.type==='WARREN_REVIEW_INTENT'&&row.payload.kind==='planning-review');

test('R4: a workload planning repair retains a repair intent the host rebuilds and executes; tampered and duplicate intents are refused',async t=>{
  let planningCalls=0;
  const w=await warrenWorkload(t,{'planning-review':(output,request)=>{
    planningCalls++;
    if(!request.input.repair)return {...output,findings:[{id:'P1',document:'requirements/spec.md',evidence:'',blocking:false,severity:'low',
      failureScenario:'A reader -> no effect',classId:'wording',classStatement:'Wording.'}]};
    return {...output,findings:[{id:'P1',document:'requirements/spec.md',evidence:'Supplied evidence.',blocking:false,severity:'low',
      failureScenario:'A reader -> no effect',classId:'wording',classStatement:'Wording.'}]};
  }});
  const planned=await w.call('planning.review',{artifact:'spec',configuration:{provider:'claude-code',model:'fixture'}},'native-plan');
  assert.equal(planned.event.type,'PLANNING_REVIEWED');
  assert.equal(planningCalls,2,'the host ran the review and one repair turn');
  const rows=await intents(w);
  assert.equal(rows.length,2);
  const [initial,repair]=rows;
  assert.equal(Object.hasOwn(initial.payload,'attempt'),false,'an initial intent carries no attempt, as before');
  assert.equal(repair.payload.attempt,'repair');
  assert.equal(repair.payload.operationId,initial.payload.operationId);
  for(const key of ['provider','model','reasoningEffort','timeoutSeconds','subject','documents','artifact'])assert.deepEqual(repair.payload[key],initial.payload[key],key);
  assert.equal(repair.payload.repair.original.findings[0].evidence,'');
  assert.match(repair.payload.repair.diagnostic,/evidence/);
  const record=await w.current().json(planned.event.payload.result);
  assert.ok(record.repairOf);
  assert.equal(record.findings[0].evidence,'Supplied evidence.');
  // The completed repair intent replays on the host without a new launch.
  const replay=await w.send({schemaVersion:1,eventId:repair.hash,requestDigest:repair.payload.requestDigest});
  assert.equal(replay.status,200);
  assert.equal(planningCalls,2);
  // The host refuses a tampered repair intent and a duplicate for the same attempt.
  const forge=async(label,change)=>{
    const value=structuredClone(repair.payload);change(value);
    let event;
    await w.inWorkload('workflow-note',async core=>{
      const {state}=await core.state();
      event=(await core.append(state,'WARREN_REVIEW_INTENT',value,{id:'forged_'+label,hash:identity(value)})).event;
    });
    const response=await w.send({schemaVersion:1,eventId:event.hash,requestDigest:value.requestDigest});
    // The transport answers a refused reconstruction as unavailable, never run.
    assert.equal(response.status,200);
    return response.json();
  };
  const before=planningCalls;
  for(const [label,change,why] of [
    ['diagnostic',value=>{value.repair.diagnostic='A different diagnostic';value.operationId='other-op';},'an altered diagnostic no longer matches the retained digest'],
    ['original',value=>{value.repair.original.outcome='FAIL';value.operationId='other-op-2';},'an altered original no longer matches'],
    ['duplicate',()=>{},'a second intent for the same operation and attempt'],
  ]){
    const answer=await forge(label,change);
    assert.equal(answer.status,'unavailable',why);
    assert.equal(answer.launched,false,why);
  }
  assert.equal(planningCalls,before,'no refused intent launched a reviewer');
});

