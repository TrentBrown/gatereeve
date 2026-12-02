// Workload-side persistence integration. The only writer is the active
// admitted workload, and each governed mutation is acknowledged by the host
// before it is reported successful. This is not a new workflow authority.
import { readFile, lstat, realpath, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensureRoot, withRootLock } from '../../storage/run-stores.js';
import { requireThat, identifier } from './contracts.js';
import { checkpointTransportClient } from './warren-checkpoint-transport.js';
import { exportWorkflowCheckpoint } from './warren-checkpoint.js';
import { CurrentStore } from './store.js';

const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)
  && Object.keys(obj).sort().join(',')===[...keys].sort().join(',');
const HASH=/^[0-9a-f]{64}$/u;
async function config(leasePath) {
  const path=resolve(leasePath),info=await lstat(path);
  requireThat(info.isFile()&&!info.isSymbolicLink()&&await realpath(path)===path&&(info.mode&0o077)===0
    && info.size<=16384,'Private workload checkpoint lease is required');
  const value=JSON.parse(await readFile(path,'utf8'));
  requireThat(exact(value,['lease','options'])&&exact(value.options,['runId','storeId','storeKey'])
    && HASH.test(value.options.storeKey)&&typeof value.options.storeId==='string'&&value.options.storeId,
  'Invalid workload checkpoint configuration');
  identifier(value.options.runId,'workflow run');
  return {client:checkpointTransportClient(value.lease),options:value.options};
}
function assertPrefix(host,local){
  for(const [run,hashes] of Object.entries(host)){
    requireThat(local[run]?.length>=hashes.length&&hashes.every((hash,i)=>local[run][i]===hash),
      'Local store does not extend the retained authoritative host history; recover before continuing');
  }
}
async function privateLock(root){
  const dir=join(root,'warren-writer');
  await mkdir(dir,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error});
  const info=await lstat(dir);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&await realpath(dir)===dir,
    'Unsafe local workload writer lock');
  return dir;
}

// Restore only into a new run-store generation at the exact original key;
// never overwrite existing local authority. Root owner metadata is generated
// by the existing storage subsystem on this machine, not transferred.
export async function restoreWarrenWorkload({leasePath,root}){
  requireThat(root,'An explicit isolated workload run-store root is required');
  const {client,options}=await config(leasePath);
  root=await realpath((await ensureRoot(root)).root);
  return withRootLock(await privateLock(root),async()=>{
    const directory=join(root,'stores',options.storeKey);
    const {prior,restored}=await client.restore(directory,options);
    return {prior,runId:restored.runId,storeKey:restored.storeKey};
  });
}

// A new CLI call re-observes the retained generation, including after a
// lost acknowledgement. Never accept an older local history or start a new
// logical run. Local mutation is not delivered until checkpoint publication
// succeeds. The same operation may be inspected/reconciled after failure.
export async function withWarrenCheckpointRuntime({leasePath,root},runtime,operation,fn){
  const {client,options}=await config(leasePath);
  requireThat(root,'An explicit isolated workload run-store root is required');
  root=await realpath(root);
  const lock=await privateLock(root);
  return withRootLock(lock,async()=>{
    requireThat(!['run.start','run.resume-current','workspace.configure'].includes(operation),
      'An admitted Warren workload must reuse the restored logical workflow and pinned workspace');
    const directory=join(root,'stores',options.storeKey);
    const store=new CurrentStore(directory,directory);
    const active=await store.active();
    requireThat(active?.runId===options.runId,'Local workload store is not the admitted workflow');
    let retained=await client.status();
    const flush=async(core)=>{
      requireThat(core.store.area===directory&&core.store.resolved?.origin?.storeId===options.storeId
        && core.store.resolved?.storeKey===options.storeKey&&(await core.store.active())?.runId===options.runId,
      'Governed operation does not belong to the active Warren checkpoint lease');
      const checkpoint=await exportWorkflowCheckpoint(directory,{runId:options.runId});
      assertPrefix(retained.histories,checkpoint.manifest.histories);
      const result=await client.publish('cp-'+randomUUID(),retained.prior,checkpoint);
      retained={prior:result.prior,histories:checkpoint.manifest.histories};
    };
    // Make an interrupted local mutation reconcile on the next governed
    // operation, before any new external effect is attempted.
    return fn({...runtime,runStoreRoot:root,warrenCheckpoint:{flush}});
  });
}
