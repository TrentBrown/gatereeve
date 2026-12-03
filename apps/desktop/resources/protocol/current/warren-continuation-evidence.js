// Non-secret, independently observed host CI/continuation facts. They
// supplement review inputs, never authorize anything or substitute a verdict.
import { identity,requireThat } from './contracts.js';
export function warrenContinuationEvidence(ledger,workflowId,writer){
  const {admission,lifecycle}=ledger.status(workflowId),work=lifecycle.workloads.at(-1);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId&&work?.requestId===writer.requestId,
    'Continuation evidence is limited to the exact active writer');
  const prior=lifecycle.workloads.at(-2);
  if(!work.continuation||prior?.delivery?.result?.outcome!=='delivered')return null;
  const ci=lifecycle.hostedCi?.find(row=>identity(row)===work.continuation.failure);
  requireThat(ci?.commit===prior.delivery.result.commit&&ci.observed?.status==='completed'&&ci.observed.conclusion==='failure'
    &&ci.pullRequest?.head===ci.commit,'Actual retained exact failed CI observation is missing for this continuation');
  return {schemaVersion:1,kind:'warren-host-ci-continuation-evidence',workflowId,instanceId:admission.warren.instanceId,
    projectId:admission.warren.projectId,workflowRunId:admission.preparation.authority.runId,previousRunId:prior.runId,activeRunId:work.runId,
    requestId:work.requestId,priorCheckpoint:prior.delivery.proof.checkpointId,priorHead:prior.delivery.result.commit,
    ci,continuation:work.continuation,allowance:lifecycle.allowance,continuations:lifecycle.continuations,admissionId:admission.admissionId};
}
