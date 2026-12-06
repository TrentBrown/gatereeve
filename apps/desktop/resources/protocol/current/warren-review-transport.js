// One-workload native review transport. The only invocation is an exact
// retained GateReeve intent identity. The host rebuilds everything else from
// the authoritative checkpoint and its configured repository and adapters.
import { createServer } from 'node:http';
import { randomBytes,timingSafeEqual } from 'node:crypto';
import { readFile, lstat, realpath, mkdir, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { identity, requireThat } from './contracts.js';
import { CurrentStore } from './store.js';
import { executeWarrenReview } from './warren-review-host.js';
import { reviewRequestIdentity,retainBoundaryIntent,retainPlanningIntent } from './warren-review-request.js';
import { MAX_OUTPUT_BYTES } from '../local-agent-adapters.js';
import { leaseRequest } from './warren-lease-retry.js';

const HASH=/^sha256:[0-9a-f]{64}$/u;
const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const ROUTE='/v1/native-review';
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===[...keys].sort().join(',');
const send=(res,status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value))};
const active=(ledger,workflowId,writer)=>{
  const {admission,lifecycle}=ledger.status(workflowId);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId&&lifecycle.workloads.at(-1)?.requestId===writer.requestId
    && lifecycle.checkpoint,'Native review lease expired or cancelled');
  return {admission,lifecycle};
};
const same=(header,token)=>{
  const a=Buffer.from(String(header??'')),b=Buffer.from('Bearer '+token);
  return a.length===b.length&&timingSafeEqual(a,b);
};
async function privateDir(path){
  await mkdir(path,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error});
  const info=await lstat(path);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&await realpath(path)===path&&(info.mode&0o077)===0,'Unsafe native review retention directory');
  return path;
}
async function durable(path,value){
  const file=await open(path,'wx',0o600);
  try{await file.writeFile(JSON.stringify(value)+'\n');await file.sync()}finally{await file.close()}
  const dir=await open(resolve(path,'..'),'r');try{await dir.sync()}finally{await dir.close()}
}
async function readRetained(path){
  try{
    const info=await lstat(path);
    requireThat(info.isFile()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&info.size<=2*MAX_OUTPUT_BYTES+4*1024*1024,'Unsafe retained native review receipt');
    return JSON.parse(await readFile(path,'utf8'));
  }catch(error){if(error.code==='ENOENT')return null;throw error}
}

export async function openWarrenReviewTransport({ledger,root,workflowId,writer,repository,adapters,workloadRoot='/workspace',sourceBindings=[]}){
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId)&&ID.test(writer.runId)&&ID.test(writer.requestId),'Invalid native review lease association');
  active(ledger,workflowId,writer);
  writer=structuredClone(writer);
  root=await privateDir(resolve(root));const workflow=await privateDir(join(root,workflowId));
  const retained=await privateDir(join(workflow,writer.runId));
  const descriptors={};
  for(const provider of ['codex','claude-code']){
    const adapter=adapters[provider],desc=await adapter?.describe();
    requireThat(desc?.provider===provider&&typeof desc.model==='string'&&desc.reasoningEffort==='high','Required native host adapter unavailable');
    descriptors[provider]={provider,model:desc.model,reasoningEffort:desc.reasoningEffort,selfValidation:adapter.selfValidation===true};
  }
  const token=randomBytes(32).toString('hex'),inflight=new Map(),controllers=new Set();
  let closed=false;
  const invoke=async(body)=>{
    const {admission,lifecycle}=active(ledger,workflowId,writer);
    const store=new CurrentStore(lifecycle.checkpoint.directory,lifecycle.checkpoint.directory);
    const event=(await store.events(admission.preparation.authority.runId)).find(row=>row.hash===body.eventId);
    requireThat(event?.type==='WARREN_REVIEW_INTENT'&&event.payload.requestDigest===body.requestDigest,
      'Request does not match the retained native review intent');
    const area=await privateDir(join(retained,body.eventId.slice(7)));
    const resultPath=join(area,'result.json'),beginPath=join(area,'begin.json');
    const previous=await readRetained(resultPath);
    if(previous){
      requireThat(previous.eventId===body.eventId&&previous.requestDigest===body.requestDigest,'Retained native result identity mismatch');
      return previous;
    }
    // A process crash after a durable begin may have launched the reviewer.
    // Never silently rerun that uncertain attempt, even after server restart.
    requireThat(!await readRetained(beginPath),'Prior native evaluator outcome is uncertain; reconcile before a new attempt');
    await durable(beginPath,{schemaVersion:1,eventId:body.eventId,requestDigest:body.requestDigest,writer});
    const controller=new AbortController();controllers.add(controller);
    let launched=false,prompt=null,size=0;const chunks=[];
    const monitor=setInterval(()=>{
      try{requireThat(!closed,'Host review transport stopped');active(ledger,workflowId,writer)}
      catch{controller.abort()}
    },250);
    let response;
    try{
      const result=await executeWarrenReview({ledger,workflowId,writer,eventId:body.eventId,repository,adapters,workloadRoot,sourceBindings},{
        signal:controller.signal,
        onSpawn:async()=>{launched=true;await durable(join(area,'launched.json'),{schemaVersion:1,eventId:body.eventId,requestDigest:body.requestDigest})},
        onPrompt:text=>{prompt=String(text)},
        onOutput:chunk=>{const bytes=Buffer.from(chunk);size+=bytes.length;if(size<=MAX_OUTPUT_BYTES)chunks.push(bytes)}
      });
      requireThat(size<=MAX_OUTPUT_BYTES,'Native activity exceeds bounded retention');
      response={schemaVersion:1,eventId:body.eventId,requestDigest:body.requestDigest,status:'completed',
        result:result.result,normalized:result.normalized,qualifiedVerdicts:result.qualifiedVerdicts,launched:result.launched,prompt,stdout:Buffer.concat(chunks).toString('base64')};
    }catch{
      response={schemaVersion:1,eventId:body.eventId,requestDigest:body.requestDigest,status:'unavailable',
        result:null,normalized:[],launched,prompt,stdout:Buffer.concat(chunks).toString('base64')};
    }finally{clearInterval(monitor);controllers.delete(controller)}
    await durable(resultPath,response);
    return response;
  };
  const server=createServer(async(req,res)=>{
    if(req.method!=='POST'||req.url!==ROUTE)return send(res,404,{error:'not found'});
    if(!same(req.headers.authorization,token))return send(res,401,{error:'unauthorized'});
    try{
      requireThat(!closed,'Host review transport stopped');active(ledger,workflowId,writer);
      let text='';for await(const chunk of req){text+=chunk;requireThat(text.length<=4096,'Native review request too large')}
      const body=JSON.parse(text);
      requireThat(exact(body,['schemaVersion','eventId','requestDigest'])&&body.schemaVersion===1&&HASH.test(body.eventId)&&HASH.test(body.requestDigest),
        'Invalid native review intent request');
      const key=body.eventId;let running=inflight.get(key);
      if(running)requireThat(running.digest===body.requestDigest,'Conflicting review intent replay');
      else{
        running={digest:body.requestDigest,promise:invoke(body)};
        inflight.set(key,running);
      }
      let result;
      try{result=await running.promise}finally{if(inflight.get(key)===running)inflight.delete(key)}
      // Preserve evidence even if cancel arrived while the provider ran; do
      // not return it to the revoked workload or grant a new effect.
      active(ledger,workflowId,writer);
      // The independent host verdict binding is retained for the delivery
      // coordinator, not an extra workload-supplied qualification fact.
      const {qualifiedVerdicts: _qualifiedVerdicts,...wire}=result;
      return send(res,200,wire);
    }catch{if(!res.headersSent&&!res.destroyed)send(res,409,{error:'native review unavailable or rejected'})}
  });
  server.requestTimeout=1900000;server.headersTimeout=10000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.off('error',reject);resolve()})});
  return {lease:{schemaVersion:1,endpoint:'http://127.0.0.1:'+server.address().port+ROUTE,token,workflowId,writer,descriptors},
    close:async()=>{closed=true;for(const controller of controllers)controller.abort();
      await Promise.allSettled([...inflight.values()].map(item=>item.promise));
      await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections()})}};
}

function reviewLease(lease){
  requireThat(exact(lease,['schemaVersion','endpoint','token','workflowId','writer','descriptors'])&&lease.schemaVersion===1
    && /^[0-9a-f]{64}$/u.test(lease.token)&&/^wf-[0-9a-f]{32}$/u.test(lease.workflowId)
    && exact(lease.writer,['runId','requestId'])&&exact(lease.descriptors,['codex','claude-code']),'Invalid native review lease');
  const url=new URL(lease.endpoint);
  requireThat(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.pathname===ROUTE&&url.port
    && !url.search&&!url.hash&&!url.username&&!url.password,'Native review endpoint is not host-local loopback');
  return lease;
}
// With `reload` (the workload's lease file), an undelivered intent is
// retried against a successor coordinator's lease (#247).
export function reviewTransportClient(lease,{fetcher=fetch,reload=null,reconnect={}}={}){
  reviewLease(lease);
  const reloadLease=reload&&(async()=>reviewLease(await reload()));
  const invoke=async(request,hooks)=>{
    const intent=hooks.warrenIntent;
    requireThat(intent&&HASH.test(intent.eventId)&&intent.requestDigest===reviewRequestIdentity(request),'Native review must use its exact retained intent');
    const body={schemaVersion:1,eventId:intent.eventId,requestDigest:intent.requestDigest};
    const response=await leaseRequest({lease,reload:reloadLease,...reconnect},current=>
      fetcher(new URL(current.endpoint),{method:'POST',redirect:'error',signal:AbortSignal.timeout(1900000),
        headers:{authorization:'Bearer '+current.token,'content-type':'application/json'},body:JSON.stringify(body)}));
    if(!response.ok){await response.body?.cancel();throw Error('Native review intent rejected (HTTP '+response.status+')')}
    const reader=response.body.getReader(),chunks=[];let bytes=0;
    try{for(;;){const item=await reader.read();if(item.done)break;bytes+=item.value.byteLength;
      requireThat(bytes<=2*MAX_OUTPUT_BYTES+4*1024*1024,'Native review response exceeds limit');chunks.push(item.value)}}
    finally{await reader.cancel();reader.releaseLock()}
    const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requireThat(result.schemaVersion===1&&result.eventId===intent.eventId&&result.requestDigest===intent.requestDigest
      && ['completed','unavailable'].includes(result.status)&&typeof result.launched==='boolean','Native review response identity mismatch');
    if(result.launched)await hooks.onSpawn?.();
    if(typeof result.prompt==='string')hooks.onPrompt?.(result.prompt);
    if(result.stdout)hooks.onOutput?.(Buffer.from(result.stdout,'base64'));
    if(result.normalized?.length)hooks.onNormalized?.(result.normalized);
    requireThat(result.status==='completed'&&result.result,'Native evaluator unavailable; inspect retained attempt, do not blindly retry');
    return result.result;
  };
  const adapters=Object.fromEntries(['codex','claude-code'].map(provider=>{
    const {selfValidation,...descriptor}=lease.descriptors[provider];
    requireThat(descriptor.provider===provider&&typeof descriptor.model==='string'&&descriptor.reasoningEffort==='high'&&typeof selfValidation==='boolean','Invalid native reviewer descriptor');
    return [provider,{selfValidation,reportsSpawn:true,reportsActivity:true,describe:async()=>structuredClone(descriptor),runStage:invoke}];
  }));
  return {adapters,retainBoundary:retainBoundaryIntent,retainPlanning:retainPlanningIntent};
}
