// Trusted host-side coordinator for a single admitted whole-workflow run.
// This module is intentionally not a generic Warren job scheduler.
import { lstat,realpath } from 'node:fs/promises';
import { join,resolve,dirname } from 'node:path';
import { identity,requireThat,identifier } from './contracts.js';
import { githubRepository,githubIssueTracker } from './github-issues.js';
import { buildWorkloadRequest,matchingWarrenRuns,reconcileReservedRun,requireGovernedDeliveryCapability,requireCoordinatorTag,requireDispatchTags } from './warren-api.js';
import { connectSteers } from './warren-steers.js';
import { observeWarrenLocalRepository } from './warren-local-source.js';
import { openCheckpointTransport } from './warren-checkpoint-transport.js';
import { openWarrenReviewTransport } from './warren-review-transport.js';
import { retainWarrenSourceBundle,restoreWarrenWorkflowSources } from './warren-source-archive.js';
import { authorizeWarrenHandoff,reconcileWarrenDelivery } from './warren-delivery-host.js';
import { CurrentStore } from './store.js';
import { project } from './core.js';
import { writeLeaseFile,removeLeaseFiles } from './warren-lease-files.js';
import { requireWarrenSandboxMounts } from './warren-mounts.js';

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
    'Your prompt may carry Warren steers ([steer stc_… · kind: …] header lines). The bootstrap records them; before acting on one, judge it against the fixed mandate with '+g+' steer assess <file holding steerId, assessment and reason>. A steer that would change the scope is assessed scope-change, is never applied, and is parked for the human (run park).',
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
export async function dispatchWarrenWorkflow({ledger,workflowId,requestId,client,bootstrapConfig,continuation=null,tracker=githubIssueTracker(),revalidatedUnsent=false,
  mounts=requireWarrenSandboxMounts}){
  identifier(requestId,'dispatch request');
  let {admission,lifecycle}=verified(ledger,workflowId);
  const p=admission.preparation,baseCommit=expectedBase(admission,lifecycle);
  requireThat(SHA.test(baseCommit)&&!lifecycle.active&&!lifecycle.cancelled,'Existing active workload or invalid source lease');
  const instance=await client.instance();
  requireGovernedDeliveryCapability(instance);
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
  // #249: before anything is reserved or sent, the workload's sandbox must
  // mount its package, Node toolchain and lease directory. Reconciling an
  // already-sent dispatch (above) is never blocked by this check.
  await mounts({instance,project,bootstrapConfig});
  await requireCoordinatorTag(client,instance,admission);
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
  requireDispatchTags(result.run,admission);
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
// The runtime part of the workload's bootstrap scope: the verified package
// inventory to mount and, after an explicit host re-pin (#254), the pin
// that replaced the admitted one, so the workload accepts that runtime.
export async function bootstrapRuntimeScope(lifecycle,bootstrapConfig){
  return {...(lifecycle.packagePin?{packagePin:structuredClone(lifecycle.packagePin)}:{}),
    ...(lifecycle.verification?.package?.inventoryDigest?{runtime:{...lifecycle.verification.package,packageRoot:bootstrapConfig?.packageRoot,
      nodePath:bootstrapConfig?.nodePath?await realpath(bootstrapConfig.nodePath):undefined}}:{})};
}
// Create only the two scoped mounted leases after actual run identity is
// observed. The caller has already provisioned the dedicated private mount
// and settled it (#247): an adopted lease of the same active writer is
// replaced atomically. `close` removes the files once the writer has ended;
// `release` stops serving but leaves them for a successor coordinator.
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
  // #267: the steers Warren folded into this workload's prompt, for the bootstrap to record.
  const steers=await connectSteers(client,run,admission.workflowId);
  const cp=await openCheckpointTransport({ledger,root:checkpointRoot,workflowId,writer,sourceBindings,
    bootstrapScope:{kind:isContinuation?'continuation':'initial',baseCommit,branch:p.source.branch,configuration,
      ...(lifecycle.workloads.at(-1).continuation?.answer?{answer:lifecycle.workloads.at(-1).continuation.answer}:{}),
      ...(steers.steers.length?{steers}:{}),
      ...await bootstrapRuntimeScope(lifecycle,bootstrapConfig)},
    observeProtection:async()=>tracker.observeProtection(p.repository,p.source.target),
    retainSource:({candidateRef,candidate})=>retainWarrenSourceBundle({root:sourceRoot,workflowId,candidateRef,candidate,
      repository,repositoryKey:'github.com/'+p.repository,featureId:p.featureId})});
  let review;
  try{
    review=await openWarrenReviewTransport({ledger,root:reviewRoot,workflowId,writer,repository,adapters,sourceBindings});
    await writeLeaseFile(leaseDirectory,'checkpoint.json',{lease:cp.lease,options:{runId:p.authority.runId,...p.authority.store}});
    await writeLeaseFile(leaseDirectory,'review.json',review.lease);
  }catch(error){
    // The writer is still active: stop serving, never remove its leases.
    await review?.close();await cp.close();
    throw error;
  }
  const release=async()=>{await review.close();await cp.close()};
  return {repository,release,close:async()=>{await release();await removeLeaseFiles(leaseDirectory)}};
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
