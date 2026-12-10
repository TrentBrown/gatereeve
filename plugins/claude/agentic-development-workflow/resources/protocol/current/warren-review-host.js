// D20 host reconstruction of the existing GateReeve native review contract.
// The workload may select only a retained intent for its authorized active
// GateReeve job. It cannot select a host path, command, prompt, or MCP launch.
import { mkdtemp, realpath, rm, mkdir, writeFile, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { CurrentStore, localPath, readSafe } from './store.js';
import { project } from './core.js';
import { CONTRACT, ID, identity, requireThat, gate } from './contracts.js';
import { checkRelocatedSource, contentIdentity } from './evidence.js';
import { boundaryReviewPacket, materializeIndependentReview, changedPaths, reviewContract, reviewEnvelope, checkReviewVerdicts } from './execution.js';
import { exportWorkflowCheckpoint, restoreWorkflowCheckpoint } from './warren-checkpoint.js';
import { reviewRequestIdentity } from './warren-review-request.js';
import { warrenContinuationEvidence } from './warren-continuation-evidence.js';
import { PLANNING_ARTIFACTS, planningInstructions, planningOutputSchema, planningReviewRule, raisedFromLight } from './delegation.js';
import { newView } from './source-views.js';
import { planningRepairPacket } from './review-repair.js';
import { planningAttemptId } from './planning-attempt.js';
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
export async function prepareWarrenBoundaryReview({ledger,workflowId,writer,eventId,repository,adapters,workloadRoot='/workspace',sourceBindings=[]}){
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
  requireThat(exact(value.warrenContinuationEvidence??null,warrenContinuationEvidence(ledger,workflowId,writer)),
    'Native review input does not bind the actual scoped host continuation evidence');
  const candidate=await retained.json(value.candidate);
  requireThat(candidate.kind==='candidate'&&candidate.featureId===p.featureId&&candidate.repositories.length===1
    && candidate.repositories[0].alias===repository.alias&&candidate.repositories[0].identity.path===workloadRoot
    && candidate.repositories[0].identity.featureBaseSha===p.source.base
    && candidate.repositories[0].identity.releaseBranch===p.source.target
    && (candidate.scope!=='FEATURE'||candidate.repositories[0].base===p.source.base)
    && value.reviewContract===reviewContract(value.gates,candidate),
  'Candidate differs from the admitted one-repository feature and review contract');
  const sourceCheck=source=>checkRelocatedSource(source,repository,{repositoryKey:'github.com/'+p.repository,featureId:p.featureId,sourceBindings});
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
    return {adapter,request:shaped.request,intent,runId:options.runId,implementers:baseline.implementers,contractContext,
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
    && ['design','spec'].includes(intent.artifact)&&intent.selfValidation===false
    && (intent.attempt===undefined||intent.attempt==='repair'&&intent.repair&&typeof intent.repair.diagnostic==='string'
      && (intent.repair.original===null||typeof intent.repair.original==='object')),'Unknown retained full-rigor planning intent');
  const boundary=events[intent.baseline?.sequence-1];
  requireThat(boundary?.hash===intent.baseline?.hash&&boundary.sequence<event.sequence,'Planning baseline was not retained before intent');
  const baseline=project(events.slice(0,boundary.sequence)),state=project(events);
  requireThat(!state.paused&&!['INTEGRATED','COMPLETE'].includes(state.phase)&&state.dials.rigor.value==='full'
    && exact(baseline.dials.autonomy.mandate,admission.mandate)&&exact(state.dials.autonomy.mandate,admission.mandate)
    && baseline.dials.autonomy.value==='goal'&&state.dials.autonomy.value==='goal'
    && exact(baseline.dials.autonomy.authority,admission.authority)
    && exact(state.dials.autonomy.authority,admission.authority)
    && !raisedFromLight(baseline),'Planning review differs from the admitted full-rigor mandate');
  // One intent per (operation, attempt): an initial attempt and at most one repair turn (#135).
  requireThat(events.filter(row=>row.type==='WARREN_REVIEW_INTENT'&&row.payload.kind==='planning-review'
    && row.payload.operationId===intent.operationId&&(row.payload.attempt??null)===(intent.attempt??null)).length===1,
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
    // A repair turn's packet is the first packet plus the retained repair inputs.
    const input=intent.attempt==='repair'?planningRepairPacket(packet,intent.repair.original,intent.repair.diagnostic):packet;
    const request={protocolVersion:AGENT_WORKFLOW_PROTOCOL_VERSION,runId:options.runId,featureId:p.featureId,
      attemptId:planningAttemptId(intent.operationId,subject,documents,intent.attempt??null),module:{id:'gatereeve/planning-review',version:'1.0.0',digest:identity(planningOutputSchema)},
      stage:{id:'planning-review',role:'independent evaluator'},capabilityProfile:HIGH_CAPABILITY_PROFILE,
      policy:{repositoryAccess:'read-only',networkAccess:'deny',scratch:'isolated'},repositoryPath:view.root,
      snapshotDigest:identity(documents),instructions:planningInstructions,input,outputSchema:planningOutputSchema,timeoutSeconds:intent.timeoutSeconds};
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
    // Independently apply the existing verdict contract to the host's frozen
    // packet. Keep this result on the host for subsequent delivery qualification;
    // the workload's normalized GateReeve verdict is not sufficient by itself.
    let qualifiedVerdicts=null;
    if(prepared.contractContext)try{
      qualifiedVerdicts=checkReviewVerdicts(reviewEnvelope(result.output).output.verdicts,prepared.contractContext);
    }catch{
      // Preserve the ordinary workload-side invalid-response repair path.
      // An invalid output simply cannot qualify as host delivery evidence.
    }
    return {result,normalized,qualifiedVerdicts,launched:true,requestDigest:intent.requestDigest};
  }finally{await prepared.close()}
}


// Authenticate a completed current-candidate gate result against the actual
// host-native execution. This is a proof component, not delivery authority:
// the coordinator still needs the complete current FEATURE handoff, gate
// convergence, remote lease and protection checks before any write.
export async function qualifyRetainedWarrenReview({ledger,workflowId,writer,reviewRoot,resultRef,gateId}){
  const initial=active(ledger,workflowId,writer);
  return qualifyStoredWarrenReview({ledger,workflowId,reviewRoot,resultRef,gateId,...initial,
    guard:()=>active(ledger,workflowId,writer)});
}

// This is NOT the live handoff authority. After reaped exact delivered
// source is independently observed, authenticate a prior paired review of
// the same exact source solely to preserve historical runner coverage.
export async function qualifyHistoricalWarrenReview({ledger,workflowId,reviewRoot,resultRef,candidateRef}){
  const guard=()=>{
    const row=ledger.status(workflowId),{admission,lifecycle}=row,work=lifecycle.workloads.at(-1);
    requireThat(!lifecycle.cancelled&&!lifecycle.active&&!lifecycle.pending
      &&lifecycle.verification?.admissionId===admission.admissionId&&lifecycle.checkpoint
      &&work?.execution==='succeeded'&&work.delivery?.state==='terminal'&&work.delivery.result?.outcome==='delivered',
      'Historical coverage requires an exact reaped governed delivery');
    return row;
  };
  const initial=guard();
  return qualifyStoredWarrenReview({ledger,workflowId,reviewRoot,resultRef,gateId:'review',...initial,guard,candidateRef});
}
async function qualifyStoredWarrenReview({ledger,workflowId,reviewRoot,resultRef,gateId,admission,lifecycle,guard,candidateRef=null}){
  const p=admission.preparation, generation=lifecycle.checkpoint;
  const store=new CurrentStore(generation.directory,generation.directory);
  const events=await store.events(p.authority.runId),state=project(events);
  requireThat(!state.paused&&state.dials.autonomy.value==='goal'
    && exact(state.dials.autonomy.mandate,admission.mandate)
    && exact(state.dials.autonomy.authority,admission.authority)
    && state.results.some(ref=>exact(ref,resultRef)),'Native review is not a retained result of the authorized workflow');
  if(candidateRef){
    const old=await store.json(candidateRef),current=await store.json(state.candidate),proof=lifecycle.workloads.at(-1).delivery.proof;
    requireThat(old.scope==='FEATURE'&&current.scope==='FEATURE'&&old.repositories.length===1&&current.repositories.length===1
      &&exact(state.candidate,proof.candidate)&&old.repositories[0].head===proof.commit&&current.repositories[0].head===proof.commit
      &&old.repositories[0].target===proof.target&&current.repositories[0].target===proof.target
      &&contentIdentity(old)===contentIdentity(current),
      'Historical coverage differs from the exact current delivered source');
  }
  const report=await store.json(resultRef), receipt=await store.json(report.receipt);
  const input=await store.json(report.input), job=state.jobs[receipt.jobId];
  requireThat(report.kind==='result'&&report.contract===CONTRACT&&report.runId===p.authority.runId
    && report.featureId===p.featureId&&report.gate===gateId&&['PASS','FAIL'].includes(report.outcome)
    && ['independent','assessment'].includes(gate(gateId).role)
    && receipt.kind==='execution'&&receipt.contract===CONTRACT&&receipt.role===gate(gateId).role
    && receipt.runId===p.authority.runId&&receipt.input===report.input.hash
    && exact(input.gates,receipt.gates)
    && input.gates.includes(gateId)&&receipt.gates.includes(gateId)
    && exact(input.candidate,candidateRef??state.candidate)&&job?.finished&&!job.abandoned
    && exact(job.input,report.input)&&job.results.some(ref=>exact(ref,resultRef)),
  'Native review does not bind the exact current candidate and completed gate job');
  if(gateId==='review')requireThat(input.roundPolicy&&input.configuration.reviewerSelection===state.reviewerSelection?.event
    && exact(input.mandate,admission.mandate),'Boundary review is not from the current selected reviewers and mandate');
  const intents=events.filter(row=>row.type==='WARREN_REVIEW_INTENT'
    && row.payload.kind==='boundary-review'&&row.payload.jobId===receipt.jobId);
  requireThat(intents.length===1,'Native review has no unique retained execution intent');
  const event=intents[0],intent=event.payload;
  requireThat(job.sequence<event.sequence&&event.sequence<job.finishedSequence
    && exact(intent.prepared,report.input)&&HASH.test(intent.requestDigest)
    && intent.provider===input.configuration.provider&&intent.model===input.configuration.model
    && intent.reasoningEffort===(input.configuration.reasoningEffort??'high'),
  'Native intent differs from the completed gate job');
  // Locate the host-owned receipt by its actual historical Warren association,
  // not by the current workload ID (a continuation may consume old evidence).
  const correlations=ledger.status(workflowId).correlation.filter(row=>row.eventId===event.hash);
  const association=correlations[0];
  requireThat(correlations.length===1&&association.jobId===receipt.jobId
    && association.attemptId===report.input.hash&&ID.test(association.warrenRunId)
    && lifecycle.workloads.some(row=>row.runId===association.warrenRunId),
  'Native review intent lacks its retained host workload association');
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId)&&HASH.test(event.hash),'Invalid native review retention identity');
  const root=resolve(reviewRoot),info=await lstat(root);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&await realpath(root)===root&&(info.mode&0o077)===0,
    'Native review root is not a private host directory');
  const path=workflowId+'/'+association.warrenRunId+'/'+event.hash.slice(7)+'/result.json';
  const file=await lstat(join(root,path));
  requireThat(file.isFile()&&!file.isSymbolicLink()&&(file.mode&0o077)===0,'Unsafe retained host native review');
  const record=JSON.parse((await readSafe(root,path)).toString('utf8'));
  requireThat(record.schemaVersion===1&&record.eventId===event.hash&&record.requestDigest===intent.requestDigest
    && record.status==='completed'&&record.launched===true&&Array.isArray(record.qualifiedVerdicts),
  'No completed independently qualified host verdict for the retained intent');
  validateAgentWorkflowStageResult(record.result);
  const native=record.result.receipt;
  requireThat(native.runId===p.authority.runId&&native.attemptId===report.input.hash
    && native.provider.id===intent.provider&&native.provider.model===intent.model
    && native.provider.reasoningEffort===intent.reasoningEffort&&native.status==='completed'
    && native.isolation.freshContext===true&&native.isolation.inheritedTurns===0
    && !state.implementers.includes(native.provider.contextId)
    && native.policy.repositoryAccess==='read-only'&&native.policy.networkAccess==='deny'&&native.policy.scratch==='isolated'
    && Boolean(native.isolation.selfValidation)===intent.selfValidation
    && exact(native.capabilityProfile,HIGH_CAPABILITY_PROFILE)
    && receipt.evaluator?.contextId===native.provider.contextId&&receipt.evaluator.provider===native.provider.id
    && receipt.evaluator.model===native.provider.model&&receipt.evaluator.reasoningEffort===native.provider.reasoningEffort
    && receipt.evaluator.freshContext===true&&receipt.evaluator.inheritedTurns===0
    && exact(receipt.evaluator.capabilityProfile,native.capabilityProfile),
  'Retained workflow receipt differs from the actual independent host execution');
  requireThat(report.artifacts?.length>=2
    && exact(await store.json(report.artifacts[0]),native)
    && exact(await store.json(report.artifacts[1]),record.result.output),
  'Workflow native receipt or output differs from host-retained evidence');
  const qualified=record.qualifiedVerdicts.filter(row=>row.gate===gateId);
  requireThat(qualified.length===1&&qualified[0].outcome===report.outcome&&!qualified[0].invalidVerdictContract,
    'Workflow verdict differs from host qualification');
  // The executor adds normalization/activity and bookkeeping to the canonical
  // verdict. All substantive canonical verdict fields must still match.
  const semantic=value=>Object.fromEntries(Object.entries(value).filter(([key])=>![
    'contract','kind','featureId','runId','input','receipt','artifacts','runner','activity',
    'mode','prior','priorCandidate','reviewerLaunched','normalized'
  ].includes(key)));
  requireThat(exact(semantic(report),semantic(qualified[0])),
    'Workflow verdict content differs from host qualification');
  requireThat(guard().lifecycle.checkpoint.checkpointId===generation.checkpointId,
    'Authoritative checkpoint changed during native review qualification');
  return {provider:native.provider.id,contextId:native.provider.contextId,gate:gateId,outcome:report.outcome,
    eventId:event.hash,result:resultRef,checkpointId:generation.checkpointId};
}
