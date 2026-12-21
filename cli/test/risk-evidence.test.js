import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { assess } from '../../plugin-src/shared/resources/protocol/current/risk-score.js';
import { assessmentInputs } from '../../plugin-src/shared/resources/protocol/current/risk-input.js';
import { facts,scenario,report } from './helpers/risk-assessment.js';

test('only the failed guard can restore its own credit across same-head runs',async()=>{
  const {CurrentCore}=await import('../../plugin-src/shared/resources/protocol/current/core.js');
  const {localVerification}=await import('../../plugin-src/shared/resources/protocol/current/risk-scope.js');
  const candidate={authorization:{subject:'s'},criteria:['R1'],repositories:[{alias:'app'},{alias:'other'}]};
  const pin={risk:{...facts,paths:[],modules:[]},alias:'app',head:'abc',files:[{path:'app.js'}]};
  const guard={repository:'app',evaluatedSource:'abc',command:'test',args:['guard'],purpose:'check',outcome:'PASS'};
  const run=(hash,checks,outcome='PASS')=>({hash,gate:'verification',outcome,runner:{receipts:checks,environmentCheck:'unchanged'},
    input:{candidate,configuration:{checks,validation:{kind:checks.length?'alternative':'ci'}}}});
  const reviewed=run('reviewed',[guard]);
  const proof={reference:identity({verification:reviewed.hash,receipt:guard}),verified:true,reason:'guard passed'};
  const s=scenario({severity:'material',reach:'broad'},{severity:'minor'});
  s.immediate.credits={severity:proof,reach:proof};
  s.activation=structuredClone(s.immediate);
  s.approval={...proof,independentlyEnforced:true};
  s.evidence.push(proof.reference);
  const members=['a','b'].map(modelProvider=>({reviewer:{modelProvider},result:{outcome:'PASS',
    input:{consumed:[reviewed]},risk:JSON.stringify([report({scenarios:[s]})])}}));
  const core={store:{json:async ref=>ref},currentResult:async ref=>ref},results=[];
  const step=async(result,expected)=>{
    results.push(result);
    const localCoverage={};
    try {await CurrentCore.prototype.verificationCoverage.call(core,candidate,{results},new Map(),{localCoverage,supersede:true});}
    catch(error){assert.match(error.message,/uncovered prior behavior/);}
    const row=await localVerification(core.store,{id:'verification',result,outcome:result.outcome,
      unverifiedLocalChecks:localCoverage.unverified,localCoverageGaps:localCoverage.repositories},pin.alias);
    const input=await assessmentInputs(core.store,pin,members,row);
    const rated=assess(input);
    assert.deepEqual([rated.residual,rated.trace[0].separate],expected,result.hash);
    assert.deepEqual(input.facts.receipts,expected[1]?[proof.reference]:[],result.hash);
  };
  await step(reviewed,['low',true]);
  await step(run('other only',[{...guard,repository:'other',outcome:'FAIL'}],'FAIL'),['low',true]);
  await step(run('failed guard',[{...guard,outcome:'FAIL'}],'FAIL'),['high',false]);
  await step(run('CI only',[]),['high',false]);
  await step(run('different command',[{...guard,args:['other']}]),['high',false]);
  await step(run('repaired guard',[guard]),['low',true]);
});

test('removed source grounds a risk and specialist request but cannot prove a live guard',async()=>{
  const path='retired-adapter.js';
  const pin={risk:{...facts,paths:[path]},alias:'app',head:'abc',files:[{path:'app.js'}],baseFiles:[{path}]};
  const proof={reference:path,reason:'removed',verified:true};
  const s={...scenario({severity:'material',reach:'broad'},{severity:'minor'}),evidence:[path]};
  s.immediate.credits={severity:proof,reach:proof};
  s.activation=structuredClone(s.immediate);
  s.approval={...proof,independentlyEnforced:true};
  const rate=async()=>assess(await assessmentInputs({},pin,['a','b'].map(modelProvider=>({reviewer:{modelProvider},
    result:{outcome:'PASS',risk:JSON.stringify([modelProvider==='a'?report({scenarios:[s],expertise:['compatibility specialist']}):report()])}}))));
  const result=await rate();
  assert.deepEqual(result.labels,['risk:high','review:specialist']);
  assert.equal(result.trace[0].separate,false);
  s.evidence=['missing.js'];
  assert.deepEqual((await rate()).labels,['risk:unknown','review:standard']);
});

test('one review finding and its follow-up share a visible entry without collapsing unrelated records',async()=>{
  const {summaryFindings}=await import('../../plugin-src/shared/resources/protocol/current/risk-scope.js');
  const {renderRisk}=await import('../../plugin-src/shared/resources/protocol/current/risk-render.js');
  const failureScenario='An export is skipped';
  const finding={severity:'medium',id:'a/item',failureScenario};
  const row={id:'ticket1',repository:'app',status:'open',finding,origin:{findingId:finding.id,result:'prior'},reports:['prior','now']};
  const target={pin:{alias:'app'},candidate:{repositories:[{alias:'app'}]},followUps:{records:[row]},
    review:{pair:{members:[{ref:{hash:'now'},result:{findings:[finding]}}]}}};
  const visible=()=>renderRisk({assessment:assess({facts,reports:[]}),facts:{...facts,modules:[],checks:[],paths:[]},exceptions:[],gates:[],
    ...summaryFindings(target)},[],[]).summary;
  assert.equal(visible().split(failureScenario).length-1,1);
  assert.match(visible(),/follow-up open/);
  assert.equal(finding.followUp,undefined);
  target.followUps.records.push({...row,id:'ticket2',reports:['unrelated']});
  assert.equal(visible().split(failureScenario).length-1,2);
});

const member=(modelProvider,risk,consumed=[])=>({reviewer:{modelProvider},result:{
  outcome:'PASS',input:{consumed},risk:JSON.stringify([risk])}});
const store={json:async value=>value};
const pinned={risk:{...facts,paths:[],modules:[]},alias:'app',head:'abc',base:'base',files:[{path:'app.js'}]};
const packet=input=>({assessment:assess(input),facts:input.facts,verdict:'PASS',findings:[],material:[],exceptions:[],gates:[]});

test('pinned symlink changes support scenarios without granting mitigation or independent approval',async()=>{
  const link={path:'compat',entryKind:'symlink',mode:'120000'};
  const proof={reference:link.path,reason:'points at adapter',verified:true};
  const s={...scenario({severity:'material',reach:'broad'},{severity:'minor'}),evidence:[link.path]};
  s.immediate.credits={severity:proof,reach:proof};
  s.activation=structuredClone(s.immediate);
  s.approval={...proof,independentlyEnforced:true};
  const pair=[member('a',report({scenarios:[s],expertise:['migration specialist']})),member('b',report())];
  for (const [files,baseFiles] of [[[link],[]],[[],[link]],[[link],[link]],[[link],[{path:link.path}]]]) {
    const input=await assessmentInputs(store,{...pinned,files,baseFiles},pair);
    const result=assess(input);
    assert.deepEqual(result.labels,['risk:high','review:specialist']);
    assert.equal(result.trace[0].separate,false);
  }
  s.evidence=['outside'];
  assert.equal(assess(await assessmentInputs(store,{...pinned,files:[link]},
    [member('a',report({scenarios:[s]})),pair[1]])).residual,'unknown');
});

test('a calculation with no scenarios needs two explicit independent empty judgments for low',async()=>{
  const {renderRisk}=await import('../../plugin-src/shared/resources/protocol/current/risk-render.js');
  const valid=member('a',report()),missing={reviewer:{modelProvider:'b'},result:{outcome:'PASS'}};
  for(const members of [[],[valid],[missing,missing],[valid,missing],[valid,valid],[valid,member('b',report({none:''}))]]){
    const row=packet(await assessmentInputs(store,pinned,members));
    assert.equal(row.assessment.calculated,'unknown');
    assert.doesNotMatch(renderRisk(row,[],[]).sections.join(' '),/calculated low/);
  }
  const score=async members=>assess(await assessmentInputs(store,pinned,members));
  assert.equal((await score([valid,member('b',report())])).calculated,'low');
  const partial=await score([member('a',report({scenarios:[scenario({severity:'critical'})]})),missing]);
  assert.deepEqual([partial.residual,partial.calculated],['unknown','high']);
});

test('publication combines reviewed local proof in either order without lending it to the peer',async()=>{
  const media={hash:identity('image')};
  const capture={revision:'abc',approved:true,repository:'app',outcome:'PASS',digest:media.hash,media,type:'png'};
  const visuals=[{...capture,caption:'first'},{...capture,caption:'second'}];
  const item={repository:'app',evaluatedSource:'abc',command:'test',purpose:'render',outcome:'PASS',visuals};
  const check={hash:'one',gate:'verification',outcome:'PASS',runner:{receipts:[item,{...item,repository:'other'}]}};
  const id=identity({verification:check.hash,receipt:item});
  const seen=member('b',report({visible:true,visuals:[media.hash]}),[check]);
  const missing={reviewer:{modelProvider:'a'},result:{outcome:'UNAVAILABLE'}};
  const read=members=>assessmentInputs(store,pinned,members);
  const expected=(await read([seen,missing])).facts;
  assert.deepEqual((await read([missing,seen])).facts,expected);
  assert.deepEqual(expected.receipts,[id]);
  assert.deepEqual(expected.visuals.map(v=>v.caption),['first','second']);
  const partial=await read([member('a',report({scenarios:[{...scenario(),evidence:[id]}]})),seen]);
  assert.ok(partial.reports[0].error);
  assert.equal(assess(partial).residual,'unknown');
  const second={...check,hash:'two',runner:{receipts:[{...item,command:'extra',visuals:[{withheld:true}]}]}};
  const both=member('a',report(),[check,second]);
  const merged=(await read([seen,both])).facts;
  assert.deepEqual(merged,(await read([both,seen])).facts);
  assert.equal(merged.receipts.length,2);
  assert.equal(merged.checks.length,2);
  assert.deepEqual(merged.visuals,expected.visuals);
  assert.ok(merged.withheld);
  const failed=await assessmentInputs(store,pinned,[missing,seen],{outcome:'FAIL'});
  assert.deepEqual(failed.facts.historicalReceipts,[id]);
  assert.deepEqual(failed.facts.receipts,[]);
});

test('final handoff links new symlinks at head and deleted ones at base even with a missing first provider',async()=>{
  const {finalHandoff}=await import('../../plugin-src/shared/resources/protocol/current/final-handoff.js');
  const {renderRisk}=await import('../../plugin-src/shared/resources/protocol/current/risk-render.js');
  const state={runId:'run',eventCount:1,candidate:{hash:identity('candidate')}};
  const core={store,state:async()=>({state}),check:async()=>({...state,allowed:false,outcomes:[]})};
  const link=path=>({path,entryKind:'symlink',mode:'120000'});
  const pin={...pinned,files:[link('new')],baseFiles:[link('old')],risk:{...pinned.risk,paths:['old','new']}};
  const item={repository:'app',evaluatedSource:'abc',command:'test',purpose:'compat',outcome:'PASS'};
  const check={hash:'one',gate:'verification',outcome:'PASS',runner:{receipts:[item]}};
  const missing={reviewer:{modelProvider:'a'},result:{outcome:'UNAVAILABLE'}};
  const view=member('b',report({scenarios:[{...scenario(),evidence:['old','new']}],expertise:['migration specialist']}),[check]);
  const review={result:{outcome:'UNAVAILABLE'},pair:{members:[missing,view],outcome:'UNAVAILABLE'}};
  const target={pin,state,review,ownerRepo:'org/project',repository:{},section:'summary',followUps:{records:[]},candidate:{repositories:[pin]}};
  const {report:row}=await finalHandoff(core,target);
  assert.deepEqual(row.removed,['old']);
  assert.deepEqual(row.assessment.labels,['risk:unknown','review:specialist']);
  assert.deepEqual(row.subject.verification,[identity({verification:check.hash,receipt:item})]);
  const sections=renderRisk(row,[],[]).sections.join(' ');
  assert.ok(sections.includes('/blob/base/old'));
  assert.ok(sections.includes('/blob/abc/new'));
  assert.ok(sections.includes('PASS · compat'));
});

const guard = {repository:'app',evaluatedSource:'abc',command:'node',args:['guard'],purpose:'test',outcome:'PASS'};
const sibling = {...guard,repository:'other'};
const health = (repository,outcome) => ({repository,purpose:'code-health',command:'wrapper',outcome,stdout:{verdict:outcome}});
const candidate = {authorization:{subject:'s'},criteria:['R1'],repositories:[pinned,{alias:'other'}]};
function verification(receipts,outcome,checks=receipts) {
  return {hash:identity([receipts,outcome]),gate:'verification',outcome,runner:{receipts,environmentCheck:'unchanged'},
    input:{candidate,configuration:{checks,validation:{kind:'alternative'}}}};
}

async function guardAssessment(current,history=[]) {
  const {CurrentCore}=await import('../../plugin-src/shared/resources/protocol/current/core.js');
  const {localVerification}=await import('../../plugin-src/shared/resources/protocol/current/risk-scope.js');
  const reviewed=verification([guard],'PASS');
  const proof={reference:identity({verification:reviewed.hash,receipt:guard}),verified:true,reason:'guard passed'};
  const s=scenario({severity:'material',reach:'broad'},{severity:'minor'});
  s.immediate.credits={severity:proof,reach:proof};
  s.activation=structuredClone(s.immediate);
  s.approval={...proof,independentlyEnforced:true};
  s.evidence.push(proof.reference);
  const members=['a','b'].map(provider=>member(provider,report({scenarios:[s]}),[reviewed]));
  const localCoverage={};
  const coverage=CurrentCore.prototype.verificationCoverage.call({store,currentResult:async ref=>ref},
    candidate,{results:[reviewed,...history,current]},new Map(),{localCoverage,supersede:true});
  if(current.outcome==='PASS') await coverage;
  else await assert.rejects(coverage,/uncovered prior behavior/);
  const row=await localVerification(store,{id:'verification',result:current,outcome:current.outcome,
    unverifiedLocalChecks:localCoverage.unverified,localCoverageGaps:localCoverage.repositories},'app');
  const input=await assessmentInputs(store,pinned,members,row);
  const rated=assess(input);
  return [rated.residual,rated.trace[0].separate,input.facts.receipts,proof.reference];
}

test('#308 sibling failures and missing checks preserve local evidence and independent health',async()=>{
  const {consumedCodeHealth}=await import('../../plugin-src/shared/resources/protocol/current/code-health.js');
  const {localFacts}=await import('../../plugin-src/shared/resources/protocol/current/risk-input.js');
  const evidence={...store,get:async value=>Buffer.from(JSON.stringify(value))};
  for(const status of ['FAIL','PASS','UNAVAILABLE']) {
    const checks=[guard,health('app',status),sibling,health('other','PASS')];
    for(const other of ['PASS','FAIL','UNAVAILABLE',null]) {
      const receipts=checks.flatMap(item=>item!==sibling?[item]:other?[{...item,outcome:other}]:[]);
      const current=verification(receipts,other??'UNAVAILABLE',checks);
      const [rating,separate,ids,reference]=await guardAssessment(current);
      assert.deepEqual([rating,separate,ids],['low',true,[reference]],status+'/'+other);
      const local=await localFacts(store,pinned,[current]);
      assert.deepEqual(local.receipts,[identity({verification:current.hash,receipt:guard})]);
      assert.equal(local.checks.length,1);
      const result=await consumedCodeHealth(evidence,[current],['app','other']);
      assert.deepEqual(result.repositories,[{alias:'app',outcome:status},{alias:'other',outcome:'PASS'}]);
    }
  }
});

test('#308 local failure, missing or mismatched tests and global errors still deny credit',async()=>{
  const failed={...sibling,outcome:'FAIL'}, otherTest={...guard,args:['unrelated']};
  const checks=[guard,otherTest,health('app','PASS'),sibling];
  for(const local of [[{...guard,outcome:'FAIL'},otherTest],[otherTest],[otherTest,otherTest],[guard,otherTest]]) {
    const current=verification([...local,health('app','PASS'),failed],'FAIL',checks);
    if(local[0]===guard) current.runner.environmentCheck='changed';
    assert.deepEqual((await guardAssessment(current)).slice(0,3),['high',false,[]]);
  }
  const {localFacts}=await import('../../plugin-src/shared/resources/protocol/current/risk-input.js');
  assert.deepEqual((await localFacts(store,pinned,[verification([{...guard,evaluatedSource:'old'}],'PASS')])).receipts,[]);
});

test('#309 category explanations preserve both reports and specialist labels in either order',async()=>{
  const {riskPolicy}=await import('../../plugin-src/shared/resources/protocol/current/risk-inventory.js');
  for(const name of ['navigation','hash','bytes']) {
    const policy=riskPolicy({categories:{[name]:['app.js']}},['app.js']);
    assert.deepEqual(policy.signals,[name]);
    const pin={...pinned,risk:{...pinned.risk,policy}};
    const view=(provider,why,expertise=[])=>member(provider,report({clearances:{[name]:why},expertise},pin.risk));
    const a=view('a','No schema writes',['migration specialist']), b=view('b','Display only');
    for(const pair of [[a,b],[b,a]]) {
      const result=assess(await assessmentInputs(store,pin,pair));
      assert.deepEqual(result.labels,['risk:low','review:specialist'],name);
      assert.deepEqual(result.expertise,['migration specialist']);
      assert.deepEqual(Object.fromEntries(result.reports.map(r=>[r.provider,r.value.clearances[name]])),
        {a:'No schema writes',b:'Display only'});
    }
  }
});

test('#309 malformed clearances and reference fields outside the direct clearance map remain invalid',async()=>{
  const {parseRisk}=await import('../../plugin-src/shared/resources/protocol/current/risk-judgment.js');
  const ref={hash:identity('evidence'),bytes:5};
  for(const key of ['hash','bytes','navigation']) {
    for(const value of [ref,42,[],null,' ','x'.repeat(1201)]) {
      assert.ok(parseRisk(JSON.stringify([report({clearances:{[key]:value}})]),facts).error);
    }
  }
  for(const extra of [ref,{extra:ref},{extra:{clearances:{hash:'nested'}}},{bytes:'text'},{clearances:{constructor:'blocked'}}])
    assert.ok(parseRisk(JSON.stringify([report(extra)]),facts).error);
});


test('#308 missing guard stays revoked across an unrelated pass until its own rerun',async()=>{
  const healthOnly=health('app','PASS');
  const unrelated=verification([{...guard,args:['other']}],'PASS');
  const missing=verification([healthOnly],'UNAVAILABLE',[guard,healthOnly]);
  assert.deepEqual((await guardAssessment(unrelated,[missing])).slice(0,3),['high',false,[]]);
  const stale=verification([{...guard,evaluatedSource:'old'}],'PASS');
  assert.deepEqual((await guardAssessment(unrelated,[missing,stale])).slice(0,3),['high',false,[]]);
  const restored=await guardAssessment(verification([guard],'PASS'),[missing,unrelated]);
  assert.deepEqual(restored.slice(0,3),['low',true,[restored[3]]]);
});
