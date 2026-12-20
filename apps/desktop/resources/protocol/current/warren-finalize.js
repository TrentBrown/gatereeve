import { observeHead } from './publication.js';
import { scopedReviewEffect } from './risk-github.js';
// Host-only, exact delivered FEATURE finalization. The workload has already
// ended; only hosted verification, acceptance and published review are allowed.
import { mkdtemp,mkdir,rm,writeFile,realpath,lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { CurrentCore } from './core.js';
import { CurrentStore } from './store.js';
import { identity,requireThat,gate } from './contracts.js';
import { git,WARREN_FINAL_SOURCE,repositoryIdentity,contentIdentity } from './evidence.js';
import { resolveWorkflowContext } from '../context.js';
import { excludeConfiguration } from './workspace.js';
import { restoreWarrenSourceBundle } from './warren-source-archive.js';
import { exportWorkflowCheckpoint,restoreWorkflowCheckpoint,retainWarrenHostFinalCheckpoint } from './warren-checkpoint.js';
import { observeWarrenFinalDelivery,observeWarrenHostedSet,clearWarrenBlockedDraft } from './warren-ci-host.js';
import { agentDecisions,goalStatus } from './goal.js';
import { defaultDecision,followUpRecords,followUpSummary } from './follow-ups.js';
import { gh } from './actions.js';
import { retriedRunnerRead,boundedGh } from './github-read.js';
import { HOST_RECEIPT_PATH } from './warren-host-receipts.js';
import { qualifyHistoricalWarrenReview } from './warren-review-host.js';
import { executionEnvironment,environmentChanges } from './environment.js';
import { recordLatestHostedSet } from './warren-hosted-sets.js';
import { parkFollowUpAnswer,parkFollowUpContinuation,parkRetryContinuations } from './warren-park-answers.js';
import { refreshRepinnedPlanningProof } from './warren-repin-planning.js';

// The scoped marker may predate the current ledger handback (e.g. a
// partial body patch before a continuation). Inspect the exact current PR
// even when there is no retained draft receipt; an absent marker is a no-op.
export async function clearWarrenBlockedPresentation(options,clear=clearWarrenBlockedDraft){
  return clear(options);
}
// Bind the clear to the precise current ledger generation. A verified
// ready result also supersedes any prior park latch or draft presentation.
export function clearWarrenReadyHandback(ledger,workflowId,lifecycle,readyEvent,checkpointId,head){
  if(!lifecycle.handback&&!lifecycle.blocker&&!lifecycle.blockedDraft)return null;
  const receipt={checkpointId,head,readyEvent,handback:lifecycle.handback??null,blocker:lifecycle.blocker??null,
    blockedDraft:lifecycle.blockedDraft??null,revision:lifecycle.revision};
  return ledger.clearHandback(workflowId,'clear-handback-'+identity(receipt).slice(7),receipt);
}
// An interrupted/in-flight attempt is reconciled under its original ID.
// A completed nonpassing result permits a new execution, and so does a PASS
// that no longer applies to the live host execution context (#212 R13): the
// candidate and CI runs are the same (they form the base identity), but the
// recorded environment or runtime changed, so acceptance would refuse the
// old PASS. Every prior result remains in the source journal, and an
// applicable PASS still replays under its original identity.
export async function warrenFinalVerificationOperation(store,events,base,applicable=async()=>true){
  let op=base;
  for(;;){
    const event=events.find(row=>row.type==='JOB_FINISHED'&&row.operation.id===op);
    if(!event)return op;
    requireThat(event.payload.results.length===1,'Unexpected hosted Verification result count');
    const result=await store.json(event.payload.results[0]);
    requireThat(result.gate==='verification','Unexpected hosted Verification result');
    if(result.outcome==='PASS'&&await applicable(result))return op;
    op=base+'-'+identity(event.hash).slice(7,27);
  }
}

// Compare only what acceptance compares for a host runner result: the
// recorded execution environment and runtime against the live ones.
export async function finalVerificationApplies(core,candidate,result){
  const input=await core.store.json(result.input);
  const live=await executionEnvironment(core.context,candidate,input.configuration,true,process.env);
  return environmentChanges(input.environment,live).length===0;
}

// Traverse only results the host already qualified as part of the frozen
// local handoff, including their consumed evidence and prior delta ancestry.
// Only these exact runner inputs retain the original workload environment.
export async function frozenWarrenRunnerProofs(store,handoff,historical=null){
  const proofs=new Map(),seen=new Set();
  const visit=async ref=>{
    if(!ref||seen.has(ref.hash))return;
    seen.add(ref.hash);
    await store.closure(ref);
    const result=await store.json(ref),input=await store.json(result.input);
    if(gate(result.gate).role==='runner'){
      requireThat(result.outcome==='PASS','Frozen local runner proof is not passing');
      proofs.set(ref.hash,identity({candidate:input.candidate,environment:input.environment}));
    }
    for(const consumed of input.consumed??[])await visit(consumed);
    if(result.prior)await visit(result.prior);
  };
  for(const row of handoff.outcomes){
    if(!row.satisfied)continue;
    if(row.result&&row.id!=='review')await visit(row.result);
    for(const ref of row.reviews??[])await visit(ref);
  }
  // Durable coverage may include an earlier exact-head command (e.g.
  // the admitted absolute toolchain path) which the last pair did not
  // consume. Preserve its original environment only when two actual
  // host-native reviewers independently assessed that exact passing
  // Verification on the identical delivered source. Core still checks
  // recorded execution, content, current inputs and coverage normally.
  if(historical){
    const {state,candidate,qualify}=historical;
    for(const round of state.boundaryReviewHistory??[]){
      if(round.candidate?.hash===state.candidate.hash||round.outcomes?.length!==2)continue;
      const prior=await store.json(round.candidate);
      if(prior.scope!=='FEATURE'||prior.repositories.length!==1||candidate.repositories.length!==1
        ||prior.repositories[0].head!==candidate.repositories[0].head||prior.repositories[0].target!==candidate.repositories[0].target
        ||contentIdentity(prior)!==contentIdentity(candidate))continue;
      if(round.outcomes.some(row=>row.status!=='completed'||row.results?.length!==1))continue;
      const members=await Promise.all(round.outcomes.map(async row=>{
        const ref=row.results[0],result=await store.json(ref);
        if(result.outcome!=='PASS'||result.gate!=='review')return null;
        const proof=await qualify(ref,round.candidate);
        const input=await store.json(result.input);
        requireThat(proof.outcome==='PASS'&&proof.provider===row.provider,'Historical pair differs from host-native review proof');
        return {proof,input};
      }));
      if(members.some(x=>!x)||new Set(members.map(x=>x.proof.provider)).size!==2
        ||new Set(members.map(x=>x.proof.contextId)).size!==2
        ||!members.every(x=>['claude-code','codex'].includes(x.proof.provider)))continue;
      for(const ref of members[0].input.consumed??[]){
        if(proofs.has(ref.hash)||!members[1].input.consumed?.some(other=>identity(other)===identity(ref))
          ||!state.results.some(other=>identity(other)===identity(ref)))continue;
        const result=await store.json(ref),input=await store.json(result.input);
        if(result.gate!=='verification'||result.outcome!=='PASS'||identity(input.candidate)!==identity(round.candidate))continue;
        await store.closure(ref);
        proofs.set(ref.hash,identity({candidate:input.candidate,environment:input.environment}));
      }
    }
  }
  return proofs;
}

// Lifecycle documents are excluded from Git source assessment but their
// exact captured bytes were assessed. Reap may remove uncommitted docs;
// reconstruct only the frozen, mutually consistent review-support records
// in this new private host checkout, not application files or requirements.
export async function restoreFrozenWarrenSupport(store,handoff,featureHome){
  const allowed=new Set(['scratchpad.md','decisions.md','plan.md','issues.md','tracker.md']),refs=new Map();
  for(const row of handoff.outcomes){
    if(!row.satisfied)continue;
    for(const ref of [...(row.id==='review'?row.reviews??[]:row.result?[row.result]:[])]){
      const result=await store.json(ref),input=await store.json(result.input);
      for(const support of input.support??[]){
        requireThat(allowed.has(support.path)&&(!refs.has(support.path)||refs.get(support.path).hash===support.hash),
          'Frozen review support is ambiguous or outside the lifecycle scope');
        refs.set(support.path,support);
      }
    }
  }
  requireThat(await realpath(featureHome)===featureHome,'Restored feature home is not canonical');
  for(const [name,ref] of refs){
    const path=join(featureHome,name),bytes=await store.get(ref);
    try{const info=await lstat(path);requireThat(info.isFile()&&!info.isSymbolicLink(),'Unsafe restored review support path')}
    catch(error){if(error.code!=='ENOENT')throw error}
    await writeFile(path,bytes,{mode:0o600});
  }
  return [...refs.values()];
}

// Use the narrow REST PR-body effect rather than gh pr edit's broad GraphQL
// project-card query (older installed gh fails on retired Projects classic).
// Every non-body command stays on the existing read/observation adapter;
// this host surface has no merge, branch or unrelated PR mutation authority.
export function warrenPublicationGithub(repository,number,run=gh,readRun=run===gh?boundedGh:run){
  // Only a read is reissued after a transient failure (#255); writes never are.
  const read=(root,args)=>retriedRunnerRead(readRun,root,args);
  return async(root,args)=>{
    if(scopedReviewEffect(args,repository,number)) return run(root,args);
    if(args[0]==='pr'&&args[1]==='edit'){
      requireThat(args.length===7&&args[2]===String(number)&&args[3]==='--repo'
        &&args[4].toLowerCase()===repository.toLowerCase()&&args[5]==='--body'
        &&typeof args[6]==='string','Host publication is restricted to the exact delivered PR body');
      try{return await run(root,['api','--method','PATCH','repos/'+repository+'/pulls/'+number,'-f','body='+args[6]])}
      catch{throw Error('GitHub refused the scoped PR-body publication')}
    }
    // Core followup.decide is the only caller of the issue transport.
    // Restrict listing/creation to the admitted repo and dedup marker.
    if(args[0]==='issue'){
      requireThat(args[2]==='--repo'&&args[3].toLowerCase()===repository.toLowerCase(),
        'Follow-up issue operation differs from the admitted repository');
      if(args[1]==='create'){
        requireThat(args.length===8&&args[4]==='--title'&&args[6]==='--body'
          &&typeof args[5]==='string'&&typeof args[7]==='string'&&/<!-- gatereeve-follow-up:[a-f0-9]{64} -->/u.test(args[7]),
          'Only the existing deduplicated follow-up issue write is allowed');
        return run(root,args);
      }
      requireThat(args[1]==='list'&&args[4]==='--state'&&args[5]==='open'
        &&args.at(-2)==='--json'&&args.at(-1)==='number,url,body'
        &&(args.length===10&&args[6]==='--limit'&&args[7]==='100'||args.length===12&&args[6]==='--search'
          &&/^"gatereeve-follow-up:[a-f0-9]{64}" in:body$/u.test(args[7])&&args[8]==='--limit'&&args[9]==='20'),
        'Host follow-up observation must use the exact deduplicated search');
      return read(root,args);
    }
    const apiArgs=args[0]==='api'&&args[1]==='--method'&&args[2]==='GET'?args.slice(3):args.slice(1);
    requireThat(args[0]==='api'&&!apiArgs.some(arg=>['--method','-X','--input','-f','--raw-field','-F','--field'].some(flag=>arg===flag||arg.startsWith(flag+'=')))
      ||args[0]==='pr'&&args[1]==='view','Host finalization is restricted to read-only GitHub observations and exact PR publication');
    return read(root,args);
  };
}

// Kept importable here; they derive from the host ledger (warren-park-answers.js).
export { parkFollowUpAnswer,parkRetryContinuations };
// Park answers host finalization records in the run (#224 R5, #260), under
// the exact operations the host checkpoint accepts. Delivered-PR Retry
// continuations come before verification.
export async function recordHostRetryContinuations(core,lifecycle){
  for(const retry of parkRetryContinuations(lifecycle))
    await core.execute({operation:'run.continue',operationId:retry.operationId,input:{authority:retry.authority}});
}
// Everything host finalization records before its final Verification: the
// answered Retry continuations, then a repinned workflow's planning proof
// refresh (#277), which the implementation check needs.
export async function recordHostPreVerification(core,lifecycle){
  await recordHostRetryContinuations(core,lifecycle);
  await refreshRepinnedPlanningProof(core,lifecycle);
}
// One host final checkpoint publication per prior generation (#260 review
// codex/F1): a later park-answer batch under the same applicable hosted
// Verification operation publishes from a new generation, so it needs its
// own lifecycle operation; a retry from the same generation replays.
export const hostPublicationOperation=(step,prior)=>step+'-'+prior.slice(7,19);
// After acceptance: the answered follow-up decision (#224 AC3), applied with
// its recorded human authority before any default. True when it decided.
export async function applyHostFollowUpAnswer(core,lifecycle,{operation,followUps,pr,repository}){
  const answered=parkFollowUpAnswer(lifecycle);
  if(!answered||followUps.unavailable.length)return false;
  const ids=answered.fragment.followUps.filter(id=>followUps.records.some(record=>record.id===id&&record.status==='undecided'));
  if(!ids.length)return false;
  const resume=parkFollowUpContinuation(answered);
  await core.execute({operation:'run.continue',operationId:resume.operationId,input:{authority:resume.authority}});
  await core.execute({operation:'followup.decide',operationId:operation+'-park-'+answered.parkId.slice(7,23),input:{followUps:ids,decision:answered.fragment.kind,
    reason:'Human answer to park question '+(answered.questionId??answered.parkId),authority:answered.authority,pr,prRepository:repository}});
  return true;
}
// Live upload effects outlast scratch and may precede a failed comment
// or a checkpoint. Keep their recovery records under host control.
export async function hostAssetJournal(checkpointRoot,workflowId) {
  const home = join(await realpath(checkpointRoot),'media-'+identity([workflowId]).slice(7));
  await mkdir(home,{mode:0o700}).catch(error=>{ if(error.code!=='EEXIST') throw error; });
  return CurrentStore.at(home,null,home);
}

// Only the finalizer may invalidate its own earlier publication. A passive
// CI observation remains read-only. Re-read the exact PR before editing.
export async function invalidateHostPublication(repository,number,proof,run=gh) {
  const core={runtime:{gh:warrenPublicationGithub(repository,number,run)}};
  await observeHead(core,{path:process.cwd(),expectedBranch:proof.branch,markerOwner:proof.markerOwner},repository,number,proof.commit);
}

export async function finalizeWarrenHost({ledger,workflowId,client,tracker,sourceRoot,checkpointRoot,reviewRoot,run,attempt,fetchRun},{observeSet=observeWarrenHostedSet}={}){
  const options={ledger,workflowId,client,invalidatePublication:invalidateHostPublication,...(tracker?{tracker}:{}),run,attempt,...(fetchRun?{fetchRun}:{})};
  const observation=await observeSet(options);
  if(run!==undefined)requireThat(observation.rows.some(row=>row.run===String(run)&&row.attempt===String(attempt)),'Explicit CI attempt differs from current exact-head inventory');
  // #212 R14: every completed observation is recorded, red ones too, so the
  // latest set stays current between explicit finalize calls (A, B, A).
  if(!observation.pending)recordLatestHostedSet(ledger,workflowId,observation);
  if(observation.blocker||observation.uncovered.some(row=>!row.safeSameTreeCheck))return {ready:false,observation};
  const checks=[...new Map(observation.uncovered.map(row=>[identity(row.safeSameTreeCheck),row.safeSameTreeCheck])).values()];
  const exact=await observeWarrenFinalDelivery(options),{admission,lifecycle,store,state,handoff,candidate,proof,pr}=exact;
  requireThat(pr.head===observation.commit&&proof.checkpointId===observation.checkpointId,'Final CI observation no longer binds the delivered source');
  const p=admission.preparation,workspace=lifecycle.verification.workspace;
  const scratch=await mkdtemp(join(await realpath(checkpointRoot),'finalize-'));
  try{
    const path=join(scratch,'repo');await mkdir(path,{mode:0o700});
    await git(path,['init','-b',p.source.branch]);
    await git(path,['remote','add','origin','https://github.com/'+p.repository+'.git']);
    const repository={alias:candidate.repositories[0].alias,path,remote:'origin'};
    const sourceBindings=[],candidates=new Set();
    const events=await store.events(p.authority.runId);
    for(const [hash,expected] of Object.entries(lifecycle.checkpoint.sourceArchives??{})){
      const ref=events.find(event=>event.type==='CANDIDATE'&&event.payload.hash===hash)?.payload;
      requireThat(ref,'Archived source has no authoritative candidate');
      const historical=await store.json(ref);
      sourceBindings.push(...await restoreWarrenSourceBundle({root:sourceRoot,workflowId,candidateRef:ref,candidate:historical,repository,
        repositoryKey:'github.com/'+p.repository,featureId:p.featureId,expected}));
      candidates.add(hash);
    }
    requireThat(candidates.has(state.candidate.hash),'Delivered FEATURE has no retained exact source archive');
    await git(path,['-c','core.hooksPath=/dev/null','switch','-C',p.source.branch,proof.commit]);
    await git(path,['update-ref','refs/remotes/origin/'+p.source.target,proof.target]);
    await git(path,['update-ref','refs/remotes/origin/'+p.source.branch,proof.commit]);
    await writeFile(join(path,'.agentic-workflow.json'),JSON.stringify(workspace,null,2)+'\n',{mode:0o600,flag:'wx'});
    await excludeConfiguration(path);
    const context=await resolveWorkflowContext({cwd:path});
    const configured=context.repositories[0],original=candidate.repositories[0].identity;
    requireThat(context.featureId===p.featureId&&context.repositories.length===1&&configured.path===path
      &&identity({...repositoryIdentity(configured),path:original.path})===identity(original),
      'Restored host workspace policy differs from delivered candidate');
    await restoreFrozenWarrenSupport(store,handoff,context.featureHome);
    const snapshot=await exportWorkflowCheckpoint(lifecycle.checkpoint.directory,{runId:p.authority.runId});
    const restored=await restoreWorkflowCheckpoint(snapshot,join(scratch,'store'),{runId:p.authority.runId,...p.authority.store});
    const runtime={assetStore:await hostAssetJournal(checkpointRoot,workflowId),gh:warrenPublicationGithub(p.repository,pr.number),...(fetchRun?{fetchValidationRun:fetchRun}:{}),
      [WARREN_FINAL_SOURCE]:{repositoryPath:path,originalPath:original.path,repositoryKey:'github.com/'+p.repository,
        sourceBindings,candidates,...(observation.retainedCodeHealth?{retainedCodeHealth:observation.retainedCodeHealth}:{}),runnerProofs:await frozenWarrenRunnerProofs(store,handoff,reviewRoot?{state,candidate,
          qualify:(resultRef,candidateRef)=>qualifyHistoricalWarrenReview({ledger,workflowId,reviewRoot,resultRef,candidateRef})}:null)}};
    const core=new CurrentCore(context,new CurrentStore(context.featureHome,restored.directory),runtime);
    const baseOp='host-ci-'+identity({candidate:proof.candidate.hash,runs:observation.requests,...(observation.retainedCodeHealth?{retainedCodeHealth:observation.retainedCodeHealth}:{}),...(checks.length?{checks}:{})}).slice(7);
    const op=await warrenFinalVerificationOperation(store,events,baseOp,result=>finalVerificationApplies(core,candidate,result));
    let prior=lifecycle.checkpoint.checkpointId,retainedCount=state.eventCount;
    const flush=async id=>{
      const current=(await core.state()).state;
      if(current.eventCount===retainedCount)return;
      const live=await observeWarrenFinalDelivery(options);
      requireThat(live.lifecycle.checkpoint.checkpointId===prior&&live.pr.head===proof.commit&&live.pr.number===pr.number,
        'Host finalization source or generation changed');
      const checkpoint=await exportWorkflowCheckpoint(restored.directory,{runId:p.authority.runId});
      const saved=await retainWarrenHostFinalCheckpoint({ledger,root:checkpointRoot,workflowId,operationId:hostPublicationOperation(id,prior),prior,proof,checkpoint});
      prior=saved.state.checkpoint.checkpointId;retainedCount=current.eventCount;
    };
    await recordHostPreVerification(core,lifecycle);
    await flush(op+'-park-retry');
    const verification=await core.execute({operation:'gate.execute',operationId:op,input:{gates:['verification'],
      configuration:{checks,...(checks.length?{environment:{publicValues:{PATH:HOST_RECEIPT_PATH}}}:{}),validation:{kind:'ci',runs:observation.requests}}}});
    await flush(op+'-verification');
    const check=await core.check('acceptance');
    if(!check.allowed)return {ready:false,observation,missing:check.missing};
    let followUps=followUpSummary(await followUpRecords(core));
    if(await applyHostFollowUpAnswer(core,lifecycle,{operation:op,followUps,pr:pr.number,repository:configured.alias})){
      await flush(op+'-park-decided');
      followUps=followUpSummary(await followUpRecords(core));
    }
    const defaults=followUps.records.filter(record=>record.status==='undecided'&&defaultDecision(record));
    if(!followUps.unavailable.length&&defaults.length){
      await core.execute({operation:'followup.decide',operationId:op+'-followup-defaults',input:{
        followUps:defaults.map(record=>record.id),defaults:true,authority:{kind:'policy-default'},
        reason:'Existing GateReeve default follow-up policy for this exact reviewed FEATURE',pr:pr.number,prRepository:configured.alias}});
      await flush(op+'-followup-decided');
      followUps=followUpSummary(await followUpRecords(core));
    }
    if(followUps.openHigh.length||followUps.undecided.length||followUps.unavailable.length)
      return {ready:false,observation,followUps};
    const reobserve=async()=>{
      const current=await observeWarrenHostedSet(options);
      requireThat(!current.blocker&&!current.uncovered.some(row=>!row.safeSameTreeCheck)
        &&identity(current.requests)===identity(observation.requests)&&identity(current.retainedCodeHealth??null)===identity(observation.retainedCodeHealth??null),'Full exact-head hosted check inventory no longer qualifies');
    };
    await reobserve();
    await core.execute({operation:'milestone.pass',operationId:op+'-acceptance',input:{name:'acceptance'}});
    await flush(op+'-accepted');
    // Inspect the scoped marker even across a continuation or partially
    // published handback. Clean finalization performs no description write.
    await clearWarrenBlockedPresentation(options);
    await reobserve();
    const publish=await core.execute({operation:'review.publish',operationId:op+'-publish',input:{repository:configured.alias,number:pr.number}});
    await flush(op+'-published');
    const final=(await core.state()).state,status=goalStatus(final,[await core.check('acceptance')],await agentDecisions(context.featureHome,final),followUps);
    const remote=await observeWarrenFinalDelivery(options);
    requireThat(remote.pr.number===pr.number&&remote.pr.head===proof.commit,'Published final PR changed');
    if(status.terminal==='ready-pr')
      clearWarrenReadyHandback(ledger,workflowId,remote.lifecycle,final.goalReady.event,prior,proof.commit);

    return {ready:status.terminal==='ready-pr',observation,terminal:status.terminal,reason:status.reason,
      publication:{number:pr.number,head:publish.head,review:publish.review},checkpointId:prior,
      verification:verification.state?.phase??null};
  }finally{await rm(scratch,{recursive:true,force:true})}
}
