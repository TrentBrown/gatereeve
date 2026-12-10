// P9: independently bind a local FEATURE handoff to the latest retained
// workflow and actual host-native review evidence. This module does no GitHub
// or Warren writes; the trusted owner must still observe live branch
// protection, remote lease and run identity before authorizing delivery.
import { CurrentStore } from './store.js';
import { project, requiredGate } from './core.js';
import { CONTRACT, GATES, identity, requireThat } from './contracts.js';
import { checkRelocatedSource } from './evidence.js';
import { allowedRunOutcome } from './autonomous.js';
import { qualifyRetainedWarrenReview } from './warren-review-host.js';
import { githubRepository,githubIssueTracker } from './github-issues.js';
import { observeWarrenLocalRepository } from './warren-local-source.js';
import { sourceGit } from './git-source.js';
import { governedAuthorization } from './warren-api.js';
import { retainWarrenSourceBundle } from './warren-source-archive.js';
import { observeMountedWarrenRuntime } from './warren-bootstrap.js';
import { realpath } from 'node:fs/promises';
import { requireAssessedSteers } from './warren-steers.js';

const same=(a,b)=>identity(a)===identity(b);
function active(ledger,workflowId,writer){
  const {admission,lifecycle,correlation}=ledger.status(workflowId);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId
    && lifecycle.workloads.at(-1)?.requestId===writer.requestId
    && lifecycle.checkpoint&&same(lifecycle.checkpoint.writer,writer),
  'Delivery requires a current checkpoint of the active authorized workload');
  return {admission,lifecycle,correlation};
}

export async function qualifyWarrenHandoff({ledger,workflowId,writer,reviewRoot,repository}){
  const {admission,lifecycle,correlation}=active(ledger,workflowId,writer);
  const p=admission.preparation, checkpoint=lifecycle.checkpoint;
  if(lifecycle.verification?.package?.inventoryDigest)
    requireThat(lifecycle.workloads.at(-1)?.runtimePin?.inventoryDigest===lifecycle.verification.package.inventoryDigest,
      'Exact mounted workload runtime was not observed and retained');
  const store=new CurrentStore(checkpoint.directory,checkpoint.directory);
  const events=await store.events(p.authority.runId), state=project(events);
  const handoff=state.warrenHandoff,event=events.find(row=>row.hash===handoff?.event);
  requireThat(event?.type==='WARREN_DELIVERY_READY'&&state.ready&&!state.paused&&!state.delegationBlocked
    && events.at(-1)?.hash===event.hash
    && !Object.values(state.jobs).some(job=>!job.finished&&!job.abandoned)
    && ['IMPLEMENTING','ACCEPTING'].includes(state.phase)&&state.dials.rigor.value==='full'
    && state.dials.autonomy.value==='goal'&&same(state.dials.autonomy.mandate,admission.mandate)
    && same(state.dials.autonomy.authority,admission.authority),
  'No current local FEATURE handoff under the admitted workflow authority');
  const proof=event.payload;
  requireThat(proof.schemaVersion===1&&proof.kind==='warren-local-delivery-handoff'
    && proof.runId===p.authority.runId&&proof.featureId===p.featureId
    && same(proof.candidate,state.candidate)&&same(proof.mandate,admission.mandate)
    && same(proof.authority,admission.authority),
  'Handoff does not bind the current candidate and admitted authority');
  const candidate=await store.json(state.candidate),repo=candidate.repositories?.[0];
  requireThat(candidate.contract===CONTRACT&&candidate.kind==='candidate'&&candidate.scope==='FEATURE'
    && candidate.featureId===p.featureId&&candidate.repositories.length===1
    && repo.head===proof.commit&&repo.base===proof.base&&repo.base===p.source.base
    && repo.target===proof.target&&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(repo.target)
    && repo.identity.releaseBranch===proof.targetBranch&&proof.targetBranch===p.source.target
    && repo.identity.featureBaseSha===p.source.base&&p.source.branch!==p.source.target
    && proof.hostedCiPending===repo.files.some(file=>file.path.startsWith('.github/workflows/')),
  'Delivery candidate differs from the admitted exact feature source or target');
  requireThat(correlation.some(row=>row.eventId===event.hash&&row.warrenRunId===writer.runId
    && row.candidateSha===repo.head),'Handoff lacks the actual active-workload correlation');
  requireThat(proof.protection?.length===1&&proof.protection[0].protected===true
    && proof.protection[0].branch===p.source.target&&proof.protection[0].ownerRepo.toLowerCase()===p.repository,
  'Local handoff lacks target protection evidence');
  // Recheck the exact source closure through the trusted host repository.
  await checkRelocatedSource(candidate,repository,{repositoryKey:'github.com/'+p.repository,featureId:p.featureId});
  const required=GATES.filter(gate=>gate.at==='acceptance'&&requiredGate(state,gate));
  requireThat(Array.isArray(proof.outcomes)&&new Set(proof.outcomes.map(item=>item.id)).size===proof.outcomes.length,
    'Missing or ambiguous handoff outcomes');
  // The local trusted core supplies its checked runner/core outcomes. Verify
  // the required inventory and retained closure; do not promote waivers into
  // unattended acceptance. Native independent evidence also has host proof.
  for(const definition of required){
    const outcome=proof.outcomes.find(item=>item.id===definition.id);
    requireThat(outcome?.required===true&&outcome.satisfied===true&&allowedRunOutcome(state,outcome),
      'Local handoff has an unqualified mandatory gate: '+definition.id);
    await store.closure(outcome);
    if(definition.role==='runner'){
      const result=await store.json(outcome.result), input=await store.json(result.input);
      requireThat(state.results.some(ref=>same(ref,outcome.result))&&result.outcome==='PASS'
        && same(input.candidate,state.candidate)&&result.gate===(definition.id==='code-health'?'verification':definition.id),
      'Local runner proof does not bind the exact candidate: '+definition.id);
    }else if(definition.role==='independent'&&definition.id!=='review'){
      const result=await qualifyRetainedWarrenReview({ledger,workflowId,writer,reviewRoot,
        resultRef:outcome.result,gateId:definition.id});
      requireThat(result.outcome===outcome.outcome&&result.checkpointId===checkpoint.checkpointId,
        'Independent gate does not bind the current host checkpoint: '+definition.id);
    }
  }
  const review=proof.outcomes.find(item=>item.id==='review');
  const verification=proof.outcomes.find(item=>item.id==='verification');
  requireThat(review?.reviews?.length===2&&review.reviews[0].hash!==review.reviews[1].hash,
    'Handoff requires both independent boundary reviews');
  const members=await Promise.all(review.reviews.map(resultRef=>qualifyRetainedWarrenReview({
    ledger,workflowId,writer,reviewRoot,resultRef,gateId:'review'
  })));
  requireThat(new Set(members.map(member=>member.provider)).size===2
    && members.every(member=>['codex','claude-code'].includes(member.provider))
    && new Set(members.map(member=>member.contextId)).size===2
    && members.every(member=>member.checkpointId===checkpoint.checkpointId),
  'Handoff reviews are not distinct qualified host-native perspectives');
  for(const member of members){
    const result=await store.json(member.result),input=await store.json(result.input);
    requireThat(input.consumed?.some(ref=>same(ref,verification.result)),
      'Host-native review did not assess the exact handoff Verification');
  }
  if(review.outcome==='FAIL'){
    requireThat(state.adjudications.some(record=>same(record,review.adjudication)
      && record.pair===review.reviewPair&&same(record.candidate,state.candidate)
      && same(record.reviews,review.reviews)&&record.grant===state.dials.autonomy.event
      && record.selection===state.reviewerSelection?.event),
    'Handoff residual-risk adjudication is not retained for this exact pair');
  }
  requireThat(active(ledger,workflowId,writer).lifecycle.checkpoint.checkpointId===checkpoint.checkpointId,
    'Authoritative checkpoint changed during delivery qualification');
  return {schemaVersion:1,kind:'warren-qualified-local-handoff',workflowId,runId:writer.runId,
    checkpointId:checkpoint.checkpointId,eventId:event.hash,candidate:state.candidate,
    commit:repo.head,branch:p.source.branch,target:repo.target,targetBranch:p.source.target,
    reviewResults:members,hostedCiPending:proof.hostedCiPending};
}


// The independently reviewed candidate must include the actual current
// protected target, not merely declare it. A refresh is allowed only in
// the existing approved direction and must preserve original/prior ancestry.
export async function qualifyWarrenTargetRefresh({repository,originalBase,priorTarget,target,branch,head}){
  const sha=/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
  requireThat([originalBase,priorTarget,target,head].every(value=>sha.test(value)),'Invalid target refresh source pins');
  await sourceGit(repository,['merge-base','--is-ancestor',target,head]);
  if(target===originalBase&&priorTarget===originalBase)return null;
  requireThat(!/^development(?:-|$)/u.test(branch),'Development sink cannot be refreshed into a topic');
  await sourceGit(repository,['merge-base','--is-ancestor',originalBase,target]);
  await sourceGit(repository,['merge-base','--is-ancestor',priorTarget,target]);
  return {schemaVersion:1,kind:'warren-target-refresh',branch,originalBase,priorTarget,target,head};
}

// Independently observe live GitHub and Warren facts before the coordinator
// reserves the immutable delivery intent. No network write is made here.
export async function qualifyLiveWarrenDelivery({ledger,workflowId,writer,reviewRoot,sourceRoot,dataRoot,client,bootstrapConfig,tracker=githubIssueTracker()}){
  const {admission,lifecycle}=active(ledger,workflowId,writer),p=admission.preparation;
  requireThat(lifecycle.verification?.admissionId===admission.admissionId,
    'Live delivery requires actual verified host admission');
  if(lifecycle.verification.package?.inventoryDigest){
    requireThat(bootstrapConfig?.packageRoot&&bootstrapConfig?.nodePath,'Host runtime observation is unavailable');
    const nodePath=await realpath(bootstrapConfig.nodePath);
    const observed=await observeMountedWarrenRuntime({...lifecycle.verification.package,packageRoot:bootstrapConfig.packageRoot,nodePath},
      {packageRoot:bootstrapConfig.packageRoot,nodePath});
    requireThat(same(observed,lifecycle.workloads.at(-1).runtimePin),'Host package or actual workload runtime pin changed after bootstrap');
  }

  const namespace=lifecycle.verification.workspace?.repositories;
  requireThat(namespace&&Object.keys(namespace).length===1,'Admitted single-repository workspace policy unavailable');
  const repository=await observeWarrenLocalRepository({client,ledger,workflowId,writer,dataRoot,alias:Object.keys(namespace)[0]});
  const proof=await qualifyWarrenHandoff({ledger,workflowId,writer,reviewRoot,repository});
  const retained=ledger.status(workflowId).lifecycle.checkpoint;
  const expectedArchive=retained.sourceArchives?.[proof.candidate.hash];
  requireThat(expectedArchive?.candidateHash===proof.candidate.hash&&sourceRoot,
    'Delivery requires the already-retained exact source archive');
  const store=new CurrentStore(retained.directory,retained.directory);
  // #267: every steer Warren delivered to a workload of this workflow is
  // observed unchanged and assessed against the mandate, before any intent.
  await requireAssessedSteers({client,admission,lifecycle,state:project(await store.events(p.authority.runId))});
  const archive=await retainWarrenSourceBundle({root:sourceRoot,workflowId,candidateRef:proof.candidate,
    candidate:await store.json(proof.candidate),repository,repositoryKey:'github.com/'+p.repository,featureId:p.featureId});
  requireThat(same(archive,expectedArchive),'Source archive changed after checkpoint qualification');
  const response=await client.project(admission.warren.projectId),project=response.project??response;
  requireThat(project?.id===admission.warren.projectId&&project.defaultBranch===p.source.target
    &&githubRepository(project.gitUrl,repository.path)===p.repository,'Live Warren project differs from admitted GitHub target');
  const previous=lifecycle.workloads.slice(0,-1).findLast(row=>row.delivery?.result?.outcome==='delivered');
  const expectedRemoteSha=previous?.delivery.result.commit??p.source.head;
  requireThat(!previous||proof.commit!==expectedRemoteSha,'CI continuation must deliver a changed independently qualified head');
  const protection=await tracker.observeProtection(p.repository,p.source.target);
  requireThat(protection.name===proof.targetBranch&&protection.protected===true&&protection.sha===proof.target,
    'Protected release branch changed; park rather than deliver stale proof');
  const refresh=await qualifyWarrenTargetRefresh({repository,originalBase:p.source.base,priorTarget:previous?.delivery.proof.target??p.source.base,
    target:proof.target,branch:p.source.target,head:proof.commit});
  if(refresh)proof.targetRefresh=refresh;
  requireThat(await tracker.observeBranch(p.repository,proof.branch)===expectedRemoteSha,
    'Remote topic moved beyond the exact prepared or last-delivered lease');
  await sourceGit(repository,['merge-base','--is-ancestor',expectedRemoteSha,proof.commit]);
  const prs=await tracker.observeTopicPullRequests(p.repository,proof.branch);
  requireThat(previous?prs.length===1&&prs[0].state==='open'&&prs[0].target===p.source.target&&prs[0].head===expectedRemoteSha:prs.length===0,
    'Topic PR inventory is unexpected; do not create or authorize a second PR');
  const {run}=await client.run(writer.runId);
  requireThat(run?.id===writer.runId&&run.projectId===admission.warren.projectId
    &&run.state==='running'&&run.agentEndedAt===null&&run.deliveryMode==='governed'
    &&run.branch===proof.branch&&run.ref===proof.targetBranch&&run.baseCommit===expectedRemoteSha
    &&run.deliveryAuthorization===null,
  'Live workload, source or existing authorization differs from the admitted delivery intent');
  requireThat(active(ledger,workflowId,writer).lifecycle.checkpoint.checkpointId===proof.checkpointId,
    'Authoritative checkpoint changed during live delivery observation');
  return {proof,authorization:governedAuthorization({commit:proof.commit,branch:proof.branch,
    expectedRemoteSha,openPr:!previous}),priorPullRequest:previous?prs[0]:null};
}

// Host-only: freeze one exact qualified intent before authorizing Warren.
// A dropped response leaves the durable pending intent; reconciliation must
// read Warren before making any further effect. The workload can only poll
// its scoped acknowledgement, never supply or replace the authorization.
export async function authorizeWarrenHandoff(options){
  const {ledger,workflowId,writer,client}=options;
  const {proof,authorization,priorPullRequest}=await qualifyLiveWarrenDelivery(options);
  const reserved=ledger.reserveDelivery(workflowId,'delivery-intent-'+proof.eventId.slice(7),writer,proof,authorization);
  requireThat(!reserved.replayed,'Existing delivery intent must be reconciled, not reposted');
  const current=active(ledger,workflowId,writer).lifecycle;
  requireThat(current.workloads.at(-1)?.delivery?.state==='pending'
    && current.checkpoint.checkpointId===proof.checkpointId,'Reserved delivery is no longer current');
  // Warren independently rejects an ended/cancelled run and enforces the
  // expected remote lease at reap; both checks remain required.
  try{
    const observed=await client.authorizeDelivery(writer.runId,authorization);
    const ack=ledger.acknowledgeDelivery(workflowId,'delivery-ack-'+proof.eventId.slice(7),writer,observed.run);
    return {proof,authorization,receipt:ack.state.workloads.at(-1).delivery.receipt,priorPullRequest};
  }catch(error){
    // Do not acknowledge a lost or cancelled lease. The coordinator owns the
    // operator cancellation path; make a best effort to revoke any live pin,
    // but never claim withholding without the eventual Warren receipt.
    if(ledger.status(workflowId).lifecycle.cancelled){
      await client.revokeDeliveryAuthorization(writer.runId).catch(()=>{});
      await client.cancel(writer.runId).catch(()=>{});
    }
    throw error;
  }
}

export async function reconcileWarrenDelivery({ledger,workflowId,writer,client}){
  const {lifecycle}=ledger.status(workflowId),work=lifecycle.workloads.find(row=>row.runId===writer.runId);
  requireThat(work?.requestId===writer.requestId,'Delivery reconciliation must identify the observed workload');
  const {run}=await client.run(writer.runId);
  requireThat(run?.id===writer.runId&&run.projectId===work.projectId&&run.deliveryMode==='governed',
    'Warren delivery reconciliation returned a different run');
  if(['succeeded','failed','cancelled','interrupted'].includes(run.state)&&run.reapedAt){
    ledger.observeDelivery(workflowId,'delivery-terminal-'+writer.runId,writer.runId,run);
    // Warren's terminal URL is a retained locator, not forge acceptance.
    const latest=ledger.status(workflowId),delivery=latest.lifecycle.workloads.find(row=>row.runId===writer.runId)?.delivery;
    if(delivery?.result?.outcome==='delivered'&&typeof run.prUrl==='string'){
      const match=/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)$/iu.exec(run.prUrl);
      if(match&&match[1].toLowerCase()===latest.admission.preparation.repository)
        ledger.recordPullRequest(workflowId,'warren-reported-pr-'+writer.runId,writer.runId,{number:Number(match[2]),url:run.prUrl,
          head:delivery.result.commit,target:latest.admission.preparation.source.target,state:'reported-by-warren'});
    }

    if(ledger.status(workflowId).lifecycle.active===writer.runId)
      ledger.ended(workflowId,'execution-terminal-'+writer.runId,writer.runId,run.state);
    return ledger.status(workflowId).lifecycle.workloads.find(row=>row.runId===writer.runId);
  }
  if(lifecycle.cancelled){
    await client.revokeDeliveryAuthorization(writer.runId).catch(()=>{});
    await client.cancel(writer.runId).catch(()=>{});
    return {state:'cancellation-pending'};
  }
  if(work.delivery?.state==='pending'&&run.deliveryAuthorization){
    const ack=ledger.acknowledgeDelivery(workflowId,'delivery-ack-'+work.delivery.proof.eventId.slice(7),writer,run);
    return ack.state.workloads.find(row=>row.runId===writer.runId).delivery;
  }
  // Never make a second POST after a lost outcome; null on a live run is
  // unresolved rather than proof that the original operation did not occur.
  return {state:work.delivery?.state??'not-authorized'};
}
