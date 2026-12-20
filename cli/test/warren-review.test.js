import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile,mkdtemp,realpath,rm,writeFile,readFile,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture,human,evaluator } from './helpers/lightweight-fixture.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { digest,identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { selection } from './helpers/paired-review-fixture.js';
import { qualifyWarrenHandoff } from '../../plugin-src/shared/resources/protocol/current/warren-delivery-host.js';
import { qualifyRetainedWarrenReview } from '../../plugin-src/shared/resources/protocol/current/warren-review-host.js';
import { WarrenLifecycle } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { restoreWorkflowCheckpoint,exportWorkflowCheckpoint,retainWarrenCheckpoint } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { retainWarrenSourceBundle } from '../../plugin-src/shared/resources/protocol/current/warren-source-archive.js';
import { openCheckpointTransport } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-transport.js';
import { restoreWarrenWorkload,withWarrenCheckpointRuntime } from '../../plugin-src/shared/resources/protocol/current/warren-checkpoint-runtime.js';
import { openWarrenReviewTransport } from '../../plugin-src/shared/resources/protocol/current/warren-review-transport.js';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { runAgentProcess } from '../../plugin-src/shared/resources/protocol/local-agent-adapters.js';

test('retained boundary and planning intents rebuild exactly on the host; native replay and denial are scoped',async t=>{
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
      if(request.input.gates?.includes('review')){
        const [pin]=request.input.risk.repositories;
        assert.ok(pin.receipts.length);
        assert.equal(pin.visuals.length,1);
        result.output.verdicts[0].risk=JSON.stringify([{version:1,repository:pin.repository,policy:pin.policy.digest,
          head:pin.head,purpose:'constant',focus:'consumers',reason:'no dependency change',visible:true,
          confidence:'high',verification:'adequate',inherent:'low',residual:'low',protectedEffects:[],clearances:{},
          decisions:[],expertise:[],dependencies:[],sequencing:[],visuals:[pin.visuals[0].digest],assumptions:[],scenarios:[],none:'isolated fixture'}]);
      }
      if(request.input.mandate){
        if(request.stage.id==='planning-review')result.output.mandateAssessment={outcome:'PASS',evidence:'Fixture mandate proof'};
        else for(const row of result.output.verdicts)row.mandateAssessment={outcome:'PASS',evidence:'Fixture mandate proof'};
      }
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
  const assessed=await call('gate.execute',{gates:['code'],configuration:{provider:'codex',model:'fixture'}},'native-code');
  const current=()=>new CurrentStore(ledger.status(workflowId).lifecycle.checkpoint.directory,ledger.status(workflowId).lifecycle.checkpoint.directory);
  const gateResult=await current().json(assessed.event.payload.results[0]);
  assert.equal(gateResult.outcome,'PASS',gateResult.summary);
  assert.equal(calls.length,1);
  const intent=(await current().events('run-one')).find(row=>row.type==='WARREN_REVIEW_INTENT');
  const projected=ledger.status(workflowId).correlation;
  const correlated=projected.find(row=>row.eventId===intent.hash);
  assert.equal(correlated.attemptId,intent.payload.prepared.hash);
  assert.equal(correlated.jobId,intent.payload.jobId);
  assert.equal(correlated.candidateSha,f.base);
  assert.equal(correlated.gateOutcome,null);
  const qualification={ledger,workflowId,writer,reviewRoot,resultRef:assessed.event.payload.results[0],gateId:'code'};
  const authenticated=await qualifyRetainedWarrenReview(qualification);
  assert.equal(authenticated.provider,'codex');
  assert.equal(authenticated.eventId,intent.hash);
  assert.equal(authenticated.outcome,'PASS');
  await assert.rejects(qualifyRetainedWarrenReview({...qualification,gateId:'review'}),/exact current candidate/);
  const hostPath=join(reviewRoot,workflowId,writer.runId,intent.hash.slice(7),'result.json');
  const intact=await readFile(hostPath,'utf8');
  const changed=JSON.parse(intact);
  changed.qualifiedVerdicts[0].summary='Different host verdict';
  await writeFile(hostPath,JSON.stringify(changed));
  await assert.rejects(qualifyRetainedWarrenReview(qualification),/verdict content differs/);
  await writeFile(hostPath,intact);
  const gateProjection=projected.find(row=>row.eventId===assessed.event.hash);
  assert.equal(gateProjection.gateOutcome,'PASS');
  assert.equal(gateProjection.deliveryOutcome,null);
  assert.equal(gateProjection.warrenRunId,'run_fixture');
  const body={schemaVersion:1,eventId:intent.hash,requestDigest:intent.payload.requestDigest};
  const send=(payload,token=review.lease.token)=>fetch(review.lease.endpoint,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await send(body,'0'.repeat(64))).status,401);
  assert.equal((await send({...body,requestDigest:identity('wrong')})).status,409);
  const replay=await send(body);
  assert.equal(replay.status,200);
  assert.equal((await replay.json()).status,'completed');
  assert.equal(calls.length,1,'same retained intent does not run a second native evaluator');
  const rechecked=await call('gate.execute',{gates:['code'],configuration:{provider:'codex',model:'fixture',timeoutSeconds:600}},'native-code-again');
  assert.equal((await current().json(rechecked.event.payload.results[0])).outcome,'PASS');
  assert.equal(calls.length,2);
  const planned=await call('planning.review',{artifact:'spec',configuration:{provider:'claude-code',model:'fixture'}},'native-plan');
  assert.equal(planned.event.payload.outcome,'PASS');
  assert.equal(calls.length,3);
  // Build a real core FEATURE handoff with the actual scoped native transports.
  // No GitHub or Warren writes occur in this host qualification.
  const hostHandoff={ledger,workflowId,writer,reviewRoot,repository:{alias:'app',path:replica,remote:'origin'}};
  await assert.rejects(qualifyWarrenHandoff(hostHandoff),/No current local FEATURE handoff/);
  await writeFile(join(f.repo,'app.js'),'export const answer = 42;\n');
  await git(f.repo,['add','app.js']);await git(f.repo,['commit','-m','Fixture substantive candidate']);
  const finalHead=(await git(f.repo,['rev-parse','HEAD'])).trim();
  await call('candidate.prepare',{repositories:[{alias:'app',base:f.base,head:finalHead,target:f.base}],scope:'FEATURE',criteria:['R1']},'feature-candidate');
  await call('candidate.ready',{},'feature-ready');
  await assert.rejects(qualifyRetainedWarrenReview(qualification),/exact current candidate/);
  await call('gate.execute',{gates:['dependency-scan']},'dependency-scan');
  const pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a3sAAAAASUVORK5CYII=';
  await appendFile(join(f.repo,'.git/info/exclude'),'\n/pixel.png\n');
  const media={revision:finalHead,path:'pixel.png',scenario:'answer',viewport:'1x1',caption:'fixture capture',reviewedForSharing:true,approvedDigest:digest(Buffer.from(pixel,'base64'))};
  const local=await call('gate.execute',{gates:['verification'],configuration:{
    validation:{kind:'alternative',reason:'Fixture has no hosted CI',scope:'The approved criterion'},
    checks:[{repository:'app',command:process.execPath,args:['--input-type=module','-e',"import { answer } from './app.js'; if(answer !== 42) process.exit(1); import {writeFileSync} from 'node:fs'; writeFileSync('pixel.png',Buffer.from('"+pixel+"','base64'))"],purpose:'Fixture verification',visuals:[media]}]
  }},'local-verification');
  const localResult=await current().json(local.event.payload.results[0]);
  assert.equal(localResult.outcome,'PASS',localResult.summary);
  await call('review.select',selection(),'reviewers');
  const pair=await call('review.execute',{},'paired');
  const refs=pair.event.payload.outcomes.flatMap(row=>row.results??[]);
  assert.equal(refs.length,2,JSON.stringify(pair.event.payload.outcomes));
  for(const ref of refs){const verdict=await current().json(ref);assert.equal(verdict.outcome,'PASS',verdict.summary);}
  for (const ref of refs) assert.equal(JSON.parse((await current().json(ref)).risk)[0].head,finalHead);
  await call('gate.execute',{gates:['context']},'context');
  await call('gate.execute',{gates:['packet'],consumed:[...local.event.payload.results,...refs]},'packet');
  const handoff=await call('warren.handoff',{},'feature-handoff');
  const delivery=await qualifyWarrenHandoff(hostHandoff);
  assert.equal(delivery.eventId,handoff.event.hash);
  assert.equal(delivery.commit,finalHead);
  const sourceArchive=ledger.status(workflowId).lifecycle.checkpoint.sourceArchives[delivery.candidate.hash];
  assert.equal(sourceArchive.candidateHash,delivery.candidate.hash);
  assert.ok(sourceArchive.pins.some(pin=>pin.commit===finalHead));
  assert.notEqual(delivery.commit,f.base);
  await assert.rejects(qualifyWarrenHandoff({...hostHandoff,repository:{...hostHandoff.repository,alias:'other'}}),/alias changed/);
  assert.deepEqual(delivery.reviewResults.map(row=>row.provider).sort(),['claude-code','codex']);
  assert.equal(delivery.targetBranch,'main');
  await restoredPublication(f,root,current(),options,workflowId,finalHead,media);
  waiting=new Promise(resolve=>{entered=resolve});
  const unfinished=call('gate.execute',{gates:['code'],configuration:{provider:'codex',model:'fixture',timeoutSeconds:500}},'native-in-flight');
  unfinished.catch(()=>{});
  // This real scoped transport also checkpoints and reconstructs the
  // full retained source before calling the deliberately blocked fixture
  // evaluator. Under the normal concurrent acceptance suite, a loaded
  // filesystem can take longer than five seconds before the launch.
  await Promise.race([waiting,new Promise((_,reject)=>{const timeout=setTimeout(()=>reject(Error('Host evaluator did not launch')),30000);timeout.unref()})]);
  await assert.rejects(qualifyWarrenHandoff(hostHandoff),/No current local FEATURE handoff/);
  ledger.cancel(workflowId,'cancel',human);
  await assert.rejects(unfinished,/HTTP 409/);
  assert.equal((await send(body)).status,409);
  await assert.rejects(qualifyRetainedWarrenReview(qualification),/no longer associated/);
});

test('native runner observes authorized cancellation before and during actual subprocess execution',async()=>{
  const cancelled=new AbortController();cancelled.abort();
  await assert.rejects(runAgentProcess(process.execPath,['-e','process.exit(0)'],{timeoutSeconds:10,signal:cancelled.signal}),/abort/i);
  const running=new AbortController();
  const promise=runAgentProcess(process.execPath,['-e','setInterval(()=>{},1000)'],{timeoutSeconds:10,signal:running.signal,onSpawn:()=>running.abort()});
  await assert.rejects(promise,/cancelled by the authorized workload lifecycle/);
});

async function restoredPublication(f,root,store,options,workflowId,head,media){
  const {warrenPublicationGithub,hostAssetJournal}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {requirePublishedReview}=await import('../../plugin-src/shared/resources/protocol/current/publication.js');
  const pr={number:12,headRefOid:head,headRefName:'feature',state:'OPEN',isDraft:false,body:'Author',labels:[]};
  let uploads=0,fail=false,supported=false,permitted=false;
  const run=async(_,args)=>{
    if(args[1]==='view')return JSON.stringify(pr);
    if(args.includes('--help'))return supported?'  --attach string':'';
    if(args.includes('--attach')){
      if(!permitted)throw Error('Permission denied');
      uploads++;
      assert.equal(digest(await readFile(args.at(-1))),media.approvedDigest);
      pr.body=(await readFile(args[args.indexOf('--body-file')+1],'utf8')).replace(/\(\.\/[^)]+\)/u,'(https://github.com/user-attachments/assets/native)');
    } else if(args.includes('PATCH')){
      if(fail)throw Error('Publication interrupted');
      pr.body=args.at(-1).slice(5);
    } else if(args.includes('DELETE'))pr.labels=pr.labels.filter(x=>!args[1].endsWith(encodeURIComponent(x.name)));
    else if(args[1].endsWith('/labels'))pr.labels.push({name:args.at(-1).slice(9)});
    else return '[]';
    return '';
  };
  const restore=async area=>{
    const snapshot=await exportWorkflowCheckpoint(area,options);
    const restored=await restoreWorkflowCheckpoint(snapshot,join(await mkdtemp(join(root,'host-')),'store'),options);
    return new CurrentCore(f.context,new CurrentStore(f.context.featureHome,restored.directory),{
      gh:warrenPublicationGithub('fixture/project',12,run),assetStore:await hostAssetJournal(root,workflowId)});
  };
  const request={operation:'review.publish',operationId:'host-publish',input:{repository:'app',number:12}};
  const original=await restore(store.area);
  const gap=await original.execute(request);
  assert.deepEqual(gap.classification,['risk:low','review:standard']);
  assert.match(gap.section,/Upgrade GitHub CLI/);
  assert.equal((await requirePublishedReview(original,gap)).review.hash,gap.review.hash);
  supported=true;
  const denied=await original.execute(request);
  assert.match(denied.section,/Native attachment not confirmed/);
  assert.deepEqual(denied.classification,gap.classification);
  const before=(await original.state()).state.eventCount;
  permitted=true;
  fail=true;
  const interrupted=await restore(original.store.area);
  await assert.rejects(interrupted.execute(request),/GitHub refused/);
  fail=false;
  const host=await restore(original.store.area);
  const pub=await host.execute(request);
  assert.equal(uploads,1);
  assert.match(pub.section,/assets\/native/u);
  assert.deepEqual(pub.classification,['risk:low','review:expedited']);
  assert.ok((await host.state()).state.eventCount>before,'A changed receipt must cause the host to checkpoint');
  const durable=await restore(host.store.area);
  const saved=await durable.store.json(pub.handoff.packet);
  assert.equal(saved.receipt.attachments[0].digest,media.approvedDigest);
  assert.equal((await requirePublishedReview(durable,pub)).review.hash,pub.review.hash);
}
