// Dedicated, trusted same-host operator surface. No secrets, arbitrary
// executable settings, lifecycle credentials or authority enter a workload.
import { lstat,realpath,readFile,open,unlink,readdir } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { requireThat,identity,authority,identifier } from './contracts.js';
import { warrenHostClient,buildWorkloadRequest,matchingWarrenRuns } from './warren-api.js';
import { WarrenLifecycle,workflowAdmission } from './warren-lifecycle.js';
import { admitPreparedWarrenWorkflow,observeWarrenPackage } from './warren-admission.js';
import { resolveWorkflowContext } from '../context.js';
import { createClaudeCodeAgentAdapter,createCodexAgentAdapter } from '../local-agent-adapters.js';
import { registerScratchRoot } from '../../storage/scratch.js';
import { admittedReviewCapabilities,managedWarrenBootstrap,dispatchWarrenWorkflow,connectWarrenWorkflow,advanceWarrenWorkflow } from './warren-controller.js';
import { observeWarrenHostedCi,observeWarrenFinalDelivery,publishWarrenBlockedDraft } from './warren-ci-host.js';
import { githubIssueTracker } from './github-issues.js';
import { finalizeWarrenHost } from './warren-finalize.js';
import { reconcileWarrenDelivery } from './warren-delivery-host.js';
import { CurrentStore } from './store.js';
import { project } from './core.js';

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
  requireThat(exact(grant,['authority','mandate','continuationAllowance']),'Operator grant must contain authority, mandate and finite allowance');
  authority(grant.authority);
  return grant;
}
export async function openWarrenOperator(configPath,{cancellationOnly=false}={}){
  const c=await privateFile(configPath);
  requireThat(exact(c,['schemaVersion','instanceId','projectId','baseUrl','tokenFile','dataRoot','ledgerRoot',
    'checkpointRoot','sourceRoot','reviewRoot','leaseDirectory','scratchRoot','installation','reviewers','package'])
    &&c.schemaVersion===1&&typeof c.instanceId==='string'&&typeof c.projectId==='string'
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
  return {config:c,client,ledger,adapters,checkpointRoot:c.checkpointRoot,sourceRoot:c.sourceRoot,reviewRoot:c.reviewRoot,
    leaseDirectory:c.leaseDirectory,dataRoot:c.dataRoot,bootstrapConfig:{packageRoot:c.installation.packageRoot,nodePath:c.installation.nodePath,leaseDirectory:c.leaseDirectory},
    close:()=>ledger.close()};
}
function bindOperator(host,workflowId){
  const {admission,lifecycle}=host.ledger.status(workflowId),c=host.config;
  requireThat(admission.warren.instanceId===c.instanceId&&admission.warren.projectId===c.projectId&&same(admission.package,c.package),
    'Host project or pinned package differs from the admitted workflow');
  return {admission,lifecycle};
}

// Explicit dispatch from actual prepared artifact and human grant. Replays
// never overwrite the original admission or make another initial dispatch.
export async function admitAndDispatchWarren({host,preparation,grant,cwd,requestId}){
  identifier(requestId,'dispatch request');
  const c=host.config,context=await resolveWorkflowContext({cwd});
  const input={preparation,...grant,warren:{instanceId:c.instanceId,projectId:c.projectId},package:c.package};
  const admission=workflowAdmission(input);
  const admitted=await admitPreparedWarrenWorkflow(input,{...host,context,installation:c.installation,observedInstanceId:c.instanceId});
  const lifecycle=admitted.state;
  const existing=lifecycle.workloads.find(work=>work.requestId===requestId);
  if(existing)return {workflowId:admission.workflowId,state:lifecycle,replayed:true};
  requireThat(lifecycle.workloads.length===0,'An existing workflow requires explicit continuation, not another initial dispatch');
  return {workflowId:admission.workflowId,...await dispatchWarrenWorkflow({...host,workflowId:admission.workflowId,requestId})};
}

// One controller per dedicated lease mount, with no automatic stale-lock
// clearing or duplicate workload request after an interrupted process.
export async function serveWarrenOperator({host,workflowId,timeoutSeconds=1800,onObserved=()=>{}}){
  requireThat(Number.isSafeInteger(timeoutSeconds)&&timeoutSeconds>0&&timeoutSeconds<=3600,'Host service wait must be bounded');
  const {lifecycle}=bindOperator(host,workflowId);
  if(!lifecycle.active)return lifecycle;
  const writer={runId:lifecycle.active,requestId:lifecycle.workloads.at(-1).requestId};
  const lockPath=join(dirname(host.leaseDirectory),'controller.lock');
  const lock=await open(lockPath,'wx',0o600);
  let connected=null;
  try{
    await lock.writeFile(String(process.pid));await lock.sync();
    requireThat((await readdir(host.leaseDirectory)).length===0,'Existing scoped leases require explicit controller recovery');
    const args={...host,workflowId,writer},deadline=Date.now()+timeoutSeconds*1000;
    while(Date.now()<deadline){
      const {run}=await host.client.run(writer.runId);
      if(terminal.has(run.state)&&run.reapedAt)return reconcileWarrenDelivery(args);
      if(host.ledger.status(workflowId).lifecycle.cancelled){await reconcileWarrenDelivery(args);await delay(500);continue}
      if(run.state==='running'&&run.workspaceReadyAt&&run.sandboxId){connected=await connectWarrenWorkflow(args);break}
      await delay(500);
    }
    requireThat(connected,'Warren workspace did not become available in the bounded observation window');
    let last=null;
    while(Date.now()<deadline){
      let result,blocker=null;
      try{result=await advanceWarrenWorkflow(args)}catch(error){blocker=String(error.message).slice(0,500)}
      const now=host.ledger.status(workflowId).lifecycle;
      const status={phase:now.phase,active:now.active,checkpoint:now.checkpoint?.checkpointId,delivery:now.workloads.at(-1)?.delivery?.state??null,blocker};
      const key=identity(status);if(key!==last){onObserved(status);last=key}
      if(!now.active)return result;
      await delay(1500);
    }
    throw Error('Bounded host observation expired; reconcile the existing workload before any further dispatch');
  }finally{
    try{if(connected)await connected.close()}finally{await lock.close();await unlink(lockPath)}
  }
}

// Latch first, before requesting any remote effect. A pending unknown POST
// is reconciled by exact deterministic prompt/run association, never resent.
export async function cancelWarrenOperator({host,workflowId,operationId,human}){
  authority(human);bindOperator(host,workflowId);
  let {state}=host.ledger.cancel(workflowId,operationId,human);
  const {admission}=host.ledger.status(workflowId);
  if(state.pending&&!state.active){
    const pending=state.pending,baseCommit=state.workloads.findLast(work=>work.delivery?.result?.outcome==='delivered')?.delivery.result.commit??admission.preparation.source.head;
    const bootstrap=managedWarrenBootstrap({...host.bootstrapConfig,reviewCapabilities:admittedReviewCapabilities(state.verification),
      continuationRemedy:pending.continuation?.remedy??null});
    const request=buildWorkloadRequest({admission,lifecycle:{...state,cancelled:false},bootstrap,baseCommit,branchName:admission.preparation.source.branch});
    const rows=matchingWarrenRuns(await host.client.runs(admission.warren.projectId),request);
    if(rows.length!==1)return {state,unresolved:'Cancelled dispatch intent remains ambiguous; no second POST'};
    const {run}=await host.client.run(rows[0].id);
    requireThat(matchingWarrenRuns([run],request).length===1&&run.deliveryMode==='governed','Cancelled pending run identity changed');
    state=host.ledger.observe(workflowId,'cancel-observe-'+identity(pending.requestId).slice(7),pending.requestId,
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
export async function continueWarrenAfterCi({host,workflowId,requestId,run,attempt,remedy}){
  bindOperator(host,workflowId);
  requireThat(typeof remedy==='string'&&remedy.trim().length>0&&remedy.length<=4000,'A concrete in-mandate changed remedy is required');
  const observation=await observeWarrenHostedCi({...host,workflowId,run,attempt});
  requireThat(observation.observed.status==='completed'&&observation.observed.conclusion==='failure'
    &&observation.observed.jobs.some(job=>job.status==='completed'&&job.conclusion==='failure')
    &&observation.outcome==='not-qualified'&&observation.blocker,
    'Only a genuine completed failed exact-head hosted CI attempt may trigger continuation');
  const {state}=host.ledger.recordHostedCi(workflowId,'ci-observe-'+identity({head:observation.commit,run,attempt}).slice(7),observation);
  const retained=state.hostedCi.findLast(row=>row.commit===observation.commit&&row.run===String(run)&&row.attempt===String(attempt));
  const continuation={failure:identity(retained),progress:identity({candidate:retained.candidate,head:retained.commit}),
    remedy:'Observed exact hosted CI attempt '+retained.run+'/'+retained.attempt+' failed: '+retained.observed.jobs.filter(job=>job.conclusion==='failure').map(job=>job.name).join(', ')+
      '. Substantive bounded remedy: '+remedy+'. Reverify, independently review and update the same PR; never merge.',remediable:true};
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
  return Boolean(policy&&policy.workflowId===workflowId&&observation.observed?.status==='completed'
    &&observation.observed.conclusion==='failure'&&observation.outcome==='not-qualified'
    &&observation.observed.jobs.some(job=>job.name===policy.failedJob&&job.conclusion==='failure'
      &&job.steps.some(step=>step.name===policy.failedStep&&step.conclusion==='failure')));
}
// Discover the independently planned CI attempt. Multiple qualifying CI
// runs are ambiguous, not permission to choose whichever is green.
export async function discoverWarrenHostedCi({host,workflowId,tracker=githubIssueTracker()}){
  const delivered=await observeWarrenFinalDelivery({...host,workflowId,tracker});
  const rows=await tracker.observeActionsRuns(delivered.admission.preparation.repository,delivered.pr.head);
  const matches=[];
  for(const row of rows){
    const result=await observeWarrenHostedCi({...host,workflowId,tracker,run:row.run,attempt:row.attempt});
    if(result.requiredChecks.every(name=>result.observed.jobs.some(job=>job.name===name)))matches.push(result);
  }
  requireThat(matches.length<=1,'More than one exact-head hosted CI attempt matches the reviewed plan');
  return matches[0]??null;
}
// A terminal delivery/CI blocker is a handback, not a ready result.
// With no exact current delivery, no new Git or PR effect is authorized.
async function blockedHandback(host,workflowId,result,blockers){
  const {lifecycle}=bindOperator(host,workflowId);
  if(lifecycle.cancelled||lifecycle.active||lifecycle.pending
    ||lifecycle.workloads.at(-1)?.delivery?.result?.outcome!=='delivered')return result;
  try{
    const receipt=await publishWarrenBlockedDraft({...host,workflowId,blockers});
    host.ledger.recordBlockedDraft(workflowId,'blocked-draft-'+identity(receipt).slice(7),receipt);
    return {...result,blockedDraft:receipt};
  }catch(error){return {...result,blockedDraftUnavailable:String(error.message).slice(0,500)}}
}
// Automatic whole-workflow lifecycle: the host only coordinates the single
// managed run and its genuine delivery/CI. A pre-approved exact failure
// policy may trigger a bounded continuation; unknown failures park.
export async function coordinateWarrenOperator({host,workflowId,policy=null,timeoutSeconds=1800,onObserved=()=>{}}){
  const deadline=Date.now()+timeoutSeconds*1000;
  requireThat(Number.isSafeInteger(timeoutSeconds)&&timeoutSeconds>0&&timeoutSeconds<=3600,'Coordinator wait must be bounded');
  if(policy)requireThat(policy.workflowId===workflowId,'CI remedy policy belongs to another workflow');
  while(Date.now()<deadline){
    const {lifecycle}=bindOperator(host,workflowId);
    if(lifecycle.cancelled)return {ready:false,phase:lifecycle.phase,blocker:lifecycle.blocker};
    if(lifecycle.blocker)return blockedHandback(host,workflowId,{ready:false,phase:lifecycle.phase,blocker:lifecycle.blocker},[lifecycle.blocker]);
    if(lifecycle.active){
      await serveWarrenOperator({host,workflowId,timeoutSeconds:Math.max(1,Math.ceil((deadline-Date.now())/1000)),onObserved});
      continue;
    }
    if(lifecycle.workloads.at(-1)?.delivery?.result?.outcome!=='delivered')
      return {ready:false,phase:lifecycle.phase,blocker:'No exact governed delivery'};
    const ci=await discoverWarrenHostedCi({host,workflowId});
    if(!ci||ci.observed.status!=='completed'){await delay(3000);continue}
    onObserved({phase:'ci-observed',commit:ci.commit,run:ci.run,attempt:ci.attempt,outcome:ci.outcome});
    host.ledger.recordHostedCi(workflowId,'ci-observe-'+identity({head:ci.commit,run:ci.run,attempt:ci.attempt}).slice(7),ci);
    if(!ci.blocker&&ci.uncovered.every(row=>row.safeSameTreeCheck)){
      const result=await finalizeWarrenOperator({host,workflowId,run:ci.run,attempt:ci.attempt});
      if(result.ready)return result;
      const blockers=result.missing?.length?result.missing:result.followUps
        ?['Required follow-up decisions remain unresolved: '+[...(result.followUps.openHigh??[]),...(result.followUps.undecided??[]),...(result.followUps.unavailable??[])].join(', ')]
        :[result.reason??'Final acceptance/publication is not qualified'];
      return blockedHandback(host,workflowId,result,blockers);
    }
    if(!matchesWarrenCiRemedy(ci,policy,workflowId))
      return blockedHandback(host,workflowId,{ready:false,phase:'blocked-ci',observation:ci},
        [ci.blocker??'Hosted CI does not cover every reviewed local receipt',...ci.uncovered.map(row=>'Uncovered receipt: '+row.purpose)].slice(0,20));
    const requestId='ci-'+identity({head:ci.commit,run:ci.run,attempt:ci.attempt}).slice(7);
    const result=await continueWarrenAfterCi({host,workflowId,requestId,run:ci.run,attempt:ci.attempt,remedy:policy.remedy});
    if(!result.state?.active)return blockedHandback(host,workflowId,{ready:false,phase:result.state?.phase,blocker:result.state?.blocker,observation:ci},[result.state?.blocker??'Continuation could not be admitted',ci.blocker??'Hosted CI is not qualified']);
  }
  return {ready:false,phase:'observation-timeout',blocker:'Exact workload or CI unresolved; retain and observe, never redispatch blindly'};
}
export async function warrenRecordedStatus(ledger,workflowId){
  const record=ledger.status(workflowId),checkpoint=record.lifecycle.checkpoint;
  if(!checkpoint)return {...record,workflow:null};
  const store=new CurrentStore(checkpoint.directory,checkpoint.directory),state=project(await store.events(record.admission.preparation.authority.runId));
  const latest=record.lifecycle.workloads.at(-1)?.delivery?.result,ci=record.lifecycle.hostedCi?.findLast(row=>row.commit===latest?.commit);
  return {...record,workflow:{runId:state.runId,phase:state.phase,eventCount:state.eventCount,
    candidate:state.candidate??null,localSlices:state.localSlices.length,recordedReadiness:state.goalReady??null,
    latestHostedCi:ci?{run:ci.run,attempt:ci.attempt,commit:ci.commit,outcome:ci.outcome,blocker:ci.blocker}:null,
    // A prior GOAL_READY is a durable record, not a fresh forge qualification.
    status:record.lifecycle.cancelled?'cancelled':record.lifecycle.active?'running':state.goalReady?'recorded-ready-pr':
      (record.lifecycle.blocker||record.lifecycle.blockedDraft&&record.lifecycle.blockedDraft.head===latest?.commit)?'parked':ci?.outcome==='not-qualified'?'blocked-ci':latest?.outcome==='delivered'?'awaiting-ci':'not-ready'}};
}
