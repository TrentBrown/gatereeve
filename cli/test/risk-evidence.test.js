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
