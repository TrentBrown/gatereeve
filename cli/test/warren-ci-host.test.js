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
  const calls=[],run=async(root,args)=>{calls.push({root,args});return 'ok'};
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
    {name:'Pilot tests',conclusion:'failure',steps:[{name:'Readiness marker',conclusion:'failure'}]}]}};
  assert.equal(matchesWarrenCiRemedy(failure,policy,'wf-fixture'),true);
  assert.equal(matchesWarrenCiRemedy(failure,policy,'other'),false);
  assert.equal(matchesWarrenCiRemedy(failure,{...policy,failedStep:'Other'},'wf-fixture'),false);
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,status:'in_progress'}},policy,'wf-fixture'),false);
  assert.equal(matchesWarrenCiRemedy({...failure,observed:{...failure.observed,conclusion:'cancelled'}},policy,'wf-fixture'),false);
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
