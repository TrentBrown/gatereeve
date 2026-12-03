import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { currentFixture } from './helpers/current-fixture.js';
import { git, checkRelocatedSource, checkSource, WARREN_FINAL_SOURCE } from '../../plugin-src/shared/resources/protocol/current/evidence.js';

const human={kind:'human-confirmed',instruction:'Fixture design/spec approved',context:'Test only'};
test('host verifies actual same-common-directory source closure without changing the original candidate path identity',async t=>{
  const f=await currentFixture(t);
  await git(f.repo,['remote','add','origin','https://github.com/example/project.git']);
  const head=(await git(f.repo,['rev-parse','HEAD'])).trim();
  const configPath=join(f.root,'.agentic-workflow.json');
  const config=JSON.parse(await readFile(configPath,'utf8'));
  config.repositories.app.featureBaseSha=head;
  await writeFile(configPath,JSON.stringify(config));
  await writeFile(join(f.home,'tracker.md'),'# Tracker\n');
  const call=async(operation,input,id)=>{
    const result=await f.request(operation,input,id);assert.equal(result.ok,true,result.error?.message);return result.data;
  };
  await call('run.start',{implementers:['fixture']},'start');
  await f.reopen();
  const {hash}=await f.core.store.capture('design.md');
  await call('human.decide',{kind:'approve-design',subject:hash,authority:human,reason:'Fixture design',consequences:'Specifying'},'design');
  await call('spec.validate',{},'validate');
  const commitment=await f.core.commitments();
  await call('human.decide',{kind:'authorize-implementation',subject:commitment.subject,authority:human,reason:'Fixture scope',consequences:'Implement'},'authority');
  await call('candidate.prepare',{repositories:[{alias:'app',base:head,head,target:head}],scope:'FEATURE',criteria:['R1']},'candidate');
  const {state}=await f.core.state(),candidate=await f.core.store.json(state.candidate);
  const host=join(f.root,'host-view');
  await git(f.repo,['worktree','add','--detach',host,head]);
  const relocated={alias:'app',path:host,remote:'origin'};
  await checkRelocatedSource(candidate,relocated,{repositoryKey:'github.com/example/project',featureId:'feature'});
  await assert.rejects(checkSource(f.core.store,{...f.context,repositories:[relocated]},candidate),/Pinned repository|policy changed/);
  await assert.rejects(checkRelocatedSource(candidate,relocated,{repositoryKey:'github.com/other/project',featureId:'feature'}),/admitted identity/);
  const {retainWarrenSourceBundle,restoreWarrenSourceBundle}=await import('../../plugin-src/shared/resources/protocol/current/warren-source-archive.js');
  const root=join(f.root,'archive');await mkdir(root,{mode:0o700});
  const archiveOptions={root,workflowId:'wf-'+'a'.repeat(32),candidateRef:state.candidate,candidate,repository:relocated,
    repositoryKey:'github.com/example/project',featureId:'feature'};
  const retained=await retainWarrenSourceBundle(archiveOptions);
  assert.equal(retained.candidateHash,state.candidate.hash);
  assert.deepEqual(await retainWarrenSourceBundle(archiveOptions),retained);
  const restored=join(f.root,'bundle-restore');await mkdir(restored);
  await git(restored,['init','-b','restored']);
  await git(restored,['remote','add','origin','https://github.com/example/project.git']);
  const replayRepo={alias:'app',path:restored,remote:'origin'};
  const bindings=await restoreWarrenSourceBundle({...archiveOptions,repository:replayRepo,expected:retained});
  await assert.rejects(checkRelocatedSource(candidate,replayRepo,{repositoryKey:archiveOptions.repositoryKey,featureId:'feature'}),/not owned/);
  await checkRelocatedSource(candidate,replayRepo,{repositoryKey:archiveOptions.repositoryKey,featureId:'feature',sourceBindings:bindings});
  const finalContext={...f.core.context,repositories:[{...f.core.context.repositories[0],path:restored}],
    [WARREN_FINAL_SOURCE]:{repositoryPath:restored,originalPath:candidate.repositories[0].identity.path,
      repositoryKey:archiveOptions.repositoryKey,sourceBindings:bindings,candidates:new Set([state.candidate.hash])}};
  await checkSource(f.core.store,finalContext,candidate);
  await assert.rejects(checkSource(f.core.store,{...finalContext,[WARREN_FINAL_SOURCE]:{...finalContext[WARREN_FINAL_SOURCE],candidates:new Set()}},candidate),/not an archived candidate/);
  await assert.rejects(checkSource(f.core.store,{...finalContext,repositories:[{...finalContext.repositories[0],releaseBranch:'wrong'}]},candidate),/not an archived candidate/);
  const {checkPins,WARREN_SOURCE_BINDINGS}=await import('../../plugin-src/shared/resources/protocol/current/source-retention.js');
  // The workload path remains /workspace on each continuation; simulate the
  // same local path identity while changing the underlying common Gitdir.
  const historical={...candidate.sourceRetention,pins:candidate.sourceRetention.pins.map(pin=>({...pin,path:restored}))};
  const scoped=bindings.map(binding=>({...binding,path:restored}));
  const context={repositories:[replayRepo]};
  await assert.rejects(checkPins(context,historical),/common directory changed/);
  await checkPins({...context,[WARREN_SOURCE_BINDINGS]:scoped},historical);
  await assert.rejects(checkPins({...context,[WARREN_SOURCE_BINDINGS]:scoped.map(binding=>({...binding,commit:'b'.repeat(40)}))},historical),/common directory changed/);
  for(const pin of retained.pins)assert.equal((await git(restored,['rev-parse',pin.ref])).trim(),pin.commit);
  await assert.rejects(restoreWarrenSourceBundle({...archiveOptions,repository:replayRepo,expected:{...retained,bundle:{...retained.bundle,digest:'sha256:'+'0'.repeat(64)}}}),/authoritative retained proof/);
  // Independent restored object DB contains the exact source, without any
  // reference to the original repo or a Warren private Gitdir.
  await git(restored,['fsck','--full','--no-reflogs']);
  const altered=structuredClone(candidate);altered.repositories[0].files=[];
  await assert.rejects(checkRelocatedSource(altered,relocated,{repositoryKey:'github.com/example/project',featureId:'feature'}),/source closure differs/);
});

test('Warren private per-run Git directory, not the project clone, is observed from the trusted live run',async t=>{
  const {mkdir,realpath}=await import('node:fs/promises');
  const {observeWarrenLocalRepository}=await import('../../plugin-src/shared/resources/protocol/current/warren-local-source.js');
  const f=await currentFixture(t);
  const root=await realpath(f.root),runId='run_fixture',requestId='dispatch',
    sandbox='local-'+runId,local=join(root,'local'),work=join(local,'workspaces',sandbox),common=join(local,'gitdirs',sandbox);
  await mkdir(work,{recursive:true});await mkdir(join(local,'gitdirs'),{recursive:true});
  await git(work,['init','--separate-git-dir',common,'-b','feature']);
  await git(work,['remote','add','origin','https://github.com/example/project.git']);
  const admission={preparation:{source:{branch:'feature',target:'main'},repository:'example/project'},warren:{projectId:'project'}};
  const lifecycle={active:runId,cancelled:false,workloads:[{requestId}]};
  const ledger={status:()=>({admission,lifecycle})};
  const row={id:runId,projectId:'project',sandboxId:sandbox,deliveryMode:'governed',agentEndedAt:null,state:'running',
    workspaceReadyAt:'2026-12-02T23:00:00Z',branch:'feature',ref:'main'};
  const client={instance:async()=>({runtime:'local',capabilities:{governedDelivery:true}}),run:async()=>({run:row})};
  const options={client,ledger,workflowId:'fixture',writer:{runId,requestId},dataRoot:root};
  assert.deepEqual(await observeWarrenLocalRepository(options),{alias:'app',path:work,remote:'origin'});
  await assert.rejects(observeWarrenLocalRepository({...options,client:{...client,run:async()=>({run:{...row,sandboxId:'local-run_other'}})}}),/exact active/);
  await assert.rejects(observeWarrenLocalRepository({...options,client:{...client,instance:async()=>({runtime:'local'})}}),/affirmatively advertise/);
  await git(work,['remote','set-url','origin','https://github.com/example/other.git']);
  await assert.rejects(observeWarrenLocalRepository(options),/remote differs/);
});

test('host target refresh preserves original and prior release ancestry and requires inclusion in exact reviewed head',async t=>{
  const {qualifyWarrenTargetRefresh}=await import('../../plugin-src/shared/resources/protocol/current/warren-delivery-host.js');
  const f=await currentFixture(t),repository={alias:'app',path:f.repo,remote:'origin'};
  const originalBase=(await git(f.repo,['rev-parse','HEAD'])).trim();
  await writeFile(join(f.repo,'release.txt'),'release advancement\n');await git(f.repo,['add','release.txt']);await git(f.repo,['commit','-m','advance release']);
  const target=(await git(f.repo,['rev-parse','HEAD'])).trim();
  await writeFile(join(f.repo,'app.js'),'export const answer=43;\n');await git(f.repo,['add','app.js']);await git(f.repo,['commit','-m','topic']);
  const head=(await git(f.repo,['rev-parse','HEAD'])).trim();
  const options={repository,originalBase,priorTarget:originalBase,target,head,branch:'main'};
  assert.deepEqual(await qualifyWarrenTargetRefresh(options),{schemaVersion:1,kind:'warren-target-refresh',branch:'main',originalBase,priorTarget:originalBase,target,head});
  await assert.rejects(qualifyWarrenTargetRefresh({...options,head:originalBase}));
  await assert.rejects(qualifyWarrenTargetRefresh({...options,priorTarget:target,target:originalBase}));
  await assert.rejects(qualifyWarrenTargetRefresh({...options,branch:'development'}),/Development sink/);
});
