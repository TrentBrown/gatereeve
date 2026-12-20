// Host-only observation of a reaped governed delivery. These facts qualify
// neither implementation nor final readiness; the core still owns acceptance.
import { CurrentStore } from './store.js';
import { project } from './core.js';
import { identity,requireThat } from './contracts.js';
import { githubIssueTracker } from './github-issues.js';
import { observeGovernedDelivery } from './warren-api.js';
import { fetchValidationRun,validationScope } from './validation-scope.js';
import { safeWarrenFileReceipt,retainedWarrenCodeHealth } from './warren-host-receipts.js';
import { gh } from './actions.js';
import { retriedRunnerRead,boundedGh } from './github-read.js';

const same=(a,b)=>identity(a)===identity(b);

async function invalidateDrift({state,repo,prs,proof,p,ledger,workflowId,lifecycle},invalidatePublication){
  const [pr]=prs;
  if(prs.length!==1 || pr.state!=='open' || pr.target!==proof.targetBranch || pr.head===proof.commit) return;
  const published=state.publicationHistory.findLast(row=>row.repository===repo.alias && row.head===proof.commit &&
    row.number===pr.number && (!row.ownerRepo || row.ownerRepo===p.repository) && (!row.branch || row.branch===proof.branch));
  // Checkpoint persistence follows readback. Until then the live section
  // must prove ownership using the admitted run and exact delivered pin.
  const markerOwner=published ? null : {runId:p.authority.runId,candidate:proof.candidate,alias:repo.alias};
  requireThat(ledger.status(workflowId).lifecycle.revision===lifecycle.revision,'Lifecycle changed during terminal observation');
  await invalidatePublication(p.repository,pr.number,{...proof,markerOwner});
}

export async function observeWarrenFinalDelivery({ledger,workflowId,client,tracker=githubIssueTracker(),allowKnownUnsent=null,invalidatePublication=null}){
  const {admission,lifecycle}=ledger.status(workflowId),p=admission.preparation;
  const work=lifecycle.workloads.at(-1),delivery=work?.delivery,proof=delivery?.proof;
  requireThat(lifecycle.verification?.admissionId===admission.admissionId&&!lifecycle.cancelled
    &&!lifecycle.active&&(!lifecycle.pending||allowKnownUnsent===lifecycle.pending.requestId&&lifecycle.pending.submission==='reserved')&&work?.execution==='succeeded'
    &&delivery?.result?.outcome==='delivered'&&delivery.state==='terminal'
    &&proof?.workflowId===workflowId&&proof.runId===work.runId
    &&(proof.checkpointId===lifecycle.checkpoint?.checkpointId||lifecycle.hostFinalization?.handoff===proof.eventId
      &&lifecycle.hostFinalization?.commit===proof.commit&&lifecycle.hostFinalization?.runId===work.runId),
    'No current exact governed terminal delivery to qualify');
  const {run}=await client.run(work.runId);
  requireThat(run?.id===work.runId&&run.projectId===admission.warren.projectId&&run.state==='succeeded'&&run.reapedAt
    &&same(observeGovernedDelivery(run,delivery.authorization),delivery.result),
    'Live Warren terminal delivery differs from retained authorization and result');
  const store=new CurrentStore(lifecycle.checkpoint.directory,lifecycle.checkpoint.directory);
  const events=await store.events(p.authority.runId),state=project(events);
  const handoffEvent=events.find(event=>event.hash===proof.eventId&&event.type==='WARREN_DELIVERY_READY');
  const handoff=handoffEvent?{...handoffEvent.payload,event:handoffEvent.hash}:null;
  requireThat(handoff?.event===proof.eventId&&same(state.candidate,proof.candidate)
    &&handoff.commit===delivery.result.commit&&proof.commit===handoff.commit,
    'Retained handoff is not the exact delivered candidate');
  const candidate=await store.json(state.candidate),repo=candidate.repositories?.[0];
  requireThat(candidate.scope==='FEATURE'&&candidate.repositories.length===1&&repo.head===proof.commit
    &&repo.target===proof.target&&(proof.target===p.source.base||proof.targetRefresh?.target===proof.target
      &&proof.targetRefresh.originalBase===p.source.base&&proof.targetRefresh.head===proof.commit)&&proof.branch===p.source.branch
    &&proof.targetBranch===p.source.target,'Delivered candidate differs from admitted feature or target');
  await store.closure(handoff);
  const target=await tracker.observeProtection(p.repository,proof.targetBranch);
  const head=await tracker.observeBranch(p.repository,proof.branch);
  const prs=await tracker.observeTopicPullRequests(p.repository,proof.branch);
  if (invalidatePublication) await invalidateDrift({state,repo,prs,proof,p,ledger,workflowId,lifecycle},invalidatePublication);
  requireThat(target.name===proof.targetBranch&&target.protected&&target.sha===proof.target&&head===proof.commit,
    'Delivered source or protected release target changed');
  requireThat(prs.length===1&&prs[0].state==='open'&&prs[0].head===proof.commit&&prs[0].target===proof.targetBranch,
    'Expected one open unmerged exact-head PR');
  requireThat(ledger.status(workflowId).lifecycle.revision===lifecycle.revision,'Lifecycle changed during terminal observation');
  return {admission,lifecycle,store,state,handoff,candidate,pr:prs[0],proof,delivery:delivery.result};
}

// Reuse the exact-head CI backstop's observation/validation. Unlike final
// core qualification, this never assumes a green run covers earlier local
// receipts: unmapped receipts are explicitly reported and must be reconciled
// by the final core before any readiness claim.
async function plannedWarrenEvidence(store,handoff,alias){
  const pair=handoff.outcomes.find(row=>row.id==='review');
  const verification=handoff.outcomes.find(row=>row.id==='verification');
  requireThat(pair?.reviews?.length===2&&verification?.result,'Local handoff lacks exact paired reviews and verification');
  const consumed=new Map();
  for(const ref of pair.reviews){
    const report=await store.json(ref),input=await store.json(report.input);
    for(const dependency of input.consumed??[])consumed.set(dependency.hash,dependency);
  }
  requireThat(consumed.has(verification.result.hash),'Pair did not assess the local handoff verification');
  const planned=new Set(),receipts=[];
  for(const ref of consumed.values()){
    const report=await store.json(ref);
    if(report.gate!=='verification'||!report.runner)continue;
    const runner=await store.json(report.runner),input=await store.json(report.input);
    const checkPlan=runner.validation?.ciRequiredChecks??input.configuration?.validation?.ciRequiredChecks;
    for(const name of Array.isArray(checkPlan)?checkPlan:checkPlan?.[alias]??[])
      if(typeof name==='string'&&name.trim())planned.add(name);
    receipts.push(...(runner.receipts??[]));
  }
  requireThat(planned.size>0,'Independent local reviews assessed no required hosted CI jobs');
  return {planned,receipts};
}
export async function observeWarrenHostedCi({run,attempt,fetchRun=fetchValidationRun,...options}){
  const before=await observeWarrenFinalDelivery(options),{admission,store,handoff,candidate,pr}=before;
  const repository=admission.preparation.repository,alias=candidate.repositories[0].alias;
  const {planned,receipts}=await plannedWarrenEvidence(store,handoff,alias);
  const observed=await fetchRun(repository,run,attempt);
  const requiredChecks=[...planned];
  const {scope,uncovered,blocker}=await assessWarrenCiAttempt({repository,alias,candidate,run,attempt,branch:before.proof.branch,
    observed,requiredChecks,receipts});
  const after=await observeWarrenFinalDelivery(options);
  requireThat(before.lifecycle.revision===after.lifecycle.revision&&same(before.pr,after.pr)
    &&same(before.proof,after.proof),'Delivered candidate changed during hosted CI observation');
  return {schemaVersion:1,kind:'warren-hosted-ci-observation',workflowId:options.workflowId,
    checkpointId:before.proof.checkpointId,candidate:before.state.candidate,commit:pr.head,pullRequest:pr,
    run:String(run),attempt:String(attempt),requiredChecks,scope,uncovered,blocker,
    observed:{status:observed.status,conclusion:observed.conclusion??null,jobs:(observed.jobs??[]).map(job=>({id:job.id,name:job.name,status:job.status,conclusion:job.conclusion??null,
      steps:(job.steps??[]).map(step=>({name:step.name,status:step.status,conclusion:step.conclusion??null}))}))},
    outcome:blocker?'not-qualified':uncovered.length?'coverage-pending':'observed-passing',ready:false};
}


// Qualify all current hosted checks on the exact delivered SHA, not a
// selected green workflow. Required names may span several Actions runs.
export async function assessWarrenCiSet({repository,alias,candidate,branch,runs,requiredChecks,receipts,checks}){
  const head=candidate.repositories[0].head;
  requireThat(Array.isArray(runs)&&runs.every(row=>row.observed.head_sha===head&&row.observed.head_branch===branch
    &&String(row.observed.id)===String(row.run)&&String(row.observed.run_attempt)===String(row.attempt)),
    'Hosted run inventory differs from the exact delivered head and branch');
  const pending=runs.some(row=>row.observed.status!=='completed')||checks.checks.some(row=>row.status!=='completed')
    ||checks.statuses.some(row=>row.state==='pending');
  const failed=runs.filter(row=>row.observed.status==='completed'&&(!['success','skipped'].includes(row.observed.conclusion)
    ||row.observed.jobs.some(job=>job.status!=='completed'||!['success','skipped'].includes(job.conclusion))));
  const failedExternal=checks.checks.filter(row=>row.status==='completed'&&!['success','skipped','neutral'].includes(row.conclusion));
  const failedStatuses=checks.statuses.filter(row=>!['success','pending'].includes(row.state));
  const missing=requiredChecks.filter(name=>!runs.some(row=>row.observed.jobs.some(job=>job.name===name&&job.status==='completed'&&job.conclusion==='success')));
  let blocker=pending?'Exact-head hosted CI/checks are not complete':failed.length||failedExternal.length||failedStatuses.length
    ?'At least one observed exact-head hosted job/check/status failed':missing.length?'Required CI scope is missing or unsuccessful: '+missing.join(', ')
    :!runs.length?'No exact-head Actions runs are available':null;
  let scope=null,requests=[];
  if(!blocker){
    requests=runs.map(row=>({alias,repository,run:String(row.run),attempt:String(row.attempt),
      requiredChecks:requiredChecks.filter(name=>row.observed.jobs.some(job=>job.name===name&&job.conclusion==='success'))})).filter(row=>row.requiredChecks.length);
    try{scope=await validationScope({validation:{kind:'ci',runs:requests}},candidate,async(_repo,run,attempt)=>runs.find(r=>String(r.run)===String(run)&&String(r.attempt)===String(attempt)).observed)}
    catch(error){blocker=error.message}
  }
  const mapped=scope&&!blocker?new Set(requiredChecks):new Set();
  const uncovered=receipts.filter(receipt=>receipt.purpose==='code-health'||receipt.repository!==alias||!mapped.has(receipt.ciCheck??receipt.purpose))
    .map(receipt=>({repository:receipt.repository,purpose:receipt.purpose,ciCheck:receipt.ciCheck??null,
      ...(safeWarrenFileReceipt(receipt,candidate)?{safeSameTreeCheck:safeWarrenFileReceipt(receipt,candidate)}:{})}));
  return {scope,requests,uncovered,blocker,pending,failed:failed.map(row=>({run:String(row.run),attempt:String(row.attempt)}))};
}
export async function observeWarrenHostedSet({tracker=githubIssueTracker(),fetchRun=fetchValidationRun,...options},
  {observeDelivery=observeWarrenFinalDelivery}={}){
  const before=await observeDelivery({...options,tracker}),{admission,store,handoff,candidate,pr}=before;
  const repository=admission.preparation.repository,alias=candidate.repositories[0].alias;
  const {planned,receipts}=await plannedWarrenEvidence(store,handoff,alias),requiredChecks=[...planned];
  const rows=await tracker.observeActionsRuns(repository,pr.head),checks=await tracker.observeCommitChecks(repository,pr.head);
  const runs=await Promise.all(rows.map(async row=>({...row,observed:await fetchRun(repository,row.run,row.attempt)})));
  const assessment=await assessWarrenCiSet({repository,alias,candidate,branch:before.proof.branch,runs,requiredChecks,receipts,checks});
  const retained=await retainedWarrenCodeHealth(store,handoff,before.state,candidate);
  if(retained)assessment.uncovered=assessment.uncovered.filter(row=>row.purpose!=='code-health'||!retained.receipts.some(r=>r.repository===row.repository));
  const after=await observeDelivery({...options,tracker});
  requireThat(before.lifecycle.revision===after.lifecycle.revision&&same(before.pr,after.pr)&&same(before.proof,after.proof),
    'Delivered source changed during full hosted check observation');
  // Refuse an inventory change between the first and closing observation.
  requireThat(same(rows,await tracker.observeActionsRuns(repository,pr.head))&&same(checks,await tracker.observeCommitChecks(repository,pr.head)),
    'Exact-head CI/check inventory changed during observation; retry');
  return {schemaVersion:1,kind:'warren-hosted-ci-set',workflowId:options.workflowId,checkpointId:before.proof.checkpointId,
    candidate:before.state.candidate,commit:pr.head,pullRequest:pr,requiredChecks,checks,
    rows:runs.map(row=>({run:String(row.run),attempt:String(row.attempt),status:row.observed.status,conclusion:row.observed.conclusion??null,
      jobs:row.observed.jobs.map(job=>({id:job.id,name:job.name,status:job.status,conclusion:job.conclusion??null,
        steps:(job.steps??[]).map(step=>({name:step.name,status:step.status,conclusion:step.conclusion??null}))}))})),
    ...assessment,...(retained?{retainedCodeHealth:retained}:{}),outcome:assessment.blocker?'not-qualified':assessment.uncovered.length?'coverage-pending':'observed-passing',ready:false};
}

// Internal observation helper. Actual attempts enter through the host's
// fetchValidationRun adapter above; the check is independently testable.
export async function assessWarrenCiAttempt({repository,alias,candidate,run,attempt,branch,observed,requiredChecks,receipts}){
  requireThat(observed.head_sha===candidate.repositories[0].head&&String(observed.id)===String(run)
    &&String(observed.run_attempt)===String(attempt)&&observed.head_branch===branch,
    'CI attempt differs from the exact delivered head or branch');
  let scope=null,blocker=null;
  if(observed.status!=='completed')blocker='Exact-head hosted CI is not complete';
  else try{
    scope=await validationScope({validation:{kind:'ci',runs:[{alias,repository,run:String(run),attempt:String(attempt),requiredChecks}]}},
      candidate,async()=>observed);
    requireThat(scope.runs[0].jobs.every(job=>job.status==='completed'&&['success','skipped'].includes(job.conclusion)),
      'At least one observed hosted CI job did not succeed');
  }catch(error){blocker=error.message}
  const mapped=scope&&!blocker?new Set(requiredChecks):new Set();
  const uncovered=receipts.filter(receipt=>receipt.purpose==='code-health'||receipt.repository!==alias||!mapped.has(receipt.ciCheck??receipt.purpose))
    .map(receipt=>({repository:receipt.repository,purpose:receipt.purpose,ciCheck:receipt.ciCheck??null,
      ...(safeWarrenFileReceipt(receipt,candidate)?{safeSameTreeCheck:safeWarrenFileReceipt(receipt,candidate)}:{})}));
  return {scope,uncovered,blocker};
}

// A failed continuation may leave the earlier exact delivered PR in
// place. Only its already-authorized head can carry a blocked draft;
// it is explicitly not a claim that the newer withheld candidate arrived.
export async function observeWarrenBlockedDelivery({ledger,workflowId,client,tracker=githubIssueTracker(),allowKnownUnsent=null,invalidatePublication=null}){
  const {admission,lifecycle}=ledger.status(workflowId),p=admission.preparation;
  const work=lifecycle.workloads.findLast(row=>row.delivery?.result?.outcome==='delivered'),delivery=work?.delivery,proof=delivery?.proof;
  requireThat(lifecycle.verification?.admissionId===admission.admissionId&&!lifecycle.cancelled
    &&!lifecycle.active&&(!lifecycle.pending||allowKnownUnsent===lifecycle.pending.requestId&&lifecycle.pending.submission==='reserved')&&work?.execution==='succeeded'&&delivery?.state==='terminal'
    &&proof?.workflowId===workflowId&&proof.runId===work.runId,'No retained authorized delivered PR for blocked handback');
  const {run}=await client.run(work.runId);
  requireThat(run.id===work.runId&&run.projectId===admission.warren.projectId&&run.state==='succeeded'&&run.reapedAt
    &&same(observeGovernedDelivery(run,delivery.authorization),delivery.result),'Live retained delivery differs from Warren observation');
  const store=new CurrentStore(lifecycle.checkpoint.directory,lifecycle.checkpoint.directory),events=await store.events(p.authority.runId),state=project(events);
  const handoff=events.find(e=>e.hash===proof.eventId&&e.type==='WARREN_DELIVERY_READY');
  requireThat(handoff?.payload.commit===delivery.result.commit&&same(handoff.payload.candidate,proof.candidate)
    &&proof.branch===p.source.branch&&proof.targetBranch===p.source.target,'Historical handoff differs from actual delivery');
  await store.closure(handoff.payload);
  const target=await tracker.observeProtection(p.repository,proof.targetBranch);
  const head=await tracker.observeBranch(p.repository,proof.branch);
  const prs=await tracker.observeTopicPullRequests(p.repository,proof.branch);
  if(invalidatePublication && prs.some(pr=>pr.head!==proof.commit)){
    const [repo]=(await store.json(proof.candidate)).repositories;
    requireThat(proof.commit===handoff.payload.commit,'Blocked delivery differs from retained commit');
    await invalidateDrift({state,repo,prs,proof,p,ledger,workflowId,lifecycle},invalidatePublication);
  }
  requireThat(target.protected&&target.name===proof.targetBranch&&head===proof.commit,
    'Prior delivered branch or protected target changed');
  requireThat(prs.length===1&&prs[0].state==='open'&&prs[0].head===proof.commit&&prs[0].target===proof.targetBranch,
    'No single open prior exact-head PR to mark blocked');
  requireThat(ledger.status(workflowId).lifecycle.revision===lifecycle.revision,'Lifecycle changed while observing blocked delivery');
  return {admission,lifecycle,store,state,proof,pr:prs[0],currentTarget:target.sha};
}

// Host-only blocked handback. No new PR, push, acceptance or merge is
// possible: a current exact, already-governed delivery must exist. The
// marked section preserves the rest of the human/forge description.
function blockedMarkers(workflowId){
  requireThat(/^wf-[a-f0-9]{32}$/u.test(workflowId),'Invalid logical workflow identity');
  return [`<!-- gatereeve-warren-blocked:${workflowId} -->`,`<!-- /gatereeve-warren-blocked:${workflowId} -->`];
}
export function warrenBlockedBody(body,workflowId,section=null){
  const [start,end]=blockedMarkers(workflowId);
  body=String(body??'');
  const a=body.indexOf(start),b=body.indexOf(end);
  requireThat(a===-1&&b===-1||a>=0&&b>a&&body.indexOf(start,a+start.length)===-1
    &&body.indexOf(end,b+end.length)===-1,'Ambiguous blocked handback section; preserve existing PR body');
  const untouched=a<0?body:body.slice(0,a)+body.slice(b+end.length);
  if(section===null)return untouched;
  const result=(untouched.trimEnd()?untouched.trimEnd()+'\n\n':'')+start+'\n'+section+'\n'+end;
  requireThat(result.length<=65000,'Blocked handback description exceeds the PR body limit');
  return result;
}
const blockText=value=>String(value).replace(/[\r\n\u0000-\u001f]/gu,' ').replace(/</gu,'&lt;').replace(/>/gu,'&gt;').slice(0,1200);

async function exactWarrenPrEditor(options,observe,run){
  const before=await observe(options),{admission,pr,proof,lifecycle}=before,p=admission.preparation;
  const endpoint='repos/'+p.repository+'/pulls/'+pr.number,root=process.cwd();
  const read=async()=>{
    // A transient read failure is reissued in place (#255); edits never are.
    const row=JSON.parse(await retriedRunnerRead(run===gh?boundedGh:run,root,['api',endpoint]));
    requireThat(row.number===pr.number&&row.state==='open'&&!row.merged&&row.head?.sha===proof.commit
      &&row.head.ref===proof.branch&&row.base?.ref===proof.targetBranch&&row.base.sha===(before.currentTarget??proof.target)
      &&row.head.repo?.full_name?.toLowerCase()===p.repository&&row.base.repo?.full_name?.toLowerCase()===p.repository
      &&typeof row.draft==='boolean'&&(row.body===null||typeof row.body==='string'),
      'Blocked PR no longer matches the exact admitted delivery');
    return row;
  };
  const assertCurrent=async()=>{
    const live=await observe(options);
    requireThat(live.lifecycle.revision===lifecycle.revision&&same(live.pr,pr)&&same(live.proof,proof)&&live.currentTarget===before.currentTarget,
      'Workflow or delivered PR changed before blocked handback');
  };
  return {before,p,pr,proof,lifecycle,endpoint,root,read,assertCurrent};
}

export async function publishWarrenBlockedDraft(options,{observe=observeWarrenBlockedDelivery,run=gh}={}){
  const {blockers}=options;
  requireThat(Array.isArray(blockers)&&blockers.length>0&&blockers.length<=20&&blockers.every(x=>typeof x==='string'&&x.trim()),
    'Blocked PR requires concrete unmet gates');
  const {before,p,pr,proof,lifecycle,endpoint,root,read,assertCurrent}=await exactWarrenPrEditor(options,observe,run);
  // GOAL_READY is a historical record, not a fresh live CI decision.
  // Require an exact current durable handback before changing an already
  // qualified PR's draft state; never let an arbitrary blocker downgrade it.
  if(before.state.goalReady){
    const current=lifecycle.handback;
    requireThat(current?.checkpointId===lifecycle.checkpoint.checkpointId
      &&current.runId===lifecycle.workloads?.at(-1)?.runId&&same(current.blockers,blockers),
      'An already ready workflow requires a current exact durable handback before marking the PR blocked');
  }
  const row=await read(),section=['## GateReeve — blocked; not accepted',
    'Exact delivered head: `'+proof.commit+'`',
    'Unmet gates / blockers:',...blockers.map(item=>'- '+blockText(item)),'No merge or readiness is authorized.'].join('\n');
  const body=warrenBlockedBody(row.body,options.workflowId,section);
  await assertCurrent();
  requireThat((await read()).body===row.body,'PR description changed before blocked handback');
  if(body!==row.body)await run(root,['api','--method','PATCH',endpoint,'-f','body='+body]);
  await assertCurrent();
  const current=await read();
  requireThat(current.body===body,'Blocked PR description could not be verified');
  if(!current.draft)await run(root,['pr','ready',String(pr.number),'--repo',p.repository,'--undo']);
  const final=await read();await assertCurrent();
  requireThat(final.draft&&final.body===body,'Blocked draft handback could not be verified');
  return {kind:'warren-blocked-draft',workflowId:options.workflowId,checkpointId:lifecycle.checkpoint.checkpointId,
    head:proof.commit,pr:pr.number,url:pr.url,blockers:[...blockers],draft:true,bodyDigest:identity(body)};
}

// After the real core acceptance check passes, remove only our stale
// blocked section before ordinary review publication. Existing draft
// status and all unrelated PR description content are preserved.
export async function clearWarrenBlockedDraft(options,{observe=observeWarrenFinalDelivery,run=gh}={}){
  const {endpoint,root,read,assertCurrent}=await exactWarrenPrEditor(options,observe,run);
  const row=await read(),body=warrenBlockedBody(row.body,options.workflowId);
  if(body===String(row.body??''))return false;
  await assertCurrent();
  requireThat((await read()).body===row.body,'PR description changed before clearing blocked section');
  await run(root,['api','--method','PATCH',endpoint,'-f','body='+body]);
  requireThat((await read()).body===body,'Old blocked section could not be cleared');
  await assertCurrent();
  return true;
}
