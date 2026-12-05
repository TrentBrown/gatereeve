// The host lifecycle ledger is not GateReeve's workflow journal. It retains
// admission, dispatch intent, workload association and cancellation facts;
// acceptance remains solely in the authoritative CurrentStore.
import { DatabaseSync } from 'node:sqlite';
import { lstatSync, mkdirSync, openSync, closeSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { identity, canonical, requireThat, authority, identifier } from './contracts.js';
import { storeKeyFor } from '../../storage/run-stores.js';
import { governedAuthorization, observeGovernedDelivery } from './warren-api.js';

const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const HASH = /^sha256:[0-9a-f]{64}$/u;
const nonempty = value => typeof value === 'string' && value.length > 0;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const terminal = new Set(['succeeded', 'failed', 'cancelled', 'interrupted']);
// The content of one hosted check-set observation: exact head, run attempts
// with their jobs, commit checks and any retained code-health reference.
export const hostedSetIdentity = observation => identity({head:observation.commit,rows:observation.rows,checks:observation.checks,
  ...(observation.retainedCodeHealth?{retainedCodeHealth:observation.retainedCodeHealth}:{})});
// The last hosted set the host observed for a delivered commit (status).
export const latestHostedSet = (lifecycle, commit) => lifecycle.hostedSets?.findLast(row => row.commit === commit) ?? null;
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');

// Shape validation is deliberately separate from actual admission evidence:
// the operator-side admission adapter must observe protection, package and
// provider qualification, preparation approvals and source on the host.
export function workflowAdmission(input) {
  requireThat(exact(input, ['preparation', 'warren', 'package', 'mandate', 'authority', 'continuationAllowance']),
    'Admission requires exact preparation, Warren identity, package, mandate, human authority and continuation allowance');
  const { preparation: p, warren, package: pinned, mandate } = input;
  requireThat(p?.schemaVersion === 1 && p.kind === 'gatereeve-issue-preparation' && HASH.test(p.preparationId)
    && identity(Object.fromEntries(Object.entries(p).filter(([key]) => key !== 'preparationId'))) === p.preparationId,
  'Prepared issue identity does not match its contents');
  requireThat(nonempty(p.featureId) && nonempty(p.repository) && p.issue?.stable?.tracker === 'github'
    && nonempty(p.issue.stable.repositoryId) && nonempty(p.issue.stable.issueId)
    && HASH.test(p.issue.snapshotId) && identity(p.issue.snapshot) === p.issue.snapshotId
    && identity(p.issue.snapshot.stable) === identity(p.issue.stable) && p.issue.snapshot.repository === p.repository,
  'Admission requires a stable pinned GitHub issue');
  requireThat(p.source && SHA.test(p.source.head) && SHA.test(p.source.base)
    && nonempty(p.source.target) && p.source.branch === p.featureId && p.source.branch !== p.source.target
    && !/^development(?:-|$)/u.test(p.source.branch), 'Admission requires a pinned topic and distinct target');
  requireThat(p.authority?.store?.storeId && /^[0-9a-f]{64}$/u.test(p.authority.store.storeKey)
    && p.authority.store.storeKey === storeKeyFor('github.com/'+p.repository,p.featureId)
    && nonempty(p.authority.runId) && HASH.test(p.authority.approvals?.design)
    && HASH.test(p.authority.approvals?.spec) && HASH.test(p.authority.approvals?.validation?.hash)
    && ['design.md','spec.md','issue-preparation.json'].every(name => HASH.test(p.artifacts?.[name]?.hash)),
  'Admission must name the retained preparation authority and committed artifacts');
  requireThat(exact(warren, ['instanceId', 'projectId']) && nonempty(warren.instanceId)
    && nonempty(warren.projectId), 'Warren identity must be configured and stable');
  requireThat(exact(pinned, ['version', 'digest']) && nonempty(pinned.version) && HASH.test(pinned.digest),
    'Admission requires the exact trusted package digest');
  requireThat(exact(mandate, ['goal', 'constraints']) && nonempty(mandate.goal)
    && Array.isArray(mandate.constraints) && mandate.constraints.every(nonempty), 'An explicit fixed mandate is required');
  authority(input.authority);
  requireThat(integer(input.continuationAllowance), 'A finite nonnegative continuation-workload allowance is required');
  const issueKey = identity({ tracker: p.issue.stable.tracker, repositoryId: p.issue.stable.repositoryId, issueId: p.issue.stable.issueId });
  const workflowId = 'wf-' + issueKey.slice(7, 39);
  return { schemaVersion: 1, workflowId, issueKey, admissionId: identity(input), ...structuredClone(input) };
}

function safeRoot(root, readOnly) {
  const path = resolve(root);
  if (!readOnly) mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path);
  requireThat(info.isDirectory() && !info.isSymbolicLink() && realpathSync(path) === path && (info.mode & 0o077) === 0,
    'Warren lifecycle ledger root must be a private real directory');
  return path;
}
function verifyGeneration(admission,verified) {
  requireThat(verified.storeId===admission.preparation.authority.store.storeId
    && verified.storeKey===admission.preparation.authority.store.storeKey
    && verified.runId===admission.preparation.authority.runId&&HASH.test(verified.checkpointId)&&HASH.test(verified.transferId)
    && nonempty(verified.directory)&&Array.isArray(verified.histories?.[verified.runId])&&verified.histories[verified.runId].length,
  'Verified generation does not match the admitted store/workflow');
}

export class WarrenLifecycle {
  constructor(root, { readOnly = false } = {}) {
    const path = join(safeRoot(root,readOnly), 'warren-lifecycle.sqlite');
    if (!readOnly) try { closeSync(openSync(path, 'wx', 0o600)); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const info = lstatSync(path);
    requireThat(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && (info.mode & 0o077) === 0,
      'Unsafe Warren lifecycle ledger');
    this.db = new DatabaseSync(path,{readOnly});
    if (!readOnly) this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS workflows(id TEXT PRIMARY KEY, issue_key TEXT UNIQUE NOT NULL, store_key TEXT UNIQUE NOT NULL, admission TEXT NOT NULL, state TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS operations(workflow TEXT NOT NULL, operation_id TEXT NOT NULL, input_hash TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(workflow,operation_id)) STRICT;
      CREATE TABLE IF NOT EXISTS associations(instance TEXT NOT NULL, run_id TEXT NOT NULL, workflow TEXT NOT NULL, request_id TEXT NOT NULL,
        PRIMARY KEY(instance,run_id), UNIQUE(workflow,request_id)) STRICT;
      CREATE TABLE IF NOT EXISTS correlation(workflow TEXT NOT NULL, event_id TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(workflow,event_id)) STRICT;`);
  }
  close() { this.db.close(); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  // Only the host admission coordinator may call this after independently
  // observing protection, exact preparation, package and provider evidence.
  // It is deliberately not exposed as a CLI/HTTP operation.
  registerVerified(input,verification=null) {
    const admission = workflowAdmission(input);
    if(verification!==null)requireThat(verification.schemaVersion===1&&verification.kind==='warren-admission-proof'
      && verification.admissionId===admission.admissionId&&verification.preparationId===admission.preparation.preparationId,
    'Host qualification does not bind the exact admission');
    return this.transaction(() => {
      const existing = this.db.prepare('SELECT admission,state FROM workflows WHERE issue_key=?').get(admission.issueKey);
      if (existing) {
        requireThat(JSON.parse(existing.admission).admissionId === admission.admissionId,
          'Issue already has a different logical workflow; reconcile or obtain explicit authority, do not redispatch');
        return JSON.parse(existing.state);
      }
      const storeKey=admission.preparation.authority.store.storeKey;
      requireThat(!this.db.prepare('SELECT id FROM workflows WHERE store_key=?').get(storeKey),
        'Authoritative feature store already belongs to another logical workflow');
      const state = { schemaVersion: 1, workflowId: admission.workflowId, admissionId: admission.admissionId, revision: 0,
        phase: 'admitted', verification:structuredClone(verification), cancelled: false, allowance: admission.continuationAllowance,
        continuations: 0, workloads: [], pending: null, active: null, blocker: null, checkpoint: null };
      this.db.prepare('INSERT INTO workflows VALUES (?,?,?,?,?)').run(admission.workflowId, admission.issueKey, storeKey, canonical(admission), canonical(state));
      return state;
    });
  }
  status(workflowId) {
    const row = this.db.prepare('SELECT admission,state FROM workflows WHERE id=?').get(workflowId);
    requireThat(row, 'Unknown logical workflow');
    return { admission: JSON.parse(row.admission), lifecycle: JSON.parse(row.state),
      correlation: this.db.prepare('SELECT body FROM correlation WHERE workflow=? ORDER BY rowid').all(workflowId).map(r=>JSON.parse(r.body)) };
  }
  change(workflowId, operationId, input, fn) {
    identifier(operationId, 'lifecycle operation');
    const inputHash = identity(input);
    return this.transaction(() => {
      const prior = this.db.prepare('SELECT input_hash,body FROM operations WHERE workflow=? AND operation_id=?').get(workflowId, operationId);
      if (prior) {
        requireThat(prior.input_hash === inputHash, 'Lifecycle operation identity reused for different input');
        // A replay never returns an obsolete pending dispatch as new work.
        // The retained operation receipt remains queryable in the ledger.
        return { state: this.status(workflowId).lifecycle, replayed: true };
      }
      const { admission, lifecycle } = this.status(workflowId);
      fn(lifecycle, admission);
      lifecycle.revision++;
      this.db.prepare('UPDATE workflows SET state=? WHERE id=?').run(canonical(lifecycle),workflowId);
      this.db.prepare('INSERT INTO operations VALUES (?,?,?,?)').run(workflowId,operationId,inputHash,canonical({schemaVersion:1, input, state:lifecycle}));
      return { state: lifecycle, replayed: false };
    });
  }
  // Host-only explicit human grant. Preserve the immutable original admission
  // and workload count; replay cannot grant additional work. An exhausted
  // workflow may be reopened, but cancellation and other blockers still stand.
  // The code-health opt-out is a human policy decided before dispatch
  // (#216): admission refuses missing setup unless the prepared run already
  // recorded it. An extension never carries it. Retained grants that did
  // keep their bytes and are never applied.
  extendContinuationAllowance(workflowId,operationId,grant) {
    requireThat(!(grant&&typeof grant==='object'&&Object.hasOwn(grant,'codeHealthOptOut')),
      'Continuation extension cannot carry codeHealthOptOut; record the code-health opt-out before dispatch '
      +'(gatereeve decide opt-out-code-health on the prepared run), not when extending');
    requireThat(exact(grant,['previousAllowance','newAllowance','checkpointId','authority'])
      &&integer(grant.previousAllowance)&&integer(grant.newAllowance)
      &&grant.newAllowance>grant.previousAllowance&&HASH.test(grant.checkpointId),
    'Continuation extension needs an exact prior and greater finite allowance and checkpoint');
    authority(grant.authority);
    return this.change(workflowId,operationId,{kind:'extend-continuation-allowance',grant},state=>{
      requireThat(!state.cancelled&&!state.active&&!state.pending&&state.workloads.length>0
        &&(state.phase==='workload-ended'||state.phase==='parked'&&state.blocker==='continuation allowance exhausted'),
      'Continuation extension requires a reconciled ended workflow, not active, cancelled or otherwise blocked work');
      requireThat(state.checkpoint?.checkpointId===grant.checkpointId&&state.allowance===grant.previousAllowance,
        'Continuation extension does not bind the current retained allowance and checkpoint');
      state.allowance=grant.newAllowance;
      state.continuationGrants=[...(state.continuationGrants??[]),structuredClone(grant)];
      state.phase='workload-ended';state.blocker=null;
    });
  }
  // Record the intent before external POST. An unresolved intention is never
  // automatically retried under a fresh request ID (Warren dedupe is ephemeral).
  reserve(workflowId, operationId, continuation = null) {
    return this.change(workflowId,operationId,{kind:'reserve',continuation},state => {
      requireThat(!state.cancelled && !state.active && !state.pending,'Workflow is cancelled or already has an active or ambiguous workload');
      if (state.workloads.length === 0) requireThat(continuation === null && state.phase === 'admitted','Initial workload must be reserved first');
      else {
        const minimal=['failure','progress','remedy','remediable'],classified=[...minimal,'failureClass'];
        const pinned=[...classified,'checkpointId'];
        const pinnedMode=exact(continuation,[...pinned,'ciTrigger'])&&['explicit','automatic'].includes(continuation.ciTrigger);
        requireThat((exact(continuation,minimal)||exact(continuation,classified)&&HASH.test(continuation.failureClass)
          ||(exact(continuation,pinned)||pinnedMode)&&HASH.test(continuation.failureClass)&&continuation.checkpointId===state.checkpoint?.checkpointId)
          &&HASH.test(continuation.failure)&&HASH.test(continuation.progress)&&nonempty(continuation.remedy)&&typeof continuation.remediable==='boolean',
        'Continuation requires a retained failure and substantive progress pin, remedy, and feasibility');
        const priorWork=state.workloads.at(-1);
        requireThat(continuation.ciTrigger===undefined||priorWork.delivery?.result?.outcome==='delivered','CI trigger mode requires a delivered workflow');
        if(priorWork.delivery?.result?.outcome==='delivered'){
          const ci=(state.hostedCi??[]).find(row=>row.commit===priorWork.delivery.result.commit&&identity(row)===continuation.failure);
          const drift=(state.targetDrifts??[]).find(row=>row.head===priorWork.delivery.result.commit&&identity(row)===continuation.failure);
          requireThat(continuation.ciTrigger===undefined||ci,'CI trigger mode requires an exact retained CI failure');
          requireThat(ci?.observed?.status==='completed'&&ci.observed.conclusion==='failure'
            &&ci.observed.jobs.some(job=>job.status==='completed'&&job.conclusion==='failure')
            &&ci.outcome==='not-qualified'&&ci.blocker||drift?.ancestry?.ancestor===true,
          'Continuation of a delivered PR requires a retained completed failing exact-head CI observation or verified target drift');
        }
        const previous = priorWork.continuation;
        const blocker = state.continuations >= state.allowance ? 'continuation allowance exhausted'
          : !continuation.remediable ? 'non-remediable failure'
          : (previous?.failureClass??previous?.failure) === (continuation.failureClass??continuation.failure) && previous?.progress === continuation.progress ? 'repeated failure without retained progress'
          : null;
        if (blocker) { state.phase='parked'; state.blocker=blocker; return; }
        requireThat(state.phase === 'workload-ended','Continuation must follow an observed workload end');
      }
      state.pending={requestId:operationId,continuation:structuredClone(continuation),submission:'reserved'};
      state.phase='dispatch-pending'; state.blocker=null;state.handback=null;
    });
  }
  // Linearize the one permitted external submission against cancellation.
  // A legacy pending intent without this marker stays ambiguous, never sent again.
  beginDispatch(workflowId,operationId,requestId){
    return this.change(workflowId,operationId,{kind:'begin-dispatch',requestId},state=>{
      requireThat(!state.cancelled&&!state.active&&state.pending?.requestId===requestId
        &&state.pending.submission==='reserved','Dispatch submission is cancelled, missing or already claimed');
      state.pending.submission='submitted';
    });
  }
  discardSupersededUnsent(workflowId,operationId,requestId,observation){
    return this.change(workflowId,operationId,{kind:'superseded-unsent',requestId,observation},state=>{
      requireThat(!state.active&&!state.cancelled&&state.pending?.requestId===requestId
        &&state.pending.submission==='reserved'&&state.pending.continuation
        &&['ci','target'].includes(observation?.kind),'Discard only an exact known-unsent superseded continuation');
      state.pending=null;state.phase='workload-ended';state.blocker=null;
      state.resumeEpoch=(state.resumeEpoch??0)+1;
    });
  }
  rejectDispatch(workflowId,operationId,requestId,receipt){
    return this.change(workflowId,operationId,{kind:'definitive-dispatch-rejection',requestId,receipt},state=>{
      requireThat(state.pending?.requestId===requestId&&!state.active&&receipt?.status===400&&receipt.observedMatches===0,
        'A pending dispatch can be cleared only after definitive rejection and exact absence observation');
      state.pending=null;state.phase=state.cancelled?'cancelled':state.workloads.length?'workload-ended':'admitted';
      state.blocker=state.cancelled?'human cancellation':'Warren definitively rejected the dispatch; explicit new request required';
    });
  }
  observe(workflowId, operationId, requestId, observed) {
    return this.change(workflowId,operationId,{kind:'observe',requestId,observed},(state,admission) => {
      requireThat(state.pending?.requestId === requestId && exact(observed,['instanceId','projectId','runId'])
        && observed.instanceId===admission.warren.instanceId && observed.projectId===admission.warren.projectId
        && nonempty(observed.runId),'Observed Warren run does not match the reserved dispatch');
      this.db.prepare('INSERT INTO associations VALUES (?,?,?,?)').run(observed.instanceId,observed.runId,workflowId,requestId);
      const workload={...observed,requestId,continuation:state.pending.continuation,execution:'active'};
      if(workload.continuation) state.continuations++;
      state.workloads.push(workload);
      state.pending=null;state.active=observed.runId;state.phase=state.cancelled?'cancelled':'running';
    });
  }
  // Trusted host only: freeze the exact checkpoint before attempting the
  // external Warren authorization. A lost response is an unresolved intent,
  // never permission to select a new commit or automatically retry.
  reserveDelivery(workflowId,operationId,writer,proof,authorization){
    authorization=governedAuthorization(authorization);
    return this.change(workflowId,operationId,{kind:'reserve-delivery',writer,proof,authorization},(state,admission)=>{
      const p=admission.preparation,work=state.workloads.at(-1),checkpoint=state.checkpoint;
      requireThat(!state.cancelled&&state.active===writer.runId&&work?.requestId===writer.requestId
        && checkpoint&&identity(checkpoint.writer)===identity(writer)&&!work.delivery,
      'Delivery requires the active, unfrozen authoritative workload');
      requireThat(proof.kind==='warren-qualified-local-handoff'&&proof.schemaVersion===1
        && proof.workflowId===workflowId&&proof.runId===writer.runId&&proof.checkpointId===checkpoint.checkpointId
        && checkpoint.histories[p.authority.runId].at(-1)===proof.eventId
        && proof.commit===authorization.commit&&proof.branch===authorization.branch
        && proof.branch===p.source.branch&&proof.targetBranch===p.source.target&&SHA.test(proof.target),
      'Delivery intent does not bind the exact qualified retained handoff');
      const previous=state.workloads.slice(0,-1).findLast(row=>row.delivery?.result?.outcome==='delivered');
      const priorTarget=previous?.delivery.proof.target??p.source.base;
      const expectedRefresh={schemaVersion:1,kind:'warren-target-refresh',branch:p.source.target,originalBase:p.source.base,priorTarget,target:proof.target,head:proof.commit};
      requireThat(proof.target===p.source.base&&priorTarget===p.source.base?!proof.targetRefresh
        :!/^development(?:-|$)/u.test(p.source.target)&&proof.targetRefresh&&identity(proof.targetRefresh)===identity(expectedRefresh),
        'Refreshed target requires trusted original/prior ancestry and exact candidate pin qualification');
      requireThat(!previous||proof.commit!==previous.delivery.result.commit,'CI continuation must deliver a changed independently qualified head');
      requireThat(authorization.expectedRemoteSha===(previous?.delivery.result.commit??p.source.head)
        && (!previous||authorization.openPr===false),
      'Delivery lease must match the prepared or last successfully delivered head; never open a second PR');
      work.delivery={state:'pending',proof:structuredClone(proof),authorization,receipt:null,result:null};
    });
  }
  // The controller supplies the freshly observed Warren response, not a
  // workload assertion. A cancellation racing the POST suppresses the ack.
  acknowledgeDelivery(workflowId,operationId,writer,observed){
    requireThat(observed&&Object.hasOwn(observed,'agentEndedAt')&&Object.hasOwn(observed,'deliveryAuthorization'),
      'Incomplete Warren live delivery observation');
    observed=Object.fromEntries(['id','projectId','deliveryMode','branch','agentEndedAt','state','deliveryAuthorization']
      .map(key=>[key,observed?.[key]??null]));
    return this.change(workflowId,operationId,{kind:'acknowledge-delivery',writer,observed},(state,admission)=>{
      const work=state.workloads.at(-1),delivery=work?.delivery;
      requireThat(!state.cancelled&&state.active===writer.runId&&work.requestId===writer.requestId
        && delivery?.state==='pending'&&state.checkpoint?.checkpointId===delivery.proof.checkpointId,
      'Delivery acknowledgement is no longer current or workload cancelled');
      const expected=delivery.authorization;
      requireThat(observed?.id===writer.runId&&observed.projectId===admission.warren.projectId&&observed.deliveryMode==='governed'&&observed.branch===expected.branch
        && observed.agentEndedAt===null&&observed.state==='running'
        && observed.deliveryAuthorization?.commit===expected.commit&&observed.deliveryAuthorization.branch===expected.branch
        && observed.deliveryAuthorization.openPr===expected.openPr
        && observed.deliveryAuthorization.expectedRemoteSha===expected.expectedRemoteSha
        && Number.isFinite(Date.parse(observed.deliveryAuthorization.authorizedAt)),
      'Warren did not confirm the exact live delivery authorization');
      delivery.state='authorized';delivery.receipt=structuredClone(observed.deliveryAuthorization);
    });
  }
  // Reconcile actual terminal delivery from Warren separately from workflow
  // acceptance, including a successful workload whose delivery was withheld.
  observeDelivery(workflowId,operationId,runId,observed){
    requireThat(observed&&Object.hasOwn(observed,'deliveryAuthorization')&&Object.hasOwn(observed,'deliveryResult'),
      'Incomplete Warren terminal delivery observation');
    observed=Object.fromEntries(['id','projectId','deliveryMode','branch','state','deliveryAuthorization','deliveryResult']
      .map(key=>[key,observed?.[key]??null]));
    return this.change(workflowId,operationId,{kind:'observe-delivery',runId,observed},(state,admission)=>{
      const work=state.workloads.find(row=>row.runId===runId);
      requireThat(work&&observed?.id===runId&&observed.projectId===admission.warren.projectId
        && terminal.has(observed.state)&&observed.deliveryMode==='governed',
      'Terminal governed delivery observation does not match an associated workload');
      const delivery=work.delivery;
      let result;
      if(delivery&&observed.deliveryAuthorization){
        result=observeGovernedDelivery(observed,delivery.authorization);
      }else{
        const r=observed.deliveryResult;
        requireThat(observed.deliveryAuthorization===null&&r?.outcome==='withheld'
          && Number.isFinite(Date.parse(r.at))&&r.branch===observed.branch&&r.commit===null,
        'An unapproved workload cannot have delivered Git effects');
        result=structuredClone(r);
      }
      if(delivery){
        requireThat(delivery.result===null||identity(delivery.result)===identity(result),'Delivery result changed after retention');
        delivery.state='terminal';delivery.result=result;
      }else{
        requireThat(!work.withheldDelivery||identity(work.withheldDelivery)===identity(result),'Withheld delivery result changed after retention');
        work.withheldDelivery=result;
      }
    });
  }
  ended(workflowId, operationId, runId, execution) {
    return this.change(workflowId,operationId,{kind:'ended',runId,execution},state => {
      requireThat(state.active===runId && terminal.has(execution),'Terminal execution observation does not match the active workload');
      state.workloads.at(-1).execution=execution;state.active=null;
      state.phase=state.cancelled?'cancelled':'workload-ended';
    });
  }
  cancel(workflowId, operationId, human) {
    authority(human);
    return this.change(workflowId,operationId,{kind:'cancel',human},state => {
      state.cancelled=true;state.phase='cancelled';state.blocker='human cancellation';
      // An explicitly unsent reservation is safe to discard. A claimed or
      // legacy ambiguous submission must remain for reconciliation.
      if(state.pending?.submission==='reserved')state.pending=null;
    });
  }
  resume(workflowId, operationId, human) {
    authority(human);
    return this.change(workflowId,operationId,{kind:'resume',human},state => {
      requireThat(state.cancelled && !state.active && !state.pending,'Reconcile outstanding cancelled work before resume');
      state.cancelled=false;state.phase=state.workloads.length?'workload-ended':'admitted';state.blocker=null;
      state.resumeEpoch=(state.resumeEpoch??0)+1;
    });
  }
  // The caller observes a retained GateReeve journal event; this is a
  // versioned analytical association only, never an acceptance operation.
  correlate(workflowId, operationId, observed) {
    return this.change(workflowId,operationId,{kind:'correlate',observed},(state,admission)=>{
      this.insertCorrelation(workflowId,state,admission,observed);
    });
  }
  insertCorrelation(workflowId,state,admission,observed) {
    requireThat(exact(observed,['warrenRunId','storeId','storeKey','workflowRunId','eventId','jobId','attemptId','candidateSha','gateOutcome','deliveryOutcome'])
      && state.workloads.some(run=>run.runId===observed.warrenRunId)
      && observed.storeId===admission.preparation.authority.store.storeId
      && observed.storeKey===admission.preparation.authority.store.storeKey
      && observed.workflowRunId===admission.preparation.authority.runId
      && HASH.test(observed.eventId)
      && (observed.jobId===null||nonempty(observed.jobId))
      && (observed.attemptId===null||nonempty(observed.attemptId))
      && (observed.candidateSha===null||SHA.test(observed.candidateSha))
      && (observed.gateOutcome===null||['PASS','FAIL','UNAVAILABLE'].includes(observed.gateOutcome))
      && (observed.deliveryOutcome===null||['pending','succeeded','failed','unavailable'].includes(observed.deliveryOutcome)),
    'Correlation must identify an observed workload and the same authoritative store/workflow event');
    const row={schemaVersion:1,kind:'gatereeve-warren-correlation',workflowId,instanceId:admission.warren.instanceId,
      projectId:admission.warren.projectId,...observed};
    const prior=this.db.prepare('SELECT body FROM correlation WHERE workflow=? AND event_id=?').get(workflowId,observed.eventId);
    if(prior) requireThat(prior.body===canonical(row),'Correlation event identity already binds different facts');
    else this.db.prepare('INSERT INTO correlation VALUES (?,?,?)').run(workflowId,observed.eventId,canonical(row));
  }
  // The host checkpoint receiver validates the actual materialized SQLite
  // generation before calling this compare-and-publish operation. No agent
  // supplied result or telemetry can publish a generation directly.
  publishCheckpoint(workflowId,operationId,writer,prior,verified,correlations=[]) {
    return this.change(workflowId,operationId,{kind:'publish-checkpoint',writer,prior,verified,correlations},(state,admission)=>{
      requireThat(!state.cancelled&&state.active===writer.runId&&state.workloads.at(-1)?.requestId===writer.requestId,
        'Checkpoint writer is not the active authorized workload');
      requireThat(!state.workloads.at(-1)?.delivery,'Checkpoint is frozen for exact governed delivery');
      requireThat((state.checkpoint?.checkpointId??null)===prior,'Checkpoint generation changed concurrently');
      verifyGeneration(admission,verified);
      for(const [hash,archive] of Object.entries(state.checkpoint?.sourceArchives??{}))
        requireThat(verified.sourceArchives?.[hash]&&identity(verified.sourceArchives[hash])===identity(archive),
          'Checkpoint loses or changes retained candidate source archive');
      const priorHistory=state.checkpoint?.histories??{};
      for(const [id,history] of Object.entries(priorHistory))requireThat(
        verified.histories[id]?.length>=history.length&&history.every((hash,i)=>verified.histories[id][i]===hash),
        'Checkpoint rewrites retained workflow history');
      const run=admission.preparation.authority.runId, start=priorHistory[run]?.length??0;
      const suffix=verified.histories[run].slice(start);
      requireThat(correlations.length===suffix.length&&correlations.every((row,i)=>row.eventId===suffix[i]&&row.warrenRunId===writer.runId),
        'Host correlation does not cover the exact newly retained workflow events');
      for(const row of correlations)this.insertCorrelation(workflowId,state,admission,row);
      state.checkpoint={...verified,writer:structuredClone(writer)};
    });
  }
  // Host-only observation, never acceptance: retain concrete exact-head CI
  // facts before dispatching any resulting continuation.
  recordHostedCi(workflowId,operationId,observation){
    observation=structuredClone(observation);
    for(const run of observation.scope?.runs??[])delete run.observedAt;
    return this.change(workflowId,operationId,{kind:'record-hosted-ci',observation},(state,admission)=>{
      const work=state.workloads.at(-1),proof=work?.delivery?.proof;
      requireThat(!state.active&&!state.pending&&!state.cancelled&&work?.delivery?.result?.outcome==='delivered'
        &&observation?.kind==='warren-hosted-ci-observation'&&observation.workflowId===workflowId
        &&observation.checkpointId===proof.checkpointId&&observation.commit===proof.commit
        &&identity(observation.candidate)===identity(proof.candidate)&&observation.ready===false
        &&observation.pullRequest?.head===proof.commit&&observation.pullRequest.target===admission.preparation.source.target
        &&observation.pullRequest.state==='open'&&/^\d+$/u.test(observation.run)&&/^\d+$/u.test(observation.attempt),
      'Hosted CI observation does not bind the latest exact delivered candidate and PR');
      const rows=state.hostedCi??[];
      const prior=rows.find(item=>item.run===observation.run&&item.attempt===observation.attempt&&item.commit===observation.commit);
      // A completed attempt is immutable. Pending observations are not
      // recorded here, and cannot be used as a failure/remediation trigger.
      requireThat(observation.observed?.status==='completed','Retain only completed CI attempts');
      requireThat(!prior||identity(prior)===identity(observation),'Completed CI attempt changed after retention');
      if(!prior)state.hostedCi=[...rows,structuredClone(observation)];
    });
  }
  // The host retains the observed blocked draft independently of core
  // acceptance. It cannot be used as a delivery or readiness authorization.
  recordRuntimePin(workflowId,operationId,writer,pin){
    return this.change(workflowId,operationId,{kind:'record-runtime-pin',writer,pin},(state,admission)=>{
      const work=state.workloads.at(-1),expected=state.verification?.package;
      requireThat(!state.cancelled&&state.active===writer.runId&&work?.requestId===writer.requestId
        &&expected?.inventoryDigest&&pin.version===admission.package.version&&pin.digest===admission.package.digest
        &&pin.inventoryDigest===expected.inventoryDigest&&pin.files===expected.files
        &&typeof pin.packageRoot==='string'&&typeof pin.nodePath==='string',
      'Actual runtime pin differs from admitted package or active writer');
      requireThat(!work.runtimePin||identity(work.runtimePin)===identity(pin),'Runtime pin changed for active workload');
      work.runtimePin=structuredClone(pin);
    });
  }
  recordPullRequest(workflowId,operationId,runId,receipt){
    return this.change(workflowId,operationId,{kind:'record-pull-request',runId,receipt},(state,admission)=>{
      const work=state.workloads.find(row=>row.runId===runId),p=admission.preparation;
      requireThat(work?.delivery?.result?.outcome==='delivered'&&work===state.workloads.findLast(row=>row.delivery?.result?.outcome==='delivered')&&receipt?.head===work.delivery.result.commit
        &&receipt.target===p.source.target&&integer(receipt.number)&&receipt.number>0
        &&typeof receipt.url==='string'&&receipt.url.toLowerCase()==='https://github.com/'+p.repository+'/pull/'+receipt.number
        &&(!state.pullRequest||state.pullRequest.number===receipt.number),
      'Observed PR does not bind the exact governed delivered source and stable PR identity');
      state.pullRequest=structuredClone(receipt);
    });
  }
  recordTargetDrift(workflowId,operationId,receipt){
    return this.change(workflowId,operationId,{kind:'record-target-drift',receipt},(state,admission)=>{
      const work=state.workloads.at(-1),proof=work?.delivery?.proof;
      requireThat(!state.cancelled&&!state.active&&!state.pending&&work?.delivery?.result?.outcome==='delivered'
        &&receipt?.kind==='warren-target-drift-observation'&&receipt.workflowId===workflowId
        &&receipt.checkpointId===state.checkpoint?.checkpointId&&receipt.head===proof?.commit
        &&receipt.oldTarget===proof.target&&SHA.test(receipt.newTarget)&&receipt.newTarget!==receipt.oldTarget
        &&receipt.branch===admission.preparation.source.target&&!/^development(?:-|$)/u.test(receipt.branch)
        &&receipt.ancestry?.from===receipt.oldTarget&&receipt.ancestry.to===receipt.newTarget&&receipt.ancestry.ancestor===true,
      'Target drift receipt does not establish the exact protected forward refresh');
      state.targetDrifts=[...(state.targetDrifts??[]),structuredClone(receipt)];
    });
  }
  recordHandback(workflowId,operationId,receipt){
    return this.change(workflowId,operationId,{kind:'record-handback',receipt},state=>{
      requireThat(!state.active&&!state.pending&&!state.cancelled&&receipt?.checkpointId===state.checkpoint?.checkpointId
        &&receipt.runId===state.workloads.at(-1)?.runId&&Array.isArray(receipt.blockers)&&receipt.blockers.length&&receipt.blockers.every(nonempty),
      'Handback must name the exact stopped retained workflow');
      state.handback=structuredClone(receipt);
    });
  }
  clearHandback(workflowId,operationId,receipt){
    return this.change(workflowId,operationId,{kind:'clear-handback-after-core-ready',receipt},state=>{
      requireThat(!state.active&&!state.pending&&!state.cancelled&&state.checkpoint?.checkpointId===receipt?.checkpointId
        &&state.workloads.at(-1)?.delivery?.result?.commit===receipt.head&&HASH.test(receipt.readyEvent)
        &&(state.handback||state.blocker||state.blockedDraft)&&identity(state.handback??null)===identity(receipt.handback)
        &&(state.blocker??null)===receipt.blocker&&identity(state.blockedDraft??null)===identity(receipt.blockedDraft)&&state.revision===receipt.revision,
      'Clearing a handback requires the current exact core-ready generation');
      state.handback=null;state.blocker=null;state.blockedDraft=null;state.phase='workload-ended';
    });
  }
  recordBlockedDraft(workflowId,operationId,receipt){
    return this.change(workflowId,operationId,{kind:'record-blocked-draft',receipt},(state,admission)=>{
      const work=state.workloads.findLast(row=>row.delivery?.result?.outcome==='delivered'),proof=work?.delivery?.proof;
      requireThat(!state.cancelled&&!state.active&&!state.pending&&work?.delivery?.result?.outcome==='delivered'
        &&receipt?.kind==='warren-blocked-draft'&&receipt.workflowId===workflowId
        &&receipt.checkpointId===state.checkpoint?.checkpointId&&receipt.head===proof?.commit
        &&receipt.draft===true&&integer(receipt.pr)&&receipt.pr>0
        &&typeof receipt.url==='string'&&receipt.url.toLowerCase()==='https://github.com/'+admission.preparation.repository+'/pull/'+receipt.pr
        &&Array.isArray(receipt.blockers)&&receipt.blockers.length>0&&receipt.blockers.every(nonempty)&&HASH.test(receipt.bodyDigest),
      'Blocked draft receipt differs from the current exact delivered workflow');
      state.blockedDraft=structuredClone(receipt);
    });
  }
  // #212 R14: record what the host observed last. Re-observing the latest
  // set for a commit (including the coordinator-then-finalize pair of one
  // pass) records nothing; any other set appends, so green A, red B, green A
  // keeps all three and A is latest. The operation identity binds the set and
  // its position, so a recurring set is never mistaken for an old replay.
  recordLatestHostedSet(workflowId,observation){
    const set=hostedSetIdentity(observation);
    const recorded=this.status(workflowId).lifecycle.hostedSets??[];
    const latest=latestHostedSet({hostedSets:recorded},observation.commit);
    if(latest&&hostedSetIdentity(latest)===set)return {state:this.status(workflowId).lifecycle,replayed:true,unchanged:true};
    return this.recordHostedSet(workflowId,'ci-set-'+identity({set,position:recorded.length}).slice(7),observation);
  }
  recordHostedSet(workflowId,operationId,observation){
    observation=structuredClone(observation);
    for(const row of observation.scope?.runs??[])delete row.observedAt;
    return this.change(workflowId,operationId,{kind:'record-hosted-set',observation},(state,admission)=>{
      const proof=state.workloads.at(-1)?.delivery?.proof;
      requireThat(!state.active&&!state.pending&&!state.cancelled&&state.workloads.at(-1)?.delivery?.result?.outcome==='delivered'
        &&observation.kind==='warren-hosted-ci-set'&&observation.workflowId===workflowId
        &&observation.commit===proof.commit&&observation.checkpointId===proof.checkpointId
        &&identity(observation.candidate)===identity(proof.candidate)&&observation.pullRequest.head===proof.commit
        &&observation.pullRequest.target===admission.preparation.source.target&&observation.ready===false,
      'Full hosted CI observation differs from exact governed delivery');
      state.hostedSets=[...(state.hostedSets??[]),observation];
    });
  }
  // Trusted host only, after actual delivered terminal outcome. No live
  // workload owns this writer; the frozen proof stays in the delivery record.
  publishHostFinalCheckpoint(workflowId,operationId,prior,proof,verified,correlations=[]){
    return this.change(workflowId,operationId,{kind:'publish-host-final-checkpoint',prior,proof,verified,correlations},(state,admission)=>{
      const work=state.workloads.at(-1),delivery=work?.delivery;
      requireThat(!state.cancelled&&!state.active&&!state.pending&&work?.execution==='succeeded'
        &&delivery?.state==='terminal'&&delivery.result?.outcome==='delivered'
        &&identity(delivery.proof)===identity(proof)&&proof.commit===delivery.result.commit
        &&(state.checkpoint?.checkpointId===proof.checkpointId||state.hostFinalization?.handoff===proof.eventId),
      'Host final publication requires the current exact reaped delivered handoff');
      requireThat(state.checkpoint?.checkpointId===prior,'Host checkpoint generation changed concurrently');
      verifyGeneration(admission,verified);
      requireThat(identity(verified.sourceArchives??{})===identity(state.checkpoint.sourceArchives??{}),'Host finalization changed the retained source archive');
      const history=state.checkpoint.histories,run=admission.preparation.authority.runId;
      for(const [id,rows] of Object.entries(history))requireThat(
        id===run?verified.histories[id]?.length>=rows.length&&rows.every((hash,i)=>verified.histories[id][i]===hash)
          :identity(verified.histories[id])===identity(rows),'Host finalization rewrites authoritative history');
      requireThat(Object.keys(history).length===Object.keys(verified.histories).length,'Host finalization adds another workflow');
      const suffix=verified.histories[run].slice(history[run].length);
      requireThat(suffix.length>0&&correlations.length===suffix.length&&correlations.every((row,i)=>row.eventId===suffix[i]&&row.warrenRunId===work.runId),
        'Host finalization correlation does not cover the exact new authoritative events');
      for(const row of correlations)this.insertCorrelation(workflowId,state,admission,row);
      state.hostFinalization={handoff:proof.eventId,commit:proof.commit,runId:work.runId};
      state.checkpoint={...verified,writer:state.checkpoint.writer};
    });
  }
  seedCheckpoint(workflowId,operationId,verified) {
    return this.change(workflowId,operationId,{kind:'seed-checkpoint',verified},(state,admission)=>{
      requireThat(state.phase==='admitted'&&!state.cancelled&&!state.active&&!state.pending&&!state.checkpoint&&!state.workloads.length,
        'Initial generation must precede workload admission');
      verifyGeneration(admission,verified);
      state.checkpoint={...verified,writer:null};
    });
  }
}
