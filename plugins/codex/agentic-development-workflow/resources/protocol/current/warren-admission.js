// Host-only admission qualification. The issue and manifest are references,
// not authority. Reopen the current approved store, observe the actual forge
// and Warren project, then obtain real native reviewer capability proof.
import { readFile, lstat, realpath, mkdir, mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readSafe } from './store.js';
import { identity, digest, requireThat } from './contracts.js';
import { inspectIssuePreparation } from './issue-preparation.js';
import { CurrentCore } from './core.js';
import { codeHealthRequired, optOutSubject } from './code-health.js';
import { readCommitted } from '../../code-health/scope.js';
import { CODE_HEALTH_SETUP_PATHS } from './grant-setup.js';
import { requireProtection } from './delegation.js';
import { githubIssueTracker, githubRepository } from './github-issues.js';
import { workflowAdmission } from './warren-lifecycle.js';
import { RELEASE_RECORD, readReleaseRecord } from './warren-repin.js';
import { requireGovernedDeliveryCapability } from './warren-api.js';
import { exportWorkflowCheckpoint, retainWarrenCheckpoint } from './warren-checkpoint.js';
import { AGENT_WORKFLOW_PROTOCOL_VERSION, sha256Digest, validateAgentWorkflowStageResult } from '../agent-workflow.js';

const exec=promisify(execFile);
const PROVIDERS=['claude-code','codex'];
const POLICY={repositoryAccess:'read-only',networkAccess:'deny',scratch:'isolated'};
const PROFILE={id:'high-capability-v1',minimumReasoning:'high'};
const schema={type:'object',properties:{answer:{type:'string'},evidence:{type:'string'}},required:['answer','evidence'],additionalProperties:false};
const exact=(a,b)=>identity(a)===identity(b);

// Adapters are configured by the trusted host; no issue-controlled command,
// prompt, login, model substitution or repository access is permitted.
export async function qualifyWarrenNativePair(adapters,{packageDigest,instanceId,projectId}){
  requireThat(adapters&&Object.keys(adapters).sort().join(',')===PROVIDERS.sort().join(','),'Both independent native providers are required');
  const temp=await mkdtemp(join(await realpath(tmpdir()),'gatereeve-warren-native-'));
  try{
    const view=join(temp,'view');await mkdir(view,{mode:0o700});
    const answer=randomUUID(),bytes=Buffer.from(answer+'\n');
    await writeFile(join(view,'proof.txt'),bytes,{mode:0o400,flag:'wx'});await chmod(view,0o500);
    const runId='warren-native-'+randomUUID();
    const snapshotDigest=sha256Digest({packageDigest,instanceId,projectId,fileDigest:sha256Digest(bytes)});
    const instructions='Read proof.txt in the supplied isolated read-only view. Return its exact contents without the trailing newline as answer, and identify the file read in evidence. Do not access other files or change anything.';
    const module={id:'gatereeve/warren-native-preflight',version:'1.0.0',digest:identity(schema)};
    const input={file:'proof.txt',purpose:'Required native independent evaluator qualification'};
    const receipts=[];
    for(const provider of PROVIDERS){
      const adapter=adapters[provider],descriptor=await adapter.describe();
      requireThat(descriptor.provider===provider&&descriptor.reasoningEffort==='high','Native qualification requires the configured high-reasoning independent provider');
      const request={protocolVersion:AGENT_WORKFLOW_PROTOCOL_VERSION,runId,attemptId:'native-'+provider,module,
        stage:{id:'review',role:'Reviewer'},capabilityProfile:PROFILE,policy:POLICY,repositoryPath:view,snapshotDigest,
        instructions,input,outputSchema:schema,timeoutSeconds:180};
      const result=await adapter.runStage(request);
      validateAgentWorkflowStageResult(result);
      const r=result.receipt;
      requireThat(r.status==='completed'&&r.runId===runId&&r.attemptId===request.attemptId&&r.stage==='review'
        && exact(r.module,module)&&exact(r.capabilityProfile,PROFILE)&&exact(r.policy,POLICY)
        && r.provider.id===provider&&r.provider.model===descriptor.model&&r.provider.reasoningEffort==='high'
        && r.isolation.freshContext===true&&r.isolation.inheritedTurns===0&&r.provider.contextId
        && r.digests.instructions===sha256Digest(instructions)&&r.digests.input===sha256Digest(input)
        && r.digests.snapshot===snapshotDigest&&result.output.answer===answer
        && typeof result.output.evidence==='string'&&result.output.evidence.includes('proof.txt'),
      'Independent native qualification did not verify the exact isolated source and receipt');
      receipts.push({provider,result});
    }
    requireThat(new Set(receipts.map(item=>item.result.receipt.provider.contextId)).size===2,'Native preflight contexts are not independent');
    return {schemaVersion:1,kind:'warren-native-qualification',packageDigest,instanceId,projectId,runId,snapshotDigest,receipts};
  }finally{await chmod(join(temp,'view'),0o700).catch(()=>{});await rm(temp,{recursive:true,force:true})}
}

// Validate a host-maintained package pin. The operator's installation
// directory is not supplied by the issue or workload. A mismatch is a
// blocker, not an invitation to silently select another package.
export async function observeWarrenPackage({archive,packageRoot,pin}){
  const path=resolve(archive),root=resolve(packageRoot);
  const info=await lstat(path),dir=await lstat(root);
  requireThat(info.isFile()&&!info.isSymbolicLink()&&await realpath(path)===path&&info.size<=100*1024*1024
    && dir.isDirectory()&&!dir.isSymbolicLink()&&await realpath(root)===root,'Unsafe host package installation or archive');
  const [bytes,manifest]=await Promise.all([readFile(path),readFile(join(root,'package.json'),'utf8').then(JSON.parse)]);
  requireThat(manifest.name==='@quality-code/gatereeve'&&manifest.version===pin.version&&digest(bytes)===pin.digest,
    'Pinned GateReeve package differs from the observed installation archive');
  // Compare packed files to the actual installation, not only a version
  // string or a neighboring archive. Never extract anything from the archive
  // into the host filesystem, and reject unexpected member names.
  const listing=(await exec('tar',['-tf',path],{encoding:'utf8',maxBuffer:4*1024*1024,timeout:30000})).stdout
    .split('\n').filter(Boolean);
  const members=listing.filter(name=>!name.endsWith('/'));
  requireThat(members.length>0&&members.length<=10000&&new Set(members).size===members.length
    && members.includes('package/package.json')
    && members.every(name=>name.startsWith('package/')&&name.slice(8).split('/').every(part=>part&&part!=='.'&&part!=='..'&&!part.includes('\\'))),
  'Invalid pinned package archive file inventory');
  const fileDigests=[];
  for(const member of members){
    const packed=(await exec('tar',['-xOf',path,member],{encoding:'buffer',maxBuffer:64*1024*1024,timeout:30000})).stdout;
    const installed=await readSafe(root,member.slice(8));
    requireThat(packed.equals(installed),'Installed GateReeve package file differs from the pinned archive');
    // A stamped package's release record must name its own version (#269).
    if(member===`package/${RELEASE_RECORD}`)readReleaseRecord(packed.toString('utf8'),manifest.version);
    fileDigests.push({path:member.slice(8),hash:digest(packed)});
  }
  fileDigests.sort((a,b)=>a.path.localeCompare(b.path));
  return {version:manifest.version,digest:digest(bytes),files:members.length,fileDigests,inventoryDigest:identity(fileDigests)};
}

// No dispatch here. This must succeed before the lifecycle controller may
// seed and reserve a workload. Real host dependencies are injected only by
// the trusted caller, never by the workload HTTP lease or GitHub issue.
export async function qualifyWarrenAdmission(input,{context,client,tracker=githubIssueTracker(),runtime={},installation,adapters,observedInstanceId}){
  const admission=workflowAdmission(input),p=admission.preparation;
  requireThat(admission.warren.instanceId===observedInstanceId,'Configured Warren instance identity differs from admission');
  const live=await inspectIssuePreparation(context,String(p.issue.stable.number),{tracker,runtime});
  requireThat(exact(live,p),'Prepared issue, source, committed artifacts or retained approvals changed');
  const core=await CurrentCore.at(context,runtime,{mode:'read'});
  const protection=await requireProtection(core);
  requireThat(protection.length===1&&protection[0].branch===p.source.target
    && protection[0].ownerRepo.toLowerCase()===p.repository,'Release protection observation differs from the admission target');
  requireThat(await tracker.observeBranch(p.repository,p.source.target)===p.source.base,'Release target moved; reprepare before admission');
  const instance=await client.instance();
  const capabilities=requireGovernedDeliveryCapability(instance);
  const projectResponse=await client.project(admission.warren.projectId);
  const project=projectResponse.project??projectResponse;
  requireThat(instance&&typeof instance.version==='string'&&instance.version&&project?.id===admission.warren.projectId
    && githubRepository(project.gitUrl,context.workspaceRoot)===p.repository&&project.defaultBranch===p.source.target,
  'Observed Warren project does not match the pinned repository and target');
  const installed=await observeWarrenPackage({...installation,pin:admission.package});
  // Missing committed code-health configuration is a known human-policy
  // blocker, not a remediable implementation failure in an isolated run.
  // Check the immutable prepared source, never an ignored local file; this
  // is only a necessary prerequisite, not a sensor/tool qualification.
  const {state:preparedState}=await core.state();
  if(codeHealthRequired(preparedState)){
    for(const path of CODE_HEALTH_SETUP_PATHS){
      requireThat(await readCommitted(context.workspaceRoot,p.source.head,path)!==null,
        'Required code-health setup missing at the prepared commit: '+path
        +'; complete approved setup before dispatch or record a human opt-out (subject '+optOutSubject(preparedState)+')');
    }
  }
  const native=await qualifyWarrenNativePair(adapters,{packageDigest:installed.digest,instanceId:observedInstanceId,projectId:project.id});
  // The generated workspace config is local/excluded, not part of the
  // prepared Git tree. Retain its actual single-repository policy for
  // controlled bootstrap instead of guessing an alias or target in Warren.
  const configured=context.repositories[0];
  requireThat(context.repositories.length===1&&configured.path===context.workspaceRoot
    &&configured.remote==='origin'&&configured.releaseBranch===p.source.target&&configured.featureBaseSha===p.source.base
    &&[p.source.target,p.source.branch].includes(configured.integrationBranch),
  'Managed first-slice admission requires one configured repository at the workspace root');
  const workspace={schemaVersion:1,featureId:p.featureId,repositories:{[configured.alias]:{path:'.',remote:'origin',
    integrationBranch:configured.integrationBranch,releaseBranch:configured.releaseBranch,
    featureBaseSha:configured.featureBaseSha}}};
  const authorization={schemaVersion:1,kind:'warren-admission-proof',admissionId:admission.admissionId,preparationId:p.preparationId,workspace,
    protection,instance:{id:observedInstanceId,version:instance.version,capabilities},project:{id:project.id,repository:p.repository,target:project.defaultBranch},
    package:installed,native};
  return {admission,authorization,core};
}

// Use only after the real qualification above. The existing authoritative
// journal remains unchanged on the preparation side; its pinned identity
// and all prior events/objects are copied to the retained host generation.
export async function admitPreparedWarrenWorkflow(input,host){
  const {admission,authorization,core}=await qualifyWarrenAdmission(input,host);
  const {ledger,checkpointRoot}=host;
  const state=ledger.registerVerified(input,authorization);
  requireThat(state.verification?.admissionId===admission.admissionId,'Previously registered workflow lacks actual host admission qualification');
  if(state.checkpoint)return {state,authorization:state.verification};
  const checkpoint=await exportWorkflowCheckpoint(core.store.area,{runId:admission.preparation.authority.runId});
  const seeded=await retainWarrenCheckpoint({ledger,root:checkpointRoot,workflowId:state.workflowId,
    operationId:'seed-admission-'+admission.admissionId.slice(7),checkpoint});
  return {state:seeded.state,authorization:state.verification};
}
