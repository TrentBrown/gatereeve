// The authenticated transport identifies a retained intent only. There is no
// caller-supplied host command, repository path, prompt, or tool launch.
import { identity, requireThat } from './contracts.js';

export function canonicalReviewRequest(request){
  const {repositoryPath,selfValidation,...value}=request;
  requireThat(typeof repositoryPath==='string'&&repositoryPath,'Missing isolated local source view');
  return {...value,selfValidation:Boolean(selfValidation)};
}
export function reviewRequestIdentity(request){return identity(canonicalReviewRequest(request))}

export async function retainBoundaryIntent(core,{state,jobId,prepared,configuration,request}){
  const events=await core.store.events(state.runId),baseline=events[state.eventCount-1];
  requireThat(baseline&&baseline.sequence===state.eventCount,'Missing retained review preparation baseline');
  const value={schemaVersion:1,kind:'boundary-review',jobId,prepared,baseline:{sequence:baseline.sequence,hash:baseline.hash},
    provider:configuration.provider,model:configuration.model,reasoningEffort:configuration.reasoningEffort??'high',
    requestDigest:reviewRequestIdentity(request),selfValidation:Boolean(request.selfValidation)};
  const operation={id:'warren_review_'+identity(value).slice(7),hash:identity(value)};
  for(;;){
    const current=(await core.state()).state;
    requireThat(current.runId===state.runId&&current.candidate?.hash===state.candidate?.hash
      && !current.paused&&!current.jobs[jobId]?.finished&&!current.jobs[jobId]?.abandoned,
    'Review job no longer belongs to the active candidate');
    try{
      const retained=await core.append(current,'WARREN_REVIEW_INTENT',value,operation);
      return {eventId:retained.event.hash,requestDigest:value.requestDigest};
    }catch(error){if(!error.message.startsWith('Concurrent update;'))throw error}
  }
}


// A planning repair turn (#135) retains its own intent for the same operation,
// with attempt 'repair' and the repair inputs the host rebuilds the packet from.
export async function retainPlanningIntent(core,{state,operation,artifact,configuration,subject,documents,request,attempt=null,repair=null}){
  const events=await core.store.events(state.runId),baseline=events[state.eventCount-1];
  requireThat(baseline&&baseline.sequence===state.eventCount,'Missing retained planning baseline');
  const value={schemaVersion:1,kind:'planning-review',operationId:operation.id,artifact,subject,documents,
    baseline:{sequence:baseline.sequence,hash:baseline.hash},provider:configuration.provider,model:configuration.model,
    reasoningEffort:configuration.reasoningEffort??'high',timeoutSeconds:configuration.timeoutSeconds??900,
    agentDecisions:request.input.agentDecisions??null,requestDigest:reviewRequestIdentity(request),selfValidation:false,
    ...(attempt==='repair'?{attempt,repair:{original:repair?.original??null,diagnostic:String(repair?.diagnostic??'')}}:{})};
  const record={id:'warren_plan_'+identity(value).slice(7),hash:identity(value)};
  const current=(await core.state()).state;
  requireThat(current.runId===state.runId&&!current.paused,'Planning review no longer belongs to the active workflow');
  const retained=await core.append(current,'WARREN_REVIEW_INTENT',value,record);
  return {eventId:retained.event.hash,requestDigest:value.requestDigest};
}
