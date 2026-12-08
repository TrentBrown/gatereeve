import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { resolveWorkflowContext } from '../../plugin-src/shared/resources/protocol/context.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { optOutSubject } from '../../plugin-src/shared/resources/protocol/current/code-health.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { identity,digest } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { inspectIssuePreparation } from '../../plugin-src/shared/resources/protocol/current/issue-preparation.js';
import { admitPreparedWarrenWorkflow,qualifyWarrenNativePair } from '../../plugin-src/shared/resources/protocol/current/warren-admission.js';
import { bootstrapWarrenWorkload } from '../../plugin-src/shared/resources/protocol/current/warren-bootstrap.js';
import { openCheckpointTransport } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-transport.js';
import { openWarrenReviewTransport } from '../../plugin-src/shared/resources/protocol/current/warren-review-transport.js';
import { bootstrapRuntimeScope } from '../../plugin-src/shared/resources/protocol/current/warren-controller.js';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { WarrenLifecycle, workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { AGENT_WORKFLOW_PROTOCOL_VERSION,sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';

const human={kind:'human-confirmed',instruction:'Approve fixture only',context:'Isolated unit test'};
function adapters({wrong=false,shared=false}={}){
  return Object.fromEntries(['claude-code','codex'].map(id=>[id,{
    async describe(){return {provider:id,model:'fixture',reasoningEffort:'high'}},
    async runStage(request){
      const output={answer:wrong?'wrong':(await readFile(join(request.repositoryPath,'proof.txt'),'utf8')).trim(),evidence:'Read proof.txt'};
      return {schemaVersion:1,protocolVersion:AGENT_WORKFLOW_PROTOCOL_VERSION,stageId:'review',status:'completed',output,
        receipt:{schemaVersion:1,kind:'gatereeve-agent-workflow-receipt',protocolVersion:AGENT_WORKFLOW_PROTOCOL_VERSION,
          runId:request.runId,attemptId:request.attemptId,module:request.module,stage:'review',capabilityProfile:request.capabilityProfile,
          provider:{id,adapterVersion:'fixture-v1',model:'fixture',reasoningEffort:'high',contextId:shared?'shared':id+'-fixture-context'},
          isolation:{method:'fixture',freshContext:true,inheritedTurns:0},policy:request.policy,
          startedAt:'2026-12-02T00:00:00Z',completedAt:'2026-12-02T00:00:01Z',status:'completed',
          digests:{instructions:sha256Digest(request.instructions),input:sha256Digest(request.input),output:sha256Digest(output),snapshot:request.snapshotDigest}}};
    }
  }]));
}
test('admission native challenge binds actual read of an unpredictable isolated file to the paired provider receipts',async()=>{
  const pin={packageDigest:identity('package'),instanceId:'instance',projectId:'project'};
  assert.equal((await qualifyWarrenNativePair(adapters(),pin)).receipts.length,2);
  await assert.rejects(qualifyWarrenNativePair(adapters({wrong:true}),pin),/did not verify/);
  await assert.rejects(qualifyWarrenNativePair(adapters({shared:true}),pin),/contexts are not independent/);
  await assert.rejects(qualifyWarrenNativePair({codex:adapters().codex},pin),/Both independent/);
});

for(const preGoal of [false,true])test('host qualifies approved preparation and recovers '+(preGoal?'before':'after')+' first Goal bootstrap',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-admit-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const repo=join(root,'repo'),featureId=preGoal?'tb-prepared-before-goal':'tb-prepared',home=join(repo,'docs/issues',featureId);
  await mkdir(home,{recursive:true});await git(repo,['init','-b',featureId]);
  await git(repo,['config','user.name','Fixture']);await git(repo,['config','user.email','fixture@example.test']);
  await git(repo,['config','commit.gpgsign','false']);await git(repo,['remote','add','origin','https://github.com/example/project']);
  await writeFile(join(repo,'app.js'),'export const value=1;\n');await git(repo,['add','app.js']);await git(repo,['commit','-m','base']);
  const base=(await git(repo,['rev-parse','HEAD'])).trim();
  const stable={tracker:'github',host:'github.com',repositoryId:'repo-node',issueId:'issue-node',number:1};
  const snapshot={stable,repository:'example/project',title:'Fixture only',body:'Fixture',state:'open',updatedAt:'2026-12-02T00:00:00Z'};
  const issue={schemaVersion:1,stable,snapshot,snapshotId:identity(snapshot)};
  await writeFile(join(home,'issue-preparation.json'),JSON.stringify(issue));
  await writeFile(join(home,'interview.md'),'# Interview\nSettled fixture.\n');
  await writeFile(join(home,'design.md'),'# Design\nFixture.\n');
  await writeFile(join(home,'spec.md'),'# Spec\n\n## Failure model\nReject invalid data.\n\n## Acceptance Criteria\n- **AC1.** Value is one.\n\n## Rubric\n| # | Criterion | Pass | Fail | Evidence |\n|---|---|---|---|---|\n| R1 | AC1 | value 1 | other value | test |\n\n## Changes\n');
  await writeFile(join(repo,'.agentic-workflow.json'),JSON.stringify({schemaVersion:1,featureId,repositories:{app:{
    path:'.',remote:'origin',integrationBranch:'main',releaseBranch:'main',featureBaseSha:base}}}));
  const context=await resolveWorkflowContext({cwd:repo});
  let protectedBranch=true;
  const runtime={gh:async()=>JSON.stringify({name:'main',protected:protectedBranch})};
  const core=await CurrentCore.at(context,runtime);
  await core.execute({operation:'run.start',operationId:'start',input:{runId:'prepared-fixture',implementers:['fixture']}});
  const design=await core.store.capture('design.md');
  await core.execute({operation:'human.decide',operationId:'design',input:{kind:'approve-design',subject:design.hash,authority:human,reason:'Fixture',consequences:'Spec'}});
  await core.execute({operation:'spec.validate',operationId:'validate',input:{}});
  const spec=await core.store.capture('spec.md');
  await core.execute({operation:'human.decide',operationId:'spec',input:{kind:'approve-spec',subject:spec.hash,authority:human,reason:'Fixture',consequences:'Prepare only'}});
  await git(repo,['add','docs/issues']);await git(repo,['commit','-m','approved fixture preparation']);
  const head=(await git(repo,['rev-parse','HEAD'])).trim();
  let target=base,observedIssue=issue;
  const tracker={retrieve:async()=>observedIssue,observeBranch:async(_,branch)=>branch==='main'?target:head};
  const preparation=await inspectIssuePreparation(context,'1',{tracker,runtime});
  const archive=join(root,'package.tgz'),packageRoot=join(root,'package');
  await mkdir(packageRoot);await writeFile(join(packageRoot,'package.json'),JSON.stringify({name:'@quality-code/gatereeve',version:'0.1.0'}));
  execFileSync('tar',['-czf',archive,'-C',root,'package']);
  const bytes=await readFile(archive);
  let projectId='prj_fixture';
  const client={instance:async()=>({version:'0.19.3',capabilities:{governedDelivery:true}}),project:async()=>({project:{id:projectId,gitUrl:'https://github.com/example/project.git',defaultBranch:'main'}}),
    dispatch:()=>assert.fail('admission validation must not dispatch')};
  const input={preparation,warren:{instanceId:'fixture-instance',projectId},package:{version:'0.1.0',digest:digest(bytes)},
    mandate:{goal:'Fixture only',constraints:['No merge']},authority:human,continuationAllowance:1,
    // warren#7: one variant pins the dispatch model, which bootstrap must carry into its identity check.
    ...(preGoal?{model:'claude-opus-5-5'}:{})};
  const checkpointRoot=join(root,'retained');await mkdir(checkpointRoot,{mode:0o700});
  const ledger=new WarrenLifecycle(join(root,'ledger'));t.after(()=>ledger.close());
  const host={context,runtime,tracker,client,installation:{archive,packageRoot},adapters:adapters(),observedInstanceId:'fixture-instance',ledger,checkpointRoot};
  protectedBranch=false;await assert.rejects(admitPreparedWarrenWorkflow(input,host),/not observed as protected/);protectedBranch=true;
  target=head;await assert.rejects(admitPreparedWarrenWorkflow(input,host),/Release target moved/);target=base;
  projectId='other';await assert.rejects(admitPreparedWarrenWorkflow(input,host),/project does not match/);projectId='prj_fixture';
  await assert.rejects(admitPreparedWarrenWorkflow({...input,package:{...input.package,digest:identity('different')}},host),/Pinned GateReeve package/);
  observedIssue={...issue,snapshotId:identity('changed')};await assert.rejects(admitPreparedWarrenWorkflow(input,host),/Issue changed/);observedIssue=issue;
  assert.equal(ledger.db.prepare('SELECT COUNT(*) AS count FROM workflows').get().count,0);
  await assert.rejects(admitPreparedWarrenWorkflow(input,{...host,client:{...client,instance:async()=>({version:'0.19.3'})}}),/affirmatively advertise/);
  await assert.rejects(admitPreparedWarrenWorkflow(input,host),/Required code-health setup missing at the prepared commit/);
  await mkdir(join(repo,'.habit-hooks/gatereeve'),{recursive:true});
  await writeFile(join(repo,'.habit-hooks/config.toml'),'# local only');
  await writeFile(join(repo,'.habit-hooks/gatereeve/config.toml'),'# local only');
  await assert.rejects(admitPreparedWarrenWorkflow(input,host),/Required code-health setup missing at the prepared commit/);
  await rm(join(repo,'.habit-hooks'),{recursive:true});
  assert.equal(ledger.db.prepare('SELECT COUNT(*) AS count FROM workflows').get().count,0);
  await core.execute({operation:'human.decide',operationId:'code-health-opt-out',input:{kind:'opt-out-code-health',
    subject:optOutSubject((await core.state()).state),authority:human,reason:'Fixture has no code-health config',consequences:'Retain the other required gates'}});
  // #254: a content change still refuses; a moved updatedAt alone (for
  // example from GateReeve's own park comments) admits the same preparation.
  const moved=(change)=>{const next={...snapshot,...change};return {...issue,snapshot:next,snapshotId:identity(next)}};
  observedIssue=moved({title:'Retitled'});await assert.rejects(admitPreparedWarrenWorkflow(input,host),/Issue changed/);
  observedIssue=moved({updatedAt:'2026-12-07T09:00:00Z'});
  const accepted=await admitPreparedWarrenWorkflow(input,host);
  assert.equal(accepted.state.phase,'admitted');
  assert.equal(accepted.state.verification.preparationId,preparation.preparationId);
  assert.equal(accepted.state.checkpoint.runId,'prepared-fixture');
  assert.equal(accepted.state.active,null);
  assert.equal((await core.state()).state.phase,'PLANNING');
  const {workflowId}=accepted.state;
  ledger.reserve(workflowId,'dispatch');ledger.observe(workflowId,'observed','dispatch',{instanceId:'fixture-instance',projectId:'prj_fixture',runId:'run_fixture'});
  const writer={runId:'run_fixture',requestId:'dispatch'};
  const cp=await openCheckpointTransport({ledger,root:checkpointRoot,workflowId,writer,bootstrapScope:{kind:'initial',baseCommit:head,branch:featureId,configuration:accepted.state.verification.workspace,runtime:{...accepted.state.verification.package,packageRoot,nodePath:process.execPath}},
    observeProtection:async()=>({name:'main',protected:protectedBranch})});
  const reviewRoot=join(root,'reviews');await mkdir(reviewRoot,{mode:0o700});
  const review=await openWarrenReviewTransport({ledger,root:reviewRoot,workflowId,writer,repository:{alias:'app',path:repo,remote:'origin'},adapters:adapters(),workloadRoot:repo});
  let initialClosed=false;
  t.after(async()=>{if(!initialClosed){await review.close();await cp.close()}});
  const leasePath=join(root,'checkpoint.json'),reviewLeasePath=join(root,'review.json'),localRoot=join(root,'workload-store');
  await writeFile(leasePath,JSON.stringify({lease:cp.lease,options:{runId:preparation.authority.runId,...preparation.authority.store}}),{mode:0o600});
  await writeFile(reviewLeasePath,JSON.stringify(review.lease),{mode:0o600});
  const bootstrap={cwd:repo,root:localRoot,leasePath,reviewLeasePath,runtimeRoot:packageRoot};
  // Warren materializes the approved Git commit, not the local ignored
  // configuration of the preparation worktree.
  await rm(join(repo,'.agentic-workflow.json'));
  const originalPackage=await readFile(join(packageRoot,'package.json'));
  await writeFile(join(packageRoot,'package.json'),JSON.stringify({name:'@quality-code/gatereeve',version:'9.0.0'}));
  await assert.rejects(bootstrapWarrenWorkload(bootstrap),/Actual mounted package bytes differ/);
  await writeFile(join(packageRoot,'package.json'),originalPackage);
  protectedBranch=false;
  await assert.rejects(bootstrapWarrenWorkload(bootstrap),/not observed as protected/);
  protectedBranch=true;
  if(!preGoal){
    const result=await bootstrapWarrenWorkload(bootstrap);
    assert.deepEqual(JSON.parse(await readFile(join(repo,'.agentic-workflow.json'),'utf8')),accepted.state.verification.workspace);
    assert.equal(result.autonomy,'goal');assert.equal(result.replayed,false);
    assert.equal(ledger.status(workflowId).lifecycle.workloads.at(-1).runtimePin.inventoryDigest,accepted.state.verification.package.inventoryDigest);
    assert.equal((await bootstrapWarrenWorkload(bootstrap)).replayed,true);
    const retained=new CurrentStore(ledger.status(workflowId).lifecycle.checkpoint.directory,ledger.status(workflowId).lifecycle.checkpoint.directory);
    const retainedEvents=await retained.events(preparation.authority.runId);
    const state=project(retainedEvents);
    assert.equal(state.dials.autonomy.value,'goal');
    // The verified admission is recorded on the run once, and retained (issue #220).
    assert.equal(retainedEvents.filter(event=>event.type==='WARREN_ADMITTED').length,1);
    assert.deepEqual({admissionId:state.warren.admissionId,workflowId:state.warren.workflowId,preparationId:state.warren.preparationId},
      {admissionId:accepted.state.admissionId,workflowId,preparationId:preparation.preparationId});
    assert.equal(state.codeHealth.optOut.authority.kind,'human-confirmed');
    assert.equal(state.optionalGates.includes('code-health'),false);
    assert.deepEqual(state.dials.autonomy.mandate,input.mandate);
    assert.equal((await core.state()).state.dials.autonomy.value,'supervised','Original prepared store has not been mutated');
  }else{
    const retained=new CurrentStore(ledger.status(workflowId).lifecycle.checkpoint.directory,ledger.status(workflowId).lifecycle.checkpoint.directory);
    assert.equal(project(await retained.events(preparation.authority.runId)).dials.autonomy.value,'supervised');
  }
  // Simulated Warren terminal observation, real durable original Goal/store
  // and public non-delivery recovery operator. Never a second issue/admission.
  const ended={id:writer.runId,projectId,deliveryMode:'governed',branch:featureId,state:'failed',reapedAt:'2026-12-03T00:00:00Z',
    failureReason:'fixture interrupted',deliveryAuthorization:null,deliveryResult:{outcome:'withheld',reason:'run_failed',commit:null,branch:featureId,at:'2026-12-03T00:00:00Z'}};
  ledger.observeDelivery(workflowId,'terminal-delivery',writer.runId,ended);ledger.ended(workflowId,'terminal-run',writer.runId,'failed');
  const {continueWarrenAfterEnd,coordinateWarrenOperator,warrenRecordedStatus,repinWarrenOperator,admitAndDispatchWarren}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  // #254: the ended workflow moves to a newer installed package through the
  // real operator re-pin; the continuation below dispatches and bootstraps on it.
  const newer=join(root,'newer'),newerRoot=join(newer,'package'),newerArchive=join(root,'package-newer.tgz');
  await mkdir(newerRoot,{recursive:true});await writeFile(join(newerRoot,'package.json'),JSON.stringify({name:'@quality-code/gatereeve',version:'0.1.1'}));
  // Stamped by pack:release (#269): the release record and the stamping source.
  await mkdir(join(newerRoot,'resources'));await mkdir(join(newerRoot,'scripts'));
  await writeFile(join(newerRoot,'resources','package-release.json'),JSON.stringify({schemaVersion:1,tag:'v0.1.1',version:'0.1.1',sourceCommit:'d'.repeat(40)}));
  await writeFile(join(newerRoot,'scripts','pack-release.js'),'// stamping\n');
  execFileSync('tar',['-czf',newerArchive,'-C',newer,'package']);
  const newerPin={version:'0.1.1',digest:digest(await readFile(newerArchive))};
  const repinGrant=join(root,'repin-grant.json');
  await writeFile(repinGrant,JSON.stringify({authority:human,checkpointId:ledger.status(workflowId).lifecycle.checkpoint.checkpointId,previous:input.package,package:newerPin}),{mode:0o600});
  const newerHost={...host,config:{instanceId:input.warren.instanceId,projectId,package:newerPin,installation:{archive:newerArchive,packageRoot:newerRoot}}};
  const repinned=await repinWarrenOperator({host:newerHost,workflowId,operationId:'repin-newer',grantPath:repinGrant});
  assert.deepEqual(repinned.state.packagePin,newerPin);
  assert.equal(ledger.status(workflowId).admission.admissionId,workflowAdmission(input).admissionId);
  // Dispatch still admits only the admission's package: another one is refused.
  await assert.rejects(admitAndDispatchWarren({host:{...newerHost,context},preparation,grant:{authority:input.authority,mandate:input.mandate,
    continuationAllowance:input.continuationAllowance,...(input.model?{model:input.model}:{})},cwd:repo,requestId:'redispatch'}),/different logical workflow/);
  let posted=0,observedRecovery=null;
  // The continuation passes the real sandbox mount preflight (#249).
  const clone=join(root,'project-clone');await mkdir(clone);
  await writeFile(join(clone,'burrow.toml'),'[sandbox]\nread_only_paths = '+JSON.stringify([newerRoot,process.execPath,await realpath(process.execPath),root])+'\n');
  // The old package can no longer operate the re-pinned workflow.
  await assert.rejects(coordinateWarrenOperator({host:{...host,config:{instanceId:input.warren.instanceId,projectId,package:input.package}},workflowId,timeoutSeconds:1}),/pinned package differs/);
  const recoveryHost={...host,config:{instanceId:input.warren.instanceId,projectId,package:newerPin},bootstrapConfig:{packageRoot:newerRoot,nodePath:process.execPath,leaseDirectory:root},
    tracker:{...tracker,observeProtection:async()=>({name:'main',protected:true,sha:base})},
    client:{...client,instance:async()=>({...await client.instance(),runtime:'local'}),
      project:async id=>{const response=await client.project(id);return {project:{...(response.project??response),localPath:clone}}},run:async id=>({run:id==='run_recovered'?observedRecovery:ended}),runs:async()=>observedRecovery?[ended,observedRecovery]:[ended],dispatch:async (request,_key,beforePost)=>{beforePost();
      posted++;observedRecovery={id:'run_recovered',projectId:request.project,prompt:request.prompt,ref:request.ref,baseCommit:request.baseCommit,branch:request.targetBranch,deliveryMode:'governed',state:'running'};
      throw new Error('ambiguous fixture response');
    }}};
  const handback=await coordinateWarrenOperator({host:recoveryHost,workflowId,timeoutSeconds:1});
  assert.equal(handback.ready,false);assert.equal(handback.handback.runId,writer.runId);
  const record=await warrenRecordedStatus(ledger,workflowId);
  assert.equal(record.workflow.status,'parked');assert.deepEqual(record.workflow.handback,handback.handback);
  const request={host:recoveryHost,workflowId,requestId:'recover',remedy:'Resume from the retained store after the observed fixture interruption'};
  await assert.rejects(continueWarrenAfterEnd(request),/ambiguous fixture response/);
  await assert.rejects(continueWarrenAfterEnd({...request,remedy:'Different remedy'}),/exact original request identity and remedy/);
  const recovered=await continueWarrenAfterEnd(request);
  assert.equal(recovered.state.handback,null);
  assert.equal(recovered.state.active,'run_recovered');assert.equal(recovered.state.continuations,1);assert.equal(posted,1);
  assert.equal(ledger.status(workflowId).admission.admissionId,workflowAdmission(input).admissionId);
  await assert.rejects(continueWarrenAfterEnd({host:recoveryHost,workflowId,requestId:'duplicate',remedy:'No second active'}),/stopped/);
  // The continuation uses a fresh sandbox/store, including when the first
  // agent died before the Goal dial was ever established.
  await review.close();await cp.close();initialClosed=true;
  const nextWriter={runId:'run_recovered',requestId:'recover'};
  // #254: the real bootstrap refuses a malformed re-pin and a re-pin without
  // its runtime record, before restoring or activating anything.
  const repinnedScope=await bootstrapRuntimeScope(ledger.status(workflowId).lifecycle,{packageRoot:newerRoot,nodePath:process.execPath});
  for(const [scope,pattern] of [[{...repinnedScope,packagePin:{version:'0.1.1'}},/Invalid host package re-pin/],[{packagePin:repinnedScope.packagePin},/differs from admission pin/]]){
    const bad=await openCheckpointTransport({ledger,root:checkpointRoot,workflowId,writer:nextWriter,
      bootstrapScope:{kind:'continuation',baseCommit:head,branch:featureId,configuration:accepted.state.verification.workspace,...scope},observeProtection:async()=>({name:'main',protected:true})});
    try{
      await writeFile(leasePath,JSON.stringify({lease:bad.lease,options:{runId:preparation.authority.runId,...preparation.authority.store}}));
      await assert.rejects(bootstrapWarrenWorkload({...bootstrap,root:join(root,'refused-store'),runtimeRoot:newerRoot}),pattern);
      assert.equal(ledger.status(workflowId).lifecycle.workloads.at(-1).runtimePin,undefined);
    }finally{await bad.close()}
  }
  const cp2=await openCheckpointTransport({ledger,root:checkpointRoot,workflowId,writer:nextWriter,
    bootstrapScope:{kind:'continuation',baseCommit:head,branch:featureId,configuration:accepted.state.verification.workspace,
      ...await bootstrapRuntimeScope(ledger.status(workflowId).lifecycle,{packageRoot:newerRoot,nodePath:process.execPath})},observeProtection:async()=>({name:'main',protected:true})});
  const review2=await openWarrenReviewTransport({ledger,root:reviewRoot,workflowId,writer:nextWriter,
    repository:{alias:'app',path:repo,remote:'origin'},adapters:adapters(),workloadRoot:repo});
  t.after(async()=>{await review2.close();await cp2.close()});
  await writeFile(leasePath,JSON.stringify({lease:cp2.lease,options:{runId:preparation.authority.runId,...preparation.authority.store}}));
  await writeFile(reviewLeasePath,JSON.stringify(review2.lease));
  // The admitted package's bytes are no longer the runtime this workflow accepts.
  await assert.rejects(bootstrapWarrenWorkload({...bootstrap,root:join(root,'old-runtime-store')}),/admitted mount|admission pin|differ/);
  const restored=await bootstrapWarrenWorkload({...bootstrap,root:join(root,'recovered-store'),runtimeRoot:newerRoot});
  assert.equal(restored.autonomy,'goal');assert.equal(restored.replayed,!preGoal);
  assert.equal(ledger.status(workflowId).lifecycle.workloads.at(-1).runtimePin.digest,newerPin.digest);
  assert.equal(ledger.status(workflowId).lifecycle.workloads.at(-1).runtimePin.version,'0.1.1');
  const finalStore=new CurrentStore(ledger.status(workflowId).lifecycle.checkpoint.directory,ledger.status(workflowId).lifecycle.checkpoint.directory);
  const finalEvents=await finalStore.events(preparation.authority.runId);
  const finalState=project(finalEvents);
  assert.deepEqual(finalState.dials.autonomy.mandate,input.mandate);
  // The continuation records the binding when it is missing, never twice.
  assert.equal(finalEvents.filter(event=>event.type==='WARREN_ADMITTED').length,1);
  assert.equal(finalState.warren.workflowId,workflowId);
  assert.equal((await core.state()).state.dials.autonomy.value,'supervised');


});
