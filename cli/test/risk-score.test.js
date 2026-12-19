import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256Digest } from '../../plugin-src/shared/resources/protocol/agent-workflow.js';
import { assess } from '../../plugin-src/shared/resources/protocol/current/risk-score.js';
import { parseRisk, ratings, score } from '../../plugin-src/shared/resources/protocol/current/risk-judgment.js';
import { riskPolicy } from '../../plugin-src/shared/resources/protocol/current/risk-inventory.js';
import { riskPacket, assessmentInputs } from '../../plugin-src/shared/resources/protocol/current/risk-input.js';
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
  assert.ok(read({previous:[{id:'old',status:'retired',reason:'removed trigger'}]},facts,['old']).value);
});

test('base rules, explicit empty reports, gaps and exact recommendation precedence',()=>{
  assert.deepEqual(evaluate().labels,['risk:low','review:expedited']);
  for(const [residual,recommendation] of Object.entries({moderate:'standard',high:'detailed',critical:'detailed'})){
    const change={residual,scenarios:[scenario()]};
    assert.equal(evaluate(change).recommendation,recommendation);
    assert.equal(evaluate(change,{expertise:['Payments for retry']}).recommendation,'specialist');
  }
  for(const raw of [null,'{','[]',JSON.stringify([report({head:'foreign'})])]){
    const reports=pair({scenarios:[scenario({severity:'critical'})]});
    reports[1]={provider:'b',...parseRisk(raw,facts)};
    const out=evaluate({},{},{reports});
    assert.deepEqual(out.labels,['risk:unknown','review:standard']);
    assert.equal(out.trace[0].residual,'high');
  }
  for(const field of [{verification:'weak'},{decisions:['choose']},{visible:true},{protectedEffects:['access']},
    {confidence:'moderate',scenarios:[scenario()]}]) assert.equal(evaluate(field).recommendation,'standard');
  assert.equal(evaluate({},{},{disqualifiers:['waiver']}).recommendation,'standard');
  const testPolicy=(cfg,path,a,b)=>evaluate(a,b,{facts:{...facts,policy:riskPolicy(cfg,[path])}}).recommendation;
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

test('the full hosted handoff can qualify for expedited review and refuses drift',async t=>{
  const {openPr}=await import('./helpers/lightweight-fixture.js');
  const f=await prepared(t,'full','FEATURE');
  pairedAdapters(f);
  for(const adapter of Object.values(f.core.runtime.evaluators)){
    const run=adapter.runStage;
    adapter.runStage=async req=>{
      const response=await run(req);
      const [repo]=req.input.risk.repositories;
      const clearances=Object.fromEntries(repo.policy.signals.map(s=>[s,'unchanged fixture']));
      response.output.verdicts[0].risk=JSON.stringify([report({clearances},repo)]);
      response.receipt.digests.output=sha256Digest(response.output);
      return response;
    };
  }
  await f.request('review.execute',{},'pair');
  openPr(f,'feature',f.integration,f.base);
  const published=await f.request('review.publish',{repository:'app',number:12},'publish');
  const retained=await f.core.store.json(published.handoff.reference);
  assert.deepEqual(published.classification,['risk:low','review:expedited'],JSON.stringify(retained.assessment.disqualifiers));
  assert.match(published.section,/high confidence · adequate verification/);
  assert.ok(f.gh.pr.body.startsWith('Change description.'));
  f.gh.pr.headRefOid='a'.repeat(40);
  await assert.rejects(f.request('review.publish',{repository:'app',number:12},'drift'),/differs from the reviewed/);
  assert.match(f.gh.pr.body,/Assessment stale/);
  assert.doesNotMatch(f.gh.pr.body,/expedited review/);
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
  f.visuals[0].receipt='stale';
  assert.equal(check(f,['now','then']).recommendation,'standard');
  assert.ok(read({previous:'invalid'}).error);
  assert.ok(read({extra:{hash:'not-a-real-ref',bytes:0}}).error);
});
