// D20 host reconstruction of the existing GateReeve native review contract.
// The workload may select only a retained intent for its authorized active
// GateReeve job. It cannot select a host path, command, prompt, or MCP launch.
import { mkdtemp, realpath, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CurrentStore, localPath } from './store.js';
import { project } from './core.js';
import { CONTRACT, identity, requireThat, gate } from './contracts.js';
import { checkRelocatedSource, contentIdentity } from './evidence.js';
import { boundaryReviewPacket, materializeIndependentReview, changedPaths, reviewContract } from './execution.js';
import { exportWorkflowCheckpoint, restoreWorkflowCheckpoint } from './warren-checkpoint.js';
import { reviewRequestIdentity } from './warren-review-request.js';
import { PLANNING_ARTIFACTS, planningInstructions, planningOutputSchema, planningReviewRule, raisedFromLight } from './delegation.js';
import { newView } from './source-views.js';
import { AGENT_WORKFLOW_PROTOCOL_VERSION, HIGH_CAPABILITY_PROFILE, sha256Digest, validateAgentWorkflowStageResult } from '../agent-workflow.js';

const HASH=/^sha256:[0-9a-f]{64}$/u;
const exact=(a,b)=>identity(a)===identity(b);
const fresh=(state,jobId)=>['IMPLEMENTING','ACCEPTING','INTEGRATED'].includes(state.phase)&&!state.paused&&!state.delegationBlocked
  && state.jobs[jobId]&&!state.jobs[jobId].finished&&!state.jobs[jobId].abandoned;
function active(ledger,workflowId,writer){
  const {admission,lifecycle}=ledger.status(workflowId);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId
    && lifecycle.workloads.at(-1)?.requestId===writer.requestId&&lifecycle.checkpoint,
  'Host reviewer lease is no longer associated with the active workload');
  return {admission,lifecycle};
}
function observedIntent(events,eventId){
  const event=events.find(event=>event.hash===eventId);
  requireThat(event?.type==='WARREN_REVIEW_INTENT'&&event.payload?.schemaVersion===1
    && event.payload.kind==='boundary-review','Unknown retained boundary review intent');
  return event;
}

// Caller supplies the actual host clone belonging to the configured Warren
// project, not a path taken from the request. The retained generation is
// immutable; the temporary copy is for the existing native view registry.
export async function prepareWarrenBoundaryReview({ledger,workflowId,writer,eventId,repository,adapters,workloadRoot='/workspace'}){
  requireThat(HASH.test(eventId),'Invalid retained review intent identity');
  const {admission,lifecycle}=active(ledger,workflowId,writer);
  const p=admission.preparation;
  const generation=lifecycle.checkpoint;
  const options={runId:p.authority.runId,storeId:p.authority.store.storeId,storeKey:p.authority.store.storeKey};
  const retained=new CurrentStore(generation.directory,generation.directory);
  const events=await retained.events(options.runId);
  const event=observedIntent(events,eventId),intent=event.payload;
  const state=project(events),boundary=events[intent.baseline?.sequence-1];
  requireThat(boundary?.hash===intent.baseline?.hash&&boundary.sequence<event.sequence,'Review baseline not retained before intent');
  const baseline=project(events.slice(0,boundary.sequence));
  requireThat(fresh(state,intent.jobId)&&state.candidate?.hash===baseline.candidate?.hash
    && exact(state.jobs[intent.jobId].input,intent.prepared)
    && state.jobs[intent.jobId].sequence<event.sequence
    && exact(state.decisions,baseline.decisions)&&state.dials.autonomy.value==='goal'
    && exact(state.dials.autonomy.mandate,admission.mandate)
    && exact(state.dials.autonomy.authority,admission.authority)
    && events.filter(row=>row.type==='WARREN_REVIEW_INTENT'&&row.payload.kind==='boundary-review'
      && row.payload.jobId===intent.jobId).length===1,
  'Review intent does not bind the active candidate and pending gate job');
  const value=await retained.json(intent.prepared);
  requireThat(value.contract===CONTRACT&&exact(value.candidate,baseline.candidate)
    && exact(value.gates,state.jobs[intent.jobId].gates)
    && value.gates.every(id=>['independent','assessment'].includes(gate(id).role))
    && value.configuration.provider===intent.provider&&value.configuration.model===intent.model
    && (value.configuration.reasoningEffort??'high')===intent.reasoningEffort,
  'Saved review job differs from intent');
  const candidate=await retained.json(value.candidate);
  requireThat(candidate.kind==='candidate'&&candidate.featureId===p.featureId&&candidate.repositories.length===1
    && candidate.repositories[0].alias===repository.alias&&candidate.repositories[0].identity.path===workloadRoot
    && candidate.repositories[0].identity.featureBaseSha===p.source.base
    && candidate.repositories[0].identity.releaseBranch===p.source.target
    && (candidate.scope!=='FEATURE'||candidate.repositories[0].base===p.source.base)
    && value.reviewContract===reviewContract(value.gates,candidate),
  'Candidate differs from the admitted one-repository feature and review contract');
  const sourceCheck=source=>checkRelocatedSource(source,repository,{repositoryKey:'github.com/'+p.repository,featureId:p.featureId});
  await sourceCheck(candidate);
  requireThat(exact(value.mandate,baseline.dials.autonomy.mandate)
    && exact(value.mandate,admission.mandate),'Review mandate differs from admitted authority');
  const adapter=adapters[intent.provider];
  requireThat(adapter&&['codex','claude-code'].includes(intent.provider),'Required native host adapter is unavailable');
  const desc=await adapter.describe();
  requireThat(desc.provider===intent.provider&&desc.model===intent.model&&desc.reasoningEffort===intent.reasoningEffort
    && Boolean(adapter.selfValidation)===intent.selfValidation,'Host evaluator capability differs from exact requested native policy');
  const history=[];
  for(const reference of value.history){
    const reviewerResult=await retained.json(reference);
    requireThat(baseline.results.some(ref=>ref.hash===(reviewerResult.originalResultHash??reference.hash)),
      'Review history is not retained in the frozen workflow baseline');
    history.push({reference,reviewerResult});
  }
  requireThat(Array.isArray(value.warrenHistoryPriorities)&&value.warrenHistoryPriorities.every(pair=>Array.isArray(pair)&&pair.length===2
    && HASH.test(pair[0])&&Number.isSafeInteger(pair[1])),'Missing bound review history priority map');
  const priorities=new Map(value.warrenHistoryPriorities);
  let changes=null;
  if(value.prior){
    const previous=await retained.json((await retained.json(value.prior)).input);
    changes=changedPaths(await retained.json(previous.candidate),candidate);
  }
  const documents=value.incorporated?.documents??[];
  for(const document of documents){
    requireThat(localPath(document.path).startsWith('incorporated/'),'Unexpected incorporated document path');
    await retained.get(document.ref);
  }
  const temp=await mkdtemp(join(await realpath(tmpdir()),'warren-review-view-'));
  let view=null;
  try{
    const checkpoint=await exportWorkflowCheckpoint(generation.directory,options);
    const restored=await restoreWorkflowCheckpoint(checkpoint,join(temp,'store'),options);
    const core={store:new CurrentStore(join(temp,'store'),restored.directory),context:{featureId:p.featureId,
      featureHome:join(repository.path,'docs/issues',p.featureId),workspaceRoot:repository.path,repositories:[repository]}};
    const {packet,ledgers,contractContext}=await boundaryReviewPacket(core,baseline,candidate,value,history,changes);
    const shaped=await materializeIndependentReview({core,state:baseline,candidate,prepared:intent.prepared,
      configuration:value.configuration,packet,jobId:intent.jobId,history,priorities,ledgers,contractContext,documents,
      selfValidation:intent.selfValidation,sourceCheck,sourceFeatureHome:join(workloadRoot,'docs/issues',p.featureId)});
    view=shaped.view;
    requireThat(shaped.fitted.fits&&reviewRequestIdentity(shaped.request)===intent.requestDigest,
      'Host-reconstructed native request differs from the retained exact request');
    return {adapter,request:shaped.request,intent,runId:options.runId,implementers:baseline.implementers,
      close:async()=>{try{await view.close()}finally{await rm(temp,{recursive:true,force:true})}}};
  }catch(error){try{await view?.close()}finally{await rm(temp,{recursive:true,force:true})}throw error}
}

// Planning review is a separate existing GateReeve contract. The host
// materializes only the named retained planning documents, never a workload
// directory or arbitrary file path.
export async function prepareWarrenPlanningReview({ledger,workflowId,writer,eventId,adapters}){
  requireThat(HASH.test(eventId),'Invalid retained planning intent identity');
  const {admission,lifecycle}=active(ledger,workflowId,writer),p=admission.preparation;
  const g=lifecycle.checkpoint, options={runId:p.authority.runId,storeId:p.authority.store.storeId,storeKey:p.authority.store.storeKey};
  const retained=new CurrentStore(g.directory,g.directory),events=await retained.events(options.runId);
  const event=events.find(row=>row.hash===eventId),intent=event?.payload;
  requireThat(event?.type==='WARREN_REVIEW_INTENT'&&intent?.kind==='planning-review'&&intent.schemaVersion===1
    && ['design','spec'].includes(intent.artifact)&&intent.selfValidation===false,'Unknown retained full-rigor planning intent');
  const boundary=events[intent.baseline?.sequence-1];
  requireThat(boundary?.hash===intent.baseline?.hash&&boundary.sequence<event.sequence,'Planning baseline was not retained before intent');
  const baseline=project(events.slice(0,boundary.sequence)),state=project(events);
  requireThat(!state.paused&&!['INTEGRATED','COMPLETE'].includes(state.phase)&&state.dials.rigor.value==='full'
    && exact(baseline.dials.autonomy.mandate,admission.mandate)&&exact(state.dials.autonomy.mandate,admission.mandate)
    && baseline.dials.autonomy.value==='goal'&&state.dials.autonomy.value==='goal'
    && exact(baseline.dials.autonomy.authority,admission.authority)
    && exact(state.dials.autonomy.authority,admission.authority)
    && !raisedFromLight(baseline),'Planning review differs from the admitted full-rigor mandate');
  requireThat(events.filter(row=>row.type==='WARREN_REVIEW_INTENT'&&row.payload.kind==='planning-review'
    && row.payload.operationId===intent.operationId).length===1,
    'Planning operation has competing retained intents');
  requireThat(!events.some(row=>row.sequence>event.sequence&&row.type==='PLANNING_REVIEWED'&&row.operation.id===intent.operationId),
    'Planning intent has already completed');
  const documents=intent.documents;
  const names=Object.keys(documents);
  const expected=intent.artifact==='design'?['design.md']:['design.md','spec.md','plan.md','issues.md'];
  requireThat(expected.every(name=>names.includes(name))&&names.every(name=>expected.includes(name)||intent.artifact==='design'&&name==='interview.md')
    && names.every(name=>documents[name].path===name),'Planning intent contains unexpected or missing documents');
  for(const ref of Object.values(documents))await retained.get(ref);
  const subject=intent.artifact==='design'?documents['design.md'].hash
    : identity({contract:CONTRACT,featureId:p.featureId,design:documents['design.md'],spec:documents['spec.md']});
  requireThat(subject===intent.subject,'Retained planning subject differs from the exact approved commitment bytes');
  const adapter=adapters[intent.provider],descriptor=adapter?await adapter.describe():null;
  requireThat(descriptor&&descriptor.provider===intent.provider&&descriptor.model===intent.model&&descriptor.reasoningEffort===intent.reasoningEffort
    && ['codex','claude-code'].includes(intent.provider),'Required native planning reviewer is unavailable');
  const temp=await mkdtemp(join(await realpath(tmpdir()),'warren-planning-view-'));
  let view=null;
  try{
    const checkpoint=await exportWorkflowCheckpoint(g.directory,options), restored=await restoreWorkflowCheckpoint(checkpoint,join(temp,'store'),options);
    const store=new CurrentStore(restored.directory,restored.directory);
    view=await newView(store,{runId:options.runId});
    await mkdir(join(view.root,'requirements'));
    for(const [name,ref] of Object.entries(documents))await writeFile(join(view.root,'requirements',localPath(name)),await store.get(ref),{mode:0o400,flag:'wx'});
    await view.seal();
    const packet={artifact:intent.artifact,decision:PLANNING_ARTIFACTS[intent.artifact].decision,rule:planningReviewRule(intent.artifact,false),
      subject,mandate:admission.mandate,instruction:baseline.dials.autonomy.authority,
      ...(intent.agentDecisions?{agentDecisions:intent.agentDecisions}:{}),
      documents:Object.entries(documents).map(([name,ref])=>({path:'requirements/'+name,hash:ref.hash}))};
    // Canonical retained JSON sorts object keys. The actual planning packet's
    // document order is the established commitment order, not map iteration
    // order after disk serialization.
    packet.documents=expected.filter(name=>documents[name]).concat(names.filter(name=>!expected.includes(name)))
      .map(name=>({path:'requirements/'+name,hash:documents[name].hash}));
    const request={protocolVersion:AGENT_WORKFLOW_PROTOCOL_VERSION,runId:options.runId,featureId:p.featureId,
      attemptId:identity({operation:intent.operationId,subject,documents}),module:{id:'gatereeve/planning-review',version:'1.0.0',digest:identity(planningOutputSchema)},
      stage:{id:'planning-review',role:'independent evaluator'},capabilityProfile:HIGH_CAPABILITY_PROFILE,
      policy:{repositoryAccess:'read-only',networkAccess:'deny',scratch:'isolated'},repositoryPath:view.root,
      snapshotDigest:identity(documents),instructions:planningInstructions,input:packet,outputSchema:planningOutputSchema,timeoutSeconds:intent.timeoutSeconds};
    requireThat(reviewRequestIdentity(request)===intent.requestDigest,'Host-reconstructed planning request differs from retained exact request');
    return {adapter,request,intent,runId:options.runId,implementers:baseline.implementers,
      close:async()=>{try{await view.close()}finally{await rm(temp,{recursive:true,force:true})}}};
  }catch(error){try{await view?.close()}finally{await rm(temp,{recursive:true,force:true})}throw error}
}

export async function executeWarrenReview(options,{onSpawn,signal,onPrompt,onOutput}={}){
  const {admission,lifecycle}=active(options.ledger,options.workflowId,options.writer);
  const store=new CurrentStore(lifecycle.checkpoint.directory,lifecycle.checkpoint.directory);
  const event=(await store.events(admission.preparation.authority.runId)).find(row=>row.hash===options.eventId);
  requireThat(event?.type==='WARREN_REVIEW_INTENT','No retained review intent');
  const prepared=await (event.payload.kind==='planning-review'?prepareWarrenPlanningReview(options):prepareWarrenBoundaryReview(options));
  const {adapter,request,intent}=prepared;
  let launched=false,normalized=[];
  try{
    active(options.ledger,options.workflowId,options.writer);
    signal?.throwIfAborted();
    const result=await adapter.runStage(request,{signal,onPrompt,onOutput,onSpawn:async()=>{launched=true;await onSpawn?.()},
      onNormalized:rows=>normalized.push(...rows)});
    validateAgentWorkflowStageResult(result);
    const r=result.receipt;
    requireThat(r.runId===prepared.runId&&r.attemptId===request.attemptId&&r.provider.id===intent.provider
      && r.provider.model===intent.model&&r.provider.reasoningEffort===intent.reasoningEffort
      && r.status==='completed'&&r.isolation.freshContext===true&&r.isolation.inheritedTurns===0
      && !prepared.implementers.includes(r.provider.contextId)&&exact(r.policy,request.policy)
      && exact(r.capabilityProfile,request.capabilityProfile)
      && r.digests.input===sha256Digest(request.input)&&r.digests.instructions===sha256Digest(request.instructions)
      && r.digests.snapshot===request.snapshotDigest&&Boolean(r.isolation.selfValidation)===intent.selfValidation,
    'Actual native host receipt differs from the exact retained intent');
    requireThat(launched||adapter.reportsSpawn!==true,'Native adapter did not report launch');
    return {result,normalized,launched:true,requestDigest:intent.requestDigest};
  }finally{await prepared.close()}
}
