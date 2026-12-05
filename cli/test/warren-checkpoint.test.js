import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, realpath, rm, access, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentFixture } from './helpers/current-fixture.js';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { exportWorkflowCheckpoint, restoreWorkflowCheckpoint, retainWarrenCheckpoint } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { CurrentCore,project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { restoreWarrenWorkload, withWarrenCheckpointRuntime } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-runtime.js';
import { openCheckpointTransport, checkpointTransportClient } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-transport.js';
import { WarrenLifecycle } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';

const human={kind:'human-confirmed',instruction:'Fixture design approved',context:'Test only'};
async function setup(t,{github=false}={}) {
  const f=await currentFixture(t);
  if(github)await git(f.repo,['remote','add','origin','https://github.com/'+(typeof github==='string'?github:'example/project')]);
  const started=await f.request('run.start',{implementers:['fixture']},'checkpoint-start');
  assert.equal(started.ok,true,started.error?.message);
  await f.reopen();
  const store=f.core.store, active=await store.active();
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-checkpoint-host-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const options={runId:active.runId,storeId:store.resolved.origin.storeId,storeKey:store.resolved.storeKey};
  return {f,store,root,options};
}
async function approved(f,store) {
  const ref=await store.capture('design.md');
  const decided=await f.request('human.decide',{kind:'approve-design',subject:ref.hash,authority:human,reason:'Fixture design',consequences:'Specifying'},'checkpoint-design');
  assert.equal(decided.ok,true,decided.error?.message);
}
test('online backup preserves actual SQLite journal and content-addressed approval across a new generation',async t=>{
  const {f,store,root,options}=await setup(t);
  const first=await exportWorkflowCheckpoint(store.area,options);
  await approved(f,store);
  const second=await exportWorkflowCheckpoint(store.area,options);
  const retained=await restoreWorkflowCheckpoint(second,join(root,'generation-2'),{
    ...options,priorHistories:first.manifest.histories,priorObjects:first.manifest.objects.map(o=>o.name),priorOrigin:first.manifest.origin});
  assert.equal(retained.runId,options.runId);
  const restored=new CurrentStore(retained.directory,retained.directory);
  assert.deepEqual(await restored.events(options.runId),await store.events(options.runId));
  assert.equal((await restored.events(options.runId)).at(-1).type,'DECIDED');
  await assert.rejects(restoreWorkflowCheckpoint(first,join(root,'stale'),{...options,priorHistories:second.manifest.histories}),/rewrites or removes/);
  await assert.rejects(access(join(root,'stale')));
});
test('host ledger publishes only verified generations for the active writer and restores across restart',async t=>{
  const {f,store,root,options}=await setup(t,{github:true});
  const stable={tracker:'github',host:'github.com',repositoryId:'repo-id',issueId:'issue-id',number:1};
  const snapshot={stable,repository:'example/project',title:'Fixture',body:null,state:'open',updatedAt:'2026-12-02T00:00:00Z'};
  const prepared={schemaVersion:1,kind:'gatereeve-issue-preparation',featureId:'feature',repository:'example/project',
    issue:{schemaVersion:1,stable,snapshot,snapshotId:identity(snapshot)},
    source:{branch:'feature',target:'main',head:'a'.repeat(40),base:'b'.repeat(40)},
    artifacts:Object.fromEntries(['design.md','spec.md','issue-preparation.json'].map(name=>[name,{hash:identity(name),bytes:1,path:name}])),
    authority:{runId:options.runId,store:{storeId:options.storeId,storeKey:options.storeKey},approvals:{design:identity('design'),spec:identity('spec'),validation:{hash:identity('validation')}}}};
  let ledger=new WarrenLifecycle(join(root,'ledger'));
  const admission={preparation:{...prepared,preparationId:identity(prepared)},warren:{instanceId:'fixture',projectId:'prj_fixture'},
    package:{version:'0.1.0',digest:identity('package')},mandate:{goal:'Fixture only',constraints:[]},authority:human,continuationAllowance:1};
  const {workflowId}=ledger.registerVerified(admission);
  const input={ledger,root,workflowId,operationId:'seed',checkpoint:await exportWorkflowCheckpoint(store.area,options)};
  const seeded=await retainWarrenCheckpoint(input);
  assert.equal(seeded.state.checkpoint.checkpointId,input.checkpoint.checkpointId);
  assert.equal((await retainWarrenCheckpoint(input)).replayed,true);
  const invalid=structuredClone(input.checkpoint);invalid.database='A'+invalid.database.slice(1);
  if(invalid.database===input.checkpoint.database)invalid.database='B'+invalid.database.slice(1);
  await assert.rejects(retainWarrenCheckpoint({...input,checkpoint:invalid}),/conflicts/);
  ledger.reserve(workflowId,'dispatch');
  ledger.observe(workflowId,'observe','dispatch',{instanceId:'fixture',projectId:'prj_fixture',runId:'run_fixture'});
  await approved(f,store);
  const checkpoint=await exportWorkflowCheckpoint(store.area,options);
  const writer={runId:'run_fixture',requestId:'dispatch'};
  const next={ledger,root,workflowId,operationId:'checkpoint-2',writer,prior:input.checkpoint.checkpointId,checkpoint};
  await assert.rejects(retainWarrenCheckpoint({...next,writer:{...writer,runId:'foreign'}}),/not the active/);
  let transport=await openCheckpointTransport({ledger,root,workflowId,writer});
  t.after(()=>transport.close());
  const client=checkpointTransportClient(transport.lease);
  const denied=await fetch(transport.lease.endpoint,{headers:{authorization:'Bearer '+'0'.repeat(64)}});
  assert.equal(denied.status,401);
  const downloaded=await client.restore(join(root,'downloaded'),options);
  assert.equal(downloaded.prior,input.checkpoint.checkpointId);
  assert.deepEqual(await new CurrentStore(downloaded.restored.directory,downloaded.restored.directory).events(options.runId),
    await new CurrentStore(seeded.state.checkpoint.directory,seeded.state.checkpoint.directory).events(options.runId));
  assert.equal((await client.publish(next.operationId,next.prior,checkpoint)).prior,checkpoint.checkpointId);
  assert.equal((await client.publish(next.operationId,next.prior,checkpoint)).replayed,true);
  await assert.rejects(client.publish('stale',next.prior,input.checkpoint),/HTTP 409/);
  const published={state:ledger.status(workflowId).lifecycle};
  await transport.close();
  ledger.close();ledger=new WarrenLifecycle(join(root,'ledger'));t.after(()=>ledger.close());
  assert.equal(ledger.status(workflowId).lifecycle.checkpoint.checkpointId,checkpoint.checkpointId);
  const restored=new CurrentStore(published.state.checkpoint.directory,published.state.checkpoint.directory);
  assert.deepEqual(await restored.events(options.runId),await store.events(options.runId));
  transport=await openCheckpointTransport({ledger,root,workflowId,writer});
  const afterRestart=checkpointTransportClient(transport.lease);
  const resumed=await afterRestart.restore(join(root,'restart-download'),options);
  assert.equal(resumed.prior,checkpoint.checkpointId);
  assert.deepEqual(await new CurrentStore(resumed.restored.directory,resumed.restored.directory).events(options.runId),await store.events(options.runId));
  const leasePath=join(root,'lease.json');
  await writeFile(leasePath,JSON.stringify({lease:transport.lease,options}),{mode:0o600});
  const localRoot=join(root,'workload-root');
  await restoreWarrenWorkload({leasePath,root:localRoot});
  await assert.rejects(restoreWarrenWorkload({leasePath,root:localRoot}),/EEXIST/);
  const managed={leasePath,root:localRoot};
  await assert.rejects(withWarrenCheckpointRuntime(managed,{},'run.start',()=>assert.fail('must not start')),/reuse the restored/);
  const observation=await withWarrenCheckpointRuntime(managed,{},'workflow.observe',async runtime=>{
    const execution=await CurrentCore.at(f.context,runtime,{mode:'write'});
    return execution.execute({operation:'workflow.observe',operationId:'managed-observation',
      input:{kind:'artifact',reason:'Fixture retained through actual core'}});
  });
  const retained=ledger.status(workflowId).lifecycle.checkpoint;
  const managedStore=new CurrentStore(retained.directory,retained.directory);
  const retainedEvents=await managedStore.events(options.runId);
  assert.equal(retainedEvents.at(-1).hash,observation.event.hash);
  assert.equal(retainedEvents.at(-1).type,'OBSERVATION');
  assert.notEqual((await store.events(options.runId)).at(-1).hash,observation.event.hash);
  ledger.cancel(workflowId,'cancel',human);
  await assert.rejects(withWarrenCheckpointRuntime(managed,{},'workflow.observe',()=>assert.fail('cancel should refuse')),/HTTP 409/);
  await assert.rejects(afterRestart.restore(join(root,'cancelled-download'),options),/HTTP 409/);
  await assert.rejects(afterRestart.publish(next.operationId,next.prior,checkpoint),/HTTP 409/);
  await assert.rejects(retainWarrenCheckpoint({...next,ledger}),/not the active/);
});
// #216 option B: the code-health opt-out is decided before dispatch. An
// extension cannot carry it, and a retained grant that did is never applied.
test('extension refuses a code-health opt-out; a retained grant carrying one never changes code-health policy',async t=>{
  const {store,root,options}=await setup(t,{github:'example/policy-fixture'});
  const stable={tracker:'github',host:'github.com',repositoryId:'repo-id',issueId:'issue-policy',number:1};
  const snapshot={stable,repository:'example/policy-fixture',title:'Fixture',body:null,state:'open',updatedAt:'2026-12-02T00:00:00Z'};
  const prepared={schemaVersion:1,kind:'gatereeve-issue-preparation',featureId:'feature',repository:'example/policy-fixture',
    issue:{schemaVersion:1,stable,snapshot,snapshotId:identity(snapshot)},
    source:{branch:'feature',target:'main',head:'a'.repeat(40),base:'b'.repeat(40)},
    artifacts:Object.fromEntries(['design.md','spec.md','issue-preparation.json'].map(name=>[name,{hash:identity(name),bytes:1,path:name}])),
    authority:{runId:options.runId,store:{storeId:options.storeId,storeKey:options.storeKey},approvals:{design:identity('design'),spec:identity('spec'),validation:{hash:identity('validation')}}}};
  const ledger=new WarrenLifecycle(join(root,'ledger'));t.after(()=>ledger.close());
  const admission={preparation:{...prepared,preparationId:identity(prepared)},warren:{instanceId:'fixture',projectId:'prj_fixture'},
    package:{version:'0.1.0',digest:identity('package')},mandate:{goal:'Fixture only',constraints:[]},authority:human,continuationAllowance:0};
  const {workflowId,admissionId,preparation}=workflowAdmission(admission);
  ledger.registerVerified(admission,{schemaVersion:1,kind:'warren-admission-proof',admissionId,preparationId:preparation.preparationId});
  const seeded=await retainWarrenCheckpoint({ledger,root,workflowId,operationId:'seed',checkpoint:await exportWorkflowCheckpoint(store.area,options)});
  ledger.reserve(workflowId,'first');ledger.observe(workflowId,'seen-first','first',{instanceId:'fixture',projectId:'prj_fixture',runId:'run_first'});
  ledger.ended(workflowId,'ended','run_first','succeeded');
  const checkpointId=seeded.state.checkpoint.checkpointId;
  const decisionAuthority={kind:'human-confirmed',instruction:'Pilot only opt-out and one continuation',context:'Fixture approval'};
  const before=structuredClone(ledger.status(workflowId).lifecycle);
  for(const codeHealthOptOut of [true,false])
    assert.throws(()=>ledger.extendContinuationAllowance(workflowId,'grant-'+codeHealthOptOut,{previousAllowance:0,newAllowance:1,checkpointId,authority:decisionAuthority,codeHealthOptOut}),
      /cannot carry codeHealthOptOut; record the code-health opt-out before dispatch \(gatereeve decide opt-out-code-health/);
  assert.deepEqual(ledger.status(workflowId).lifecycle,before,'A refused extension records nothing');
  // A ledger written before #216 may retain such a grant. Keep its bytes; it
  // authorizes nothing, and a later valid extension still works.
  const legacy={previousAllowance:0,newAllowance:1,checkpointId,authority:decisionAuthority,codeHealthOptOut:true};
  ledger.db.prepare('UPDATE workflows SET state=? WHERE id=?').run(JSON.stringify({...before,allowance:1,continuationGrants:[legacy]}),workflowId);
  ledger.reserve(workflowId,'retry',{failure:identity('code health'),progress:identity('progress'),remedy:'explicit decision',remediable:true});
  ledger.observe(workflowId,'seen-retry','retry',{instanceId:'fixture',projectId:'prj_fixture',runId:'run_retry'});
  ledger.ended(workflowId,'retry-ended','run_retry','failed');
  const extended=ledger.extendContinuationAllowance(workflowId,'later',{previousAllowance:1,newAllowance:2,checkpointId,authority:decisionAuthority});
  assert.equal(extended.state.allowance,2);
  assert.deepEqual(extended.state.continuationGrants[0],legacy,'The retained grant keeps its bytes');
  const events=await new CurrentStore(extended.state.checkpoint.directory,extended.state.checkpoint.directory).events(options.runId);
  assert.equal(project(events).optionalGates.includes('code-health'),true,'No code path applied the retained opt-out');
  assert.equal(extended.state.checkpoint.checkpointId,checkpointId,'No new generation records a decision');
  const controller=await import('../../plugin-src/shared/resources/protocol/current/warren-controller.js');
  assert.equal('recordWarrenCodeHealthOptOut' in controller,false,'The unwired recovery path is gone');
});

test('identity, digest, object closure and prior provenance fail closed',async t=>{
  const {f,store,root,options}=await setup(t);await approved(f,store);
  const checkpoint=await exportWorkflowCheckpoint(store.area,options);
  await assert.rejects(restoreWorkflowCheckpoint(checkpoint,join(root,'wrong-store'),{...options,storeId:'foreign'}),/identity differs/);
  const damaged=structuredClone(checkpoint);
  damaged.objects[0].data='A'+damaged.objects[0].data.slice(1);
  if(damaged.objects[0].data===checkpoint.objects[0].data) damaged.objects[0].data='B'+damaged.objects[0].data.slice(1);
  await assert.rejects(restoreWorkflowCheckpoint(damaged,join(root,'damaged'),options),/digest or encoding/);
  const incomplete=structuredClone(checkpoint);
  incomplete.manifest.objects=[];incomplete.objects=[];incomplete.checkpointId=identity(incomplete.manifest);
  await assert.rejects(restoreWorkflowCheckpoint(incomplete,join(root,'missing-closure'),options));
  await assert.rejects(access(join(root,'missing-closure')));
  await assert.rejects(restoreWorkflowCheckpoint(checkpoint,join(root,'wrong-origin'),{...options,priorOrigin:{...checkpoint.manifest.origin,checkout:'/different'}}),/provenance/);
});
test('private runner comparison and progress remain in the restored scoped store; prior progress cannot disappear',async t=>{
  const {f,store,root,options}=await setup(t);await approved(f,store);
  const key=Buffer.alloc(32,0x7f); // fixture key only, not a real credential
  await writeFile(join(store.area,'runner-comparison.key'),key,{mode:0o600});
  await mkdir(join(store.area,'progress'));
  await writeFile(join(store.area,'progress','job-one.codex.jsonl'),'{"sequence":1}\n');
  const first=await exportWorkflowCheckpoint(store.area,options);
  const firstDir=join(root,'first');await restoreWorkflowCheckpoint(first,firstDir,options);
  assert.deepEqual(await readFile(join(firstDir,'runner-comparison.key')),key);
  await writeFile(join(store.area,'progress','job-one.codex.jsonl'),'{"sequence":1}\n{"sequence":2}\n');
  const second=await exportWorkflowCheckpoint(store.area,options);
  await restoreWorkflowCheckpoint(second,join(root,'second'),{...options,priorDirectory:firstDir});
  await writeFile(join(store.area,'progress','job-one.codex.jsonl'),'{"sequence":0}\n');
  const altered=await exportWorkflowCheckpoint(store.area,options);
  await assert.rejects(restoreWorkflowCheckpoint(altered,join(root,'altered'),{...options,priorDirectory:firstDir}),/rewrites a retained/);
});
