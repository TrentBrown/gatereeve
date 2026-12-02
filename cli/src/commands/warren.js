import { Command } from 'commander';
import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

async function loadLedger() {
  for (const url of [
    new URL('../../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js',import.meta.url),
    new URL('../../resources/protocol/current/warren-lifecycle.js',import.meta.url),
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
      const {WarrenLifecycle}=await loadLedger();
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
  return root;
}
