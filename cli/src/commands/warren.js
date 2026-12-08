import { Command } from 'commander';
import { lstat,readFile } from 'node:fs/promises';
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

// One status line per park record (#224): class, reclassification, state, question.
export function parkLine(park){
  const state=park.closed?'closed: '+park.closed.reason:park.answer?'answered: '+park.answer.optionId:park.needsT3?'needs T3':'open';
  const reclassified=park.reclassifiedAs?' -> '+park.reclassifiedAs:'';
  return `Park ${park.parkId.slice(7,19)}: ${park.record.reasonClass}${reclassified} (${park.record.classifiedBy}) ${state}: ${park.record.question}`;
}

// `operator` loads the operator module; tests may inject a stand-in.
export function warrenCommands({operator=()=>loadResource('warren-operator.js')}={}) {
  const root=new Command('warren').description('Admit, run and observe logical workflows coordinated with Warren');
  const withHost=async (options,fn,mode={})=>{
    const ops=await operator(),host=await ops.openWarrenOperator(resolve(options.hostConfig),mode);
    try{return await fn(ops,host)}finally{host.close()}
  };
  const runHost=async(ops,host,workflowId,options)=>{
    console.log(JSON.stringify({workflowId,status:'observing'}));
    await ops.serveWarrenOperator({host,workflowId,recoverController:options.recoverController===true,timeoutSeconds:Number(options.timeoutSeconds),
      onObserved:value=>console.log(JSON.stringify({workflowId,...value}))});
    const result=await ops.warrenRecordedStatus(host.ledger,workflowId);
    console.log(JSON.stringify({workflowId,workflow:result.workflow,lifecycle:result.lifecycle.phase,
      blocker:result.lifecycle.blocker,workload:result.lifecycle.workloads.at(-1)?.runId??null}));
  };
  root.command('dispatch').description('Admit exact issue preparation and explicit human grant; run one governed workload')
    .argument('<prepared-feature>','File containing github prepare --finalize output or the exact manifest')
    .requiredOption('--host-config <path>','Private operator configuration (never mounted in a workload)')
    .requiredOption('--grant <path>','Private human grant JSON')
    .requiredOption('--request-id <id>','Stable dispatch request identity for safe replay')
    .option('--cwd <path>','Approved preparation workspace',process.cwd())
    .option('--ci-remedy-policy <path>','Private pre-approved exact failure and changed remedy JSON')
    .option('--timeout-seconds <seconds>','Bounded host observation duration','1800')
    .action(async (manifestPath,options)=>withHost(options,async(ops,host)=>{
      const manifest=JSON.parse(await readFile(resolve(manifestPath),'utf8'));
      const grant=await ops.readWarrenOperatorGrant(resolve(options.grant));
      const policy=options.ciRemedyPolicy?await ops.readWarrenCiRemedy(resolve(options.ciRemedyPolicy)):null;
      const {workflowAdmission}=await loadResource('warren-lifecycle.js');
      const preparation=manifest.manifest??manifest;
      const admission=workflowAdmission({preparation,...grant,warren:{instanceId:host.config.instanceId,projectId:host.config.projectId},package:host.config.package});
      if(policy&&policy.workflowId!==admission.workflowId)throw Error('CI remedy policy belongs to another workflow');
      const result=await ops.admitAndDispatchWarren({host,preparation,grant,cwd:resolve(options.cwd),requestId:options.requestId});
      console.log(JSON.stringify({workflowId:result.workflowId,status:'admitted'}));
      console.log(JSON.stringify(await ops.coordinateWarrenOperator({host,workflowId:result.workflowId,policy,
        timeoutSeconds:Number(options.timeoutSeconds),onObserved:value=>console.log(JSON.stringify({workflowId:result.workflowId,...value}))}),null,2));
    }));
  root.command('observe').description('Reconnect a stopped host controller to an already admitted observed workload; never dispatch')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .option('--timeout-seconds <seconds>','Bounded host observation duration','1800')
    .option('--recover-controller','Reconcile only a verified dead controller and stale leases of this active writer')
    .action(async(workflow,options)=>withHost(options,(ops,host)=>runHost(ops,host,workflow,options)));
  root.command('coordinate').description('Monitor the retained workflow through exact delivery and CI; apply only a pre-approved matching remedy')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .option('--ci-remedy-policy <path>','Private pre-approved exact failure and changed remedy JSON')
    .option('--timeout-seconds <seconds>','Bounded host coordinator duration','1800')
    .option('--recover-controller','Reconcile only a verified dead controller and its exact stale leases')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const policy=options.ciRemedyPolicy?await ops.readWarrenCiRemedy(resolve(options.ciRemedyPolicy)):null;
      const result=await ops.coordinateWarrenOperator({host,workflowId:workflow,policy,recoverController:options.recoverController===true,timeoutSeconds:Number(options.timeoutSeconds),
        onObserved:value=>console.log(JSON.stringify({workflowId:workflow,...value}))});
      console.log(JSON.stringify(result,null,2));
    }));
  root.command('continue').description('Continue a reconciled ended, undelivered workload under the retained allowance')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--request-id <id>','Stable continuation request identity')
    .requiredOption('--remedy <text>','Concrete changed in-mandate remedy')
    .option('--timeout-seconds <seconds>','Bounded host observation duration','1800')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const result=await ops.continueWarrenAfterEnd({host,workflowId:workflow,requestId:options.requestId,remedy:options.remedy});
      if(!result.state?.active){console.log(JSON.stringify({workflowId:workflow,phase:result.state?.phase,blocker:result.state?.blocker}));return}
      const final=await ops.coordinateWarrenOperator({host,workflowId:workflow,timeoutSeconds:Number(options.timeoutSeconds),
        onObserved:value=>console.log(JSON.stringify({workflowId:workflow,...value}))});
      console.log(JSON.stringify(final,null,2));
    }));
  root.command('extend').description('Record an explicit finite human extension of the retained continuation allowance; never dispatch')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--operation-id <id>','Stable extension identity')
    .requiredOption('--grant <path>','Private JSON: previousAllowance, newAllowance, checkpointId, authority')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const result=await ops.extendWarrenOperator({host,workflowId:workflow,operationId:options.operationId,grantPath:resolve(options.grant)});
      console.log(JSON.stringify({workflowId:workflow,allowance:result.state.allowance,continuations:result.state.continuations,phase:result.state.phase}));
    },{cancellationOnly:true}));
  root.command('repin').description('Record an explicit human move of a parked or ended workflow to the host\'s newer package; never dispatch')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration naming the newer package')
    .requiredOption('--operation-id <id>','Stable re-pin identity')
    .requiredOption('--grant <path>','Private JSON: authority, checkpointId, previous {version, digest}, package {version, digest}')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const result=await ops.repinWarrenOperator({host,workflowId:workflow,operationId:options.operationId,grantPath:resolve(options.grant)});
      console.log(JSON.stringify({workflowId:workflow,package:result.state.packagePin,phase:result.state.phase,replayed:result.replayed}));
    }));
  root.command('continue-target').description('Continue the same PR after verified ordinary protected target drift')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--request-id <id>','Stable continuation request identity')
    .option('--timeout-seconds <seconds>','Bounded host observation duration','1800')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const result=await ops.continueWarrenAfterTargetDrift({host,workflowId:workflow,requestId:options.requestId});
      if(!result.state?.active){console.log(JSON.stringify({workflowId:workflow,phase:result.state?.phase,blocker:result.state?.blocker}));return}
      const final=await ops.coordinateWarrenOperator({host,workflowId:workflow,timeoutSeconds:Number(options.timeoutSeconds),
        onObserved:value=>console.log(JSON.stringify({workflowId:workflow,...value}))});
      console.log(JSON.stringify(final,null,2));
    }));
  root.command('continue-ci').description('Continue the same delivered PR after a verified failing CI attempt using a concrete bounded remedy')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--request-id <id>','New stable continuation request identity')
    .requiredOption('--ci-run <id>','Exact failed GitHub Actions run')
    .requiredOption('--ci-attempt <number>','Exact completed failing attempt')
    .requiredOption('--remedy <text>','Concrete in-mandate changed remedy; bounded operator decision')
    .option('--timeout-seconds <seconds>','Bounded host observation duration','1800')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const result=await ops.continueWarrenAfterCi({host,workflowId:workflow,requestId:options.requestId,run:options.ciRun,attempt:options.ciAttempt,remedy:options.remedy});
      if(!result.state?.active){console.log(JSON.stringify({workflowId:workflow,phase:result.state?.phase,blocker:result.state?.blocker}));return}
      const final=await ops.coordinateWarrenOperator({host,workflowId:workflow,timeoutSeconds:Number(options.timeoutSeconds),
        onObserved:value=>console.log(JSON.stringify({workflowId:workflow,...value}))});
      console.log(JSON.stringify(final,null,2));
    }));
  root.command('finalize').description('Qualify exact-head hosted CI and publish the existing core review on the unmerged delivered PR')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--ci-run <id>','Exact GitHub Actions run')
    .requiredOption('--ci-attempt <number>','Exact run attempt')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const result=await ops.finalizeWarrenOperator({host,workflowId:workflow,run:options.ciRun,attempt:options.ciAttempt});
      console.log(JSON.stringify(result,null,2));
    }));
  root.command('cancel').description('Latch human cancellation before requesting any Warren cancellation; never dispatch')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--operation-id <id>','Stable cancellation identity')
    .requiredOption('--authority <path>','Observed human cancellation authority JSON')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const human=JSON.parse(await readFile(resolve(options.authority),'utf8'));
      const result=await ops.cancelWarrenOperator({host,workflowId:workflow,operationId:options.operationId,human});
      console.log(JSON.stringify({workflowId:workflow,phase:result.state.phase,active:result.state.active,unresolved:result.unresolved??null}));
    },{cancellationOnly:true}));
  root.command('resume').description('Explicitly clear a reconciled human cancellation; does not dispatch or grant allowance')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--operation-id <id>','Stable resume identity')
    .requiredOption('--authority <path>','Observed human resume authority JSON')
    .action(async(workflow,options)=>withHost(options,async(ops,host)=>{
      const human=JSON.parse(await readFile(resolve(options.authority),'utf8'));
      const result=ops.resumeWarrenOperator({host,workflowId:workflow,operationId:options.operationId,human});
      console.log(JSON.stringify({workflowId:workflow,phase:result.state.phase,allowance:result.state.allowance}));
    },{cancellationOnly:true}));
  root.command('sweep').description('One-shot park sweep: notify new parks once per channel, act on answers, recover dead controllers, daily digest')
    .requiredOption('--host-config <path>','Private operator configuration')
    .option('--budget-seconds <n>','Stop starting new work after this many seconds','240')
    .action(async options=>withHost(options,async(_ops,host)=>{
      const hostDeps=await loadResource('warren-sweep-host.js');
      const {redact,...result}=await hostDeps.runSweepCommand(host,{cli:process.argv[1],hostConfig:resolve(options.hostConfig),budgetSeconds:options.budgetSeconds});
      console.log((redact??(value=>value))(JSON.stringify(result)));
      // 2: out of budget (resumes next sweep); 1: a workflow visit failed.
      if(result.incomplete)process.exitCode=2;else if(result.failures?.length)process.exitCode=1;
    }));
  root.command('answer').description('Fallback answer to a parked workflow\'s question (same semantics as the Warren inbox)')
    .argument('<workflow>','Logical workflow ID')
    .requiredOption('--host-config <path>','Private operator configuration')
    .requiredOption('--option <id>','Option ID from the park question')
    .option('--note <text>','Free-text note (required for direction and amend)')
    .option('--label <id>','Answer label, e.g. false-block',(value,previous)=>[...previous,value],[])
    .action(async(workflow,options)=>withHost(options,async(_ops,host)=>{
      const {answerFromCli}=await loadResource('warren-answer.js'),hostDeps=await loadResource('warren-sweep-host.js');
      const deps=hostDeps.sweepDependencies(host,{cli:process.argv[1],hostConfig:resolve(options.hostConfig)});
      const result=await answerFromCli({ledger:host.ledger,workflowId:workflow,optionId:options.option,note:options.note??null,labels:options.label,
        questions:deps.questions,redact:hostDeps.sweepRedactor(host)});
      console.log(JSON.stringify({workflowId:workflow,...result}));
    },{cancellationOnly:true}));
  root.command('status').description('Inspect the durable host-side lifecycle and workload correlation (not acceptance)')
    .argument('<workflow>','Logical workflow ID')
    .option('--ledger-root <path>','Host lifecycle ledger directory',join(homedir(),'.local/share/gatereeve/warren-workflows'))
    .option('--json','Print the structured lifecycle record')
    .action(async (workflow,options)=>{
      const {WarrenLifecycle}=await loadResource('warren-lifecycle.js');
      const ledger=new WarrenLifecycle(resolve(options.ledgerRoot),{readOnly:true});
      try {
        const {warrenRecordedStatus}=await operator();
        const result=await warrenRecordedStatus(ledger,workflow);
        if(options.json) console.log(JSON.stringify(result,null,2));
        else {
          const state=result.lifecycle;
          console.log(`${state.workflowId}: ${state.phase} (lifecycle, not acceptance)`);
          if(result.workflow)console.log(`GateReeve: ${result.workflow.status}; ${result.workflow.eventCount} retained events; ${result.workflow.localSlices} accepted local slices`);
          console.log(`Continuation workloads: ${state.continuations}/${state.allowance}`);
          if(state.pending) console.log(`Unresolved dispatch: ${state.pending.requestId}`);
          if(state.active) console.log(`Active Warren run: ${state.active}`);
          if(state.blocker) console.log(`Blocker: ${state.blocker}`);
          if(result.workflow?.pullRequest)console.log(`PR: ${result.workflow.pullRequest.url} (last observed delivered head ${result.workflow.pullRequest.head})`);
          for(const blocker of result.workflow?.handback?.blockers??[])console.log(`Handback: ${blocker}`);
          for(const park of state.parks??[])console.log(parkLine(park));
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
