// Workflow-scoped checkpoint transport. No provider, Git forge, or Warren
// operator credential crosses this boundary. A trusted host lifecycle caller
// creates a lease only after observing the actual associated Warren run.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { identity, identifier, requireThat } from './contracts.js';
import { exportWorkflowCheckpoint, restoreWorkflowCheckpoint, retainWarrenCheckpoint } from './warren-checkpoint.js';
import { warrenContinuationEvidence } from './warren-continuation-evidence.js';
import { leaseRequest } from './warren-lease-retry.js';

const LIMIT=256*1024*1024;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)
  && Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const HASH=/^sha256:[0-9a-f]{64}$/u;
const ROUTE='/v1/checkpoint';
const STATUS=ROUTE+'/status';
const ADMISSION=ROUTE+'/admission';
const PROTECTION=ROUTE+'/protection';
const DELIVERY=ROUTE+'/delivery';
const SOURCES=ROUTE+'/sources';
const CONTINUATION=ROUTE+'/continuation-evidence';
const RUNTIME=ROUTE+'/runtime-pin';
const privateToken=/^[0-9a-f]{64}$/u;
function sameSecret(header,token) {
  const received=Buffer.from(String(header??'')),expected=Buffer.from('Bearer '+token);
  return received.length===expected.length&&timingSafeEqual(received,expected);
}
function active(ledger,workflowId,writer) {
  const {admission,lifecycle}=ledger.status(workflowId);
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId
    && lifecycle.workloads.at(-1)?.requestId===writer.requestId&&lifecycle.checkpoint,
  'Checkpoint lease is not active');
  return {admission,lifecycle};
}
async function readJson(stream,limit) {
  const chunks=[];let count=0;
  for await(const chunk of stream){
    count+=chunk.length;requireThat(count<=limit,'Checkpoint transport limit exceeded');chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks,count).toString('utf8'));
}
function send(response,status,body) {
  response.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
  response.end(JSON.stringify(body));
}

// A single server has a single immutable workflow/run association. The lease
// is secret, should be staged in a private dedicated mount by the operator,
// and must never be embedded in prompts or logs. Lifecycle cancellation
// invalidates even a previously issued token.
export async function openCheckpointTransport({ledger,root,workflowId,writer,limit=LIMIT,bootstrapScope=null,observeProtection=null,retainSource=null,sourceBindings=[]}){
  requireThat(Number.isSafeInteger(limit)&&limit>0&&limit<=LIMIT,'Invalid checkpoint transport limit');
  requireThat(exact(writer,['runId','requestId']),'Invalid checkpoint lease writer');
  writer=structuredClone(writer);
  requireThat(Array.isArray(sourceBindings),'Invalid restored source bindings');
  sourceBindings=structuredClone(sourceBindings);
  const observed=ledger.status(workflowId),archives=Object.values(observed.lifecycle.checkpoint?.sourceArchives??{});
  for(const binding of sourceBindings)requireThat(archives.some(record=>record.bundle.digest===binding.archiveDigest
    &&record.pins.some(pin=>pin.ref===binding.ref&&pin.commit===binding.commit&&pin.common===binding.originalCommon
    &&pin.path===binding.path&&pin.format===binding.format)),'Restored source binding is not an authoritative archive pin');
  if(observed.lifecycle.verification&&observed.lifecycle.workloads.at(-1)?.continuation){
    requireThat(archives.every(record=>record.pins.every(pin=>sourceBindings.some(binding=>
      binding.archiveDigest===record.bundle.digest&&binding.ref===pin.ref&&binding.commit===pin.commit
      &&binding.originalCommon===pin.common&&binding.path===pin.path&&binding.format===pin.format))),
    'Continuation source restore does not cover every retained candidate pin');
  }

  active(ledger,workflowId,writer);
  const token=randomBytes(32).toString('hex'),wireLimit=2*limit+1024*1024;
  const server=createServer(async(req,res)=>{
    if(!(req.url===ROUTE&&['GET','POST'].includes(req.method)||[STATUS,ADMISSION,PROTECTION,DELIVERY,SOURCES,CONTINUATION].includes(req.url)&&req.method==='GET'||req.url===RUNTIME&&req.method==='POST'))return send(res,404,{error:'not found'});
    if(!sameSecret(req.headers.authorization,token))return send(res,401,{error:'unauthorized'});
    try {
      const {admission,lifecycle}=active(ledger,workflowId,writer);
      const retained=lifecycle.checkpoint;
      if(req.url===ADMISSION){
        requireThat(lifecycle.verification?.admissionId===admission.admissionId&&bootstrapScope
          && ['initial','continuation'].includes(bootstrapScope.kind)
          && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(bootstrapScope.baseCommit)
          && typeof bootstrapScope.branch==='string'&&bootstrapScope.branch,
        'No verified host admission and workload source scope');
        return send(res,200,{schemaVersion:1,prior:retained.checkpointId,admission,scope:bootstrapScope});
      }
      if(req.url===RUNTIME){
        const expected=bootstrapScope?.runtime,body=await readJson(req,4096);
        requireThat(expected&&exact(body,['version','digest','files','inventoryDigest','packageRoot','nodePath'])
          &&identity(body)===identity(Object.fromEntries(Object.keys(body).map(key=>[key,expected[key]]))),
        'Mounted runtime differs from the exact host-admitted installation');
        ledger.recordRuntimePin(workflowId,'runtime-'+identity({writer,body}).slice(7),writer,body);
        return send(res,200,{schemaVersion:1,prior:retained.checkpointId,pin:body});
      }
      if(req.url===PROTECTION){
        requireThat(typeof observeProtection==='function'&&lifecycle.verification?.admissionId===admission.admissionId,
          'Host protection observation unavailable');
        const observation=await observeProtection(admission.preparation);
        requireThat(observation?.name===admission.preparation.source.target&&typeof observation.protected==='boolean',
          'Host release protection differs from admitted target');
        active(ledger,workflowId,writer);
        return send(res,200,{schemaVersion:1,prior:retained.checkpointId,observation});
      }
      if(req.url===SOURCES)return send(res,200,{schemaVersion:1,prior:retained.checkpointId,bindings:sourceBindings});
      if(req.url===CONTINUATION){
        const evidence=warrenContinuationEvidence(ledger,workflowId,writer);
        return send(res,200,{schemaVersion:1,prior:retained.checkpointId,evidence,digest:identity(evidence)});
      }
      if(req.url===DELIVERY){
        const delivery=lifecycle.workloads.at(-1)?.delivery;
        const receipt=delivery?.state==='authorized'
          && delivery.proof.checkpointId===retained.checkpointId
          ?{eventId:delivery.proof.eventId,commit:delivery.authorization.commit,checkpointId:retained.checkpointId}:null;
        return send(res,200,{schemaVersion:1,prior:retained.checkpointId,acknowledgement:receipt});
      }
      if(req.url===STATUS)return send(res,200,{schemaVersion:1,prior:retained.checkpointId,histories:retained.histories});
      if(req.method==='GET'){
        const checkpoint=await exportWorkflowCheckpoint(retained.directory,{runId:admission.preparation.authority.runId,limit});
        requireThat(identity(checkpoint.manifest.histories)===identity(retained.histories)
          && active(ledger,workflowId,writer).lifecycle.checkpoint.checkpointId===retained.checkpointId,
        'Checkpoint changed while reading');
        return send(res,200,{schemaVersion:1,prior:retained.checkpointId,checkpoint});
      }
      requireThat(req.headers['content-type']==='application/json','Invalid checkpoint content type');
      const body=await readJson(req,wireLimit);
      requireThat(exact(body,['schemaVersion','operationId','prior','checkpoint'])&&body.schemaVersion===1&&HASH.test(body.prior),
        'Invalid checkpoint transfer request');
      identifier(body.operationId,'checkpoint operation');
      const result=await retainWarrenCheckpoint({ledger,root,workflowId,writer,prior:body.prior,
        operationId:body.operationId,checkpoint:body.checkpoint,limit,retainSource});
      return send(res,200,{schemaVersion:1,prior:result.state.checkpoint.checkpointId,replayed:result.replayed??false});
    }catch{
      if(!res.headersSent&&!res.destroyed)send(res,409,{error:'checkpoint unavailable or rejected'});
    }
  });
  server.requestTimeout=180000;server.headersTimeout=10000;
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{server.off('error',reject);resolve()});
  });
  return {
    lease:{schemaVersion:1,endpoint:'http://127.0.0.1:'+server.address().port+ROUTE,token,workflowId,writer},
    close:()=>new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections()})
  };
}

function checkpointLease(lease){
  requireThat(exact(lease,['schemaVersion','endpoint','token','workflowId','writer'])
    && lease.schemaVersion===1&&privateToken.test(lease.token)&&/^wf-[0-9a-f]{32}$/u.test(lease.workflowId)
    && exact(lease.writer,['runId','requestId']),'Invalid checkpoint lease');
  const endpoint=new URL(lease.endpoint);
  requireThat(endpoint.protocol==='http:'&&endpoint.hostname==='127.0.0.1'&&endpoint.pathname===ROUTE
    && !endpoint.username&&!endpoint.password&&!endpoint.search&&!endpoint.hash&&endpoint.port,'Checkpoint endpoint must be host-local loopback');
  return lease;
}
// Only accepts a loopback lease, not arbitrary URLs; never logs payloads,
// credentials, private runner comparison material, or host filesystem paths.
// With `reload` (the workload's lease file), an undelivered request is
// retried against a successor coordinator's lease (#247).
export function checkpointTransportClient(lease,{fetcher=fetch,limit=LIMIT,reload=null,reconnect={}}={}){
  checkpointLease(lease);
  requireThat(Number.isSafeInteger(limit)&&limit>0&&limit<=LIMIT,'Invalid checkpoint transport limit');
  const reloadLease=reload&&(async()=>checkpointLease(await reload()));
  const request=async(method,body,path=ROUTE)=>{
    const response=await leaseRequest({lease,reload:reloadLease,...reconnect},current=>
      fetcher(new URL(path,current.endpoint),{method,redirect:'error',signal:AbortSignal.timeout(180000),
        headers:{authorization:'Bearer '+current.token,...(body?{'content-type':'application/json'}:{})},
        ...(body?{body:JSON.stringify(body)}:{})}));
    if(!response.ok){await response.body?.cancel();throw Error('Checkpoint handoff rejected (HTTP '+response.status+')')}
    const reader=response.body.getReader(),chunks=[];let bytes=0;
    try{
      for(;;){
        const next=await reader.read();if(next.done)break;
        bytes+=next.value.byteLength;requireThat(bytes<=2*limit+1024*1024,'Checkpoint response limit exceeded');chunks.push(next.value);
      }
    }finally{await reader.cancel();reader.releaseLock()}
    const result=JSON.parse(Buffer.concat(chunks,bytes).toString('utf8'));
    requireThat(result.schemaVersion===1&&HASH.test(result.prior),'Invalid checkpoint handoff result');
    return result;
  };
  return {
    async admission(){
      const result=await request('GET',undefined,ADMISSION);
      requireThat(exact(result,['schemaVersion','prior','admission','scope']),'Invalid verified admission response');
      return result;
    },
    async runtimePin(pin){
      const result=await request('POST',pin,RUNTIME);
      requireThat(exact(result,['schemaVersion','prior','pin'])&&result.schemaVersion===1&&identity(result.pin)===identity(pin),
        'Host did not retain the exact mounted runtime observation');
      return result.pin;
    },
    async protection(){
      const result=await request('GET',undefined,PROTECTION);
      requireThat(exact(result,['schemaVersion','prior','observation'])&&typeof result.observation?.name==='string'
        &&typeof result.observation.protected==='boolean','Invalid host protection observation');
      return result.observation;
    },
    async sourceBindings(){
      const result=await request('GET',undefined,SOURCES);
      requireThat(exact(result,['schemaVersion','prior','bindings'])&&Array.isArray(result.bindings)
        &&result.bindings.every(row=>exact(row,['ref','commit','path','format','originalCommon','currentCommon','archiveDigest'])
          &&HASH.test(row.archiveDigest)&&typeof row.path==='string'&&typeof row.originalCommon==='string'
          &&typeof row.currentCommon==='string'&&row.ref.startsWith('refs/gatereeve/')
          &&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(row.commit)&&['sha1','sha256'].includes(row.format)),
      'Invalid scoped restored source proof');
      return result.bindings;
    },
    async continuationEvidence(){
      const result=await request('GET',undefined,CONTINUATION);
      requireThat(exact(result,['schemaVersion','prior','evidence','digest'])&&result.schemaVersion===1
        &&result.digest===identity(result.evidence)&&(result.evidence===null||
          ['warren-host-ci-continuation-evidence','warren-host-target-continuation-evidence','warren-host-recovery-evidence'].includes(result.evidence.kind)&&result.evidence.workflowId===lease.workflowId
          &&result.evidence.activeRunId===lease.writer.runId&&result.evidence.requestId===lease.writer.requestId),
        'Invalid scoped host continuation evidence');
      return result.evidence;
    },
    async delivery(){
      const result=await request('GET',undefined,DELIVERY),ack=result.acknowledgement;
      requireThat(exact(result,['schemaVersion','prior','acknowledgement'])&&result.schemaVersion===1
        && (ack===null||exact(ack,['eventId','commit','checkpointId'])&&HASH.test(ack.eventId)
          &&HASH.test(ack.checkpointId)&&ack.checkpointId===result.prior&&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(ack.commit)),
      'Invalid scoped delivery acknowledgement');
      return ack;
    },
    async status(){
      const result=await request('GET',undefined,STATUS);
      requireThat(exact(result,['schemaVersion','prior','histories'])&&result.histories
        && typeof result.histories==='object'&&!Array.isArray(result.histories)
        && Object.values(result.histories).every(history=>Array.isArray(history)&&history.every(hash=>HASH.test(hash))),
      'Invalid retained checkpoint status');
      return result;
    },
    async restore(directory,options){
      const result=await request('GET');
      requireThat(exact(result,['schemaVersion','prior','checkpoint']),'Invalid checkpoint download');
      const restored=await restoreWorkflowCheckpoint(result.checkpoint,directory,{...options,limit});
      return {prior:result.prior,restored};
    },
    async publish(operationId,prior,checkpoint){
      identifier(operationId,'checkpoint operation');requireThat(HASH.test(prior),'Missing prior generation');
      const result=await request('POST',{schemaVersion:1,operationId,prior,checkpoint});
      requireThat(exact(result,['schemaVersion','prior','replayed'])&&typeof result.replayed==='boolean'
        && result.prior===checkpoint.checkpointId,'Host did not acknowledge the transferred generation');
      return result;
    }
  };
}
