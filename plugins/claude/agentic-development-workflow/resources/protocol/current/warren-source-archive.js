// Retain exact candidate Git objects before Warren can reap its private
// per-run Git directory. The archive belongs to the host, not the sandbox.
// This is a source proof artifact, not a Git remote or delivery action.
import { lstat,realpath,mkdir,mkdtemp,rename,rm,open } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { digest,identity,requireThat } from './contracts.js';
import { readSafe,CurrentStore } from './store.js';
import { sourceGit } from './git-source.js';
import { normalizeRemote } from '../../storage/run-stores.js';
import { checkRelocatedSource } from './evidence.js';

const HASH=/^sha256:[0-9a-f]{64}$/u;
async function privateDirectory(path){
  const info=await lstat(path);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&await realpath(path)===path,
    'Warren source archive must use a private real host directory');
  return path;
}
function pinsFor(candidate){
  const pins=candidate.sourceRetention?.pins;
  requireThat(Array.isArray(pins)&&pins.length===3&&new Set(pins.map(pin=>pin.ref)).size===3
    && pins.every(pin=>/^refs\/gatereeve\/[0-9a-f]{64}\/[0-9a-f]{64}\/[0-9a-f]{64}\/(?:base|head|target)$/u.test(pin.ref)),
  'Exact single-repository source pins required for retention');
  return pins.map(pin=>({ref:pin.ref,commit:pin.commit,common:pin.common,path:pin.path,format:pin.format}));
}
async function syncPath(path){const file=await open(path,'r');try{await file.sync()}finally{await file.close()}}
async function verifyBundle(repository,path,pins){
  const heads=(await sourceGit(repository,['bundle','list-heads',path])).trim().split('\n').map(line=>line.split(' '));
  requireThat(heads.length===pins.length&&pins.every(pin=>heads.some(([commit,ref])=>ref===pin.ref&&commit===pin.commit)),
    'Source bundle does not retain the exact candidate pin inventory');
}
// No agent input chooses archive paths. The caller supplies a trusted
// configured host root, observed source, and the verified candidate object
// read from the retained authoritative generation.
export async function retainWarrenSourceBundle({root,workflowId,candidateRef,candidate,repository,repositoryKey,featureId}){
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId)&&HASH.test(candidateRef?.hash)
    && identity(candidate)===candidateRef.hash,'Source archival must bind the retained candidate identity');
  await checkRelocatedSource(candidate,repository,{repositoryKey,featureId});
  const pins=pinsFor(candidate);
  const base=await privateDirectory(resolve(root));
  const workflow=join(base,workflowId);
  await mkdir(workflow,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error});
  await privateDirectory(workflow);
  const target=join(workflow,candidateRef.hash.slice(7));
  const read=async()=>{
    await privateDirectory(target);
    const value=JSON.parse((await readSafe(target,'manifest.json')).toString('utf8'));
    const bundle=await readSafe(target,'source.bundle');
    requireThat(value.schemaVersion===1&&value.kind==='warren-source-bundle'
      &&value.workflowId===workflowId&&value.candidateHash===candidateRef.hash
      &&value.repositoryKey===repositoryKey&&identity(value.pins)===identity(pins)
      &&value.bundle.digest===digest(bundle)&&value.bundle.bytes===bundle.length,
    'Retained source archive identity or bytes changed');
    await verifyBundle(repository,join(target,'source.bundle'),pins);
    return value;
  };
  try{return await read()}catch(error){if(error.code!=='ENOENT')throw error}
  const staging=await mkdtemp(join(workflow,'.pending-'));
  try{
    const bundlePath=join(staging,'source.bundle');
    await sourceGit(repository,['bundle','create',bundlePath,...pins.map(pin=>pin.ref)]);
    await verifyBundle(repository,bundlePath,pins);
    // Verify there are no external prerequisites using a separate empty
    // object database. Source evidence must survive deletion of the run.
    const verification=join(staging,'verify');
    await mkdir(verification,{mode:0o700});
    await sourceGit({path:verification},['init','--bare',`--object-format=${pins[0].format}`]);
    await sourceGit({path:verification},['bundle','verify',bundlePath]);
    await rm(verification,{recursive:true,force:true});
    await checkRelocatedSource(candidate,repository,{repositoryKey,featureId});
    const bytes=await readSafe(staging,'source.bundle');
    const manifest={schemaVersion:1,kind:'warren-source-bundle',workflowId,candidateHash:candidateRef.hash,
      repositoryKey,pins,bundle:{digest:digest(bytes),bytes:bytes.length}};
    const record=await open(join(staging,'manifest.json'),'wx',0o600);
    try{await record.writeFile(JSON.stringify(manifest)+'\n');await record.sync()}finally{await record.close()}
    await syncPath(bundlePath);await syncPath(staging);
    try{await rename(staging,target)}catch(error){if(!['EEXIST','ENOTEMPTY'].includes(error.code))throw error}
    await syncPath(workflow);
    return await read();
  }finally{await rm(staging,{recursive:true,force:true})}
}

// Restore only the exact host-retained refs into a new trusted local
// workload. No working tree, branch, remote, or release target is changed.
// The original candidate identity remains unchanged; bindings are scoped
// runtime evidence permitting historical pin checks in the new common dir.
export async function restoreWarrenSourceBundle({root,workflowId,candidateRef,candidate,repository,repositoryKey,featureId,expected}){
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId)&&HASH.test(candidateRef?.hash)
    &&identity(candidate)===candidateRef.hash&&candidate.featureId===featureId
    &&candidate.repositories?.length===1&&candidate.repositories[0].alias===repository.alias,
  'Restore must bind the retained single-repository candidate');
  const base=await privateDirectory(resolve(root)),workflow=await privateDirectory(join(base,workflowId));
  const target=await privateDirectory(join(workflow,candidateRef.hash.slice(7)));
  const record=JSON.parse((await readSafe(target,'manifest.json')).toString('utf8')),pins=pinsFor(candidate);
  const bytes=await readSafe(target,'source.bundle');
  requireThat(record.schemaVersion===1&&record.kind==='warren-source-bundle'
    &&record.workflowId===workflowId&&record.candidateHash===candidateRef.hash
    &&record.repositoryKey===repositoryKey&&identity(record.pins)===identity(pins)
    &&identity(record)===identity(expected)&&record.bundle.digest===digest(bytes)&&record.bundle.bytes===bytes.length,
  'Archived candidate source does not match the authoritative retained proof');
  const bundlePath=join(target,'source.bundle');
  await verifyBundle(repository,bundlePath,pins);
  requireThat(await realpath(repository.path)===(await sourceGit(repository,['rev-parse','--show-toplevel'])).trim()
    &&normalizeRemote((await sourceGit(repository,['config','--get',`remote.${repository.remote??'origin'}.url`])).trim(),repository.path)===repositoryKey,
    'Restore repository does not match the admitted identity');
  const common=await realpath(resolve(repository.path,(await sourceGit(repository,['rev-parse','--git-common-dir'])).trim()));
  requireThat((await sourceGit(repository,['rev-parse','--show-object-format'])).trim()===pins[0].format,
    'Continuation Git object format differs from archived source');
  const missing=[];
  for(const pin of pins){
    const rows=(await sourceGit(repository,['for-each-ref','--format=%(refname) %(objectname)',pin.ref])).trim().split('\n');
    const found=rows.find(row=>row.startsWith(pin.ref+' '));
    requireThat(!found||found===pin.ref+' '+pin.commit,'Conflicting restored source ref; do not overwrite');
    if(!found)missing.push(pin.ref+':'+pin.ref);
  }
  if(missing.length)await sourceGit(repository,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules',bundlePath,...missing]);
  const bindings=pins.map(pin=>({ref:pin.ref,commit:pin.commit,path:pin.path,format:pin.format,
    originalCommon:pin.common,currentCommon:common,archiveDigest:record.bundle.digest}));
  await checkRelocatedSource(candidate,repository,{repositoryKey,featureId,sourceBindings:bindings});
  return bindings;
}


// Reconstruct all historic bindings from the host ledger on each continuation
// (including restart). The workload cannot nominate an archive or source path.
export async function restoreWarrenWorkflowSources({ledger,workflowId,writer,root,repository}){
  const {admission,lifecycle}=ledger.status(workflowId),p=admission.preparation;
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId
    &&lifecycle.workloads.at(-1)?.requestId===writer.requestId&&lifecycle.checkpoint,
    'Historical source restore requires the active admitted writer');
  const checkpoint=lifecycle.checkpoint,store=new CurrentStore(checkpoint.directory,checkpoint.directory);
  const events=await store.events(p.authority.runId),bindings=[];
  for(const [hash,expected] of Object.entries(checkpoint.sourceArchives??{})){
    const ref=events.find(event=>event.type==='CANDIDATE'&&event.payload.hash===hash)?.payload;
    requireThat(ref,'Archived source is not a candidate of the authoritative retained run');
    const restored=await restoreWarrenSourceBundle({root,workflowId,candidateRef:ref,candidate:await store.json(ref),
      repository,repositoryKey:'github.com/'+p.repository,featureId:p.featureId,expected});
    for(const binding of restored)if(!bindings.some(row=>identity(row)===identity(binding)))bindings.push(binding);
  }
  const current=ledger.status(workflowId).lifecycle;
  requireThat(!current.cancelled&&current.active===writer.runId&&current.checkpoint.checkpointId===checkpoint.checkpointId,
    'Authoritative checkpoint changed during source recovery');
  return bindings;
}
