import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessWarrenCiAttempt } from '../../plugin-src/shared/resources/protocol/current/warren-ci-host.js';

const head='a'.repeat(40),candidate={repositories:[{alias:'app',head}]};
const passed={name:'tests',status:'completed',conclusion:'success',id:11,started_at:'2026-12-03T00:00:00Z',completed_at:'2026-12-03T00:01:00Z',html_url:'https://github.com/example/project/actions/runs/1/job/11'};
const observed={id:1,run_attempt:2,head_sha:head,head_branch:'topic',status:'completed',jobs:[passed]};
const args={repository:'example/project',alias:'app',candidate,run:1,attempt:2,branch:'topic',observed,requiredChecks:['tests'],
  receipts:[{repository:'app',purpose:'unit',ciCheck:'tests'}]};

test('only exact-head, exact-attempt, complete assessed CI jobs cover documented receipts',async()=>{
  const result=await assessWarrenCiAttempt(args);
  assert.equal(result.blocker,null);assert.equal(result.uncovered.length,0);
  const marked = { ...passed, id: 12, name: '[gr:perf] Measurements' };
  const green = await assessWarrenCiAttempt({ ...args, observed: { ...observed, jobs: [passed, marked] } });
  assert.equal(green.blocker, null);
  const failed = await assessWarrenCiAttempt({ ...args, observed: { ...observed, jobs: [passed, { ...marked, conclusion: 'failure' }] } });
  assert.match(failed.blocker, /did not succeed/);
  assert.equal(result.scope.runs[0].head,head);assert.equal(result.scope.runs[0].attempt,'2');
  await assert.rejects(assessWarrenCiAttempt({...args,observed:{...observed,head_sha:'b'.repeat(40)}}),/exact delivered head/);
  await assert.rejects(assessWarrenCiAttempt({...args,observed:{...observed,run_attempt:1}}),/exact delivered head/);
  await assert.rejects(assessWarrenCiAttempt({...args,observed:{...observed,head_branch:'other'}}),/exact delivered head/);
});
test('pending, missing, failed and unmapped checks never provide complete passing coverage',async()=>{
  const pending=await assessWarrenCiAttempt({...args,observed:{...observed,status:'in_progress'}});
  assert.match(pending.blocker,/not complete/);assert.equal(pending.uncovered.length,1);
  const missing=await assessWarrenCiAttempt({...args,observed:{...observed,jobs:[]}});
  assert.match(missing.blocker,/no CI checks/);
  const failed=await assessWarrenCiAttempt({...args,observed:{...observed,jobs:[{...passed,conclusion:'failure'}]}});
  assert.match(failed.blocker,/unsuccessful/);
  const extraFailed=await assessWarrenCiAttempt({...args,observed:{...observed,jobs:[passed,{...passed,name:'other',conclusion:'failure'}]}});
  assert.match(extraFailed.blocker,/did not succeed/);
  const unmapped=await assessWarrenCiAttempt({...args,receipts:[{repository:'app',purpose:'lint'},{repository:'other',purpose:'unit',ciCheck:'tests'}]});
  assert.equal(unmapped.blocker,null);assert.equal(unmapped.uncovered.length,2);
});

test('host publication uses exact scoped REST body update, refuses unrelated writes',async()=>{
  const {warrenPublicationGithub}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const calls=[],run=async(root,args)=>{calls.push({root,args});return args.includes('--json')?'{}':'ok'};
  const publish=warrenPublicationGithub('example/project',2,run);
  await publish('/repo',['pr','edit','2','--repo','example/project','--body','summary']);
  assert.deepEqual(calls[0].args,['api','--method','PATCH','repos/example/project/pulls/2','-f','body=summary']);
  await assert.rejects(publish('/repo',['pr','edit','3','--repo','example/project','--body','summary']),/exact delivered/);
  await assert.rejects(publish('/repo',['pr','merge','2']),/restricted/);
  await publish('/repo',['pr','view','2','--repo','example/project','--json','body']);
  assert.equal(calls.length,2);
});

test('only the exact pre-approved failed job and step can trigger a governed continuation',async()=>{
  const {matchesWarrenCiRemedy}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const policy={workflowId:'wf-fixture',failedJob:'Pilot tests',failedStep:'Readiness marker',remedy:'Add fixture marker'};
  const failure={outcome:'not-qualified',observed:{status:'completed',conclusion:'failure',jobs:[
    {name:'Pilot tests',status:'completed',conclusion:'failure',steps:[{name:'Readiness marker',status:'completed',conclusion:'failure'}]}]}};
  assert.equal(matchesWarrenCiRemedy(failure,policy,'wf-fixture'),true);
  assert.equal(matchesWarrenCiRemedy(failure,policy,'other'),false);
  assert.equal(matchesWarrenCiRemedy(failure,{...policy,failedStep:'Other'},'wf-fixture'),false);
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,status:'in_progress'}},policy,'wf-fixture'),false);
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,conclusion:'cancelled'}},policy,'wf-fixture'),false);
  const job=failure.observed.jobs[0];
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,jobs:[job,{...job,name:'Other tests'}]}},policy,'wf-fixture'),false);
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,jobs:[{...job,steps:[...job.steps,{name:'Other step',status:'completed',conclusion:'failure'}]}]}},policy,'wf-fixture'),false);
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,jobs:[job,{name:'Optional job',status:'completed',conclusion:'skipped',steps:[]}]}},policy,'wf-fixture'),true);

});

test('finalizer permits only same-repository deduplicated follow-up listing and creation',async()=>{
  const {warrenPublicationGithub}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {githubIssueTracker}=await import('../../plugin-src/shared/resources/protocol/current/github-issues.js');
  const marker='gatereeve-follow-up:'+'a'.repeat(64),body='Follow-up from PR #2\n<!-- '+marker+' -->';
  const calls=[];let created=false;
  const run=async(root,args)=>{calls.push(args);if(args[1]==='list')return JSON.stringify(created?[{number:7,url:'https://github.com/example/project/issues/7',body}]:[]);
    created=true;return 'https://github.com/example/project/issues/7'};
  const scoped=warrenPublicationGithub('example/project',2,run);
  const tracker=githubIssueTracker({hostCommand:args=>scoped('/repo',args)});
  assert.equal((await tracker.fileFollowUp({repository:'example/project',marker,title:'Fixture follow-up',body})).reused,false);
  assert.equal((await tracker.fileFollowUp({repository:'example/project',marker,title:'Fixture follow-up',body})).reused,true);
  assert.equal(calls.filter(args=>args[1]==='create').length,1);
  await assert.rejects(tracker.fileFollowUp({repository:'example/other',marker,title:'Wrong',body}),/admitted repository/);
  await assert.rejects(scoped('/repo',['issue','create','--repo','example/project','--title','Bad','--body','No marker']),/deduplicated/);
});

test('known file-existence checks can be replayed as exact safe same-tree receipts; arbitrary host commands cannot',async()=>{
  const {safeWarrenFileReceipt}=await import('../../plugin-src/shared/resources/protocol/current/warren-host-receipts.js');
  const candidate={repositories:[{alias:'app',head,files:[{path:'.marker',mode:'100644'},{path:'link',mode:'120000'}]}]};
  const receipt={repository:'app',purpose:'Marker exists',command:'test',args:['-f','.marker']};
  assert.deepEqual(safeWarrenFileReceipt(receipt,candidate),{...receipt,timeoutMs:10000});
  for(const bad of [{...receipt,command:'node'},{...receipt,args:['-f','../secret']},{...receipt,args:['-f','/etc/passwd']},
    {...receipt,args:['-f','link']},{...receipt,args:['-f','absent']},{...receipt,args:['-f','.marker','-o','-f','x']},
    {...receipt,repository:'other'}])assert.equal(safeWarrenFileReceipt(bad,candidate),null);
  const result=await assessWarrenCiAttempt({...args,candidate,receipts:[receipt]});
  assert.equal(result.uncovered[0].safeSameTreeCheck.command,'test');
});

test('restored host support uses exact mutually consistent captured workflow records, not arbitrary source',async t=>{
  const {restoreFrozenWarrenSupport}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {mkdtemp,realpath,rm,writeFile,readFile,symlink}=await import('node:fs/promises');
  const {join}=await import('node:path');const {tmpdir}=await import('node:os');
  const home=await realpath(await mkdtemp(join(tmpdir(),'warren-frozen-support-')));t.after(()=>rm(home,{recursive:true,force:true}));
  const supported={path:'scratchpad.md',hash:'sha256:'+'1'.repeat(64)},other={...supported,hash:'sha256:'+'2'.repeat(64)};
  const reports={r1:{input:'i1'},r2:{input:'i2'},i1:{support:[supported]},i2:{support:[supported]}};
  const store={json:async ref=>reports[ref.hash??ref],get:async()=>Buffer.from('exact host evidence\n')};
  const handoff={outcomes:[{id:'review',satisfied:true,reviews:[{hash:'r1'},{hash:'r2'}]}]};
  await writeFile(join(home,'scratchpad.md'),'old');
  await restoreFrozenWarrenSupport(store,handoff,home);
  assert.equal(await readFile(join(home,'scratchpad.md'),'utf8'),'exact host evidence\n');
  reports.i2={support:[other]};
  await assert.rejects(restoreFrozenWarrenSupport(store,handoff,home),/ambiguous/);
  reports.i2={support:[{...supported,path:'../source.js'}]};
  await assert.rejects(restoreFrozenWarrenSupport(store,handoff,home),/outside/);
  reports.i2={support:[supported]};await rm(join(home,'scratchpad.md'));await symlink('/etc/passwd',join(home,'scratchpad.md'));
  await assert.rejects(restoreFrozenWarrenSupport(store,handoff,home),/Unsafe/);
});

test('managed hosted FEATURE refuses a missing or misplaced required CI plan before review',async()=>{
  const {requireWarrenFeatureCiPlan}=await import('../../plugin-src/shared/resources/protocol/current/execution.js');
  const candidate={scope:'FEATURE',repositories:[{alias:'app',files:[{path:'.github/workflows/ci.yml'}]}]};
  assert.throws(()=>requireWarrenFeatureCiPlan({ciRequiredChecks:['test'],validation:{kind:'alternative'}},candidate),/nested configuration.validation/);
  assert.throws(()=>requireWarrenFeatureCiPlan({validation:{kind:'alternative',ciRequiredChecks:[]}},candidate),/nested/);
  assert.doesNotThrow(()=>requireWarrenFeatureCiPlan({validation:{kind:'alternative',ciRequiredChecks:['test']}},candidate));
  assert.doesNotThrow(()=>requireWarrenFeatureCiPlan({}, {...candidate,scope:'SLICE'}));
});

test('blocked handback updates only the exact existing PR, preserves human body and never claims readiness',async()=>{
  const {publishWarrenBlockedDraft,clearWarrenBlockedDraft,warrenBlockedBody}=await import('../../plugin-src/shared/resources/protocol/current/warren-ci-host.js');
  const workflowId='wf-'+'1'.repeat(32),repo='example/project',base='b'.repeat(40),proof={commit:head,branch:'topic',targetBranch:'main',target:base};
  const live={admission:{preparation:{repository:repo}},pr:{number:2,url:'https://github.com/example/project/pull/2',head,target:'main',state:'open'},
    lifecycle:{revision:3,checkpoint:{checkpointId:'sha256:'+'1'.repeat(64)}},proof,state:{goalReady:null}};
  const row={number:2,state:'open',merged:false,draft:false,body:'Original human description',head:{sha:head,ref:'topic',repo:{full_name:repo}},
    base:{sha:base,ref:'main',repo:{full_name:repo}}};
  const effects=[];
  const run=async(_root,args)=>{
    if(args[0]==='api'&&args.length===2)return JSON.stringify(row);
    effects.push(args);
    if(args[0]==='api'){assert.deepEqual(args.slice(0,5),['api','--method','PATCH','repos/'+repo+'/pulls/2','-f']);row.body=args[5].slice(5)}
    else {assert.deepEqual(args,['pr','ready','2','--repo',repo,'--undo']);row.draft=true}
    return '';
  };
  const options={workflowId,blockers:['Hosted CI failed required tests']},deps={observe:async()=>structuredClone(live),run};
  const receipt=await publishWarrenBlockedDraft(options,deps);
  assert.equal(receipt.draft,true);assert.equal(receipt.head,head);
  assert.match(row.body,/Original human description/);assert.match(row.body,/Hosted CI failed required tests/);
  assert.match(row.body,/not accepted/);assert.equal(effects.length,2);
  assert.deepEqual(await publishWarrenBlockedDraft(options,deps),receipt);
  assert.equal(effects.length,2,'exact retry must not add PR writes');
  row.head.sha=base;
  await assert.rejects(publishWarrenBlockedDraft(options,deps),/no longer matches/);
  assert.equal(effects.length,2);
  row.head.sha=head;
  live.state.goalReady={head};
  await assert.rejects(publishWarrenBlockedDraft(options,deps),/already ready/);
  assert.equal(effects.length,2);
  // Historical readiness is no longer current after the operator records
  // a durable, exact observed blocker. Preserve the prior history.
  live.lifecycle.workloads=[{runId:'run-delivered'}];
  live.lifecycle.handback={runId:'run-delivered',checkpointId:live.lifecycle.checkpoint.checkpointId,blockers:options.blockers};
  row.draft=false;
  assert.equal((await publishWarrenBlockedDraft(options,deps)).draft,true);
  assert.equal(effects.length,3);
  assert.deepEqual(live.state.goalReady,{head});
  live.state.goalReady=null;
  assert.equal(await clearWarrenBlockedDraft(options,deps),true);
  assert.equal(row.body.trim(),'Original human description');assert.equal(row.draft,true);
  assert.equal(await clearWarrenBlockedDraft(options,deps),false);
  // The marker was written, but converting the PR to draft failed before
  // a complete blockedDraft receipt could ever be retained.
  row.draft=false;
  live.lifecycle.blockedDraft=null;
  const failDraft=async(root,args)=>{if(args[0]==='pr')throw Error('draft conversion failed');return run(root,args)};
  await assert.rejects(publishWarrenBlockedDraft(options,{...deps,run:failDraft}),/draft conversion failed/);
  assert.match(row.body,/not accepted/);assert.equal(row.draft,false);
  live.lifecycle.handback=null; // a successful continuation reservation superseded it
  live.lifecycle.revision++;
  const nextHead='d'.repeat(40);live.pr.head=nextHead;live.proof.commit=nextHead;row.head.sha=nextHead;
  const {clearWarrenBlockedPresentation}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  assert.equal(await clearWarrenBlockedPresentation(options,opts=>clearWarrenBlockedDraft(opts,deps)),true);
  assert.equal(row.body.trim(),'Original human description');assert.equal(row.draft,false);
  const before=effects.length;assert.equal(await clearWarrenBlockedPresentation(options,opts=>clearWarrenBlockedDraft(opts,deps)),false);assert.equal(effects.length,before);
  assert.throws(()=>warrenBlockedBody('<!-- gatereeve-warren-blocked:'+workflowId+' -->',workflowId,'x'),/Ambiguous/);
});

test('host finalization freezes only earlier exact-source passing Verification assessed by both actual native reviewers',async()=>{
  const {frozenWarrenRunnerProofs}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {identity}=await import('../../plugin-src/shared/resources/protocol/current/contracts.js');
  const c={contract:'fixture',featureId:'feature',scope:'FEATURE',criteria:['R1'],requirements:[],repositories:[{alias:'app',head,
    target:'b'.repeat(40),identity:{path:'/workspace'},objectFormat:'sha1',baseFiles:[],files:[],targetFiles:[]}]};
  const ref=hash=>({hash}),rows={cur:c,prior:{...c},wrong:{...c,repositories:[{...c.repositories[0],head:'f'.repeat(40)}]},v:{gate:'verification',outcome:'PASS',input:ref('vi')},
    vi:{candidate:ref('prior'),environment:{path:'isolated'},consumed:[]},r1:{gate:'review',outcome:'PASS',input:ref('i1')},
    r2:{gate:'review',outcome:'PASS',input:ref('i2')},i1:{consumed:[ref('v')]},i2:{consumed:[ref('v')]}};
  const store={json:async r=>rows[r.hash],closure:async()=>{}};
  const pair=[{provider:'codex',status:'completed',results:[ref('r1')]},{provider:'claude-code',status:'completed',results:[ref('r2')]}];
  const state={candidate:ref('cur'),results:[ref('r1'),ref('r2'),ref('v')],boundaryReviewHistory:[
    {candidate:ref('wrong'),outcomes:pair},{candidate:ref('prior'),outcomes:pair}]};
  const called=[],qualify=async(r,old)=>{called.push([r.hash,old.hash]);return {provider:r.hash==='r1'?'codex':'claude-code',contextId:r.hash,outcome:'PASS'}};
  const frozen=await frozenWarrenRunnerProofs(store,{outcomes:[]},{state,candidate:c,qualify});
  assert.deepEqual(called,[['r1','prior'],['r2','prior']]);
  assert.equal(frozen.get('v'),identity({candidate:rows.vi.candidate,environment:rows.vi.environment}));
  rows.i2.consumed=[];
  assert.equal((await frozenWarrenRunnerProofs(store,{outcomes:[]},{state,candidate:c,qualify})).size,0);
  await assert.rejects(frozenWarrenRunnerProofs(store,{outcomes:[]},{state,candidate:c,qualify:async()=>{throw Error('Host receipt mismatch')}}),/mismatch/);
});

test('full exact-head CI union qualifies multiple workflows only when all jobs and external checks finish green',async()=>{
  const {assessWarrenCiSet}=await import('../../plugin-src/shared/resources/protocol/current/warren-ci-host.js');
  const first={run:'1',attempt:'2',observed:{...observed,conclusion:'success'}};
  const second={run:'2',attempt:'1',observed:{...observed,id:2,run_attempt:1,conclusion:'success',jobs:[{...passed,id:12,name:'lint'}]}};
  const params={...args,runs:[first,second],requiredChecks:['tests','lint'],receipts:[...args.receipts,{repository:'app',purpose:'lint',ciCheck:'lint'}],checks:{checks:[],statuses:[]}};
  const pass=await assessWarrenCiSet(params);
  assert.equal(pass.blocker,null);assert.equal(pass.scope.runs.length,2);assert.equal(pass.uncovered.length,0);
  const skipped={run:'3',attempt:'1',observed:{...observed,id:3,run_attempt:1,conclusion:'skipped',jobs:[{...passed,id:13,name:'optional',conclusion:'skipped'}]}};
  assert.equal((await assessWarrenCiSet({...params,runs:[first,second,skipped]})).blocker,null);

  const fail={...second,observed:{...second.observed,conclusion:'failure',jobs:[{...passed,id:12,name:'lint',conclusion:'failure'}]}};
  const blocked=await assessWarrenCiSet({...params,runs:[first,fail],requiredChecks:['tests']});
  assert.match(blocked.blocker,/failed/);assert.deepEqual(blocked.failed,[{run:'2',attempt:'1'}]);
  assert.match((await assessWarrenCiSet({...params,checks:{checks:[{id:99,name:'external',status:'queued'}],statuses:[]}})).blocker,/not complete/);
  assert.match((await assessWarrenCiSet({...params,checks:{checks:[],statuses:[{context:'external',state:'failure'}]}})).blocker,/failed/);
  assert.match((await assessWarrenCiSet({...params,runs:[first]})).blocker,/Required CI scope/);
});

test('explicit CI continuation rejects a stale failed attempt or incomplete inventory before any reservation',async()=>{
  const {continueWarrenAfterCi}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const workflowId='wf-fixture',warren={instanceId:'fixture',projectId:'fixture'},pkg={version:'fixture'};
  const host={config:{...warren,package:pkg},ledger:{
    status:()=>({admission:{warren,package:pkg},lifecycle:{}}),
    recordHostedCi:()=>assert.fail('stale observation must not be retained or dispatched')
  }};
  const old={commit:head,outcome:'not-qualified',blocker:'failed',observed:{
    status:'completed',conclusion:'failure',jobs:[{name:'tests',status:'completed',conclusion:'failure'}]}};
  const input={host,workflowId,requestId:'continue',run:1,attempt:1,remedy:'Fix fixture'};
  for(const current of [
    {commit:head,pending:false,failed:[]},
    {commit:head,pending:false,failed:[{run:'1',attempt:'2'}]},
    {commit:head,pending:true,failed:[{run:'1',attempt:'1'}]},
    {commit:'b'.repeat(40),pending:false,failed:[{run:'1',attempt:'1'}]}
  ])await assert.rejects(continueWarrenAfterCi(input,{observeAttempt:async()=>old,observeSet:async()=>current}),/not current on the complete exact-head inventory/);
});

test('hosted-set discovery reads the actual reviewed plan and refuses an inventory change during observation',async()=>{
  const {observeWarrenHostedSet,observeWarrenBlockedDelivery}=await import('../../plugin-src/shared/resources/protocol/current/warren-ci-host.js');
  const refs={review1:{hash:'r1'},review2:{hash:'r2'},verification:{hash:'v'},runner:{hash:'runner'},input:{hash:'input'}};
  const records={r1:{input:refs.input},r2:{input:refs.input},input:{consumed:[refs.verification]},
    v:{gate:'verification',runner:refs.runner,input:refs.input},runner:{validation:{ciRequiredChecks:['tests']},receipts:[{repository:'app',purpose:'Unit tests',ciCheck:'tests'}]}};
  const proof={branch:'topic',checkpointId:'checkpoint',runId:'run-fixture'};
  const pr={number:1,head,target:'main',state:'open'};
  const before={admission:{preparation:{repository:'example/project'}},store:{json:async ref=>records[ref.hash]},
    handoff:{outcomes:[{id:'review',reviews:[refs.review1,refs.review2]},{id:'verification',result:refs.verification}]},
    candidate,pr,proof,state:{candidate:{hash:'candidate'}},lifecycle:{revision:1}};
  let reads=0,changed=false,revision=1;
  const tracker={observeActionsRuns:async()=>{reads++;return [{run:'1',attempt:changed&&reads>1?'3':'2'}]},observeCommitChecks:async()=>({checks:[],statuses:[]})};
  const options={workflowId:'wf-fixture',tracker,fetchRun:async()=>({...observed,conclusion:'success'})};
  const observeDelivery=async()=>({...before,lifecycle:{revision}});
  const result=await observeWarrenHostedSet(options,{observeDelivery});
  assert.equal(result.blocker,null);assert.equal(result.rows.length,1);assert.equal(result.rows[0].attempt,'2');assert.equal(result.pullRequest.head,head);
  changed=true;reads=0;
  await assert.rejects(observeWarrenHostedSet(options,{observeDelivery}),/inventory changed during observation/);
  changed=false;reads=0;
  await assert.rejects(observeWarrenHostedSet(options,{observeDelivery:async()=>({...before,lifecycle:{revision:revision++}})}),/source changed during full hosted check observation/);
  await assert.rejects(observeWarrenBlockedDelivery({workflowId:'wf-fixture',ledger:{status:()=>({admission:{preparation:{},admissionId:'admit'},lifecycle:{verification:{admissionId:'admit'},workloads:[],active:null,pending:null}})},client:{run:()=>assert.fail('No observed delivery may be queried')}}),/No retained authorized delivered PR/);
});

test('automatic continuation rechecks the complete current failure policy before retaining or reserving',async()=>{
  const {continueWarrenAfterCi}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const workflowId='wf-fixture',warren={instanceId:'fixture',projectId:'fixture'},pkg={version:'fixture'};
  const host={config:{...warren,package:pkg},ledger:{status:()=>({admission:{warren,package:pkg},lifecycle:{}}),recordHostedCi:()=>assert.fail('Unknown late failure must not be retained or dispatched')}};
  const job={id:9,name:'Pilot tests',status:'completed',conclusion:'failure',steps:[{name:'Marker step',status:'completed',conclusion:'failure'}]};
  const observation={commit:head,outcome:'not-qualified',blocker:'failed',observed:{status:'completed',conclusion:'failure',jobs:[job]}};
  const policy={workflowId,failedJob:job.name,failedStep:job.steps[0].name,remedy:'Add marker'};
  const current={commit:head,pending:false,failed:[{run:'1',attempt:'1'}],rows:[{run:'1',attempt:'1',jobs:[job]}],checks:{checks:[{id:9,name:job.name,conclusion:'failure'},{id:10,name:job.name,conclusion:'failure'}],statuses:[]}};
  await assert.rejects(continueWarrenAfterCi({host,workflowId,requestId:'continue',run:1,attempt:1,remedy:policy.remedy,policy},
    {observeAttempt:async()=>observation,observeSet:async()=>current}),/not current on the complete exact-head inventory/);
});

test('host final Verification retries only a completed nonpassing operation, never a passing or unresolved one',async()=>{
  const {warrenFinalVerificationOperation}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const base='host-ci-'+'a'.repeat(64),events=[],objects={};
  const store={json:async ref=>objects[ref.hash]};
  const finish=(op,outcome)=>{const hash='sha256:'+(events.length+1).toString().repeat(64);objects[hash]={gate:'verification',outcome};
    events.push({type:'JOB_FINISHED',hash,operation:{id:op},payload:{results:[{hash}]}})};
  assert.equal(await warrenFinalVerificationOperation(store,events,base),base);
  finish(base,'UNAVAILABLE');const second=await warrenFinalVerificationOperation(store,events,base);
  assert.notEqual(second,base);
  assert.equal(await warrenFinalVerificationOperation(store,events,base),second);
  finish(second,'FAIL');const third=await warrenFinalVerificationOperation(store,events,base);
  assert.notEqual(third,second);assert.notEqual(third,base);
  finish(third,'PASS');assert.equal(await warrenFinalVerificationOperation(store,events,base),third);
});
// #212 R13: same candidate and CI runs (same base), but the retained PASS no
// longer applies to the live host execution context.
test('host final Verification re-runs a PASS that no longer applies to the host context, and replays one that still does',async()=>{
  const {warrenFinalVerificationOperation}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const base='host-ci-'+'b'.repeat(64),events=[],objects={},stale=new Set();
  const store={json:async ref=>objects[ref.hash]};
  const applicable=async result=>!stale.has(result.id);
  const finish=(op,outcome)=>{const hash='sha256:'+(events.length+1).toString().repeat(64);objects[hash]={id:hash,gate:'verification',outcome};
    events.push({type:'JOB_FINISHED',hash,operation:{id:op},payload:{results:[{hash}]}});return hash};
  const first=finish(base,'PASS');
  assert.equal(await warrenFinalVerificationOperation(store,events,base,applicable),base,'An applicable PASS replays');
  stale.add(first);
  const fresh=await warrenFinalVerificationOperation(store,events,base,applicable);
  assert.notEqual(fresh,base,'An inapplicable PASS gets a distinct operation identity');
  assert.equal(await warrenFinalVerificationOperation(store,events,base,applicable),fresh,'Until it runs, the same fresh identity');
  finish(fresh,'PASS');
  assert.equal(await warrenFinalVerificationOperation(store,events,base,applicable),fresh,'The fresh PASS replays while it applies');
  assert.equal(events.length,2,'History is kept');
  stale.delete(first);
  assert.equal(await warrenFinalVerificationOperation(store,events,base,applicable),base,'A context that returns makes the original PASS apply again');
});
