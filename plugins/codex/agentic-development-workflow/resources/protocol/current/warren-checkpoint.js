// Bounded v1 transport of the existing authoritative SQLite journal and its
// content-addressed objects. The host controller must bind a writer lease and
// verified source closure before publishing a generation; this module does
// not create workflow authority, select a candidate, or schedule a workload.
import { DatabaseSync, backup } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, lstat, realpath, readdir, open, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { CurrentStore, readSafe } from './store.js';
import { project } from './core.js';
import { HOST_RECEIPT_PATH,safeWarrenFileReceipt,retainedWarrenCodeHealth } from './warren-host-receipts.js';
import { checkIdentity } from './coverage.js';
import { hostParkContinuations, parkFollowUpAnswer } from './warren-park-answers.js';
import { assertHostPlanningRefresh } from './warren-repin-planning.js';
import { DATABASE_NAME, database } from './workflow-database.js';
import { digest, identity, requireThat } from './contracts.js';
import { readOrigin, validateOrigin, objectNames } from '../../storage/run-stores.js';

const DEFAULT_LIMIT=256*1024*1024;
const HASH=/^sha256:[0-9a-f]{64}$/u;
const HEX=/^[0-9a-f]{64}$/u;
const ATTACHMENT=/^(?:runner-comparison\.key|progress\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\.[A-Za-z0-9][A-Za-z0-9_-]{0,127}\.jsonl|handoff\/[0-9a-f]{64}\/(?:pr-explainer\.html|mutineer\.json|[0-9a-f]{64}-packet\.json))$/u;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const ref=bytes=>({hash:digest(bytes),bytes:bytes.length});
const equal=(a,b)=>identity(a)===identity(b);

async function privateDirectory(path) {
  const absolute=resolve(path), info=await lstat(absolute);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&await realpath(absolute)===absolute,'Unsafe checkpoint directory');
  return absolute;
}
function decode(value, metadata, limit) {
  requireThat(exact(metadata,['hash','bytes'])&&typeof metadata.hash==='string'&&HASH.test(metadata.hash)
    && Number.isSafeInteger(metadata.bytes)&&metadata.bytes>=0&&metadata.bytes<=limit
    && typeof value==='string'&&value.length===Math.ceil(metadata.bytes/3)*4,'Invalid checkpoint file reference or size');
  const bytes=Buffer.from(value,'base64');
  requireThat(bytes.toString('base64')===value&&equal(ref(bytes),metadata),'Checkpoint file digest or encoding mismatch');
  return bytes;
}
async function journal(directory, runId) {
  const store=new CurrentStore(directory,directory);
  const selected=await store.active();
  requireThat(selected?.runId===runId,'Checkpoint active run does not match the admitted workflow');
  const runIds=await database(directory,false,db=>db.prepare('SELECT DISTINCT run_id FROM events ORDER BY run_id').all().map(row=>row.run_id));
  const histories={},seen=new Set();
  for(const id of runIds??[]) {
    const events=await store.events(id);
    for(const event of events) await store.closure(event.payload,seen);
    histories[id]=events.map(event=>event.hash);
  }
  const additional=await database(directory,false,db=>{
    const schema=db.prepare("SELECT type,name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
    requireThat(equal(schema.map(row=>({type:row.type,name:row.name})),
      [{type:'table',name:'events'},{type:'table',name:'history'},{type:'index',name:'history_run_kind'},
        {type:'table',name:'jobs'},{type:'table',name:'metadata'},{type:'table',name:'views'}]),
    'Unexpected workflow checkpoint database schema');
    return [
      ...db.prepare('SELECT body FROM jobs WHERE body IS NOT NULL').all(),
      ...db.prepare('SELECT body FROM history').all(),
      ...db.prepare('SELECT body FROM views').all(),
      ...db.prepare("SELECT value AS body FROM metadata WHERE key != 'contract'").all(),
    ].map(row=>JSON.parse(row.body));
  });
  for(const value of additional)await store.closure(value,seen);
  requireThat(histories[runId]?.length,'Checkpoint has no active workflow history');
  return histories;
}
async function durableWrite(path, bytes) {
  const file=await open(path,'wx',0o600);
  try{await file.writeFile(bytes);await file.sync()}finally{await file.close()}
}
async function syncDirectory(path) {
  const handle=await open(path,'r');try{await handle.sync()}finally{await handle.close()}
}
async function optionalDirectory(path) {
  try {return await privateDirectory(path)}
  catch(error){if(error.code==='ENOENT')return null;throw error}
}
async function attachmentNames(root) {
  const names=[];
  try {
    const key=await lstat(join(root,'runner-comparison.key'));
    requireThat(key.isFile()&&!key.isSymbolicLink()&&(key.mode&0o077)===0&&key.size===32,'Unsafe private runner comparison key');
    names.push('runner-comparison.key');
  }catch(error){if(error.code!=='ENOENT')throw error}
  const progress=await optionalDirectory(join(root,'progress'));
  if(progress)for(const name of await readdir(progress)) {
    const path='progress/'+name;requireThat(ATTACHMENT.test(path),'Unrecognized review progress file');names.push(path);
  }
  const handoff=await optionalDirectory(join(root,'handoff'));
  if(handoff)for(const id of await readdir(handoff)) {
    requireThat(HEX.test(id),'Unrecognized handoff directory');
    const dir=await privateDirectory(join(handoff,id));
    for(const name of await readdir(dir)) {
      const path='handoff/'+id+'/'+name;requireThat(ATTACHMENT.test(path),'Unrecognized handoff file');names.push(path);
    }
  }
  return names.sort();
}

// Take a coherent SQLite online backup, not a raw copy of a WAL-backed DB.
// Immutable objects may be added concurrently; verify every selected object
// and validate the resulting event/object closure before transport.
export async function exportWorkflowCheckpoint(directory,{runId,limit=DEFAULT_LIMIT}={}) {
  const root=await privateDirectory(directory);
  const origin=await readOrigin(root);
  const temp=await mkdtemp(join(await realpath(tmpdir()),'gatereeve-checkpoint-'));
  try {
    const dbPath=join(root,DATABASE_NAME), info=await lstat(dbPath);
    requireThat(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1,'Unsafe checkpoint database');
    const db=new DatabaseSync(dbPath,{readOnly:true});
    const snapshot=join(temp,DATABASE_NAME);
    try{await backup(db,snapshot)}finally{db.close()}
    const copied=new DatabaseSync(snapshot);
    try{copied.exec('PRAGMA journal_mode=DELETE')}finally{copied.close()}
    const dbBytes=await readFile(snapshot);
    let total=dbBytes.length;
    requireThat(total<=limit,'Checkpoint exceeds configured transport limit');
    let objectsDir=null;
    try{objectsDir=await privateDirectory(join(root,'objects'))}
    catch(error){if(error.code!=='ENOENT')throw error}
    await mkdir(join(temp,'objects'),{mode:0o700});
    const objects=[];
    for(const name of (objectsDir?await readdir(objectsDir):[]).filter(name=>HEX.test(name)).sort()) {
      const bytes=await readSafe(objectsDir,name);
      requireThat(digest(bytes)==='sha256:'+name,'Corrupt content-addressed object');
      total+=bytes.length;requireThat(total<=limit,'Checkpoint exceeds configured transport limit');
      await durableWrite(join(temp,'objects',name),bytes);
      objects.push({name,...ref(bytes),data:bytes.toString('base64')});
    }
    const histories=await journal(temp,runId);
    const attachments=[];
    for(const path of await attachmentNames(root)){
      const bytes=await readSafe(root,path);
      total+=bytes.length;requireThat(total<=limit,'Checkpoint exceeds configured transport limit');
      attachments.push({path,...ref(bytes),data:bytes.toString('base64')});
    }
    const manifest={schemaVersion:1,kind:'gatereeve-workflow-checkpoint',origin,runId,
      database:{name:DATABASE_NAME,...ref(dbBytes)},objects:objects.map(({data,...item})=>item),
      attachments:attachments.map(({data,...item})=>item),histories};
    return {manifest,checkpointId:identity(manifest),database:dbBytes.toString('base64'),objects,attachments};
  } finally {await rm(temp,{recursive:true,force:true})}
}

// Restore one immutable, verified checkpoint into a fresh private generation.
// Never overwrite the prior generation, and reject a changed/deleted prefix.
// The host lease/ledger owns publication of the resulting generation pointer.
export async function restoreWorkflowCheckpoint(checkpoint,directory,{storeId,storeKey,runId,priorHistories=null,priorObjects=[],priorOrigin=null,priorDirectory=null,limit=DEFAULT_LIMIT}={}) {
  requireThat(exact(checkpoint,['manifest','checkpointId','database','objects','attachments'])
    && checkpoint.checkpointId===identity(checkpoint.manifest),'Checkpoint manifest identity mismatch');
  const m=checkpoint.manifest;
  requireThat(exact(m,['schemaVersion','kind','origin','runId','database','objects','attachments','histories'])
    && m.schemaVersion===1&&m.kind==='gatereeve-workflow-checkpoint'&&m.runId===runId
    && m.origin?.storeId===storeId&&m.origin?.storeKey===storeKey,'Checkpoint identity differs from admitted store/workflow');
  validateOrigin(m.origin);
  requireThat(!priorOrigin||equal(priorOrigin,m.origin),'Checkpoint changes original store identity/provenance');
  requireThat(exact(m.database,['name','hash','bytes'])&&m.database.name===DATABASE_NAME,'Unsupported checkpoint database');
  requireThat(Array.isArray(m.objects)&&Array.isArray(checkpoint.objects)&&m.objects.length===checkpoint.objects.length,'Incomplete checkpoint objects');
  requireThat(Array.isArray(m.attachments)&&Array.isArray(checkpoint.attachments)&&m.attachments.length===checkpoint.attachments.length,'Incomplete checkpoint attachments');
  const dbBytes=decode(checkpoint.database,{hash:m.database.hash,bytes:m.database.bytes},limit);
  let total=dbBytes.length;
  const root=resolve(directory);
  await privateDirectory(resolve(root,'..'));
  await mkdir(root,{mode:0o700}); // exclusive, no existing generation
  try {
    await durableWrite(join(root,'origin.json'),JSON.stringify(m.origin)+'\n');
    await durableWrite(join(root,DATABASE_NAME),dbBytes);
    const objectDir=join(root,'objects');await mkdir(objectDir,{mode:0o700});
    const names=new Set();
    for(const [i,item] of checkpoint.objects.entries()) {
      requireThat(exact(item,['name','hash','bytes','data'])&&typeof item.name==='string'&&HEX.test(item.name)
        && item.hash==='sha256:'+item.name&&!names.has(item.name),'Invalid or duplicate checkpoint object identity');
      const expected={name:item.name,hash:item.hash,bytes:item.bytes};
      requireThat(equal(expected,m.objects[i]),'Checkpoint object manifest mismatch');
      const bytes=decode(item.data,{hash:item.hash,bytes:item.bytes},limit-total);
      total+=bytes.length;names.add(item.name);
      await durableWrite(join(objectDir,item.name),bytes);
    }
    const db=new DatabaseSync(join(root,DATABASE_NAME),{readOnly:true});
    try{requireThat(db.prepare('PRAGMA quick_check').get().quick_check==='ok','Checkpoint database integrity failure')}finally{db.close()}
    const histories=await journal(root,runId);
    requireThat(equal(histories,m.histories),'Checkpoint journal history differs from manifest');
    for(const [id,history] of Object.entries(priorHistories??{})) {
      requireThat(Array.isArray(history)&&histories[id]?.length>=history.length
        && history.every((hash,i)=>histories[id][i]===hash),'Checkpoint rewrites or removes retained history');
    }
    requireThat(priorObjects.every(name=>names.has(name)),'Checkpoint removes retained content-addressed objects');
    const prior=priorDirectory?await privateDirectory(priorDirectory):null;
    const expectedAttachments=new Set(prior?await attachmentNames(prior):[]);
    const attached=new Set();
    for(const [i,item] of checkpoint.attachments.entries()){
      requireThat(exact(item,['path','hash','bytes','data'])&&typeof item.path==='string'&&ATTACHMENT.test(item.path)
        && !attached.has(item.path),'Invalid checkpoint attachment path');
      requireThat(equal({path:item.path,hash:item.hash,bytes:item.bytes},m.attachments[i]),'Checkpoint attachment manifest mismatch');
      const bytes=decode(item.data,{hash:item.hash,bytes:item.bytes},limit-total);total+=bytes.length;
      if(item.path==='runner-comparison.key')requireThat(bytes.length===32,'Invalid private runner comparison key');
      if(expectedAttachments.has(item.path)){
        const earlier=await readSafe(prior,item.path);
        requireThat(item.path.startsWith('progress/')?bytes.subarray(0,earlier.length).equals(earlier):bytes.equals(earlier),
          'Checkpoint rewrites a retained private key or artifact');
        expectedAttachments.delete(item.path);
      }
      const parts=item.path.split('/');
      let parent=root;
      for(const part of parts.slice(0,-1)){
        parent=join(parent,part);await mkdir(parent,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error});
      }
      await durableWrite(join(root,item.path),bytes);await syncDirectory(parent);attached.add(item.path);
    }
    requireThat(!expectedAttachments.size,'Checkpoint removes retained attachments');
    await syncDirectory(objectDir);await syncDirectory(root);await syncDirectory(resolve(root,'..'));
    return {checkpointId:checkpoint.checkpointId,transferId:identity(checkpoint),storeId,storeKey,runId,histories,directory:root};
  } catch(error) {
    // Only remove the generation this invocation created exclusively.
    await rm(root,{recursive:true,force:true});throw error;
  }
}

// Derive the analytical projection from actual retained events, never from
// workload-supplied telemetry. Each newly retained event is atomically
// associated with the one active writer in the lifecycle ledger.
async function checkpointCorrelations(verified,prior,writer){
  const store=new CurrentStore(verified.directory,verified.directory);
  const events=await store.events(verified.runId), start=prior?.histories?.[verified.runId]?.length??0;
  for(const id of Object.keys(verified.histories)){
    if(id!==verified.runId)requireThat(equal(verified.histories[id],prior?.histories?.[id]),'Active writer changed another retained workflow history');
  }
  const jobs=new Map(),rows=[];let candidateSha=null;
  const head=async reference=>{
    const candidate=await store.json(reference);
    requireThat(candidate.repositories?.length===1&&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(candidate.repositories[0].head),
      'Retained Warren candidate must bind one exact repository SHA');
    return candidate.repositories[0].head;
  };
  for(const event of events){
    const p=event.payload;let jobId=p.jobId??null,attemptId=null,gateOutcome=null;
    if(event.type==='CANDIDATE')candidateSha=await head(p);
    if(event.type==='JOB_STARTED'){
      const input=await store.json(p.input);
      jobs.set(jobId,{attemptId:p.input.hash,candidateSha:await head(input.candidate)});
    }
    if(event.type==='WARREN_REVIEW_INTENT'&&p.kind==='planning-review'){
      jobId=p.operationId;attemptId=identity({operation:p.operationId,subject:p.subject,documents:p.documents});
    }
    if(event.type==='PLANNING_REVIEWED'){
      jobId=event.operation.id;
      const result=await store.json(p.result),receipt=await store.json(result.receipt);
      attemptId=receipt.attemptId;gateOutcome=p.outcome;
    }
    if(event.type==='JOB_FINISHED'){
      const outcomes=await Promise.all(p.results.map(async ref=>(await store.json(ref)).outcome));
      gateOutcome=outcomes.includes('FAIL')?'FAIL':outcomes.includes('UNAVAILABLE')?'UNAVAILABLE':outcomes.every(value=>value==='PASS')?'PASS':null;
    }
    if(event.sequence<=start)continue;
    const job=jobs.get(jobId);
    rows.push({warrenRunId:writer.runId,storeId:verified.storeId,storeKey:verified.storeKey,workflowRunId:verified.runId,
      eventId:event.hash,jobId,attemptId:attemptId??job?.attemptId??null,candidateSha:job?.candidateSha??candidateSha,
      gateOutcome,deliveryOutcome:null});
  }
  return rows;
}

// Trusted host endpoint seam: serialize publication through the existing
// lifecycle ledger after validating and fsyncing an immutable generation.
// An unreferenced generation left by a crash/CAS loser is not authority.
export async function retainWarrenCheckpoint({ledger,root,workflowId,operationId,writer=null,prior=null,checkpoint,limit=DEFAULT_LIMIT,retainSource=null}) {
  const {admission,lifecycle}=ledger.status(workflowId);
  const current=lifecycle.checkpoint??null;
  const args={storeId:admission.preparation.authority.store.storeId,
    storeKey:admission.preparation.authority.store.storeKey,runId:admission.preparation.authority.runId,limit};
  if(writer===null)requireThat(lifecycle.phase==='admitted'&&!lifecycle.cancelled&&!lifecycle.pending&&!lifecycle.active,
    'Initial checkpoint must be retained before dispatch');
  else requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId&&lifecycle.workloads.at(-1)?.requestId===writer.requestId,
    'Checkpoint writer is not the active authorized workload');
  if(current?.checkpointId===checkpoint?.checkpointId) {
    requireThat(equal(current.writer,writer)&&current.transferId===identity(checkpoint),'Checkpoint replay belongs to another writer or conflicts with retained bytes');
    return {state:lifecycle,replayed:true};
  }
  requireThat((current?.checkpointId??null)===prior,'Checkpoint generation changed concurrently');
  requireThat(writer!==null||current===null,'Initial checkpoint is already retained');
  const base=await privateDirectory(root);
  requireThat(((await lstat(base)).mode&0o077)===0,'Host checkpoint root must be private');
  const workspace=join(base,workflowId);
  requireThat(/^wf-[0-9a-f]{32}$/u.test(workflowId),'Invalid logical workflow identity');
  await mkdir(workspace,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error});
  await privateDirectory(workspace);
  const target=join(workspace,'generation-'+randomUUID());
  const verified=await restoreWorkflowCheckpoint(checkpoint,target,{...args,priorDirectory:current?.directory??null,
    priorHistories:current?.histories??null,priorOrigin:current?await readOrigin(current.directory):null,
    priorObjects:current?await objectNames(current.directory):[]});
  if(writer!==null){
    const store=new CurrentStore(verified.directory,verified.directory);
    const previousCount=current?.histories?.[verified.runId]?.length??0;
    const candidates=(await store.events(verified.runId)).slice(previousCount).filter(event=>event.type==='CANDIDATE');
    // Actual admitted work must close the source evidence before the
    // authoritative checkpoint is acknowledged. A synthetic transport fixture
    // may omit this callback only when it has no real admission verification.
    if(candidates.length&&lifecycle.verification?.admissionId===admission.admissionId)
      requireThat(typeof retainSource==='function','Actual Warren admission requires durable candidate Git source retention');
    if(retainSource){
      const archives={...(current?.sourceArchives??{})};
      for(const event of candidates){
        const ref=event.payload,candidate=await store.json(ref);
        const retained=await retainSource({candidateRef:ref,candidate,eventId:event.hash});
        requireThat(retained?.kind==='warren-source-bundle'&&retained.workflowId===workflowId
          &&retained.candidateHash===ref.hash&&retained.repositoryKey==='github.com/'+admission.preparation.repository
          &&HASH.test(retained.bundle?.digest),'Source archive does not bind the verified candidate');
        if(archives[ref.hash])requireThat(equal(archives[ref.hash],retained),'Conflicting candidate source archive');
        archives[ref.hash]=retained;
      }
      verified.sourceArchives=archives;
    }else if(current?.sourceArchives)verified.sourceArchives=current.sourceArchives;
  }
  // A crash here leaves an unreferenced immutable generation, without
  // advancing authority. The ledger's expected generation CAS is durable.
  return writer===null?ledger.seedCheckpoint(workflowId,operationId,verified)
    :ledger.publishCheckpoint(workflowId,operationId,writer,prior,verified,await checkpointCorrelations(verified,current,writer));
}

// A park answer's deferred run.continue and its follow-up decision (#260) are
// accepted only as the exact operation and authority the host ledger recorded.
function hostParkResume(event,lifecycle){
  const row=hostParkContinuations(lifecycle).find(item=>item.operationId===event.operation?.id);
  return Boolean(row)&&equal(event.payload,{authority:row.authority});
}
function hostFollowUpDecision(payload,lifecycle){
  if(payload.authority?.kind==='policy-default')return true;
  const answered=parkFollowUpAnswer(lifecycle);
  return Boolean(answered?.authority)&&equal(payload.authority,answered.authority)&&Array.isArray(payload.decisions)&&payload.decisions.length>0
    &&payload.decisions.every(row=>row.decision===answered.fragment.kind&&answered.fragment.followUps?.includes(row.id));
}

// Only the host finalizer uses this path, after exact live PR/CI observation.
// Immutable checkpoint suffixes are validated before publishing authority.
export async function retainWarrenHostFinalCheckpoint({ledger,root,workflowId,operationId,prior,proof,checkpoint,limit=DEFAULT_LIMIT}){
  const {admission,lifecycle}=ledger.status(workflowId),current=lifecycle.checkpoint,work=lifecycle.workloads.at(-1);
  requireThat(!lifecycle.active&&!lifecycle.pending&&!lifecycle.cancelled&&current.checkpointId===prior
    &&work?.delivery?.result?.outcome==='delivered'&&equal(work.delivery.proof,proof),
    'Host checkpoint requires exact terminal delivered authority');
  const base=await privateDirectory(root),workspace=join(base,workflowId);
  requireThat(((await lstat(base)).mode&0o077)===0&&/^wf-[0-9a-f]{32}$/u.test(workflowId),'Invalid host finalization checkpoint root');
  await privateDirectory(workspace);
  const target=join(workspace,'generation-'+randomUUID()),p=admission.preparation;
  const verified=await restoreWorkflowCheckpoint(checkpoint,target,{storeId:p.authority.store.storeId,storeKey:p.authority.store.storeKey,
    runId:p.authority.runId,limit,priorDirectory:current.directory,priorHistories:current.histories,
    priorOrigin:await readOrigin(current.directory),priorObjects:await objectNames(current.directory)});
  const store=new CurrentStore(verified.directory,verified.directory),events=await store.events(verified.runId);
  const state=project(events),suffix=events.slice(current.histories[verified.runId].length);
  const candidate=await store.json(proof.candidate),handoff=events.find(event=>event.hash===proof.eventId&&event.type==='WARREN_DELIVERY_READY')?.payload;
  requireThat(handoff,'Frozen local handoff is missing');
  const consumed=new Set();
  for(const ref of handoff.outcomes.find(row=>row.id==='review')?.reviews??[]){
    const report=await store.json(ref),input=await store.json(report.input);
    for(const dependency of input.consumed??[]){
      const result=await store.json(dependency);
      if(result.gate==='verification'&&result.runner)
        for(const receipt of (await store.json(result.runner)).receipts??[])consumed.add(checkIdentity(receipt));
    }
  }
  const retainedHealth=await retainedWarrenCodeHealth(store,handoff,state,candidate);
  // No new candidate, requirements, authority, local gate decisions or
  // implementation may be fabricated by the post-delivery host. A repinned
  // workflow's unchanged-document planning proof refresh is checked first (#277).
  await assertHostPlanningRefresh(events,current.histories[verified.runId].length,lifecycle,store,candidate);
  for(const event of suffix){
    requireThat(['JOB_STARTED','JOB_OUTCOME_READY','JOB_FINISHED','FOLLOW_UP_DECIDED','MILESTONE','REVIEW_PUBLISHED','GOAL_READY','RESUMED','SPEC_VALIDATED'].includes(event.type)
      &&(event.type!=='RESUMED'||hostParkResume(event,lifecycle)),'Unapproved host finalization event: '+event.type);
    if(event.type==='JOB_STARTED'){
      const input=await store.json(event.payload.input);
      requireThat(input.gates?.length===1&&input.gates[0]==='verification'&&input.configuration?.validation?.kind==='ci'
        &&Array.isArray(input.configuration.checks)&&input.configuration.checks.every(check=>{
          const safe=safeWarrenFileReceipt(check,candidate);
          return safe&&equal(safe,check)&&consumed.has(checkIdentity(check));
        })&&(input.configuration.checks.length===0||equal(input.configuration.environment,{publicValues:{PATH:HOST_RECEIPT_PATH}}))
        &&equal(input.candidate,proof.candidate),
        'Host finalization may only observe hosted CI and replay qualified safe file receipts for the delivered candidate');
    }
    if(['JOB_OUTCOME_READY','JOB_FINISHED'].includes(event.type)){
      for(const ref of event.payload.results){
        const result=await store.json(ref);
        requireThat(result.gate==='verification','Host finalization may only retain Verification results');
        if(result.outcome==='PASS'){
          const runner=await store.json(result.runner);
          requireThat(runner.validation?.kind==='ci'
            &&equal(runner.retainedCodeHealth??null,retainedHealth),
            'Host final Verification must retain exactly the qualified original code-health reference');
        }
      }
    }
    if(event.type==='FOLLOW_UP_DECIDED')requireThat(hostFollowUpDecision(event.payload,lifecycle)
      &&Number.isSafeInteger(event.payload.pr)&&event.payload.pr>0,'Only existing scoped follow-up defaults or the answered park decision may be recorded during host finalization');
    if(event.type==='MILESTONE')requireThat(event.payload.name==='acceptance'&&equal(event.payload.candidate,proof.candidate),
      'Host finalization may not pass a different milestone or candidate');
    if(event.type==='GOAL_READY')requireThat(event.payload.candidate===proof.candidate.hash&&event.payload.head===proof.commit,
      'Host readiness must bind the exact delivered candidate');
    // review.publish records the publication it performs (issue #220).
    if(event.type==='REVIEW_PUBLISHED')requireThat(event.payload.candidate===proof.candidate.hash&&event.payload.head===proof.commit,
      'Host publication must bind the exact delivered candidate');
  }
  requireThat(equal(state.candidate,proof.candidate),'Host finalization changed candidate');
  verified.sourceArchives=current.sourceArchives??{};
  return ledger.publishHostFinalCheckpoint(workflowId,operationId,prior,proof,verified,
    await checkpointCorrelations(verified,current,{runId:work.runId,requestId:work.requestId}));
}
