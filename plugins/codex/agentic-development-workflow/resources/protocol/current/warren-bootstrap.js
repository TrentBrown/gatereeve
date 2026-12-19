// Workload bootstrap reuses the approved logical workflow and its original
// store. The authenticated host returns the actual admission and observed
// source scope; issue text and local agent assertions never grant autonomy.
import { resolve,join,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lstat,realpath,open } from 'node:fs/promises';
import { resolveWorkflowContext } from '../context.js';
import { CurrentCore } from './core.js';
import { approvedPreparation } from './issue-preparation.js';
import { githubRepository } from './github-issues.js';
import { git } from './evidence.js';
import { identity,digest,requireThat } from './contracts.js';
import { workflowAdmission } from './warren-lifecycle.js';
import { parkAnswer } from './warren-park.js';
import { workloadCheckpointConfig,restoreWarrenWorkload,withWarrenCheckpointRuntime } from './warren-checkpoint-runtime.js';
import { excludeConfiguration } from './workspace.js';
import { readSafe } from './store.js';

// Closed-PR delivery is retired (#209): admissions retained from before carry
// keepPullRequestsClosed false, newer ones omit it; true is refused.
export function retiredClosedPolicyAbsent(repository){
  return repository?.keepPullRequestsClosed===undefined||repository.keepPullRequestsClosed===false;
}

// A continuation that resumes a park carries the human answer (#224 AC3).
// Before any work, record it as human authority in this workflow's own
// checkpoint: run.continue (clearing an in-workload park), then the
// follow-up decision an accept-risk or new-work option authorizes.
export async function applyParkAnswer(core,answer){
  if(!answer)return null;
  parkAnswer(answer);
  const tag=answer.parkId.slice(7,39);
  await core.execute({operation:'run.continue',operationId:'park-answer-'+tag,input:{authority:answer.authority}});
  const kind=answer.fragment.kind;
  if(kind==='accept-risk'||kind==='new-work')
    await core.execute({operation:'followup.decide',operationId:'park-followups-'+tag,input:{followUps:answer.fragment.followUps,
      decision:kind,reason:'Human answer to park question '+(answer.questionId??answer.parkId),authority:answer.authority}});
  return {parkId:answer.parkId,kind};
}

export async function observeMountedWarrenRuntime(runtime,{packageRoot,nodePath=process.execPath}={}){
  requireThat(runtime&&Array.isArray(runtime.fileDigests)&&runtime.fileDigests.length===runtime.files
    &&identity(runtime.fileDigests)===runtime.inventoryDigest,'Missing exact host-admitted package inventory');
  const fromCli=packageRoot===undefined;
  const actualRoot=await realpath(resolve(packageRoot??dirname(dirname(process.argv[1])))),actualNode=await realpath(nodePath);
  if(fromCli)requireThat(await realpath(fileURLToPath(import.meta.url))===join(actualRoot,'resources','protocol','current','warren-bootstrap.js'),
    'Actual bootstrap module is outside the invoked CLI package');
  requireThat(actualRoot===runtime.packageRoot&&actualNode===runtime.nodePath,'Actual workload command package/toolchain differs from the admitted mount');
  const observed=[];
  for(const file of runtime.fileDigests)observed.push({path:file.path,hash:digest(await readSafe(actualRoot,file.path))});
  requireThat(identity(observed)===runtime.inventoryDigest,'Actual mounted package bytes differ from the admitted archive');
  const manifest=JSON.parse((await readSafe(actualRoot,'package.json')).toString('utf8'));
  requireThat(manifest.name==='@quality-code/gatereeve'&&manifest.version===runtime.version,'Mounted runtime version differs from admission');
  return {version:manifest.version,digest:runtime.digest,files:observed.length,inventoryDigest:identity(observed),packageRoot:actualRoot,nodePath:actualNode};
}
// The runtime the host serves must be the effective package: the host's
// explicit re-pin (#254, `scope.packagePin`) when present, else the admitted pin.
export function requireRuntimePin(admission,scope){
  const pinned=scope.packagePin??admission.package;
  requireThat(scope.packagePin===undefined||Object.keys(scope.packagePin??{}).sort().join()==='digest,version'
    &&typeof scope.packagePin.version==='string'&&scope.packagePin.version.length>0&&/^sha256:[0-9a-f]{64}$/u.test(scope.packagePin.digest),'Invalid host package re-pin');
  requireThat(scope.runtime?.version===pinned.version&&scope.runtime.digest===pinned.digest,'Host runtime record differs from admission pin');
  return pinned;
}
export async function bootstrapWarrenWorkload({cwd,root,leasePath,reviewLeasePath,runtimeRoot}){

  requireThat(root&&leasePath&&reviewLeasePath,'Explicit isolated root and both qualified workload leases are required');
  cwd=await realpath(resolve(cwd));root=resolve(root);
  const {client,options,lease}=await workloadCheckpointConfig(leasePath);
  const response=await client.admission(),admission=response.admission,p=admission.preparation;
  const validated=workflowAdmission({preparation:p,warren:admission.warren,package:admission.package,
    mandate:admission.mandate,authority:admission.authority,continuationAllowance:admission.continuationAllowance,...(admission.model===undefined?{}:{model:admission.model}),
    ...(admission.coordinatorId===undefined?{}:{coordinatorId:admission.coordinatorId})});
  requireThat(validated.admissionId===admission.admissionId&&validated.workflowId===lease.workflowId
    && identity(p.authority.store)===identity({storeId:options.storeId,storeKey:options.storeKey})
    && p.authority.runId===options.runId,'Verified host admission differs from the exact checkpoint lease');
  const scope=response.scope;
  // A re-pinned scope always carries the runtime to verify (#254).
  if(scope.runtime||scope.packagePin!==undefined){
    requireRuntimePin(admission,scope);
    await client.runtimePin(await observeMountedWarrenRuntime(scope.runtime,runtimeRoot?{packageRoot:runtimeRoot}:{}));
  }
  requireThat(scope.kind==='initial'||scope.kind==='continuation','Unknown admitted workload source kind');
  const head=(await git(cwd,['rev-parse','HEAD'])).trim();
  const branch=(await git(cwd,['symbolic-ref','--short','HEAD'])).trim();
  requireThat(head===scope.baseCommit&&branch===scope.branch,'Actual workspace does not match the exact observed Warren branch/base');
  if(scope.kind==='initial'||head===p.source.head){
    requireThat(head===p.source.head,'Initial workload must start from the approved preparation commit');
    for(const artifact of Object.values(p.artifacts)){
      const [bytes,tree]=await Promise.all([readSafe(cwd,artifact.path),git(cwd,['ls-tree',head,'--',artifact.path])]);
      requireThat(/^100644 blob [0-9a-f]+\t/u.test(tree)&&bytes.length===artifact.bytes&&digest(bytes)===artifact.hash,
        'Workload preparation artifact differs from the exact approved committed bytes');
    }
  }
  requireThat(githubRepository((await git(cwd,['config','--get','remote.origin.url'])).trim(),cwd)===p.repository,
    'Actual workspace remote differs from the admitted repository');
  const configuration=scope.configuration;
  if(configuration){
    const entries=Object.entries(configuration.repositories??{});
    requireThat(configuration.schemaVersion===1&&configuration.featureId===p.featureId&&entries.length===1
      &&/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(entries[0][0])&&entries[0][1].path==='.'&&entries[0][1].remote==='origin'
      &&entries[0][1].releaseBranch===p.source.target&&entries[0][1].featureBaseSha===p.source.base
      &&[p.source.target,p.source.branch].includes(entries[0][1].integrationBranch)
      &&retiredClosedPolicyAbsent(entries[0][1]),
    'Host workspace policy differs from admitted source/target');
    const path=join(cwd,'.agentic-workflow.json');
    try{
      const existing=JSON.parse((await readSafe(cwd,'.agentic-workflow.json')).toString('utf8'));
      requireThat(identity(existing)===identity(configuration),'Existing local workspace configuration differs from the admitted policy');
    }catch(error){
      if(error.code!=='ENOENT')throw error;
      const file=await open(path,'wx',0o600);
      try{await file.writeFile(JSON.stringify(configuration,null,2)+'\n');await file.sync()}finally{await file.close()}
    }
    await excludeConfiguration(cwd);
  }
  const context=await resolveWorkflowContext({cwd}),repo=context.repositories[0];
  requireThat(context.mode==='configured'&&context.repositories.length===1&&context.featureId===p.featureId
    &&context.workspaceRoot===cwd&&repo.path===cwd&&repo.featureBaseSha===p.source.base&&repo.releaseBranch===p.source.target
    &&githubRepository((await git(cwd,['config','--get','remote.'+repo.remote+'.url'])).trim(),cwd)===p.repository,
  'Configured workload repository and original feature identity differ from admission');
  // No overwrite: an already-restored generation is reused only when its
  // authoritative identity, active run and retained prefix qualify below.
  const directory=join(root,'stores',options.storeKey);
  let existing=false;
  try{existing=Boolean(await lstat(directory))}catch(error){if(error.code!=='ENOENT')throw error}
  if(!existing)await restoreWarrenWorkload({leasePath,root});
  return withWarrenCheckpointRuntime({leasePath,reviewLeasePath,root},{},'run.set-dial',async runtime=>{
    const core=await CurrentCore.at(context,runtime,{mode:'write'});
    const {state}=await core.state();
    // Record the verified admission on the run, so every reader of the run
    // sees its Warren-managed delivery mode (issue #220). Idempotent; a run
    // admitted before the binding existed gains it at its next bootstrap.
    const bind=()=>core.execute({operation:'warren.bind',operationId:'warren-bind-'+admission.admissionId.slice(7),
      input:{admissionId:admission.admissionId,workflowId:admission.workflowId,preparationId:p.preparationId,
        ...(admission.coordinatorId===undefined?{}:{coordinatorId:admission.coordinatorId})}});
    // #267: the host's record of the steers Warren folded into this workload's prompt.
    const observe=()=>scope.steers?core.execute({operation:'steer.observe',operationId:'warren-steers-'+identity(scope.steers).slice(7,39),input:scope.steers}):null;
    requireThat(state.runId===p.authority.runId&&core.store.resolved.origin.storeId===options.storeId,'Restored workflow authority mismatch');
    if(state.dials.autonomy.value==='goal'){
      requireThat(identity(state.dials.autonomy.mandate)===identity(admission.mandate)
        && identity(state.dials.autonomy.authority)===identity(admission.authority),'Existing Goal authority differs from admitted mandate');
      await runtime.warrenCheckpoint.flush(core);
      await bind();
      await observe();
      const answered=await applyParkAnswer(core,scope.answer);
      return {workflowId:admission.workflowId,runId:state.runId,phase:state.phase,autonomy:'goal',replayed:true,...(answered?{answered}:{})};
    }
    // A first workload may be interrupted before publishing the Goal dial.
    // Only the exact original prepared source and the unchanged, independently
    // validated human preparation can activate that same admission on recovery.
    requireThat(head===p.source.head&&state.dials.autonomy.value==='supervised',
      'Continuation must retain the original Goal authority or recover the original approved preparation');
    const proof=await approvedPreparation(core);
    requireThat(identity(proof.store)===identity(p.authority.store)&&identity(proof.approvals)===identity(p.authority.approvals),
      'Restored preparation approval provenance differs from admission');
    const result=await core.execute({operation:'run.set-dial',operationId:'warren-goal-'+admission.admissionId.slice(7),
      input:{dial:'autonomy',value:'goal',actor:'human',runId:state.runId,authority:admission.authority,
        reason:'Observed explicit Warren admission for this pinned workflow',mandate:admission.mandate}});
    requireThat(result.state.dials.autonomy.value==='goal','Goal authority was not established');
    await bind();
    await observe();
    return {workflowId:admission.workflowId,runId:state.runId,phase:result.state.phase,autonomy:'goal',replayed:false};
  });
}
