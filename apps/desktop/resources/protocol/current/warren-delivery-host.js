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
    && repo.target===proof.target&&repo.target===p.source.base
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
