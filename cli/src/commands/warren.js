import { Command } from 'commander';
import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { executeProtocolRequest } from '../protocol/client.js';

async function loadResource(name) {
  for (const url of [
    new URL('../../../plugin-src/shared/resources/protocol/current/'+name,import.meta.url),
    new URL('../../resources/protocol/current/'+name,import.meta.url),
  ]) {
    try { await lstat(url); return import(url.href); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw new Error('GateReeve Warren lifecycle resources are missing');
}

export function warrenCommands() {
  const root=new Command('warren').description('Observe logical workflows coordinated with Warren');
  root.command('status').description('Inspect the durable host-side lifecycle and workload correlation (not acceptance)')
    .argument('<workflow>','Logical workflow ID')
    .option('--ledger-root <path>','Host lifecycle ledger directory',join(homedir(),'.local/share/gatereeve/warren-workflows'))
    .option('--json','Print the structured lifecycle record')
    .action(async (workflow,options)=>{
      const {WarrenLifecycle}=await loadResource('warren-lifecycle.js');
      const ledger=new WarrenLifecycle(resolve(options.ledgerRoot),{readOnly:true});
      try {
        const result=ledger.status(workflow);
        if(options.json) console.log(JSON.stringify(result,null,2));
        else {
          const state=result.lifecycle;
          console.log(`${state.workflowId}: ${state.phase} (lifecycle, not acceptance)`);
          console.log(`Continuation workloads: ${state.continuations}/${state.allowance}`);
          if(state.pending) console.log(`Unresolved dispatch: ${state.pending.requestId}`);
          if(state.active) console.log(`Active Warren run: ${state.active}`);
          if(state.blocker) console.log(`Blocker: ${state.blocker}`);
          for(const run of state.workloads) console.log(`${run.instanceId}/${run.runId}: ${run.execution}`);
        }
      } finally {ledger.close();}
    });
  root.command('restore').description('Restore the active admitted workflow into a fresh isolated workload run-store root')
    .requiredOption('--lease-file <path>','Operator-provisioned private checkpoint lease file')
    .requiredOption('--run-store-root <path>','Explicit isolated workload run-store root')
    .option('--json','Print the restored identity and retained generation')
    .action(async options=>{
      const {restoreWarrenWorkload}=await loadResource('warren-checkpoint-runtime.js');
      const result=await restoreWarrenWorkload({leasePath:resolve(options.leaseFile),root:resolve(options.runStoreRoot)});
      if(options.json) console.log(JSON.stringify(result,null,2));
      else console.log('Restored '+result.runId+' at retained generation '+result.prior);
    });
  root.command('bootstrap').description('Restore and activate the exact host-admitted Goal workflow inside Warren')
    .option('--cwd <path>','Managed single-repository workspace',process.cwd())
    .requiredOption('--lease-file <path>','Private checkpoint lease file')
    .requiredOption('--review-lease-file <path>','Private native review lease file')
    .requiredOption('--run-store-root <path>','Explicit isolated run-store root')
    .action(async options=>{
      const {bootstrapWarrenWorkload}=await loadResource('warren-bootstrap.js');
      const result=await bootstrapWarrenWorkload({cwd:options.cwd,root:options.runStoreRoot,leasePath:options.leaseFile,
        reviewLeasePath:options.reviewLeaseFile});
      console.log(JSON.stringify(result,null,2));
    });
  root.command('handoff').description('Record a qualified local FEATURE handoff; does not push, open a PR, or claim acceptance')
    .option('--cwd <path>','Managed single-repository workspace',process.cwd())
    .option('--operation-id <id>','Stable operation identity for exact replay')
    .action(async options=>{
      const result=await executeProtocolRequest({cwd:options.cwd,operation:'warren.handoff',input:{},operationId:options.operationId});
      if(!result.ok)throw Error(result.error.message+': '+JSON.stringify(result.error.details??{}));
      const event=result.data.event;
      console.log(JSON.stringify({event:event.hash,commit:event.payload.commit,target:event.payload.targetBranch,
        state:'local-delivery-qualified',hostedCiPending:event.payload.hostedCiPending},null,2));
    });
  root.command('await-delivery').description('Wait for the host acknowledgement of the exact local handoff; no Git authority is conveyed')
    .requiredOption('--lease-file <path>','Private checkpoint lease file')
    .requiredOption('--event <id>','Exact local handoff event hash')
    .requiredOption('--commit <sha>','Exact local handoff commit')
    .option('--timeout-seconds <seconds>','Bounded wait (maximum 1800)','300')
    .action(async options=>{
      const {awaitWarrenDelivery}=await loadResource('warren-checkpoint-runtime.js');
      const ack=await awaitWarrenDelivery({leasePath:resolve(options.leaseFile),eventId:options.event,
        commit:options.commit,timeoutSeconds:Number(options.timeoutSeconds)});
      console.log(JSON.stringify(ack,null,2));
    });
  return root;
}
