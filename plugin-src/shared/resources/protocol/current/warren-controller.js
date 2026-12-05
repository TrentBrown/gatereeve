// Trusted host-side coordinator for a single admitted whole-workflow run.
// This module is intentionally not a generic Warren job scheduler.
import { lstat,realpath,open,unlink,mkdtemp,rm } from 'node:fs/promises';
import { join,resolve,dirname } from 'node:path';
import { identity,requireThat,identifier } from './contracts.js';
import { githubRepository,githubIssueTracker } from './github-issues.js';
import { buildWorkloadRequest,matchingWarrenRuns,reconcileReservedRun,requireGovernedDeliveryCapability } from './warren-api.js';
import { observeWarrenLocalRepository } from './warren-local-source.js';
import { openCheckpointTransport } from './warren-checkpoint-transport.js';
import { openWarrenReviewTransport } from './warren-review-transport.js';
import { retainWarrenSourceBundle,restoreWarrenWorkflowSources } from './warren-source-archive.js';
import { authorizeWarrenHandoff,reconcileWarrenDelivery } from './warren-delivery-host.js';
import { CurrentStore } from './store.js';
import { CurrentCore,project } from './core.js';
import { codeHealthRequired,optOutSubject } from './code-health.js';
import { exportWorkflowCheckpoint,restoreWorkflowCheckpoint,retainWarrenCheckpoint } from './warren-checkpoint.js';
import { git } from './evidence.js';

const SHA=/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const terminal=new Set(['succeeded','failed','cancelled','interrupted']);
const safePath=path=>typeof path==='string'&&/^\/[A-Za-z0-9_./-]+$/u.test(path)&&resolve(path)===path;
const shell=path=>{requireThat(safePath(path),'Managed bootstrap paths must be absolute trusted paths');return "'"+path+"'"};
export function admittedReviewCapabilities(verification){
  const receipts=verification?.native?.receipts;
  requireThat(Array.isArray(receipts)&&receipts.length===2,'Both verified native reviewer capabilities are required');
  const capabilities=receipts.map(row=>{
    const provider=row.result?.receipt?.provider;
    requireThat(provider?.id===row.provider&&['claude-code','codex'].includes(provider.id)
      &&typeof provider.model==='string'&&/^[A-Za-z0-9._-]{1,100}$/u.test(provider.model)&&provider.reasoningEffort==='high',
    'Qualified native reviewer has an invalid public capability descriptor');
    return {provider:provider.id,model:provider.model,reasoningEffort:provider.reasoningEffort};
  });
  requireThat(new Set(capabilities.map(row=>row.provider)).size===2,'Distinct native reviewer providers required');
  return capabilities.sort((a,b)=>a.provider.localeCompare(b.provider));
}
export function managedWarrenBootstrap({nodePath,packageRoot,leaseDirectory,reviewCapabilities=null,continuationRemedy=null}){
  const cli=shell(join(packageRoot,'bin/workflow.js')),node=shell(nodePath),
    cp=shell(join(leaseDirectory,'checkpoint.json')),review=shell(join(leaseDirectory,'review.json'));
  const env='env PATH='+shell(dirname(nodePath))+':"$PATH" TMPDIR="$HOME" GATEREEVE_RUN_STORE_ROOT="$HOME/.local/share/gatereeve/warren-store" '
    +'GATEREEVE_WARREN_CHECKPOINT_LEASE='+cp+' GATEREEVE_WARREN_REVIEW_LEASE='+review;
  const g=env+' '+node+' '+cli;
  return [
    'You are the implementing agent for one explicitly admitted GateReeve software development workflow in /workspace.',
    'Use the exact approved design/spec/issue and fixed mandate; workflow authority is in the retained store, not this prompt.',
    'Wait for the two private lease files to exist (up to 120 seconds); never read or print their contents.',
    'Initialize using: '+g+' warren bootstrap --cwd /workspace --lease-file '+cp+' --review-lease-file '+review+' --run-store-root "$HOME/.local/share/gatereeve/warren-store"',
    'For all GateReeve commands use the same prefix: '+g,
    'Read the installed workflow guidance at '+shell(join(packageRoot,'resources/policy/WORKFLOW.md'))
      +' and '+shell(join(packageRoot,'resources/PROTOCOL.md'))+'; use the CLI --help for exact command syntax.',
    'Use the admitted Node toolchain '+node+' for local test commands, including any invoked through GateReeve runners.',
    'Before preparing a candidate, verify the current protected release target. If it advanced by ordinary fast-forward, retain the original feature base and original mandate, incorporate the exact new target into the topic only (never merge a development sink into another branch), record the refresh and revalidate affected proof. If the source is unavailable, non-ancestor or scope-changing, report the blocker.',
    'Prepare an assessed hosted CI plan in the exact gate configuration: configuration.validation={kind:"alternative",reason:"local verification before delivery",scope:"actual tests",ciRequiredChecks:["actual job name"]}. Set checks[i].ciCheck to the actual equivalent hosted job when it covers that receipt. Never invent coverage; if a local check has no equivalent hosted job, report the need for an isolated same-tree receipt before final readiness.',
    ...(reviewCapabilities?['Qualified host-native reviewer capabilities (non-secret; use these exact provider/model/reasoning triples through GateReeve; no local reviewer executable is needed): '+JSON.stringify(reviewCapabilities)]:[]),
    ...(continuationRemedy?['Authorized continuation remedy; preserve the same fixed mandate and all independent gates: '+continuationRemedy]:[]),
    'Follow the approved workflow, including plans, tests, local slice checkpoints, independent paired review, remediation and evidence.',
    'Do not directly push or open, update, or merge PRs. The host owns Git delivery. Do not alter the package, leases, credentials or other repos.',
    'After every candidate replacement, rerun each required runner gate (including dependency-scan) on the exact new candidate; content-equivalent earlier runner evidence is not sufficient for host delivery. Assess the final local Verification in both independent reviews.',
    'When full local FEATURE convergence is qualified, call '+g+' warren handoff --cwd /workspace',
    'Wait for the exact host acknowledgement using '+g+' warren await-delivery --lease-file '+cp+' --event <event returned by handoff> --commit <exact commit returned by handoff>',
    'End the agent only after that acknowledgement. If blocked, record '+g+' run park <file> with blockers, evidence and a structured question (no pr; see PROTOCOL.md Park record) so the host can ask the human, then end without claiming delivery or acceptance.'
  ].join('\n');
}
function verified(ledger,id){
  const row=ledger.status(id);
  requireThat(row.lifecycle.verification?.admissionId===row.admission.admissionId,'Verified host admission required');
  return row;
}
function expectedBase(admission,lifecycle){
  return lifecycle.workloads.findLast(row=>row.delivery?.result?.outcome==='delivered')?.delivery.result.commit??admission.preparation.source.head;
}
// A reserved but unresolved dispatch is always reconciled first. The exact
// prompt and request identity are deterministic across process restarts.
export async function dispatchWarrenWorkflow({ledger,workflowId,requestId,client,bootstrapConfig,continuation=null,tracker=githubIssueTracker(),revalidatedUnsent=false}){
  identifier(requestId,'dispatch request');
  let {admission,lifecycle}=verified(ledger,workflowId);
  const p=admission.preparation,baseCommit=expectedBase(admission,lifecycle);
  requireThat(SHA.test(baseCommit)&&!lifecycle.active&&!lifecycle.cancelled,'Existing active workload or invalid source lease');
  requireGovernedDeliveryCapability(await client.instance());
  const response=await client.project(admission.warren.projectId),project=response.project??response;
  requireThat(project.id===admission.warren.projectId&&githubRepository(project.gitUrl)===p.repository
    &&project.defaultBranch===p.source.target,'Observed Warren project differs from admitted repository');
  const target=await tracker.observeProtection(p.repository,p.source.target);
  requireThat(target.name===p.source.target&&target.protected&&SHA.test(target.sha)
    &&(target.sha===p.source.base||lifecycle.workloads.length>0&&!/^development(?:-|$)/u.test(p.source.target))
    &&await tracker.observeBranch(p.repository,p.source.branch)===baseCommit,
  'Release protection or exact remote source lease changed before dispatch');
  // Reconciliation is read-only regardless of subsequent target drift.
  // Before a fresh or known-unsent delivered continuation, however, the
  // observed protected target must be the one its retained trigger names.
  const priorDelivered=lifecycle.workloads.at(-1)?.delivery;
  if(continuation&&priorDelivered?.result?.outcome==='delivered'&&(!lifecycle.pending||lifecycle.pending.submission==='reserved')){
    const drift=lifecycle.targetDrifts?.find(row=>identity(row)===continuation.failure);
    requireThat(target.sha===(drift?.newTarget??priorDelivered.proof.target),
      'Protected release target changed after the continuation trigger observation');
  }
  const bootstrap=managedWarrenBootstrap({...bootstrapConfig,reviewCapabilities:admittedReviewCapabilities(lifecycle.verification),continuationRemedy:continuation?.remedy??null});
  if(lifecycle.pending){
    requireThat(lifecycle.pending.requestId===requestId&&identity(lifecycle.pending.continuation)===identity(continuation),
      'An ambiguous dispatch already exists; reconcile its exact request');
    const request=buildWorkloadRequest({admission,lifecycle,bootstrap,baseCommit,branchName:p.source.branch});
    if(lifecycle.pending.submission!=='reserved')
      return reconcileReservedRun(client,ledger,workflowId,request,'observe-'+identity(requestId).slice(7));
    // A durable explicitly unsent intent is recoverable by its exact
    // original request. The atomic submit claim below still permits one POST.
  }
  // First observe that no other live run exists for this dedicated project;
  // its lease mount is exclusive. This is not a general multi-tenant mount.
  requireThat((await client.runs(admission.warren.projectId)).every(row=>terminal.has(row.state)),
    'Dedicated project already has an active or ambiguous workload');
  const reserved=lifecycle.pending?{state:ledger.status(workflowId).lifecycle,replayed:true}:ledger.reserve(workflowId,requestId,continuation);
  if(!reserved.state.pending)return reserved;
  lifecycle=reserved.state;
  requireThat(lifecycle.pending.requestId===requestId&&identity(lifecycle.pending.continuation)===identity(continuation),'Reservation replay differs from the exact pending request');
  const request=buildWorkloadRequest({admission,lifecycle,bootstrap,baseCommit,branchName:p.source.branch});
  if(lifecycle.pending.submission!=='reserved')return reconcileReservedRun(client,ledger,workflowId,request,'observe-'+identity(requestId).slice(7));
  requireThat(!reserved.replayed||!continuation||lifecycle.workloads.at(-1)?.delivery?.result?.outcome!=='delivered'||revalidatedUnsent,
    'Known-unsent delivered continuation must revalidate its current CI or target trigger before submission');
  let result;
  const beforePost=()=>{
    const claim=ledger.beginDispatch(workflowId,'submit-'+identity(requestId).slice(7),requestId);
    requireThat(!claim.replayed,'Dispatch submission already claimed; reconcile without a second POST');
  };
  try{result=await client.dispatch(request,requestId,beforePost)}catch(error){
    if(ledger.status(workflowId).lifecycle.cancelled&&!ledger.status(workflowId).lifecycle.pending)
      return {state:ledger.status(workflowId).lifecycle};
    // Governed Warren validates HTTP 400 before inserting a run. Confirm
    // exact absence independently; every uncertain outcome stays pending.
    if(error.status===400&&error.method==='POST'){
      const inventory=await client.runs(admission.warren.projectId);
      if(matchingWarrenRuns(inventory,request).length===0)
        return ledger.rejectDispatch(workflowId,'reject-'+identity(requestId).slice(7),requestId,{status:400,observedMatches:0});
    }
    throw error;
  }
  requireThat(matchingWarrenRuns([result.run],request).length===1&&result.run.deliveryMode==='governed',
    'Warren dispatch response differs from exact reserved workload; reconcile without retry');
  const observed=ledger.observe(workflowId,'observe-'+identity(requestId).slice(7),requestId,{instanceId:admission.warren.instanceId,projectId:request.project,runId:result.run.id});
  if(observed.state.cancelled&&observed.state.active)
    await reconcileWarrenDelivery({ledger,workflowId,client,writer:{runId:result.run.id,requestId}});
  return { ...observed,state:ledger.status(workflowId).lifecycle };
}
async function privateDir(path){
  const info=await lstat(path);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&await realpath(path)===path,
    'Private host lease directory required');
  return path;
}
async function leaseFile(path,value){
  const file=await open(path,'wx',0o600);
  try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync()}finally{await file.close()}
}
// Trusted operator-side recovery before exposing any workload leases. A
// human-only policy decision is recorded with the existing core, on a copy
// of the retained store, then published by the existing generation CAS.
// The active continuation is the associated writer; no agent is asked to
// impersonate the human, and no original generation is edited in place.
export async function recordWarrenCodeHealthOptOut({ledger,workflowId,writer,checkpointRoot,context,operationId,decisionAuthority}){
  identifier(operationId,'human decision operation');
  const {admission,lifecycle}=verified(ledger,workflowId),p=admission.preparation,prior=lifecycle.checkpoint;
  const work=lifecycle.workloads.at(-1),grant=lifecycle.continuationGrants?.at(-1);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId&&work?.requestId===writer.requestId
    &&work.continuation&&grant?.codeHealthOptOut===true&&identity(decisionAuthority)===identity(grant.authority),
    'Human code-health decision requires the authorized active recovery and exact operator grant');
  const repo=context.repositories[0];
  requireThat(context.featureId===p.featureId&&context.repositories.length===1
    &&githubRepository((await git(repo.path,['config','--get','remote.'+repo.remote+'.url'])).trim())===p.repository,
    'Human recovery context differs from admitted repository and feature');
  const retained=new CurrentStore(prior.directory,prior.directory);
  const events=await retained.events(p.authority.runId),state=project(events);
  const input={kind:'opt-out-code-health',subject:optOutSubject(state),authority:decisionAuthority,
    reason:'Explicit human opt-out for this isolated workflow only',consequences:'Every other required verification, review and acceptance gate remains in force'};
  const operation={id:operationId,hash:identity({operation:'human.decide',input})};
  const existing=events.find(event=>event.operation.id===operationId);
  if(existing){
    requireThat(existing.operation.hash===operation.hash&&existing.type==='DECIDED'
      &&existing.payload.kind===input.kind,'Human recovery decision replay conflicts with retained event');
    return {state:lifecycle,replayed:true,event:existing};
  }
  requireThat(prior.checkpointId===grant.checkpointId&&codeHealthRequired(state),
    'Human recovery must bind the exact retained pre-decision checkpoint and required gate');
  const scratch=await mkdtemp(join(await realpath(checkpointRoot),'human-decision-'));
  try{
    const snapshot=await exportWorkflowCheckpoint(prior.directory,{runId:p.authority.runId});
    const restored=await restoreWorkflowCheckpoint(snapshot,join(scratch,'store'),{runId:p.authority.runId,...p.authority.store});
    const core=new CurrentCore(context,new CurrentStore(context.featureHome,restored.directory));
    const decided=await core.decide(input,operation);
    requireThat(decided.event.type==='DECIDED'&&!codeHealthRequired(decided.state),'Human decision did not opt out the required gate');
    const checkpoint=await exportWorkflowCheckpoint(restored.directory,{runId:p.authority.runId});
    const result=await retainWarrenCheckpoint({ledger,root:checkpointRoot,workflowId,operationId:'host-'+operationId,writer,
      prior:prior.checkpointId,checkpoint});
    return {...result,event:decided.event};
  }finally{await rm(scratch,{recursive:true,force:true})}
}

// Create only the two scoped mounted leases after actual run identity is
// observed. The caller has already provisioned the dedicated private mount.
export async function connectWarrenWorkflow({ledger,workflowId,writer,client,dataRoot,checkpointRoot,sourceRoot,reviewRoot,leaseDirectory,adapters,bootstrapConfig,
  tracker=githubIssueTracker()}){
  const {admission,lifecycle}=verified(ledger,workflowId),p=admission.preparation;
  requireThat(lifecycle.active===writer.runId&&lifecycle.workloads.at(-1)?.requestId===writer.requestId,
    'Scoped transport requires the observed live workload');
  const configuration=lifecycle.verification.workspace;
  requireThat(configuration?.featureId===p.featureId&&Object.keys(configuration.repositories??{}).length===1,
    'Admitted workspace policy is unavailable');
  const alias=Object.keys(configuration.repositories)[0];
  const repository=await observeWarrenLocalRepository({client,ledger,workflowId,writer,dataRoot,alias});
  const sourceBindings=await restoreWarrenWorkflowSources({ledger,workflowId,writer,root:sourceRoot,repository});
  await privateDir(leaseDirectory);
  const isContinuation=Boolean(lifecycle.workloads.at(-1).continuation);
  const baseCommit=expectedBase(admission,lifecycle);
  const {run}=await client.run(writer.runId);
  requireThat(run.baseCommit===baseCommit&&run.branch===p.source.branch,'Live bootstrap source differs from retained dispatch');
  const cp=await openCheckpointTransport({ledger,root:checkpointRoot,workflowId,writer,sourceBindings,
    bootstrapScope:{kind:isContinuation?'continuation':'initial',baseCommit,branch:p.source.branch,configuration,
      ...(lifecycle.workloads.at(-1).continuation?.answer?{answer:lifecycle.workloads.at(-1).continuation.answer}:{}),
      ...(lifecycle.verification.package?.inventoryDigest?{runtime:{...lifecycle.verification.package,packageRoot:bootstrapConfig?.packageRoot,nodePath:bootstrapConfig?.nodePath?await realpath(bootstrapConfig.nodePath):undefined}}:{})},
    observeProtection:async()=>tracker.observeProtection(p.repository,p.source.target),
    retainSource:({candidateRef,candidate})=>retainWarrenSourceBundle({root:sourceRoot,workflowId,candidateRef,candidate,
      repository,repositoryKey:'github.com/'+p.repository,featureId:p.featureId})});
  let review,checkpointFile=false,reviewFile=false;
  try{
    review=await openWarrenReviewTransport({ledger,root:reviewRoot,workflowId,writer,repository,adapters,sourceBindings});
    await leaseFile(join(leaseDirectory,'checkpoint.json'),{lease:cp.lease,
      options:{runId:p.authority.runId,...p.authority.store}});checkpointFile=true;
    await leaseFile(join(leaseDirectory,'review.json'),review.lease);reviewFile=true;
    return {repository,close:async()=>{
      await review.close();await cp.close();
      await unlink(join(leaseDirectory,'checkpoint.json'));await unlink(join(leaseDirectory,'review.json'));
    }};
  }catch(error){
    await review?.close();await cp.close();
    if(checkpointFile)await unlink(join(leaseDirectory,'checkpoint.json'));
    if(reviewFile)await unlink(join(leaseDirectory,'review.json'));
    throw error;
  }
}
// A single observed step (suitable for a bounded host service loop). Only a
// qualified current handoff can initiate delivery; execution success alone
// remains separate.
export async function advanceWarrenWorkflow(options){
  const {ledger,workflowId,writer,client}=options;
  const {admission,lifecycle,correlation}=verified(ledger,workflowId);
  const {run}=await client.run(writer.runId);
  if(terminal.has(run.state)&&run.reapedAt||lifecycle.cancelled||lifecycle.workloads.at(-1)?.delivery)
    return reconcileWarrenDelivery(options);
  if(lifecycle.active!==writer.runId||!lifecycle.checkpoint)return {state:'not-active'};
  const store=new CurrentStore(lifecycle.checkpoint.directory,lifecycle.checkpoint.directory);
  const state=project(await store.events(admission.preparation.authority.runId));
  if(state.warrenHandoff&&correlation.some(row=>row.eventId===state.warrenHandoff.event&&row.warrenRunId===writer.runId))
    return authorizeWarrenHandoff(options);
  return {state:run.state};
}
