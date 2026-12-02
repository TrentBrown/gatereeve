// Narrow Warren lifecycle client. The operator credential belongs to this
// host-side caller; it is never embedded in dispatch prompts or returned to a
// workload. There is intentionally no generic job/evaluator orchestration.
import { requireThat, identifier } from './contracts.js';
const SHA=/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const safeId=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const branch=/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u;
const bounded=(value,label)=>{requireThat(typeof value==='string'&&safeId.test(value),`Invalid ${label}`);return value};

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
    requireThat(response.ok,`Warren ${method} ${path.split('?')[0]} returned HTTP ${response.status}`);
    const text=await response.text();requireThat(text.length<=16*1024*1024,'Warren response exceeds configured limit');
    try{return JSON.parse(text)}catch{throw Error('Warren response is not JSON')}
  };
  return {
    instance:()=>call('/instance'),
    project:id=>call('/projects/'+bounded(id,'project')),
    run:id=>call('/runs/'+bounded(id,'run')),
    cancel:id=>call('/runs/'+bounded(id,'run')+'/cancel',{method:'POST',body:{}}),
    dispatch:(body,key)=>call('/runs',{method:'POST',body,key:bounded(key,'dispatch request')}),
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

export function dispatchIdentity(workflowId,requestId) {
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId),'Invalid logical workflow identity');
  identifier(requestId,'dispatch request');
  return `[gatereeve-workflow:${workflowId};dispatch:${requestId}]`;
}
// The caller is the trusted host admission/lifecycle adapter. It chooses the
// fixed bootstrap prompt, and the target branch, from verified workflow state.
export function buildWorkloadRequest({admission,lifecycle,bootstrap,baseCommit,branchName,existingBranch=false,maxCostUsd}) {
  requireThat(lifecycle.pending&&!lifecycle.cancelled&&lifecycle.checkpoint,'A retained authoritative checkpoint and reserved dispatch are required');
  requireThat(typeof bootstrap==='string'&&bootstrap.trim().length>0&&SHA.test(baseCommit)
    && branch.test(branchName)&&!branchName.includes('..')&&!branchName.includes('//')&&!branchName.endsWith('/')
    && branchName!==admission.preparation.source.target&&!/^development(?:-|$)/u.test(branchName),
  'A pinned topic workload and fixed bootstrap are required');
  requireThat(lifecycle.workloads.length>0||baseCommit===admission.preparation.source.head,'Initial workload must start at the approved preparation commit');
  const marker=dispatchIdentity(admission.workflowId,lifecycle.pending.requestId);
  return {agent:'claude-code',project:admission.warren.projectId,prompt:marker+'\n'+bootstrap,
    ref:admission.preparation.source.target,baseCommit,
    ...(existingBranch?{existingBranch:branchName}:{targetBranch:branchName}),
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
  requireThat(matchingWarrenRuns([actual.run],request).length===1,'Observed run no longer matches the reserved dispatch');
  return ledger.observe(workflowId,operationId,lifecycle.pending.requestId,{instanceId:admission.warren.instanceId,projectId:request.project,runId:actual.run.id});
}
