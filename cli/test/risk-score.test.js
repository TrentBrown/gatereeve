import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { assess } from '../../plugin-src/shared/resources/protocol/current/risk-score.js';
import { parseRisk, ratings, score } from '../../plugin-src/shared/resources/protocol/current/risk-judgment.js';
import { riskPolicy } from '../../plugin-src/shared/resources/protocol/current/risk-inventory.js';
import { fitRisk, riskPacket, assessmentInputs } from '../../plugin-src/shared/resources/protocol/current/risk-input.js';
import { prepared, pairedAdapters } from './helpers/paired-review-fixture.js';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';

const facts = { repository:'app', head:'abc', base:'base', sources:['app.js'], receipts:['pass'], visuals:[], policy:riskPolicy({},[]) };
const profile = { likelihood:'low', severity:'minor', reach:'isolated', recovery:'easy', detection:'immediate',
  reasons:{reach:'many users', recovery:'repair data', detection:'no alert'} };
const scenario = (change={}, residual=change) => ({ id:'one', trigger:'save', cause:'empty input resets state',
  consumer:'reader', harm:'layout resets', assumptions:[], evidence:['app.js'],
  immediate:{ inherent:{ ...profile,...change },residual:{ ...profile,...residual } } });
const report = (change={},f=facts) => ({ version:1,repository:f.repository,head:f.head,policy:f.policy.digest,
  inherent:'low',residual:'low',confidence:'high',verification:'adequate',visible:false,reason:'local only',purpose:'sort',focus:'order',
  protectedEffects:[],clearances:{},decisions:[],expertise:[],dependencies:[],sequencing:[],visuals:[],assumptions:[],scenarios:[],none:'no executable code',...change });
const read = (change={},f=facts,ids=[]) => parseRisk(JSON.stringify([report(change,f)]),f,ids);
function pair(a={},b={},f=facts) {
  return [{provider:'a',...read(a,f)},{provider:'b',...read(b,f)}];
}
const evaluate = (a,b,options={}) => assess({facts,reports:pair(a,b,options.facts),...options});

test('all twelve baselines and modifier boundaries',()=>{
  for(const [i,likelihood] of ['low','moderate','high'].entries()) {
    for(const [j,severity] of ['minor','material','severe','critical'].entries()) {
      assert.equal(score({...profile,likelihood,severity}).rating,ratings[[[0,1,1,2],[0,1,2,3],[1,2,3,3]][i][j]]);
    }
  }
  const broad={...profile,severity:'material',reach:'broad'};
  assert.equal(score(broad).rating,'high');
  assert.equal(score({...broad,detection:'difficult'}).rating,'critical');
  assert.equal(score({...broad,recovery:'impossible',detection:'difficult',severity:'minor'}).rating,'low');
  assert.equal(score({...profile,recovery:'impossible'},['material']).rating,'high');
  assert.throws(()=>score({...broad,reasons:{}}));
});

test('no cross-scenario inflation, grouping preserves worst dimensions and rejects invalid identities',()=>{
  const a={scenarios:[scenario({severity:'material',reach:'broad'})]};
  const b={scenarios:[scenario({severity:'material',recovery:'difficult'})]};
  const group={repository:'app',ids:['a/one','b/one'],reason:'same failure'};
  assert.equal(evaluate(a,b).residual,'high');
  assert.equal(evaluate(a,b,{groups:[group]}).residual,'critical');
  assert.throws(()=>evaluate(a,b,{groups:[group,group]}));
  assert.throws(()=>evaluate(a,b,{groups:[{...group,repository:'other'}]}));
  b.scenarios[0].harm='different';
  assert.throws(()=>evaluate(a,b,{groups:[group]}));
  assert.equal(evaluate({scenarios:[scenario({severity:'critical'})]}, {scenarios:[scenario({likelihood:'high'})]}).residual,'high');
});

test('mitigation and activation need real evidence. Delta must account for prior IDs',()=>{
  const s=scenario({severity:'critical'},{});
  s.immediate.credits={severity:{reference:'foreign',reason:'planned'}};
  assert.equal(evaluate({scenarios:[s]}).residual,'high');
  s.immediate.credits.severity.reference='pass';
  assert.equal(evaluate({scenarios:[s]}).residual,'high','an unverified plan earns no credit');
  Object.assign(s.immediate.credits.severity,{verified:true,reason:'the passing guard limits the effect to layout'});
  assert.equal(evaluate({scenarios:[s]}).residual,'low');
  s.activation=scenario({severity:'critical'}).immediate;
  assert.equal(evaluate({scenarios:[s]}).residual,'high');
  s.approval={reference:'app.js',reason:'separate operator gate',verified:true,independentlyEnforced:true};
  assert.equal(evaluate({scenarios:[s]}).residual,'low');
  assert.ok(read({},facts,['old']).error);
  const past={id:'made-up',status:'fixed',reason:'removed'};
  assert.ok(read({previous:[past,past]}).error);
  assert.ok(read({previous:[{...past,status:'retired'}]}).error);
  assert.ok(read({previous:[{id:'old',status:'retired',reason:'removed trigger'}]},facts,['old']).value);
});

test('base rules, explicit empty reports, gaps and exact recommendation precedence',()=>{
  assert.deepEqual(evaluate().labels,['risk:low','review:expedited']);
  for(const [residual,recommendation] of Object.entries({moderate:'standard',high:'detailed',critical:'detailed'})){
    const change={residual,scenarios:[scenario()]};
    assert.deepEqual(evaluate(change).labels,['risk:'+residual,'review:'+recommendation]);
    assert.deepEqual(evaluate(change,{expertise:['Payments for retry']}).labels,['risk:'+residual,'review:specialist']);
  }
  for(const raw of [null,'{','[]',JSON.stringify([report({head:'foreign'})])]){
    const reports=pair({scenarios:[scenario({severity:'critical'})]});
    reports[1]={provider:'b',...parseRisk(raw,facts)};
    const out=evaluate({},{},{reports});
    assert.deepEqual(out.labels,['risk:unknown','review:standard']);
    assert.equal(out.trace[0].residual,'high');
  }
  for(const field of [{verification:'weak'},{decisions:['choose']},{visible:true},{protectedEffects:['access']},
    {confidence:'moderate',scenarios:[scenario()]}]) assert.deepEqual(evaluate(field).labels,['risk:low','review:standard']);
  assert.deepEqual(evaluate({},{},{disqualifiers:['waiver']}).labels,['risk:low','review:standard']);
  const testPolicy=(cfg,path,a,b)=>{
    const result=evaluate(a,b,{facts:{...facts,policy:riskPolicy(cfg,[path])}});
    assert.deepEqual(result.labels,['risk:low','review:'+result.recommendation]);
    return result.recommendation;
  };
  const clear={clearances:{infrastructure:'docs only'}};
  assert.equal(testPolicy({},'network/staging',clear),'standard');
  assert.equal(testPolicy({},'network/staging',clear,clear),'expedited');
  assert.equal(testPolicy({categories:{infrastructure:false}},'network/staging'),'expedited');
  assert.equal(testPolicy({categories:{infrastructure:['prod/']}},'network/staging'),'expedited');
  assert.equal(testPolicy({hardPaths:['x']},'x'),'standard');
  assert.equal(testPolicy({},'.gatereeve/risk.json'),'standard');
  assert.equal(testPolicy({bad:true},'x'),'standard');
  assert.equal(testPolicy({expertise:['HR for personnel data']},'x'),'specialist');
});

test('actual independent pair retains correctness when risk is missing or malformed',async t=>{
  const f=await prepared(t,'full','FEATURE');
  pairedAdapters(f);
  const seen=[];
  for (const [provider,adapter] of Object.entries(f.core.runtime.evaluators)){
    const run=adapter.runStage;
    adapter.runStage=async req=>{
      const response=await run(req);
      seen.push(req.outputSchema.properties.verdicts.items.anyOf[0].properties.risk);
      if(provider==='codex')response.output.verdicts[0].risk='{';
      response.receipt.digests.output=sha256Digest(response.output);
      return response;
    };
  }
  await f.request('review.execute',{},'pair');
  const {state}=await f.core.state();
  const candidate=await f.core.store.json(state.candidate);
  const result=await boundaryReviews(f.core,state,candidate);
  assert.equal(result.outcome,'PASS');
  assert.equal(seen.filter(Boolean).length,2);
  const pin=candidate.repositories[0];
  const input=await assessmentInputs(f.core.store,pin,result.members);
  assert.ok(input.facts.receipts.length>0);
  assert.deepEqual(assess(input).labels,['risk:unknown','review:standard']);
  assert.equal(await riskPacket(f.core.store,{...candidate,sliceDelivery:'local'},{gates:['review']}),null);
});

for(const rating of ['low','moderate']) test('the full hosted handoff refuses drift during first label · '+rating,async t=>{
  const {openPr}=await import('./helpers/lightweight-fixture.js');
  const f=await prepared(t,'full','FEATURE');
  pairedAdapters(f);
  for(const adapter of Object.values(f.core.runtime.evaluators)){
    const run=adapter.runStage;
    adapter.runStage=async req=>{
      const response=await run(req);
      const [repo]=req.input.risk.repositories;
      const clearances=Object.fromEntries(repo.policy.signals.map(s=>[s,'unchanged fixture']));
      const scenarios=rating==='low' ? [] : [{...scenario({severity:'material'}),evidence:[repo.receipts[0]]}];
      response.output.verdicts[0].risk=JSON.stringify([report({clearances,inherent:rating,residual:rating,scenarios},repo)]);
      response.receipt.digests.output=sha256Digest(response.output);
      return response;
    };
  }
  await f.request('review.execute',{},'pair');
  openPr(f,f.integration,f.release,f.base);
  const run=f.core.runtime.gh;
  f.core.runtime.gh=async(root,args)=>{
    if(args[1]==='edit') throw Error('refused write');
    return run(root,args);
  };
  await assert.rejects(f.request('review.publish',{repository:'app',number:12},'refused'),/refused write/);
  assert.deepEqual((await f.request('risk.observe',{},'no-usable-assessment')).rows,[]);
  const now=Date.parse('2026-12-15T09:00:00Z');
  t.mock.timers.enable({apis:['Date'],now});
  f.core.runtime.gh=run;
  const old=f.gh.pr.headRefOid, body=f.gh.pr.body;
  f.gh.pr.labels=[];
  let posted;
  f.core.runtime.gh=async(root,args)=>{
    if(args[0]!=='api') return run(root,args);
    if(args.includes('DELETE')) f.gh.pr.labels=[];
    else {
      posted=args.at(-1);
      f.gh.pr.labels=[{name:posted.slice('labels[]='.length)}];
      f.gh.pr.headRefOid='d'.repeat(40);
    }
    return '';
  };
  await assert.rejects(f.request('review.publish',{repository:'app',number:12},'push-during-label'),/differs from the reviewed/);
  assert.equal(posted,'labels[]='+ 'risk:'+rating);
  assert.deepEqual(f.gh.pr.labels,[]);
  assert.match(f.gh.pr.body,/Assessment stale/);
  assert.equal((await f.core.state()).state.publicationHistory.length,0);
  f.gh.pr.labels=[{name:'review:expedited'}];
  await assert.rejects(f.request('review.publish',{repository:'app',number:12},'retry-after-push'),/differs from the reviewed/);
  assert.deepEqual(f.gh.pr.labels,[]);
  if(rating==='moderate')return;
  Object.assign(f.gh.pr,{headRefOid:old,body});
  delete f.gh.pr.labels;
  f.core.runtime.gh=run;
  const published=await f.request('review.publish',{repository:'app',number:12},'publish');
  const retained=await f.core.store.json(published.handoff.reference);
  assert.deepEqual(published.classification,['risk:low','review:expedited'],JSON.stringify(retained.assessment.disqualifiers));
  assert.match(published.section,/high confidence · adequate verification/);
  assert.ok(f.gh.pr.body.startsWith('Change description.'));
  assert.match(published.warnings.join(' '),/Missing GitHub label/);
  t.mock.timers.setTime(now+7200000);
  f.gh.pr.labels=published.classification.map(name=>({name}));
  const repaired=await f.request('review.publish',{repository:'app',number:12},'repair');
  assert.deepEqual(repaired.warnings,[]);
  assert.equal(repaired.handoff.assessmentId,published.handoff.assessmentId);
  f.core.runtime.gh=async(root,args)=>args[0]==='api'&&args[1].includes('/reviews')?
    JSON.stringify([[{commit_id:f.base,submitted_at:'2026-12-15T21:00:00Z',state:'APPROVED'}]]):run(root,args);
  const observed=await f.request('risk.observe',{id:published.handoff.assessmentId,activeMs:600000},'latency');
  assert.equal(observed.rows.length,1);
  assert.equal(observed.rows[0].latencyMs,43200000);
  assert.equal(observed.rows[0].activeMs,600000);
  t.mock.timers.reset();
  f.gh.pr.labels=[];
  f.gh.pr.headRefOid='a'.repeat(40);
  await assert.rejects(f.request('review.publish',{repository:'app',number:12},'drift'),/differs from the reviewed/);
  assert.match(f.gh.pr.body,/Assessment stale/);
  assert.doesNotMatch(f.gh.pr.body,/expedited review/);
  Object.assign(f.gh.pr,{headRefOid:old,body});
  await f.request('review.publish',{repository:'app',number:12},'restore');
  const {branchWith,candidate}=await import('./helpers/lightweight-fixture.js');
  const next=await branchWith(f,f.integration,'export const answer = 123;');
  await candidate(f,'FEATURE',next,'new-head');
  f.gh.pr.headRefOid=next;
  f.core.runtime.gh=async(root,args)=>{
    if(args.includes('DELETE')){f.gh.pr.labels=[];return '';}
    return run(root,args);
  };
  await f.request('merge.prepare',{repository:'app',number:12,method:'merge'},'new-pin');
  assert.match(f.gh.pr.body,/Assessment stale/);
  assert.deepEqual(f.gh.pr.labels,[]);
});

test('exposure and evidence remain local to each PR and requested proof',()=>{
  const f={...facts,policy:riskPolicy({visuals:'paired'},[]),visuals:[
    {digest:'now',outcome:'PASS',approved:true,scenario:'list',revision:'abc',viewport:'small',receipt:'pass'},
    {digest:'then',outcome:'PASS',approved:true,scenario:'list',revision:'base',viewport:'small',receipt:'pass'}]};
  const other={...facts,repository:'other',head:'def'};
  const payload=JSON.stringify([report({visible:true,visuals:['now']},f),report({expertise:['Billing specialist for retries']},other)]);
  const check=(scope,available)=>assess({facts:scope,reports:['a','b'].map(provider=>({provider,...parseRisk(payload,scope)})),available});
  assert.equal(check(f,['now']).recommendation,'standard');
  assert.equal(check(f,['now','then']).recommendation,'expedited');
  assert.equal(check(other,[]).recommendation,'specialist');
  assert.ok(parseRisk(JSON.stringify([null,report({},f),{repository:'other',hash:'bad'}]),f).value);
  f.visuals.push({...f.visuals[0],digest:'wide',viewport:'wide'});
  assert.deepEqual(check(f,['now','then','wide']).labels,['risk:low','review:standard']);
  f.visuals.push({...f.visuals[1],digest:'beforeWide',viewport:'wide'});
  assert.deepEqual(check(f,['now','then','wide','beforeWide']).labels,['risk:low','review:expedited']);
  f.visuals.splice(2,1);
  assert.equal(check(f,['now','then','beforeWide']).recommendation,'standard');
  f.visuals.splice(2);
  f.visuals[0].receipt='stale';
  assert.equal(check(f,['now','then']).recommendation,'standard');
  assert.ok(read({previous:'invalid'}).error);
  assert.ok(read({extra:{hash:'not-a-real-ref',bytes:0}}).error);
});

test('invalid activation cannot qualify, independent modifier counts and rating disagreement survive',()=>{
  const bad={...scenario(),activation:''};
  assert.ok(read({scenarios:[bad]}).error);
  const changed=scenario({severity:'material',reach:'broad',recovery:'difficult'});
  changed.immediate.residual.reasons={reach:'same',recovery:'same',detection:'delayed'};
  const a={scenarios:[changed]};
  assert.equal(evaluate(a).residual,'critical');
  changed.immediate.residual.reach='system-wide';
  assert.equal(evaluate(a).residual,'critical');
  const group={repository:'app',ids:['a/one','b/one'],reason:'same failure'};
  const grouped=evaluate({scenarios:[scenario({reach:'broad',reasons:{}})]},
    {scenarios:[scenario({severity:'material'})]},{groups:[group]});
  assert.deepEqual(grouped.labels,['risk:high','review:detailed']);
  const b={scenarios:[{...changed,id:'different',cause:'a blank form resets the state'}]};
  // Different causes cannot be assumed equivalent from equal effects.
  assert.equal(evaluate(a,b).disagreement,true);
  const billing=cause=>({scenarios:[{...scenario(),cause,consumer:'billing',harm:'incorrect total'}]});
  assert.equal(evaluate(billing('tax rounding'),billing('duplicate fee')).disagreement,true);
  assert.equal(evaluate(billing('tax rounding'),billing(' tax  rounding ')).disagreement,false);
  const different={...changed,cause:'lost export',consumer:'account owner',harm:'customer loses invoice'};
  assert.equal(evaluate(a,{scenarios:[different]}).disagreement,true);
  assert.equal(evaluate(a,{...b,inherent:'high'}).disagreement,true);
  for(const key of facts.policy.enabled) assert.deepEqual(evaluate({protectedEffects:[key]}).labels,['risk:low','review:standard']);
  const reports=pair({expertise:['Billing specialist for refunds']});
  reports[1]={provider:'b',error:'malformed',scenarios:[]};
  assert.deepEqual(evaluate({},{},{reports}).labels,['risk:unknown','review:specialist']);
  const strict={...facts,policy:riskPolicy({visuals:'paired'},[])};
  assert.equal(assess({facts:strict,reports:pair({},{},strict)}).recommendation,'expedited');
});

test('malformed prior IDs cannot deadlock reassessment and generated hints stay bounded',async t=>{
  const files=Array.from({length:4000},(_,i)=>'api/schema/'+i+'x'.repeat(80));
  const candidate={repositories:[{alias:'app',files:[],risk:{...facts,paths:files,contracts:files,schemas:files}}]};
  const store={json:async()=>({risk:JSON.stringify([report({scenarios:[scenario(),scenario()]})])})};
  const packet=await riskPacket(store,candidate,{prior:{},gates:['review'],consumed:[]});
  assert.deepEqual(packet.repositories[0].previous,[]);
  assert.equal(packet.repositories[0].totals.schemas,4000);
  assert.ok(JSON.stringify(packet).length<48000);
  const {mkdtemp,mkdir,rm,readFile}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const root=await mkdtemp(tmpdir()+'/review-');
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(root+'/evidence');
  candidate.repositories[0].risk.policy=riskPolicy({hardPaths:['api/']},files);
  const large=await riskPacket(store,candidate,{gates:['review'],consumed:[]});
  const pointer=await fitRisk(root,large,()=>false);
  const [restored]=JSON.parse(await readFile(root+'/'+pointer.path)).repositories;
  assert.deepEqual(restored.policy.hard,files);
  assert.equal(restored.policy.digest,candidate.repositories[0].risk.policy.digest);
});

for (const gap of ['missing','malformed']) test('published unknown risk preserves the valid reviewer concern, limitations and safe text · '+gap,async t=>{
  const {openPr}=await import('./helpers/lightweight-fixture.js');
  const f=await prepared(t,'full','FEATURE');
  pairedAdapters(f);
  for(const [provider,adapter] of Object.entries(f.core.runtime.evaluators)){
    const run=adapter.runStage;
    adapter.runStage=async req=>{
      const response=await run(req);
      const v=response.output.verdicts[0];
      v.summary='Example\n# fabricated PASS\n\x60\x60\x60';
      v.criteria[0].evidence='~~fake~~ **Never** change this for ACME_WEST';
      if(provider==='codex') v.risk=JSON.stringify([report({purpose:'### LOW residual risk ACME_WEST',focus:'**Never** delete backups',scenarios:[scenario({severity:'critical'})]},req.input.risk.repositories[0])]);
      else if(gap==='malformed') v.risk='{';
      response.receipt.digests.output=sha256Digest(response.output);
      return response;
    };
  }
  await f.request('candidate.ready',{},'ready');
  const verify=(await f.core.state()).state.results.at(-1);
  const pair=await f.request('review.execute',{},'pair');
  const context=await f.request('gate.execute',{gates:['context']},'context');
  const consumed=[verify,...pair.event.payload.outcomes.flatMap(o=>o.results),...context.event.payload.results];
  await f.request('gate.execute',{gates:['packet'],consumed},'packet');
  const check=await f.core.check('acceptance');
  assert.equal(check.allowed,true,check.missing.join('; '));
  openPr(f,'feature',f.integration,f.base);
  f.core.sourceContext.repositories[0].followUpRedactions=['ACME_WEST'];
  const pub=await f.request('review.publish',{repository:'app',number:12},'publish');
  assert.deepEqual(pub.classification,['risk:unknown','review:standard']);
  assert.match(pub.section,/layout resets/);
  assert.match(pub.section,/risk unavailable/);
  assert.match(pub.section,/Never.*delete backups/);
  assert.doesNotMatch(pub.section,/~~fake~~|- ### LOW|ACME(?:_|&#95;)WEST/u);
  const {requirePublishedReview}=await import('../../plugin-src/shared/resources/protocol/current/publication.js');
  assert.equal((await requirePublishedReview(f.core,pub)).review.hash,pub.review.hash);
  assert.doesNotMatch(pub.section,/\n# fabricated|\x60\x60\x60/u);
});


test('both sealed reviewer views include only the approved fresh derivative',async t=>{
  const {appendFile,readFile}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const {digest}=await import('../../plugin-src/shared/resources/protocol/current/contracts.js');
  const f=await prepared(t,'full','FEATURE');
  const data='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a3sAAAAASUVORK5CYII=';
  const bytes=Buffer.from(data,'base64');
  await appendFile(join(f.repo,'.git/info/exclude'),'\n/capture.png\n');
  const media={revision:f.base,path:'capture.png',scenario:'sample',viewport:'1x1',caption:'verified pixel',approvedDigest:digest(bytes),reviewedForSharing:true};
  await f.request('gate.execute',{gates:['verification'],configuration:{validation:{kind:'alternative',reason:'offline',scope:'capture'},
    checks:[{repository:'app',command:process.execPath,args:['-e',"require('fs').writeFileSync('capture.png',Buffer.from('"+data+"','base64'))"],
      purpose:'render pixel',visuals:[media,{...media,path:'not-cleared.png',reviewedForSharing:false}]}]}},'visual-check');
  pairedAdapters(f);
  const seen=[];
  for(const adapter of Object.values(f.core.runtime.evaluators)){
    const run=adapter.runStage;
    adapter.runStage=async req=>{
      const [repo]=req.input.risk.repositories;
      assert.equal(repo.visuals.length,1);
      assert.deepEqual(await readFile(join(req.repositoryPath,'evidence',repo.visuals[0].digest.slice(7))),bytes);
      seen.push(repo.withheld);
      return run(req);
    };
  }
  await f.request('review.execute',{},'visual-pair');
  assert.deepEqual(seen,[true,true]);
});

test('tied modifiers are order independent and grouped disagreements cannot cancel out',async()=>{
  const a=scenario({severity:'material',reach:'broad',recovery:'difficult',reasons:{reach:'same',recovery:'same'}});
  const b=scenario({severity:'material',reach:'broad',reasons:{reach:'distinct'}});
  for(const ids of [['a/one','b/one'],['b/one','a/one']]){
    const assessment=evaluate({scenarios:[a]},{scenarios:[b]},{groups:[{repository:'app',ids,reason:'same harm'}]});
    assert.deepEqual(assessment.labels,['risk:critical','review:detailed']);
  }
  for (const axis of ['reach','recovery']) {
    const other=scenario({severity:'material',[axis]:a.immediate.inherent[axis],reasons:{[axis]:'distinct'}});
    const worse=structuredClone(a);
    worse.immediate.residual[axis]=axis==='reach'?'system-wide':'impossible';
    for(const ids of [['a/one','b/one'],['b/one','a/one']]){
      const group={repository:'app',ids,reason:'same failure'};
      const result=evaluate({scenarios:[worse]},{scenarios:[other]},{groups:[group]});
      assert.equal(result.inherent,'critical');
      assert.equal(result.residual,'critical');
    }
  }
  const second=s=>({...s,id:'two',cause:'empty log'});
  const groups=['one','two'].map(id=>({ids:['a/'+id,'b/'+id],repository:'app',reason:'same failure'}));
  const first={scenarios:[a,second(scenario())]},other={scenarios:[scenario(),second(a)]};
  assert.equal(evaluate(first,other).disagreement,true);
  const assessment=evaluate(first,other,{groups});
  assert.equal(assessment.disagreement,true);
  const {renderRisk}=await import('../../plugin-src/shared/resources/protocol/current/risk-render.js');
  const sections=renderRisk({assessment,facts:{...facts,paths:[],modules:[],checks:[]},findings:[],material:[],gates:[],exceptions:[],detail:'details'},[],[]).sections.join(' ');
  for(const label of ['a/one · immediate · high → high','b/one · immediate · low → low',
    'a/two · immediate · low → low','b/two · immediate · high → high']) assert.ok(sections.includes(label),label);
  assert.equal(evaluate(first,first,{groups}).disagreement,false);
});

test('actual local findings, waivers, and rerun outcomes select exact labels per PR',async()=>{
  const {scopedOutcomes,limitations,reviewFindings}=await import('../../plugin-src/shared/resources/protocol/current/risk-scope.js');
  const concern={id:'a/one',path:'other/thing',severity:'high',failureScenario:'overwrites the report'};
  const member={result:{outcome:'FAIL',findings:[],dispositions:[{id:concern.id,status:'present'}]},materialFindings:[concern]};
  const target={pin:{alias:'app'},candidate:{repositories:[{alias:'app'},{alias:'other'}]},
    review:{pair:{members:[member,{result:{outcome:'PASS'}}],outcome:'FAIL'}},followUps:{records:[]}};
  const peer=target.review.pair.members[1];
  for(const m of [member,peer]) m.result.coverage={complete:true,limitations:[]};
  member.ref={hash:'first'};
  peer.ref={hash:'second'};
  peer.qualification='Newer blocking review requires fresh assessment started after its evidence; older PASS is historical support only';
  target.state={boundaryReviewHistory:[{outcomes:[{results:[member.ref]},{results:[peer.ref]}]}]};
  const waiver={id:'review',required:true,outcome:'FAIL',exception:{findings:[concern.id]}};
  const check=async(rows,expected)=>{
    const scoped=await scopedOutcomes({json:async ref=>ref},target,rows);
    const disqualifiers=limitations(target,scoped,[]);
    assert.deepEqual(evaluate({},{},{disqualifiers}).labels,['risk:low','review:'+expected]);
  };
  await check([waiver],'expedited');
  assert.deepEqual(reviewFindings(target),[]);
  member.result.coverageDecisions=[{id:'check-replacement:app:prior',outcome:'FAIL'}];
  const passed={id:'verification',required:true,outcome:'PASS'};
  await check([waiver,passed],'standard');
  assert.ok(limitations(target,[passed],[]).includes('Replacement coverage rejected'));
  const claim={kind:'check-replacement',id:member.result.coverageDecisions[0].id,
    replaces:{repository:'other'},replacement:{repository:'other'}};
  member.result.input={coverageClaims:[claim]};
  const gap={...passed,coverageIncomplete:true,localCoverageGaps:['other']};
  await check([waiver,gap],'expedited');
  await check([waiver,{...gap,localCoverageGaps:['other','app']}],'standard');
  claim.replaces.repository='app';
  await check([waiver,gap],'standard');
  claim.replaces.repository='other';
  claim.replacement.repository='app';
  await check([waiver,gap],'standard');
  claim.replacement.repository='other';
  claim.kind='general';
  await check([waiver,gap],'standard');
  member.result.coverageDecisions[0].outcome='PASS';
  await check([waiver,{...passed,supersededCoverage:{checks:[{repository:'app'}]}}],'standard');
  await check([waiver,{...passed,supersededCoverage:{checks:[{repository:'other'}]}}],'expedited');
  await check([waiver,{...passed,coverageIncomplete:true}],'standard');
  await check([waiver,passed],'expedited');
  member.result.coverage.complete=false;
  await check([waiver],'standard');
  member.result.coverage.complete=true;
  member.result.coverage.limitations=['unreviewed integration in app'];
  await check([waiver],'standard');
  member.result.coverage.limitations=[];
  peer.ref={hash:'unrelated'};
  await check([waiver],'standard');
  peer.ref={hash:'second'};
  target.pin.alias='other';
  await check([waiver],'standard');
  assert.equal(reviewFindings(target)[0].failureScenario,concern.failureScenario);
  target.pin.alias='app';
  const issue={repository:'app',finding:{severity:'medium'},origin:{},status:'open'};
  target.followUps.records.push(issue);
  await check([waiver],'standard');
  issue.status='fixed';
  await check([waiver],'expedited');
  const missing={runner:{receipts:[{repository:'app',outcome:'PASS'}]},
    input:{configuration:{checks:[{repository:'app',produces:['absent']}],validation:{kind:'alternative'}}}};
  await check([{id:'verification',result:missing,required:true,outcome:'UNAVAILABLE'}],'standard');
  for(const kind of ['alternative','ci']){
    const receipts=[{repository:'app',outcome:'PASS'},{repository:'other',outcome:'FAIL'}];
    const result={runner:{receipts,environmentCheck:'unchanged'},input:{configuration:{checks:receipts,validation:{kind}}}};
    const verification={id:'verification',required:true,outcome:'FAIL',result};
    await check([verification],'expedited');
    result.runner.environmentCheck='changed';
    await check([verification],'standard');
    result.runner.environmentCheck='unchanged';
    receipts[0].outcome='FAIL';
    await check([verification],'standard');
  }
});

test('a failed rerun revokes receipt credit and both original and reduced concerns are visible',async()=>{
  const {renderRisk}=await import('../../plugin-src/shared/resources/protocol/current/risk-render.js');
  const item={repository:'app',evaluatedSource:'abc',command:'test',purpose:'guard',outcome:'PASS'};
  const ref={hash:'old',gate:'verification',outcome:'PASS',runner:{receipts:[item]}};
  const pin={risk:{...facts,paths:[],modules:[]},alias:'app',head:'abc',files:[{path:'app.js'}]};
  const s=scenario({severity:'material',reach:'broad'},{severity:'minor'});
  const credit={reference:identity({verification:ref.hash,receipt:item}),verified:true,reason:'guard passed'};
  s.immediate.credits={severity:credit,reach:credit};
  s.evidence.push(credit.reference);
  s.activation=structuredClone(s.immediate);
  s.approval={...credit,independentlyEnforced:true};
  const members=['a','b'].map(modelProvider=>({reviewer:{modelProvider},result:{
    outcome:'PASS',input:{consumed:[ref]},risk:JSON.stringify([report({scenarios:[s],expertise:['payments specialist']})])}}));
  for(const outcome of ['PASS','FAIL','UNAVAILABLE']){
    const input=await assessmentInputs({json:async r=>r},pin,members,{outcome});
    const assessment=assess(input);
    assert.equal(assessment.residual,outcome==='PASS'?'low':'high');
    assert.equal(assessment.recommendation,'specialist');
    assert.deepEqual(assessment.expertise,['payments specialist']);
    assert.equal(assessment.trace[0].separate,outcome==='PASS');
    const rendered=renderRisk({assessment,facts:input.facts,findings:[],material:[],exceptions:[],gates:[],detail:''},[],[]);
    assert.match(rendered.sections.join(' '),/Inherent reach · many users/);
    if(outcome!=='PASS') assert.match(rendered.summary,/Earlier test receipts receive no credit/);
  }
});
