// Dedicated, trusted same-host operator surface. No secrets, arbitrary
// executable settings, lifecycle credentials or authority enter a workload.
import { lstat,realpath,readFile,open,unlink,readdir } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { requireThat,identity,authority,identifier } from './contracts.js';
import { warrenHostClient,buildWorkloadRequest,matchingWarrenRuns } from './warren-api.js';
import { WarrenLifecycle,workflowAdmission,latestHostedSet,recordLatestHostedSet } from './warren-lifecycle.js';
import { admitPreparedWarrenWorkflow,observeWarrenPackage,qualifyWarrenNativePair } from './warren-admission.js';
import { effectivePackage,readRepinGrant,repinWarrenPackage } from './warren-repin.js';
import { resolveWorkflowContext } from '../context.js';
import { createClaudeCodeAgentAdapter,createCodexAgentAdapter } from '../local-agent-adapters.js';
import { registerScratchRoot } from '../../storage/scratch.js';
import { admittedReviewCapabilities,managedWarrenBootstrap,dispatchWarrenWorkflow,connectWarrenWorkflow,advanceWarrenWorkflow } from './warren-controller.js';
import { observeWarrenHostedCi,observeWarrenHostedSet,observeWarrenFinalDelivery,observeWarrenBlockedDelivery,publishWarrenBlockedDraft } from './warren-ci-host.js';
import { githubIssueTracker } from './github-issues.js';
import { finalizeWarrenHost,invalidateHostPublication } from './warren-finalize.js';
import { reconcileWarrenDelivery } from './warren-delivery-host.js';
import { settleLeaseDirectory,removeLeaseFiles } from './warren-lease-files.js';
import { CurrentStore } from './store.js';
import { project,CurrentCore } from './core.js';
import { contentIdentity } from './evidence.js';
import { loadPolicyFile,policyOptsOutCodeHealth,policyAuthority,policyCiRemedy,resolveDispatchModel,validModel } from './warren-policy.js';
import { inspectGrantSetup,describeGrantSetup,githubApi } from './grant-setup.js';
import { admissionCoordinator,requirePreparedReportRouting } from './warren-coordination.js';
import { recordPolicySnapshot,policySnapshot } from './warren-park-ledger.js';
import { consoleOrigin } from './warren-console.js';
import { codeHealthRequired,optOutSubject } from './code-health.js';
import { withTransientReadRetry } from './github-read.js';

// Pre-dispatch policy (#216 option B): a code-health opt-out the policy names
// for this repository is recorded on the prepared run before admission, as a
// human decision citing the policy authority and snapshot digest. A recorded
// opt-out or completed setup is never overridden.
export async function applyDispatchPolicy({context,policy,repository}){
  if(!policyOptsOutCodeHealth(policy,repository))return null;
  const core=await CurrentCore.at(context,{},{mode:'write'});
  const {state}=await core.state();
  if(!codeHealthRequired(state))return null;
  return core.execute({operation:'human.decide',operationId:'policy-code-health-'+policy.digest.slice(7,39),input:{kind:'opt-out-code-health',
    subject:optOutSubject(state),authority:policyAuthority(policy),reason:'The host policy file pre-authorizes the code-health opt-out for '+repository,
    consequences:'Every other required verification, review and acceptance gate remains in force'}});
}

// #231: refuse dispatch while the target repository lacks what acceptance
// needs, naming every gap with its remedy and any paste-ready policy snippet.
// Runs after the policy opt-out is recorded, so a recorded opt-out counts.
export async function requireDispatchSetup({context,preparation,policy,api=githubApi(),root=context.workspaceRoot}){
  const core=await CurrentCore.at(context,{},{mode:'read'});
  const {state}=await core.state();
  const report=await inspectGrantSetup({root,commit:preparation.source.head,repository:preparation.repository,policy,api,
    codeHealthOptOut:codeHealthRequired(state)?null:{source:'recorded on the prepared run'}});
  const snippets=report.gaps.flatMap(gap=>gap.snippets?.policyFile?[`Policy file snippet for ${gap.id}:\n${gap.snippets.policyFile}`]:[]);
  requireThat(report.ready,['Target repository is not set up for governed acceptance; dispatch refused:',describeGrantSetup(report),...snippets].join('\n'));
  return report;
}

// warren#7: a new dispatch pins its model in the admission (grant, then
// policy file, then the default). A replay keeps the model its workflow was
// admitted with (none for one admitted before the pin), so a later policy
// edit cannot change its identity; a grant naming another model still
// differs and is refused at registration.
export function dispatchAdmissionInput({ledger,preparation,grant,policy,warren,pinned}){
  const base={preparation,authority:grant.authority,mandate:grant.mandate,continuationAllowance:grant.continuationAllowance,warren,package:pinned};
  let existing=null;
  try{existing=ledger.status(workflowAdmission(base).workflowId).admission}
  catch(error){if(!/Unknown logical workflow/u.test(error.message))throw error}
  const coordinator=admissionCoordinator(existing,grant);
  if(existing&&grant.model===undefined)
    return {existing,input:{...(existing.model===undefined?base:{...base,model:existing.model}),...coordinator}};
  return {existing,input:{...base,model:resolveDispatchModel({grant,policy}),...coordinator}};
}

const terminal=new Set(['succeeded','failed','cancelled','interrupted']);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const same=(a,b)=>identity(a)===identity(b);
const absolute=v=>typeof v==='string'&&v.startsWith('/')&&resolve(v)===v;
async function privateFile(path){
  requireThat(absolute(path),'Operator file path must be absolute and canonical');
  const info=await lstat(path);
  requireThat(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1&&(info.mode&0o077)===0&&await realpath(path)===path&&info.size<1024*1024,
    'Operator file must be a private regular file');
  return JSON.parse(await readFile(path,'utf8'));
}
async function privateDir(path){
  requireThat(absolute(path),'Operator storage path must be absolute and canonical');
  const info=await lstat(path);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&await realpath(path)===path,
    'Operator storage must be a private real directory');
  return path;
}

export async function readWarrenOperatorGrant(path){
  const grant=await privateFile(path);
  const keys=['authority','mandate','continuationAllowance'],optional=['model','coordinatorId'].filter(key=>Object.hasOwn(grant??{},key));
  requireThat(exact(grant,[...keys,...optional])&&(grant.model===undefined||validModel(grant.model)),
    'Operator grant must contain authority, mandate and finite allowance, and an optional valid model and coordinatorId');
  admissionCoordinator(null,grant);
  authority(grant.authority);
  return grant;
}
export async function openWarrenOperator(configPath,{cancellationOnly=false}={}){
  const c=await privateFile(configPath);
  const hostKeys=['schemaVersion','instanceId','projectId','baseUrl','tokenFile','dataRoot','ledgerRoot',
    'checkpointRoot','sourceRoot','reviewRoot','leaseDirectory','scratchRoot','installation','reviewers','package'];
  // Optional host policy file (#224 AC6): validated by dispatch, never by the
  // sweep. Optional consoleUrl (#248): the external origin for park links.
  const optional=['policyFile','consoleUrl'].filter(key=>Object.hasOwn(c,key));
  requireThat(exact(c,[...hostKeys,...optional])&&(c.policyFile===undefined||absolute(c.policyFile))
    &&(consoleOrigin(c.consoleUrl),true)&&c.schemaVersion===1&&typeof c.instanceId==='string'&&typeof c.projectId==='string'
    &&exact(c.installation,['archive','packageRoot','nodePath'])
    &&Object.values(c.installation).every(absolute)&&exact(c.package,['version','digest']),
    'Invalid dedicated Warren operator configuration');
  const storage=['ledgerRoot','checkpointRoot','sourceRoot','reviewRoot','leaseDirectory','scratchRoot'];
  for(const key of storage.filter(key=>key!=='scratchRoot'))await privateDir(c[key]);
  requireThat(absolute(c.scratchRoot)&&await realpath(dirname(c.scratchRoot))===dirname(c.scratchRoot),'Scratch root must have a canonical host parent');
  requireThat(new Set(storage.map(key=>c[key])).size===storage.length
    &&storage.filter(key=>key!=='leaseDirectory').every(key=>!c[key].startsWith(c.leaseDirectory+'/')&&!c.leaseDirectory.startsWith(c[key]+'/')),
  'Lease mount must be disjoint from retained stores and scratch');
  requireThat(absolute(c.dataRoot)&&exact(c.reviewers,['claude-code','codex']),'Invalid host data root or evaluator configuration');
  const claude=c.reviewers['claude-code'],codex=c.reviewers.codex;
  requireThat(exact(claude,['executable','model'])&&exact(codex,['executable','model','home'])
    &&absolute(claude.executable)&&absolute(codex.executable)&&absolute(codex.home)
    &&[claude.model,codex.model].every(model=>typeof model==='string'&&/^[A-Za-z0-9._-]{1,100}$/u.test(model)),
    'Both host-native evaluator models, executables and private Codex home must be explicit');
  if(!cancellationOnly)await privateDir(codex.home);
  const credential=await privateFile(c.tokenFile);
  requireThat(typeof credential.token==='string'&&credential.token.length>0,'Warren operator credential unavailable');
  const client=warrenHostClient({baseUrl:c.baseUrl,token:credential.token});
  if(!cancellationOnly){await observeWarrenPackage({...c.installation,pin:c.package});
    process.env.GATEREEVE_SCRATCH_ROOT=c.scratchRoot;await registerScratchRoot(c.scratchRoot);await privateDir(c.scratchRoot);}
  const adapters=cancellationOnly?null:{'claude-code':createClaudeCodeAgentAdapter({executable:claude.executable,model:claude.model}),
    codex:createCodexAgentAdapter({executable:codex.executable,model:codex.model,environment:{...process.env,CODEX_HOME:codex.home}})};
  const ledger=new WarrenLifecycle(c.ledgerRoot);
  return {config:c,client,ledger,adapters,credentialToken:credential.token,checkpointRoot:c.checkpointRoot,sourceRoot:c.sourceRoot,reviewRoot:c.reviewRoot,
    leaseDirectory:c.leaseDirectory,dataRoot:c.dataRoot,bootstrapConfig:{packageRoot:c.installation.packageRoot,nodePath:c.installation.nodePath,leaseDirectory:c.leaseDirectory},
    close:()=>ledger.close()};
}
// The package is the effective one: the admitted pin, or the latest explicit
// human re-pin (#254). A different host package needs `warren repin` first.
function bindOperator(host,workflowId){
  const {admission,lifecycle}=host.ledger.status(workflowId),c=host.config;
  requireThat(admission.warren.instanceId===c.instanceId&&admission.warren.projectId===c.projectId&&same(effectivePackage(admission,lifecycle),c.package),
    'Host project or pinned package differs from the admitted workflow');
  return {admission,lifecycle};
}

// Explicit dispatch from actual prepared artifact and human grant. Replays
// never overwrite the original admission or make another initial dispatch.
export async function admitAndDispatchWarren({host,preparation,grant,cwd,requestId}){
  identifier(requestId,'dispatch request');
  const c=host.config,context=await resolveWorkflowContext({cwd});
  // Host policy (#224 AC6): read and validated once, here, before any effect.
  const policy=c.policyFile?await loadPolicyFile(c.policyFile):null;
  const {existing:prior,input}=dispatchAdmissionInput({ledger:host.ledger,preparation,grant,policy,warren:{instanceId:c.instanceId,projectId:c.projectId},pinned:c.package});
  const admission=workflowAdmission(input);
  await requirePreparedReportRouting({context,coordinatorId:admission.coordinatorId});
  if(policy)await applyDispatchPolicy({context,policy,repository:preparation.repository});
  // An admitted workflow was checked at its first dispatch; replays are not re-gated.
  if(!prior)await requireDispatchSetup({context,preparation,policy,api:host.githubApi});
  const admitted=await admitPreparedWarrenWorkflow(input,{...host,context,installation:c.installation,observedInstanceId:c.instanceId});
  if(policy)recordPolicySnapshot(host.ledger,admission.workflowId,policy);
  const lifecycle=admitted.state;
  const existing=lifecycle.workloads.find(work=>work.requestId===requestId);
  if(existing)return {workflowId:admission.workflowId,state:lifecycle,replayed:true};
  requireThat(lifecycle.workloads.length===0,'An existing workflow requires explicit continuation, not another initial dispatch');
  return {workflowId:admission.workflowId,...await dispatchWarrenWorkflow({...host,workflowId:admission.workflowId,requestId})};
}

// Explicit recovery never kills a PID or discards a review/checkpoint.
 // Recover only a dead lock owner and exact stale writer leases. A live or
 // reused PID, foreign file, malformed lease, or uncertain owner fails closed.
// `keepLeases` (#247): leave lease handling to the caller, which settles the
// mount against the ledger and never removes an active writer's leases.
export async function acquireWarrenControllerLock({leaseDirectory,workflowId,writer,recover=false,keepLeases=false}){
  const lockPath=join(dirname(leaseDirectory),'controller.lock');
  try{return {lockPath,lock:await open(lockPath,'wx',0o600)}}
  catch(error){if(error.code!=='EEXIST'||!recover)throw error}
  const guardPath=lockPath+'.recovery',guard=await open(guardPath,'wx',0o600);
  try{
    await guard.writeFile(String(process.pid));await guard.sync();
    const info=await lstat(lockPath);
    requireThat(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1&&(info.mode&0o077)===0,'Unsafe controller owner record');
    const owner=await readFile(lockPath,'utf8');
    requireThat(/^([1-9]\d*)$/u.test(owner)&&Number.isSafeInteger(Number(owner)),'Controller owner identity is unavailable');
    let dead=false;
    try{process.kill(Number(owner),0)}catch(error){if(error.code==='ESRCH')dead=true;else throw error}
    requireThat(dead,'Existing controller owner may still be alive; recovery refused');
    const names=keepLeases?[]:await readdir(leaseDirectory);
    requireThat(names.every(name=>['checkpoint.json','review.json'].includes(name)),'Foreign scoped lease entry; recovery refused');
    for(const name of names){
      const value=await privateFile(join(leaseDirectory,name)),lease=name==='checkpoint.json'?value.lease:value;
      requireThat(lease?.schemaVersion===1&&lease.workflowId===workflowId&&same(lease.writer,writer)
        &&typeof lease.token==='string'&&/^[a-f0-9]{64}$/u.test(lease.token)
        &&typeof lease.endpoint==='string'&&/^http:\/\/127\.0\.0\.1:\d+\//u.test(lease.endpoint),
      'Stale lease belongs to a different or unverified writer');
    }
    requireThat(await readFile(lockPath,'utf8')===owner,'Controller owner changed during recovery');
    for(const name of names)await unlink(join(leaseDirectory,name));
    await unlink(lockPath);
    return {lockPath,lock:await open(lockPath,'wx',0o600)};
  }finally{await guard.close();await unlink(guardPath)}
}

// One controller per dedicated lease mount, with no automatic stale-lock
// clearing or duplicate workload request after an interrupted process.
// The timeout bounds only the wait for the workspace (#247): once connected,
// the controller serves the live workload until it ends or is cancelled. If
// it stops serving while the writer is still active, it hands off: the
// servers stop, the lock is released and the leases stay for a successor,
// which adopts them. The sweep restarts a controller whose lock is missing
// or names a dead process.
export async function serveWarrenOperator({host,workflowId,timeoutSeconds=1800,onObserved=()=>{},recoverController=false},
  {connect=connectWarrenWorkflow,advance=advanceWarrenWorkflow,reconcile=reconcileWarrenDelivery,wait=delay}={}){
  requireThat(Number.isSafeInteger(timeoutSeconds)&&timeoutSeconds>0&&timeoutSeconds<=3600,'Host service wait must be bounded');
  const {lifecycle}=bindOperator(host,workflowId);
  if(!lifecycle.active){
    if(recoverController&&lifecycle.workloads.length){
      const previous=lifecycle.workloads.at(-1),writer={runId:previous.runId,requestId:previous.requestId};
      const {lockPath,lock}=await acquireWarrenControllerLock({leaseDirectory:host.leaseDirectory,workflowId,writer,recover:true,keepLeases:true});
      try{await lock.writeFile(String(process.pid));await lock.sync();
        await settleLeaseDirectory({leaseDirectory:host.leaseDirectory,ledger:host.ledger,workflowId});
      }finally{await lock.close();await unlink(lockPath)}
    }
    return lifecycle;
  }
  const writer={runId:lifecycle.active,requestId:lifecycle.workloads.at(-1).requestId};
  const {lockPath,lock}=await acquireWarrenControllerLock({leaseDirectory:host.leaseDirectory,workflowId,writer,recover:recoverController,keepLeases:true});
  let connected=null,settled=false;
  const stillActive=()=>host.ledger.status(workflowId).lifecycle.active===writer.runId;
  try{
    await lock.writeFile(String(process.pid));await lock.sync();
    requireThat(stillActive(),'Active writer changed during controller recovery');
    await settleLeaseDirectory({leaseDirectory:host.leaseDirectory,ledger:host.ledger,workflowId,writer});settled=true;
    const args={...host,workflowId,writer},deadline=Date.now()+timeoutSeconds*1000;
    while(Date.now()<deadline){
      const {run}=await host.client.run(writer.runId);
      if(terminal.has(run.state)&&run.reapedAt)return reconcile(args);
      if(host.ledger.status(workflowId).lifecycle.cancelled){await reconcile(args);await wait(500);continue}
      if(run.state==='running'&&run.workspaceReadyAt&&run.sandboxId){connected=await connect(args);break}
      await wait(500);
    }
    requireThat(connected,'Warren workspace did not become available in the bounded observation window');
    let last=null;
    try{
      for(;;){
        let result,blocker=null;
        try{result=await advance(args)}catch(error){blocker=String(error.message).slice(0,500)}
        const now=host.ledger.status(workflowId).lifecycle;
        const status={phase:now.phase,active:now.active,checkpoint:now.checkpoint?.checkpointId,delivery:now.workloads.at(-1)?.delivery?.state??null,blocker};
        const key=identity(status);if(key!==last){onObserved(status);last=key}
        if(!now.active)return result;
        await wait(1500);
      }
    }catch(error){
      if(!stillActive())throw error;
      return {state:'controller-handoff',active:writer.runId,blocker:String(error.message).slice(0,500)};
    }
  }finally{
    // Only this writer's leases remain once settled; remove them when it has ended.
    try{if(connected)await(stillActive()?connected.release():connected.close());else if(settled&&!stillActive())await removeLeaseFiles(host.leaseDirectory)}
    finally{await lock.close();await unlink(lockPath)}
  }
}

// Latch first, before requesting any remote effect. A pending unknown POST
// is reconciled by exact deterministic prompt/run association, never resent.
export async function cancelWarrenOperator({host,workflowId,operationId,human}){
  authority(human);bindOperator(host,workflowId);
  host.ledger.cancel(workflowId,operationId,human);
  return reconcileCancelledWarrenOperator({host,workflowId});
}
async function reconcileCancelledWarrenOperator({host,workflowId}){
  const {admission,lifecycle}=host.ledger.status(workflowId);
  requireThat(lifecycle.cancelled,'Cancellation reconciliation requires durable cancellation');
  let state=lifecycle;
  if(state.pending&&!state.active){
    const pending=state.pending,baseCommit=state.workloads.findLast(work=>work.delivery?.result?.outcome==='delivered')?.delivery.result.commit??admission.preparation.source.head;
    const bootstrap=managedWarrenBootstrap({...host.bootstrapConfig,reviewCapabilities:admittedReviewCapabilities(state.verification),
      continuationRemedy:pending.continuation?.remedy??null});
    const request=buildWorkloadRequest({admission,lifecycle:{...state,cancelled:false},bootstrap,baseCommit,branchName:admission.preparation.source.branch});
    const rows=matchingWarrenRuns(await host.client.runs(admission.warren.projectId),request);
    if(rows.length!==1)return {state,unresolved:'Cancelled dispatch intent remains ambiguous; no second POST'};
    const {run}=await host.client.run(rows[0].id);
    requireThat(matchingWarrenRuns([run],request).length===1&&run.deliveryMode==='governed','Cancelled pending run identity changed');
    state=host.ledger.observe(workflowId,'observe-'+identity(pending.requestId).slice(7),pending.requestId,
      {instanceId:admission.warren.instanceId,projectId:admission.warren.projectId,runId:run.id}).state;
  }
  if(state.active){
    const writer={runId:state.active,requestId:state.workloads.at(-1).requestId};
    await reconcileWarrenDelivery({...host,workflowId,writer});
  }
  return {state:host.ledger.status(workflowId).lifecycle};
}

export function resumeWarrenOperator({host,workflowId,operationId,human}){
  bindOperator(host,workflowId);authority(human);
  return host.ledger.resume(workflowId,operationId,human);
}
async function retainedProgress(host,workflowId){
  const {admission,lifecycle}=bindOperator(host,workflowId);
  requireThat(lifecycle.checkpoint,'Continuation requires retained authoritative progress');
  const store=new CurrentStore(lifecycle.checkpoint.directory,lifecycle.checkpoint.directory);
  const state=project(await store.events(admission.preparation.authority.runId));
  const candidate=state.candidate?await store.json(state.candidate):null;
  return identity({candidate:candidate?contentIdentity(candidate):null,phase:state.phase,localSlices:state.localSlices.map(row=>row.repositories.map(repo=>({alias:repo.alias,head:repo.head})))});
}
function endedRemedy(work,delivery,remedy){
  return 'Observed terminal workload '+work.runId+' ('+work.execution+', delivery '+delivery.outcome+'). Bounded remedy: '+remedy+
    '. Restore the same authoritative workflow/source; independently reverify/review, no direct Git writes or merge.';
}
function ciRemedy(observed,remedy){
  return 'Observed exact hosted CI attempt '+observed.run+'/'+observed.attempt+' failed: '+observed.observed.jobs.filter(job=>job.conclusion==='failure').map(job=>job.name).join(', ')+
    '. Substantive bounded remedy: '+remedy+'. Reverify, independently review and update the same PR; never merge.';
}
export async function continueWarrenAfterEnd({host,workflowId,requestId,remedy,answer=null}){
  const {admission,lifecycle}=bindOperator(host,workflowId);
  requireThat(typeof remedy==='string'&&remedy.trim().length>0&&remedy.length<=4000
    &&!lifecycle.active&&!lifecycle.cancelled,'A stopped, reconciled workflow and concrete in-mandate remedy are required');
  const work=lifecycle.workloads.at(-1),delivery=work?.delivery?.result??work?.withheldDelivery;
  requireThat(work&&terminal.has(work.execution)&&['withheld','failed'].includes(delivery?.outcome),
    'Use hosted CI continuation or target refresh for an already delivered workload');
  if(lifecycle.pending){
    requireThat(lifecycle.pending.requestId===requestId&&lifecycle.pending.continuation?.remedy===endedRemedy(work,delivery,remedy),
      'Pending dispatch must be reconciled using its exact original request identity and remedy');
    return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation:lifecycle.pending.continuation});
  }
  const {run}=await host.client.run(work.runId);
  requireThat(run.id===work.runId&&run.projectId===admission.warren.projectId&&run.deliveryMode==='governed'
    &&run.state===work.execution&&run.reapedAt&&same(run.deliveryResult,delivery),
    'Live ended workload differs from retained terminal result');
  const failureClass=identity({execution:work.execution,reason:run.failureReason??delivery.reason??delivery.outcome});
  const continuation={failure:identity({runId:work.runId,execution:work.execution,delivery,reason:run.failureReason??null}),
    failureClass,checkpointId:lifecycle.checkpoint.checkpointId,progress:await retainedProgress(host,workflowId),
    remedy:endedRemedy(work,delivery,remedy),remediable:true,...(answer?{answer}:{})};
  return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation});
}
export async function extendWarrenOperator({host,workflowId,operationId,grantPath}){
  bindOperator(host,workflowId);const grant=await privateFile(grantPath);
  return host.ledger.extendContinuationAllowance(workflowId,operationId,grant);
}
// Explicit human re-pin to the host's newer package (#254). Same instance and
// project; the grant names the current and the host's package. The installed
// package and the native reviewer pair are observed again under the new
// package before the ledger records it. Never dispatches.
export async function repinWarrenOperator({host,workflowId,operationId,grantPath}){
  const {admission}=host.ledger.status(workflowId),c=host.config;
  requireThat(admission.warren.instanceId===c.instanceId&&admission.warren.projectId===c.projectId,'Host project differs from the admitted workflow');
  const grant=readRepinGrant(await privateFile(grantPath));
  requireThat(same(grant.package,c.package),'Re-pin grant does not name the host configuration package');
  const pkg=await observeWarrenPackage({...c.installation,pin:c.package});
  const native=await qualifyWarrenNativePair(host.adapters,{packageDigest:pkg.digest,instanceId:c.instanceId,projectId:c.projectId});
  return repinWarrenPackage(host.ledger,workflowId,operationId,grant,{package:pkg,native});
}
// Recovery of a known-unsent reservation has no external effect until the
// original trigger still qualifies on a fresh exact observation. A stale
// trigger is discarded without consuming allowance; claimed intents remain
// reconciliation-only. The observation is retained in the ledger operation.
async function retryKnownUnsent({host,workflowId,policy=null,tracker=host.tracker??githubIssueTracker(),
  observeSet=observeWarrenHostedSet,observeBlocked=observeWarrenBlockedDelivery}){
  const {lifecycle}=bindOperator(host,workflowId),pending=lifecycle.pending;
  requireThat(pending?.submission==='reserved','Known-unsent request required');
  const requestId=pending.requestId,continuation=pending.continuation;
  const discard=observation=>host.ledger.discardSupersededUnsent(workflowId,
    'superseded-'+identity({requestId,observation}).slice(7),requestId,observation);
  let revalidated=false;
  if(continuation&&lifecycle.workloads.at(-1)?.delivery?.result?.outcome==='delivered'){
    const ci=lifecycle.hostedCi?.find(row=>identity(row)===continuation.failure);
    const drift=lifecycle.targetDrifts?.find(row=>identity(row)===continuation.failure);
    requireThat(Boolean(ci)!==Boolean(drift),'Known-unsent continuation has no unique retained trigger');
    // Exact CI cannot be observed against an advanced release target. First
    // observe the prior delivered PR and protected target, then discard the
    // obsolete CI intent so the normal target-refresh policy can decide.
    const prior=await observeBlocked({...host,invalidatePublication:invalidateHostPublication,workflowId,tracker,allowKnownUnsent:requestId});
    if(ci){
      requireThat(prior.proof.commit===ci.commit,'Retained CI source changed');
      if(prior.currentTarget!==prior.proof.target)
        return discard({kind:'target',head:ci.commit,currentTarget:prior.currentTarget});
      const current=await observeSet({...host,workflowId,allowKnownUnsent:requestId});
      requireThat(current.commit===ci.commit&&!current.pending,'Exact hosted CI is still pending or unavailable; retain unsent intent');
      // An explicit operator decision can select one genuine failed run even
      // when other failures exist; an automatic (or unknown legacy) intent
      // must retain its stricter complete-inventory match.
      const manual=continuation.ciTrigger==='explicit';
      const failed=manual?current.failed.some(row=>row.run===ci.run&&row.attempt===ci.attempt)
        &&current.rows.find(row=>row.run===ci.run&&row.attempt===ci.attempt):knownWarrenCiFailure(current);
      if(!failed||failed.run!==ci.run||failed.attempt!==ci.attempt||!same(failed.jobs,ci.observed.jobs))
        return discard({kind:'ci',current:{commit:current.commit,rows:current.rows,checks:current.checks}});
      if(policy&&!manual)requireThat(matchesWarrenCiRemedy(ci,policy,workflowId)&&continuation.remedy===ciRemedy(ci,policy.remedy),
        'Original exact CI remedy policy differs; reconcile with the original policy');
    }else{
      const current=prior;
      requireThat(current.proof.commit===drift.head&&current.proof.target===drift.oldTarget,'Retained target drift source changed');
      if(current.currentTarget!==drift.newTarget)return discard({kind:'target',head:drift.head,currentTarget:current.currentTarget});
      const ancestry=await tracker.observeFastForward(current.admission.preparation.repository,drift.oldTarget,drift.newTarget);
      requireThat(ancestry.ancestor,'Retained target is no longer a verified forward refresh');
    }
    revalidated=true;
  }
  return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation,tracker,revalidatedUnsent:revalidated});
}
export async function continueWarrenAfterTargetDrift({host,workflowId,requestId,tracker=githubIssueTracker(),answer=null},
  {observeBlocked=observeWarrenBlockedDelivery,progress=retainedProgress}={}){
  const {lifecycle}=bindOperator(host,workflowId);
  if(lifecycle.pending){
    requireThat(lifecycle.pending.requestId===requestId&&lifecycle.pending.continuation
      &&lifecycle.targetDrifts?.some(row=>identity(row)===lifecycle.pending.continuation.failure),
      'Pending dispatch must be reconciled using its exact original target-drift request identity');
    if(lifecycle.pending.submission==='reserved')return retryKnownUnsent({host,workflowId,tracker,observeBlocked});
    return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation:lifecycle.pending.continuation,tracker});
  }
  const prior=await observeBlocked({...host,invalidatePublication:invalidateHostPublication,workflowId,tracker}),{proof,admission,currentTarget}=prior;
  requireThat(prior.lifecycle.workloads.at(-1).runId===proof.runId&&currentTarget!==proof.target
    &&!/^development(?:-|$)/u.test(proof.targetBranch),'No supported exact forward release-target drift');
  const ancestry=await tracker.observeFastForward(admission.preparation.repository,proof.target,currentTarget);
  requireThat(ancestry.ancestor,'Release target is not a verified ordinary fast-forward; stop for the operator');
  const receipt={kind:'warren-target-drift-observation',workflowId,checkpointId:lifecycle.checkpoint.checkpointId,
    head:proof.commit,oldTarget:proof.target,newTarget:currentTarget,branch:proof.targetBranch,ancestry};
  host.ledger.recordTargetDrift(workflowId,'target-drift-'+identity(receipt).slice(7),receipt);
  const continuation={failure:identity(receipt),failureClass:identity({kind:'target-drift',branch:proof.targetBranch}),
    checkpointId:lifecycle.checkpoint.checkpointId,progress:await progress(host,workflowId),remediable:true,
    remedy:'Observed protected release target '+proof.targetBranch+' advanced by ordinary fast-forward from '+proof.target+' to '+currentTarget+
      '. Restore the exact prior delivered topic and incorporate only the newly pinned release target, preserve original feature base and mandate, revalidate and independently review a new FEATURE head before exact delivery to the same PR. Never merge a development sink or directly push.'
      +(answer?' Then apply the human park answer: '+answer.remedy:''),...(answer?{answer}:{})};
  return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation,tracker});
}
export async function continueWarrenAfterCi({host,workflowId,requestId,run,attempt,remedy,policy=null,answer=null},
  {observeAttempt=observeWarrenHostedCi,observeSet=observeWarrenHostedSet,observeBlocked=observeWarrenBlockedDelivery,progress=retainedProgress}={}){
  const {lifecycle}=bindOperator(host,workflowId);
  requireThat(typeof remedy==='string'&&remedy.trim().length>0&&remedy.length<=4000,'A concrete in-mandate changed remedy is required');
  if(lifecycle.pending){
    const retained=lifecycle.hostedCi?.find(row=>row.run===String(run)&&row.attempt===String(attempt)
      &&identity(row)===lifecycle.pending.continuation?.failure);
    requireThat(lifecycle.pending.requestId===requestId&&retained&&lifecycle.pending.continuation.remedy===ciRemedy(retained,remedy),
      'Pending dispatch must be reconciled using its exact original CI attempt and remedy');
    if(lifecycle.pending.submission==='reserved')return retryKnownUnsent({host,workflowId,policy,observeSet,observeBlocked});
    return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation:lifecycle.pending.continuation});
  }
  const observation=await observeAttempt({...host,workflowId,run,attempt});
  requireThat(observation.observed.status==='completed'&&observation.observed.conclusion==='failure'
    &&observation.observed.jobs.some(job=>job.status==='completed'&&job.conclusion==='failure')
    &&observation.outcome==='not-qualified'&&observation.blocker,
    'Only a genuine completed failed exact-head hosted CI attempt may trigger continuation');
  const current=await observeSet({...host,workflowId});
  requireThat(current.commit===observation.commit&&!current.pending&&current.failed.some(row=>row.run===String(run)&&row.attempt===String(attempt)),
    'Requested CI failure is not current on the complete exact-head inventory; reobserve before continuing');
  if(policy){
    const currentFailure=knownWarrenCiFailure(current);
    requireThat(currentFailure?.run===String(run)&&currentFailure.attempt===String(attempt)
      &&matchesWarrenCiRemedy(observation,policy,workflowId)&&same(currentFailure.jobs,observation.observed.jobs),
      'Requested CI failure is not current on the complete exact-head inventory; reobserve before continuing');
  }
  const {state}=host.ledger.recordHostedCi(workflowId,'ci-observe-'+identity({head:observation.commit,run,attempt}).slice(7),observation);
  const retained=state.hostedCi.findLast(row=>row.commit===observation.commit&&row.run===String(run)&&row.attempt===String(attempt));
  const failureClass=identity(retained.observed.jobs.filter(job=>job.conclusion==='failure').map(job=>({name:job.name,steps:job.steps.filter(step=>step.conclusion==='failure').map(step=>step.name).sort()})).sort((a,b)=>a.name.localeCompare(b.name)));
  const continuation={failure:identity(retained),failureClass,checkpointId:state.checkpoint.checkpointId,progress:await progress(host,workflowId),
    remedy:ciRemedy(retained,remedy),remediable:true,ciTrigger:policy?'automatic':'explicit',...(answer?{answer}:{})};
  return dispatchWarrenWorkflow({...host,workflowId,requestId,continuation});
}
export async function finalizeWarrenOperator(options){
  const {host,workflowId}=options;bindOperator(host,workflowId);
  const path=join(dirname(host.leaseDirectory),'controller.lock'),lock=await open(path,'wx',0o600);
  try{
    await lock.writeFile(String(process.pid));await lock.sync();
    return await finalizeWarrenHost({...host,...options,host:undefined});
  }finally{await lock.close();await unlink(path)}
}
export async function readWarrenCiRemedy(path){
  const value=await privateFile(path);
  requireThat(exact(value,['workflowId','failedJob','failedStep','remedy','authority'])
    &&[value.workflowId,value.failedJob,value.failedStep,value.remedy].every(item=>typeof item==='string'&&item.trim()),
    'CI continuation policy must bind the workflow, exact failure and a concrete remedy');
  authority(value.authority);return value;
}
export function matchesWarrenCiRemedy(observation,policy,workflowId){
  if(!(policy&&policy.workflowId===workflowId&&observation.observed?.status==='completed'
    &&observation.observed.conclusion==='failure'&&observation.outcome==='not-qualified'))return false;
  // An approved remedy binds one exact failure, not merely a matching
  // subset of an otherwise unrelated red run. Unknown/cancelled jobs or
  // other failed steps require operator triage.
  const jobs=observation.observed.jobs;if(!Array.isArray(jobs))return false;
  const failed=jobs.filter(job=>job.conclusion==='failure');
  if(failed.length!==1||failed[0].name!==policy.failedJob
    ||jobs.some(job=>job.status!=='completed'||!['success','skipped','failure'].includes(job.conclusion)))return false;
  const steps=failed[0].steps;if(!Array.isArray(steps))return false;
  const failedSteps=steps.filter(step=>step.conclusion==='failure');
  return failedSteps.length===1&&failedSteps[0].name===policy.failedStep
    &&steps.every(step=>step.status==='completed'&&['success','skipped','failure'].includes(step.conclusion));
}
// The latest complete observed set must have no unrelated failed check or
// commit status. Check-run identity is exact, not a matching display name.
function knownWarrenCiFailure(ci){
  const failed=ci.failed.length===1?ci.rows.find(row=>row.run===ci.failed[0].run&&row.attempt===ci.failed[0].attempt):null;
  return failed&&ci.checks.statuses.every(row=>row.state==='success')&&ci.checks.checks.every(row=>
    ['success','skipped','neutral'].includes(row.conclusion)||failed.jobs.some(job=>job.conclusion==='failure'&&job.id===row.id))?failed:null;
}
// Discover the independently planned CI attempt. Multiple qualifying CI
// runs are ambiguous, not permission to choose whichever is green.
export async function discoverWarrenHostedCi({host,workflowId,tracker=githubIssueTracker()},
  {observeDelivery=observeWarrenFinalDelivery,observeSet=observeWarrenHostedSet}={}){
  const delivered=await observeDelivery({...host,workflowId,tracker});
  const pr={...delivered.pr};
  host.ledger.recordPullRequest(workflowId,'pr-observed-'+identity({run:delivered.proof.runId,pr}).slice(7),delivered.proof.runId,pr);
  const result=await observeSet({...host,workflowId,tracker});
  return result.rows.length?result:null;
}
// A terminal delivery/CI blocker is a handback, not a ready result.
// With no exact current delivery, no new Git or PR effect is authorized.
// The handback record. Its phase and failing CI step name the cause for the
// park sweep (#224 R2, review CR8-1).
function handbackRecord(lifecycle,result,blockers){
  const cause={...(typeof result.phase==='string'?{phase:result.phase}:{}),...(result.ci?{ci:result.ci}:{})};
  return {runId:lifecycle.workloads.at(-1)?.runId,checkpointId:lifecycle.checkpoint.checkpointId,blockers,...cause};
}
const failedCiStep=(job,step)=>job&&step?{failedJob:job.name,failedStep:step.name}:null;
async function blockedHandback(host,workflowId,result,blockers,publish=publishWarrenBlockedDraft){
  const {lifecycle}=bindOperator(host,workflowId);
  if(lifecycle.cancelled||lifecycle.active||lifecycle.pending||!lifecycle.checkpoint||!lifecycle.workloads.length)return result;
  const handback=handbackRecord(lifecycle,result,blockers);
  if(!same(lifecycle.handback??null,handback))
    host.ledger.recordHandback(workflowId,'handback-'+identity({handback,revision:lifecycle.revision}).slice(7),handback);
  if(!lifecycle.workloads.some(w=>w.delivery?.result?.outcome==='delivered'))return {...result,handback};
  try{
    const receipt=await publish({...host,invalidatePublication:invalidateHostPublication,workflowId,blockers});
    const current=host.ledger.status(workflowId).lifecycle;
    if(!same(current.blockedDraft??null,receipt))
      host.ledger.recordBlockedDraft(workflowId,'blocked-draft-'+identity({receipt,revision:current.revision}).slice(7),receipt);
    return {...result,handback,blockedDraft:receipt};
  }catch(error){return {...result,handback,blockedDraftUnavailable:String(error.message).slice(0,500)}}
}
// Automatic whole-workflow lifecycle: the host only coordinates the single
// managed run and its genuine delivery/CI. A pre-approved exact failure
// policy may trigger a bounded continuation; unknown failures park.
// A transient GitHub read failure is reissued in place, only the read,
// inside the coordinator's current deadline (#255; see github-read.js).
// Returning closes the window: a sibling read still pausing stops at once.
export async function coordinateWarrenOperator(options,io={}){
  const stop=new AbortController();
  const reads={deadline:0,closed:false,wait:io.wait??(ms=>delay(ms,undefined,{signal:stop.signal})),onObserved:options.onObserved??(()=>{})};
  try{return await withTransientReadRetry(reads,()=>coordinateWithinWindow(options,io,reads))}
  finally{reads.closed=true;stop.abort()}
}
async function coordinateWithinWindow({host,workflowId,policy=null,timeoutSeconds=1800,onObserved=()=>{},recoverController=false},
  {serve=serveWarrenOperator,observeBlocked=observeWarrenBlockedDelivery,discover=discoverWarrenHostedCi,
    observeAttempt=observeWarrenHostedCi,observeSet=observeWarrenHostedSet,continueTarget=continueWarrenAfterTargetDrift,continueCi=continueWarrenAfterCi,
    finalize=finalizeWarrenOperator,publishBlocked=publishWarrenBlockedDraft,wait=delay},reads){
  // Bound production effects above; controlled tests substitute the host/forge
  // observers, not the ledger, reserve, or protected workflow decisions.
  const handback=(result,blockers)=>blockedHandback(host,workflowId,result,blockers,publishBlocked);
  const unresolved=pending=>({ready:false,phase:'dispatch-pending',pendingRequestId:pending.requestId,
    blocker:pending.submission==='reserved'?'Exact intent remains unsent; retry the same request after capability/source recovery':'Exact dispatch response remains unresolved; reconcile the original request before any further dispatch'});
  let deadline=reads.deadline=Date.now()+timeoutSeconds*1000;
  requireThat(Number.isSafeInteger(timeoutSeconds)&&timeoutSeconds>0&&timeoutSeconds<=3600,'Coordinator wait must be bounded');
  if(policy)requireThat(policy.workflowId===workflowId,'CI remedy policy belongs to another workflow');
  if(recoverController&&!bindOperator(host,workflowId).lifecycle.active)await serve({host,workflowId,recoverController:true,timeoutSeconds});
  while(Date.now()<deadline){
    const {lifecycle}=bindOperator(host,workflowId);
    if(lifecycle.cancelled){
      const result=await reconcileCancelledWarrenOperator({host,workflowId});
      return {ready:false,phase:result.state.phase,blocker:result.state.blocker,...(result.unresolved?{unresolved:result.unresolved}:{}),
        ...(result.state.active?{active:result.state.active}:{})};
    }
    if(lifecycle.pending){
      if(lifecycle.pending.submission!=='reserved')return unresolved(lifecycle.pending);
      try{
        await retryKnownUnsent({host,workflowId,policy,observeSet,observeBlocked});
        continue;
      }catch(error){
        const pending=bindOperator(host,workflowId).lifecycle.pending;
        if(pending)return {...unresolved(pending),blocker:pending.submission==='reserved'
          ?'Exact intent remains unsent; retry the same request after capability/source recovery: '+String(error.message).slice(0,250)
          :unresolved(pending).blocker};
        throw error;
      }
    }
    const parked=()=>handback({ready:false,phase:lifecycle.phase,blocker:lifecycle.blocker},[lifecycle.blocker]);
    if(lifecycle.blocker&&lifecycle.workloads.at(-1)?.delivery?.result?.outcome!=='delivered')return parked();
    if(lifecycle.active){
      const served=await serve({host,workflowId,recoverController,timeoutSeconds:Math.max(1,Math.ceil((deadline-Date.now())/1000)),onObserved});
      // A handoff leaves the live workload to a successor controller (#247).
      if(served?.state==='controller-handoff')return {ready:false,phase:'controller-handoff',active:served.active,blocker:served.blocker};
      // The workload's lifetime is not the coordinator's wait: what follows
      // (delivery, hosted CI, finalization) gets its own bounded window.
      deadline=reads.deadline=Math.max(deadline,Date.now()+timeoutSeconds*1000);
      continue;
    }
    if(lifecycle.workloads.at(-1)?.delivery?.result?.outcome!=='delivered')
      return handback({ready:false,phase:lifecycle.phase,blocker:'No exact governed delivery'},['No exact governed delivery']);
    let prior;
    try{prior=await observeBlocked({...host,invalidatePublication:invalidateHostPublication,workflowId})}catch(error){
      return handback({ready:false,phase:'blocked-delivery',blocker:String(error.message).slice(0,500)},
        ['Exact delivered PR, source or protected target unavailable; current readiness not qualified']);
    }
    if(prior.currentTarget!==prior.proof.target){
      if(lifecycle.blocker)return parked();
      try{
        const requestId='target-'+identity({old:prior.proof.target,new:prior.currentTarget,head:prior.proof.commit,allowance:lifecycle.allowance,...(lifecycle.resumeEpoch?{resumeEpoch:lifecycle.resumeEpoch}:{})}).slice(7);
        const result=await continueTarget({host,workflowId,requestId});
        if(result.state?.active)continue;
        return handback({ready:false,phase:result.state?.phase,blocker:result.state?.blocker},
          [result.state?.blocker??'Release target refresh could not be admitted']);
      }catch(error){
        const latest=bindOperator(host,workflowId).lifecycle;
        if(latest.pending)return unresolved(latest.pending);
        return handback({ready:false,phase:'blocked-target',blocker:String(error.message).slice(0,500)},
          ['Release target drift requires qualified forward refresh; exact prior head cannot be accepted']);
      }
    }
    let ci;
    try{ci=await discover({host,workflowId})}catch(error){
      if(String(error.message).includes('inventory changed during observation')){await wait(3000);continue}
      return handback({ready:false,phase:'blocked-ci-unavailable',blocker:String(error.message).slice(0,500)},
        ['Exact-head hosted CI/check inventory unavailable or delivery identity changed']);
    }
    if(!ci||ci.pending){await wait(3000);continue}
    onObserved({phase:'ci-observed',commit:ci.commit,runs:ci.rows.map(row=>[row.run,row.attempt]),outcome:ci.outcome});
    recordLatestHostedSet(host.ledger,workflowId,ci);
    if(!ci.blocker&&ci.uncovered.every(row=>row.safeSameTreeCheck)){
      let result;
      try{result=await finalize({host,workflowId})}catch(error){
        return handback({ready:false,phase:'blocked-finalization',blocker:String(error.message).slice(0,500)},
          ['Exact final verification or publication execution failed; consult retained host diagnostics']);
      }
      if(result.ready)return result;
      const blockers=result.missing?.length?result.missing:result.followUps
        ?['Required follow-up decisions remain unresolved: '+[...(result.followUps.openHigh??[]),...(result.followUps.undecided??[]),...(result.followUps.unavailable??[])].join(', ')]
        :[result.reason??'Final acceptance/publication is not qualified'];
      return handback(result,blockers);
    }
    if(lifecycle.blocker)return parked();
    try{
      const failed=knownWarrenCiFailure(ci);
      const individual=failed?await observeAttempt({...host,workflowId,run:failed.run,attempt:failed.attempt}):null;
      // Explicit --ci-remedy-policy wins for its job/step; the dispatch
      // policy snapshot fills the rest (#224 AC6). Never the live file.
      const failedJob=individual?.observed?.jobs?.find(job=>job.conclusion==='failure'),failedStep=failedJob?.steps?.find(step=>step.conclusion==='failure');
      const snapshot=policySnapshot(lifecycle);
      const effective=snapshot&&failedJob&&failedStep?policyCiRemedy(snapshot,{workflowId,repository:bindOperator(host,workflowId).admission.preparation.repository,
        failedJob:failedJob.name,failedStep:failedStep.name,explicit:policy&&matchesWarrenCiRemedy(individual,policy,workflowId)?policy:null}):policy;
      if(!individual||!matchesWarrenCiRemedy(individual,effective,workflowId))
        return handback({ready:false,phase:'blocked-ci',observation:ci,ci:failedCiStep(failedJob,failedStep)},
          [ci.blocker??'Hosted CI does not cover every reviewed local receipt',...ci.uncovered.map(row=>'Uncovered receipt: '+row.purpose)].slice(0,20));
      const requestId='ci-'+identity({head:ci.commit,run:failed.run,attempt:failed.attempt,allowance:lifecycle.allowance,...(lifecycle.resumeEpoch?{resumeEpoch:lifecycle.resumeEpoch}:{})}).slice(7);
      const result=await continueCi({host,workflowId,requestId,run:failed.run,attempt:failed.attempt,remedy:effective.remedy,policy:effective});
      if(!result.state?.active)return handback({ready:false,phase:result.state?.phase,blocker:result.state?.blocker,observation:ci},[result.state?.blocker??'Continuation could not be admitted',ci.blocker??'Hosted CI is not qualified']);
    }catch(error){
      const latest=bindOperator(host,workflowId).lifecycle;
      if(latest.pending)return unresolved(latest.pending);
      const message=String(error.message);
      // A new rerun or inventory race invalidates the old failure. Reobserve
      // within the existing deadline; never reserve against stale evidence.
      if(message.includes('inventory changed during observation')||message.includes('not current on the complete exact-head inventory')){
        await wait(3000);continue;
      }
      return handback({ready:false,phase:'blocked-ci-unavailable',blocker:message.slice(0,500)},
        ['Later exact-head CI observation or governed continuation could not be reconciled; review the retained failure before dispatch']);
    }
  }
  return handback({ready:false,phase:'observation-timeout',blocker:'Exact workload or CI unresolved; retain and observe, never redispatch blindly'},
    ['No complete qualifying exact-head hosted CI within the bounded observation window']);
}
export async function warrenRecordedStatus(ledger,workflowId,{retainedState=async(directory,runId)=>project(await new CurrentStore(directory,directory).events(runId))}={}){
  const record=ledger.status(workflowId),checkpoint=record.lifecycle.checkpoint;
  if(!checkpoint)return {...record,workflow:null};
  const state=await retainedState(checkpoint.directory,record.admission.preparation.authority.runId);
  const latest=record.lifecycle.workloads.at(-1)?.delivery?.result,ci=record.lifecycle.hostedCi?.findLast(row=>row.commit===latest?.commit);
  return {...record,workflow:{runId:state.runId,phase:state.phase,eventCount:state.eventCount,
    candidate:state.candidate??null,localSlices:state.localSlices.length,recordedReadiness:state.goalReady??null,
    latestHostedCi:ci?{run:ci.run,attempt:ci.attempt,commit:ci.commit,outcome:ci.outcome,blocker:ci.blocker}:null,
    latestHostedSet:latestHostedSet(record.lifecycle,latest?.commit),
    pullRequest:record.lifecycle.pullRequest??record.lifecycle.hostedCi?.at(-1)?.pullRequest??(state.goalReady?{number:state.goalReady.number,url:'https://github.com/'+record.admission.preparation.repository+'/pull/'+state.goalReady.number,head:state.goalReady.head,target:record.admission.preparation.source.target,state:'historically-recorded'}:null),handback:record.lifecycle.handback??null,
    // A prior GOAL_READY is a durable record, not a fresh forge qualification.
    status:record.lifecycle.cancelled?'cancelled':record.lifecycle.active?'running':record.lifecycle.handback?'parked':state.goalReady?'recorded-ready-pr':
      (record.lifecycle.blocker||record.lifecycle.handback||record.lifecycle.blockedDraft&&record.lifecycle.blockedDraft.head===latest?.commit)?'parked':ci?.outcome==='not-qualified'?'blocked-ci':latest?.outcome==='delivered'?'awaiting-ci':'not-ready'}};
}
