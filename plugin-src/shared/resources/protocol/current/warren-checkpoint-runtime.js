// Workload-side persistence integration. The only writer is the active
// admitted workload, and each governed mutation is acknowledged by the host
// before it is reported successful. This is not a new workflow authority.
import { readFile, lstat, realpath, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureRoot, withRootLock } from '../../storage/run-stores.js';
import { requireThat, identifier, identity } from './contracts.js';
import { checkpointTransportClient } from './warren-checkpoint-transport.js';
import { exportWorkflowCheckpoint } from './warren-checkpoint.js';
import { CurrentStore } from './store.js';
import { reviewTransportClient } from './warren-review-transport.js';
import { readLeaseWithin } from './warren-lease-retry.js';

const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)
  && Object.keys(obj).sort().join(',')===[...keys].sort().join(',');
const HASH=/^[0-9a-f]{64}$/u;
async function privateJson(leasePath){
  const path=resolve(leasePath),info=await lstat(path);
  requireThat(info.isFile()&&!info.isSymbolicLink()&&await realpath(path)===path&&(info.mode&0o077)===0
    && info.size<=16384,'Private workload checkpoint lease is required');
  return JSON.parse(await readFile(path,'utf8'));
}
// Every lease read waits out a coordinator handoff within the bounded
// reconnect window (#247); `reconnect` ({windowSeconds, wait}) is a seam.
export async function workloadCheckpointConfig(leasePath,reconnect={}) {
  const value=await readLeaseWithin(()=>privateJson(leasePath),reconnect);
  requireThat(exact(value,['lease','options'])&&exact(value.options,['runId','storeId','storeKey'])
    && HASH.test(value.options.storeKey)&&typeof value.options.storeId==='string'&&value.options.storeId,
  'Invalid workload checkpoint configuration');
  identifier(value.options.runId,'workflow run');
  const reload=async()=>(await privateJson(leasePath)).lease;
  return {client:checkpointTransportClient(value.lease,{reload,reconnect}),options:value.options,lease:value.lease};
}
// Read-only exit handshake: only the host's durable acknowledgement, not
// the workload's own handoff assertion, permits a successful delivery exit.
export async function awaitWarrenDelivery({leasePath,eventId,commit,timeoutSeconds=300,reconnect={}}){
  requireThat(/^sha256:[a-f0-9]{64}$/u.test(eventId)&&/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(commit)
    && Number.isSafeInteger(timeoutSeconds)&&timeoutSeconds>0&&timeoutSeconds<=1800,
  'Exact handoff event/commit and bounded delivery wait required');
  const {client}=await workloadCheckpointConfig(leasePath,reconnect);
  const deadline=Date.now()+timeoutSeconds*1000;
  do{
    const ack=await client.delivery();
    if(ack){
      requireThat(ack.eventId===eventId&&ack.commit===commit,'Host acknowledged a different handoff candidate');
      return ack;
    }
    await delay(Math.min(1000,Math.max(0,deadline-Date.now())));
  }while(Date.now()<deadline);
  throw Error('No host delivery acknowledgement; do not treat workload exit as delivery or acceptance');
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
  const {client,options}=await workloadCheckpointConfig(leasePath);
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
export async function withWarrenCheckpointRuntime({leasePath,reviewLeasePath,root,reconnect={}},runtime,operation,fn){
  const {client,options,lease}=await workloadCheckpointConfig(leasePath,reconnect);
  let review=null;
  if(reviewLeasePath){
    const reviewLease=await readLeaseWithin(()=>privateJson(reviewLeasePath),reconnect);
    requireThat(reviewLease.workflowId===lease.workflowId&&identity(reviewLease.writer)===identity(lease.writer),
      'Native review and checkpoint leases do not identify the same active workload');
    review=reviewTransportClient(reviewLease,{reload:()=>privateJson(reviewLeasePath),reconnect});
  }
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
    const sourceBindings=await client.sourceBindings();
    let pending=Promise.resolve();
    const publish=async(core)=>{
      requireThat(core.store.area===directory&&core.store.resolved?.origin?.storeId===options.storeId
        && core.store.resolved?.storeKey===options.storeKey&&(await core.store.active())?.runId===options.runId,
      'Governed operation does not belong to the active Warren checkpoint lease');
      const checkpoint=await exportWorkflowCheckpoint(directory,{runId:options.runId});
      assertPrefix(retained.histories,checkpoint.manifest.histories);
      // A freshly restored continuation can have exactly the retained
      // checkpoint. Do not present that prior writer's immutable generation
      // as a new publication; the manifest binds every transferred byte.
      if(checkpoint.checkpointId===retained.prior)return;
      const result=await client.publish('cp-'+randomUUID(),retained.prior,checkpoint);
      retained={prior:result.prior,histories:checkpoint.manifest.histories};
    };
    const flush=core=>{pending=pending.then(()=>publish(core));return pending;};
    // Make an interrupted local mutation reconcile on the next governed
    // operation, before any new external effect is attempted.
    const gh=runtime.gh??(async(_cwd,args)=>{
      const {admission}=await client.admission(),p=admission.preparation;
      requireThat(Array.isArray(args)&&args.length===4&&args[0]==='api'&&args[1]==='--method'&&args[2]==='GET'
        && String(args[3]).toLowerCase()===('repos/'+p.repository+'/branches/'+p.source.target).toLowerCase(),
      'Managed workload may only observe its admitted release protection through this host capability');
      return JSON.stringify(await client.protection());
    });
    return fn({...runtime,gh,runStoreRoot:root,warrenCheckpoint:{flush,sourceBindings,continuationEvidence:()=>client.continuationEvidence()},...(review?{warrenReview:review,evaluators:review.adapters}:{} )});
  });
}
