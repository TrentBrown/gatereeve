// Non-secret, independently observed host CI/continuation facts. They
// supplement review inputs, never authorize anything or substitute a verdict.
import { identity,requireThat } from './contracts.js';
export function warrenContinuationEvidence(ledger,workflowId,writer){
  const {admission,lifecycle}=ledger.status(workflowId),work=lifecycle.workloads.at(-1);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId&&work?.requestId===writer.requestId,
    'Continuation evidence is limited to the exact active writer');
  const prior=lifecycle.workloads.at(-2);
  if(!work.continuation)return null;
  requireThat(prior,'Continuation lacks its retained prior workload');
  const common={schemaVersion:1,workflowId,instanceId:admission.warren.instanceId,projectId:admission.warren.projectId,
    workflowRunId:admission.preparation.authority.runId,previousRunId:prior.runId,activeRunId:work.runId,
    requestId:work.requestId,priorCheckpoint:work.continuation.checkpointId??prior.delivery?.proof?.checkpointId??null,
    priorHead:prior.delivery?.result?.commit??prior.withheldDelivery?.headAtFinalize??null,
    continuation:work.continuation,allowance:lifecycle.allowance,continuations:lifecycle.continuations,admissionId:admission.admissionId};
  if(prior.delivery?.result?.outcome!=='delivered'){
    return {...common,kind:'warren-host-recovery-evidence',priorExecution:prior.execution,
      priorDelivery:prior.delivery?.result??prior.withheldDelivery??null,
      originalCi:lifecycle.hostedCi?.findLast(row=>row.observed?.conclusion==='failure')??null};
  }
  const drift=lifecycle.targetDrifts?.find(row=>identity(row)===work.continuation.failure);
  if(drift){
    requireThat(drift.head===prior.delivery.result.commit&&drift.ancestry.ancestor===true,'Actual retained target refresh differs from the continuation');
    return {...common,kind:'warren-host-target-continuation-evidence',drift};
  }
  const ci=lifecycle.hostedCi?.find(row=>identity(row)===work.continuation.failure);
  requireThat(ci?.commit===prior.delivery.result.commit&&ci.observed?.status==='completed'&&ci.observed.conclusion==='failure'
    &&ci.pullRequest?.head===ci.commit,'Actual retained exact failed CI observation is missing for this continuation');
  return {...common,kind:'warren-host-ci-continuation-evidence',ci};
}
