// Narrow Warren lifecycle client. The operator credential belongs to this
// host-side caller; it is never embedded in dispatch prompts or returned to a
// workload. There is intentionally no generic job/evaluator orchestration.
import { requireThat, identifier } from './contracts.js';
const SHA=/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const safeId=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const branch=/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u;
const safeTopic=value=>typeof value==='string'&&branch.test(value)&&!value.includes('..')&&!value.includes('//')
  && !value.endsWith('/')&&!/^development(?:-|$)/u.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)
  && Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const bounded=(value,label)=>{requireThat(typeof value==='string'&&safeId.test(value),`Invalid ${label}`);return value};

// A matching version string or a success response after dispatch is not
// positive pre-dispatch evidence. Old servers can ignore an unknown field.
export function requireGovernedDeliveryCapability(instance){
  requireThat(instance?.capabilities?.governedDelivery===true,
    'Warren must affirmatively advertise governedDelivery for its active runtime; dispatch refused');
  return {governedDelivery:true};
}

export function warrenHostClient({baseUrl,token,fetcher=fetch,timeoutMs=30000}={}) {
  const url=new URL(baseUrl);
  requireThat(!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/'&&
    (url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)),
  'Warren endpoint must be a trusted HTTPS origin or host-local loopback');
  requireThat(typeof token==='string'&&token.length>0,'Host operator credential is required');
  const call=async(path,{method='GET',body,key}={})=>{
    const headers={authorization:'Bearer '+token,accept:'application/json',
      ...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{})};
    const response=await fetcher(new URL(path,url),{method,headers,redirect:'error',
      ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(timeoutMs)});
    if(!response.ok)throw Object.assign(new Error(`Warren ${method} ${path.split('?')[0]} returned HTTP ${response.status}`),{status:response.status,method});
    const text=await response.text();requireThat(text.length<=16*1024*1024,'Warren response exceeds configured limit');
    try{return JSON.parse(text)}catch{throw Error('Warren response is not JSON')}
  };
  return {
    instance:()=>call('/instance'),
    project:id=>call('/projects/'+bounded(id,'project')),
    run:id=>call('/runs/'+bounded(id,'run')),
    // Steering authority (warren#28) and coordinator identity (warren#23).
    steers:id=>call('/runs/'+bounded(id,'run')+'/steers'),
    coordinator:id=>call('/coordinators/'+bounded(id,'coordinator')),
    cancel:id=>call('/runs/'+bounded(id,'run')+'/cancel',{method:'POST',body:{}}),
    async dispatch(body,key,beforePost=()=>{}){
      requireThat(body?.delivery?.mode==='governed'&&exact(body.delivery,['mode'])&&!body.existingBranch,
        'GateReeve requires explicit governed Warren dispatch');
      requireGovernedDeliveryCapability(await call('/instance'));
      // No await between the durable submit guard and starting the HTTP call.
      beforePost();
      const result=await call('/runs',{method:'POST',body,key:bounded(key,'dispatch request')});
      requireThat(result.run?.deliveryMode==='governed',
        'Warren dispatch response did not confirm governed delivery; reconcile the reserved run, never retry automatically');
      return result;
    },
    async authorizeDelivery(id,authorization){
      const body=governedAuthorization(authorization);
      const result=await call('/runs/'+bounded(id,'run')+'/delivery-authorization',{method:'POST',body});
      requireThat(result.run?.id===id&&result.run.deliveryMode==='governed'&&result.run.branch===body.branch
        && matchesAuthorization(result.authorization,body)&&matchesAuthorization(result.run.deliveryAuthorization,body)
        && typeof result.replayed==='boolean','Warren authorization response differs from the exact requested delivery pin');
      return result;
    },
    async revokeDeliveryAuthorization(id){
      const result=await call('/runs/'+bounded(id,'run')+'/delivery-authorization',{method:'DELETE'});
      requireThat(result.run?.id===id&&result.run.deliveryMode==='governed'&&result.run.deliveryAuthorization===null
        && typeof result.revoked==='boolean','Warren revocation response does not confirm the governed run');
      return result;
    },
    async runs(projectId){
      const rows=[],limit=100;
      for(let offset=0;offset<10000;offset+=limit){
        const result=await call('/runs?'+new URLSearchParams({project:bounded(projectId,'project'),limit:String(limit),offset:String(offset)}));
        requireThat(Array.isArray(result.runs),'Unexpected Warren run-list contract');
        rows.push(...result.runs);
        if(result.runs.length<limit)return rows;
      }
      throw Error('Warren run inventory is incomplete; reconcile manually instead of dispatching again');
    },
  };
}

// Before any dispatch effect: a coordinator-tagged admission needs a Warren
// that advertises coordinators and knows this one, because an older Warren
// silently ignores the tag (#264).
export async function requireCoordinatorTag(client,instance,admission){
  if(admission.coordinatorId===undefined)return null;
  requireThat(instance?.capabilities?.coordinators===true,'Warren does not advertise coordinators; a coordinator-tagged dispatch is refused');
  const response=await client.coordinator(admission.coordinatorId);
  requireThat((response.coordinator??response)?.id===admission.coordinatorId,'Warren does not know coordinator '+admission.coordinatorId+'; dispatch refused');
  return admission.coordinatorId;
}
// After dispatch: Warren's own run record must carry the tags it was sent. A
// run without a workflowId key comes from a Warren without steering.
export function requireDispatchTags(run,admission){
  requireThat(!Object.hasOwn(run??{},'workflowId')||run.workflowId===admission.workflowId,
    'Warren run '+run?.id+' does not carry this workflow tag; reconcile without retry');
  requireThat(admission.coordinatorId===undefined||run?.coordinatorId===admission.coordinatorId,
    'Warren run '+run?.id+' does not carry coordinator '+admission.coordinatorId+'; reconcile without retry');
  return run;
}

export function dispatchIdentity(workflowId,requestId) {
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId),'Invalid logical workflow identity');
  identifier(requestId,'dispatch request');
  return `[gatereeve-workflow:${workflowId};dispatch:${requestId}]`;
}
// GateReeve deliberately requires an explicit remote lease rather than
// falling back to Warren's optional/no-lease fast-forward mode. The caller
// must derive this request from retained, current local handoff proof and
// observed remote state, not from arbitrary workload-supplied Git identity.
export function governedAuthorization(value){
  requireThat(exact(value,['commit','branch','openPr','expectedRemoteSha'])
    && SHA.test(value.commit)&&safeTopic(value.branch)&&typeof value.openPr==='boolean'
    && (value.expectedRemoteSha===null||SHA.test(value.expectedRemoteSha)),
  'An exact reviewed commit, topic branch, explicit PR choice and observed remote lease are required');
  return structuredClone(value);
}
function matchesAuthorization(observed,expected){
  return observed&&observed.commit===expected.commit&&observed.branch===expected.branch
    && observed.openPr===expected.openPr&&Object.hasOwn(observed,'expectedRemoteSha')
    && observed.expectedRemoteSha===expected.expectedRemoteSha&&Number.isFinite(Date.parse(observed.authorizedAt));
}
// A delivery receipt is a distinct transport fact, never gate acceptance.
// Even a succeeded workload may have withheld delivery.
export function observeGovernedDelivery(run,expected){
  expected=governedAuthorization(expected);
  requireThat(run?.deliveryMode==='governed'&&run.branch===expected.branch
    && matchesAuthorization(run.deliveryAuthorization,expected),'Observed Warren run differs from the exact authorized delivery');
  const result=run.deliveryResult;
  requireThat(result&&['delivered','withheld','failed'].includes(result.outcome)
    && Number.isFinite(Date.parse(result.at)),'Warren has no qualifying terminal delivery observation');
  if(result.outcome==='delivered'){
    requireThat(run.state==='succeeded'&&result.commit===expected.commit&&result.branch===expected.branch
      && result.expectedRemoteSha===expected.expectedRemoteSha&&SHA.test(result.tree)
      && SHA.test(result.headAtFinalize)&&typeof result.headMatchesCommit==='boolean'
      && result.headMatchesCommit===(result.headAtFinalize===expected.commit),
      'Delivered Warren evidence differs from the exact pinned candidate or lease');
  }
  return structuredClone(result);
}

// The caller is the trusted host admission/lifecycle adapter. It chooses the
// fixed bootstrap prompt, and the target branch, from verified workflow state.
export function buildWorkloadRequest({admission,lifecycle,bootstrap,baseCommit,branchName,existingBranch=false,maxCostUsd}) {
  requireThat(lifecycle.pending&&!lifecycle.cancelled&&lifecycle.checkpoint,'A retained authoritative checkpoint and reserved dispatch are required');
  requireThat(typeof bootstrap==='string'&&bootstrap.trim().length>0&&SHA.test(baseCommit)
    && safeTopic(branchName)&&branchName!==admission.preparation.source.target&&!existingBranch,
  'A pinned topic workload and fixed bootstrap are required');
  requireThat(lifecycle.workloads.length>0||baseCommit===admission.preparation.source.head,'Initial workload must start at the approved preparation commit');
  const marker=dispatchIdentity(admission.workflowId,lifecycle.pending.requestId);
  // warren#7: Warren's POST /runs reads the model as `modelOverride`. An
  // admission recorded before the pinned model sends none, as before.
  // #267/#264: the workflow tag always, the coordinator tag when admitted.
  return {agent:'claude-code',project:admission.warren.projectId,prompt:marker+'\n'+bootstrap,
    ...(admission.model===undefined?{}:{modelOverride:admission.model}),
    workflowId:admission.workflowId,...(admission.coordinatorId===undefined?{}:{coordinatorId:admission.coordinatorId}),
    ref:admission.preparation.source.target,baseCommit,
    targetBranch:branchName,delivery:{mode:'governed'},
    metadata:{gatereeve:{schemaVersion:1,workflowId:admission.workflowId,requestId:lifecycle.pending.requestId,admissionId:admission.admissionId}},
    ...(maxCostUsd===undefined?{}:{maxCostUsd})};
}

// Metadata is accepted on installed Warren 0.19.3, but its GET /runs row
// does not expose it. The durable marker in the exact host-authored prompt
// and explicit ref/base/project are observable, so reconcile on those.
export function matchingWarrenRuns(rows,request) {
  const branchName=request.existingBranch??request.targetBranch;
  return rows.filter(run=>run.projectId===request.project&&run.prompt===request.prompt&&run.ref===request.ref
    && run.baseCommit===request.baseCommit&&(run.targetBranch===branchName||run.branch===branchName));
}

// Never issue a second POST following a lost response. An unresolved or
// ambiguous inventory is a blocker, not an invitation to duplicate work.
export async function reconcileReservedRun(client,ledger,workflowId,request,operationId) {
  const {admission,lifecycle}=ledger.status(workflowId);
  requireThat(lifecycle.pending&&request.prompt.startsWith(dispatchIdentity(workflowId,lifecycle.pending.requestId)+'\n')
    && request.project===admission.warren.projectId,'Dispatch identity does not match the retained pending intent');
  const matches=matchingWarrenRuns(await client.runs(request.project),request);
  requireThat(matches.length===1,'Dispatch response unresolved or ambiguous; no second workload may be dispatched');
  const actual=await client.run(matches[0].id);
  requireThat(matchingWarrenRuns([actual.run],request).length===1&&actual.run.deliveryMode==='governed',
    'Observed run no longer matches the reserved governed dispatch');
  requireDispatchTags(actual.run,admission);
  return ledger.observe(workflowId,operationId,lifecycle.pending.requestId,{instanceId:admission.warren.instanceId,projectId:request.project,runId:actual.run.id});
}
