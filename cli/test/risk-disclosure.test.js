import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { facts,profile,scenario,report } from './helpers/risk-assessment.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { parseRisk,score } from '../../plugin-src/shared/resources/protocol/current/risk-judgment.js';
import { assess } from '../../plugin-src/shared/resources/protocol/current/risk-score.js';
import { assessmentInputs } from '../../plugin-src/shared/resources/protocol/current/risk-input.js';
import { gateEvidence } from '../../plugin-src/shared/resources/protocol/current/risk-gates.js';
import { visualAssets } from '../../plugin-src/shared/resources/protocol/current/risk-github.js';
import { publicText,renderRisk } from '../../plugin-src/shared/resources/protocol/current/risk-render.js';
import { redactor } from '../../plugin-src/shared/resources/protocol/current/follow-ups.js';
import { summaryFindings } from '../../plugin-src/shared/resources/protocol/current/risk-scope.js';
import { publicationDetail,withHumanAmendments,withDependencyScan,withFollowUps,SUMMARY_START,SUMMARY_END } from '../../plugin-src/shared/resources/protocol/current/publication.js';

const store={json:async value=>value,get:async value=>Buffer.from(JSON.stringify(value))};
const pin={alias:'app',head:'abc',base:'base',target:'target',identity:{repository:'app'},
  files:[{path:'app.js'}],risk:{...facts,paths:[],modules:[],checks:[]}};
const packet={facts:pin.risk,assessment:assess({facts,reports:[]}),gates:[],exceptions:[],findings:[],material:[],
  removed:[],ownerRepo:'owner/repo',detail:''};
const state={runId:'24',decisions:[]};
const core={context:{repositories:[{alias:'app',followUpRedactions:['client-name']},{alias:'private-sibling'}]}};
const clean=redactor(core,state,'app','repo',[publicText]);

test('individual and grouped scores count equivalent modifier explanations once',()=>{
  const same='all tenants share storage',variant='  All TENANTS\tshare\n storage ';
  const ratings=(reach,recovery)=>{
    const reports=[{reach:'broad',reasons:{reach}},{recovery:'difficult',reasons:{recovery}}].map((c,i)=>({
      provider:i?'b':'a',...parseRisk(JSON.stringify([report({scenarios:[scenario({severity:'material',...c})]})]),facts)}));
    return [['a/one','b/one'],['b/one','a/one']].map(ids=>assess({facts,reports,groups:[{repository:'app',ids,reason:'same failure'}]}).residual);
  };
  assert.deepEqual(ratings(same,variant),['high','high']);
  assert.deepEqual(ratings(same,'restore from backup'),['critical','critical']);
  assert.equal(score({...profile,severity:'material',reach:'broad',recovery:'difficult',reasons:{reach:same,recovery:variant}}).concerns,1);
});

test('distinct health rule sources survive matching regression and repair counts in both disclosures',async()=>{
  const candidate={scope:'FEATURE',repositories:[pin]};
  const sources=['line-count','eslint:max-lines'];
  const groups=sources.map(source=>({file:'core.js',source,smell:'oversized-file',base:0,head:1}));
  const results=[];
  for(const outcome of ['FAIL','PASS']){
    const stdout={groups:outcome==='FAIL'?groups:[],tools:{wrapper:'v1'},governed:{hashes:{}},verdict:outcome,scope:{files:[{head:'core.js'}]}};
    const result={hash:identity(outcome),gate:'verification',input:{candidate},runner:{receipts:[{repository:'app',purpose:'code-health',outcome,stdout}]}};
    results.push(result);
    const target={pin,candidate,state:{candidate:{hash:identity(candidate)},results}};
    const gates=await gateEvidence({store},target,[{id:'code-health',result,outcome}]);
    assert.equal(gates[0].findings.length,2);
    const rendered=renderRisk({...packet,gates},[],[],clean);
    for(const text of [rendered.summary,rendered.sections.join(' ')]){
      for(const source of sources)assert.ok(text.includes(source),text);
      assert.equal(text.split('oversized-file').length-1,2);
      if(outcome==='PASS')assert.equal(text.match(/fixed (?:on|by) rerun/g)?.length,2);
    }
  }
});

const image=caption=>({type:'png',caption,digest:identity(caption),approved:true,media:{hash:identity(caption)},
  repository:'app',outcome:'PASS',revision:'abc',scenario:'toggle',viewport:'mobile',test:'UI'});
const url=frame=>'https://github.com/user-attachments/assets/'+frame.caption;
test('a repeated frame survives each test sequence while two reviewers can share one receipt',async()=>{
  const visuals=['closed','open','closed'].map(image);
  const check={gate:'verification',hash:identity('check'),outcome:'PASS',
    runner:{receipts:[{repository:'app',purpose:'UI',command:'test',evaluatedSource:'abc',outcome:'PASS',visuals}]}};
  const members=['a','b'].map(modelProvider=>({reviewer:{modelProvider},result:{
    outcome:'PASS',input:{consumed:[check]},risk:JSON.stringify([report()])}}));
  for(const pair of [members.slice(0,1),members,[...members].reverse()]){
    const input=await assessmentInputs(store,pin,pair);
    assert.deepEqual(input.facts.visuals.map(v=>v.caption),['closed','open','closed']);
    const assets=visuals.slice(0,2).map(v=>({digest:v.digest,url:url(v)}));
    const text=renderRisk({...packet,facts:input.facts},assets,[]).sections[0];
    assert.deepEqual([...text.matchAll(/assets\/(\w+)/gu)].map(m=>m[1]),['closed','open','closed']);
  }
});

test('unavailable uploads still recover every confirmed asset in either order',async()=>{
  const fresh=image('fresh'),saved=image('saved');
  const key='asset_'+identity(['owner/repo',2,saved.digest]).slice(7);
  const existing={digest:saved.digest,url:url(saved)};
  const target={pin,ownerRepo:'owner/repo',number:2,repository:{path:'.'},
    read:async()=>({state:'OPEN',headRefOid:pin.head,body:'Author',headRefName:'feature'}),
    store:{...store,handoff:async id=>id===key?{handoff:existing}:null}};
  for(const order of [[fresh,saved],[saved,fresh],[fresh,saved,image('other'),saved]]){
    let calls=0;
    const run=async(_,args)=>{assert.ok(args.includes('--help'));calls++;return '';};
    const result=await visualAssets({...target,run},order);
    assert.deepEqual(result.attachments,[existing]);
    assert.match(result.warnings.join(' '),/Upgrade GitHub CLI/);
    assert.equal(calls,1);
  }
});

test('only safe pinned route paths link to GitHub while absolute paths and private terms stay filtered',()=>{
  const paths=['app/[id]/page.tsx','app/(tabs)/index.tsx','app/space here/route.ts','plain.js',
    'app/client-name/page.ts','app/private-sibling/page.ts','/srv/secrets','../escape','app/ghp_aaaaaaaaaaa/page.ts'];
  const text=renderRisk({...packet,facts:{...pin.risk,paths},removed:[paths[1]]},[],[],clean).sections.at(-1);
  assert.ok(text.includes('/blob/abc/app/%5Bid%5D/page.tsx'),text);
  assert.ok(text.includes('/blob/base/app/%28tabs%29/index.tsx'),text);
  assert.ok(text.includes('/blob/abc/app/space%20here/route.ts'));
  assert.equal(text.split('/blob/').length-1,4);
  assert.doesNotMatch(text,/client-name|private-sibling|secrets|escape|ghp/);
  assert.doesNotMatch(clean('see (/srv/private) and ~/dev'),/private|dev/);
});

test('numeric runs preserve current, reused and follow-up IDs only from published records',()=>{
  const ref={hash:'sha256:'+'a'.repeat(62)+'24'};
  const scan={outcome:'PASS',declarations:[],reusedFrom:{result:'sha256:'+'24'+'b'.repeat(62),scannedAt:'earlier',reusedAt:'now'},
    targets:0,manifests:[],introduced:[],preExisting:[],unsupported:[],unavailable:[]};
  const dependencyScan={ref,scan};
  const id='fu-123424123456',untrusted='fu-aaaa24aaaaaa';
  const record={id,repository:'app',origin:{},finding:{severity:'medium',class:'check run 24 '+untrusted},status:'open'};
  const sibling={...record,repository:'other',id:'fu-aabbcc24ddee'};
  const records=[record,sibling],followUps={records:[record],ids:records.map(row=>row.id)};
  const review={pair:{members:[]}};
  const summary=renderRisk({...packet,...summaryFindings({pin,followUps,review})},[],[],clean).summary;
  assert.ok(summary.includes(id),summary);
  assert.doesNotMatch(summary,/run 24|fu-aaaa24|fu-aabb/);
  const amended={...state,decisions:[{kind:'amend',authority:{kind:'human-confirmed',context:'CLI answer Q1',instruction:'revise'},
    previousDocuments:{'spec.md':{hash:scan.reusedFrom.result}},documents:{'spec.md':ref}}]};
  const section=withHumanAmendments(withFollowUps(withDependencyScan(SUMMARY_START+'\n'+SUMMARY_END,dependencyScan),
    {records,unavailable:[]}),amended);
  const detail=publicationDetail({state:amended,section,references:[],pin,dependencyScan,followUps,review},clean);
  for(const value of [ref.hash,scan.reusedFrom.result,id,sibling.id,'spec.md 24bbbbbbbbbb'])assert.ok(detail.includes(value),detail);
  assert.ok(!detail.includes(untrusted));
  assert.doesNotMatch(detail,/run 24/);
});
