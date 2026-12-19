import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile,realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { digest,identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { classify,visualAssets,budgetSections,checkComments } from '../../plugin-src/shared/resources/protocol/current/risk-github.js';
import { captureVisuals,localFacts } from '../../plugin-src/shared/resources/protocol/current/risk-input.js';
import { publishedAssessment,calibration } from '../../plugin-src/shared/resources/protocol/current/risk-observation.js';
import { renderRisk, publicText } from '../../plugin-src/shared/resources/protocol/current/risk-render.js';
import { gateEvidence } from '../../plugin-src/shared/resources/protocol/current/risk-gates.js';
import { withSummary,SUMMARY_START,SUMMARY_END } from '../../plugin-src/shared/resources/protocol/current/publication.js';

function mock() {
  const files = new Map(), saved = new Map(), comments = [];
  const store = {
    async put(data) { const hash = digest(data); files.set(hash,data); return {hash,bytes:data.length}; },
    async get(ref) { return files.get(ref.hash); },
    async putJson(data) { return this.put(JSON.stringify(data)); },
    async json(ref) { return JSON.parse(await this.get(ref)); },
    async saveHandoff(id,row) { saved.set(id,row); }, async handoff(id) { return saved.get(id); },
  };
  const pr = { headRefOid:'head', state:'OPEN',body:'Author',labels:[{name:'other'}] };
  const target = { store, state:{runId:'run'},repository:{path:'.'}, ownerRepo:'a/b',number:2,
    pin:{ head:'head',base:'base',alias:'app' },pr,async read(){return structuredClone(pr);},
    withSummary,wrap:section=>SUMMARY_START+'\n'+section+'\n'+SUMMARY_END,
    async run(root,args) {
      if (args[1].endsWith('/comments')) {
        comments.push({id:comments.length+1,body:args.at(-1).slice(5)});
        throw Error('interrupted after write');
      }
      if (args[1].includes('/comments?')) return JSON.stringify([comments]);
      throw Error('unavailable');
    } };
  return {target,pr,comments,store};
}

test('labels provision, preserve, warn, refuse misleading leftovers and recover a lost reply',async()=>{
  const {target,pr}=mock(), desired=['risk:low','review:expedited'];
  const known = new Set();
  const denied = target.run;
  target.run = async(root,args)=>{
    if(args[1].endsWith('/labels') && args.length===8) known.add(args[5].slice(5));
    else if(args.includes('DELETE')) pr.labels=pr.labels.filter(x=>!args[1].endsWith(encodeURIComponent(x.name)));
    else {
      const name=args.at(-1).slice(9);
      if(known.has(name))pr.labels.push({name});
      throw Error('missing or interrupted');
    }
  };
  assert.deepEqual((await classify(target,pr,desired)).labels,desired);
  assert.ok(pr.labels.some(x=>x.name==='other'));
  target.run=denied;
  await assert.rejects(classify(target,pr,[]),/misleading/);
  pr.labels=[];
  assert.ok((await classify(target,pr,desired)).warnings.length>=2);
});

test('overflow reuses exact linked comments, verifies their digests and rejects unrepresentable essentials',async()=>{
  const {target,comments}=mock();
  const section='<details><summary>Evidence</summary>\n\n'+('line\n'.repeat(13000))+'\n</details>';
  const rendered={summary:'Visible risk',sections:[section]};
  const first=await budgetSections(target,rendered,2000);
  assert.ok(first.content.startsWith('Visible risk'));
  assert.match(first.content,/#issuecomment-2/u);
  assert.deepEqual(await budgetSections(target,rendered,2000),first);
  assert.equal(comments.length,2);
  await checkComments(target,first.comments);
  comments[0].body='changed';
  await assert.rejects(checkComments(target,first.comments),/changed/);
  await assert.rejects(budgetSections(target,rendered,5),/budget/);
  assert.doesNotMatch(publicText('<!--bad--> /Users/name/private.txt token=abcdef'),/<|private.txt|abcdef/u);
});

test('only reviewed exact derivatives are retained. A rewritten native URL survives interruption and retry',async t=>{
  const {target,store,pr}=mock();
  const root=await realpath(await mkdtemp(join(tmpdir(),'media-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a3sAAAAASUVORK5CYII=','base64');
  await writeFile(join(root,'example.png'),bytes);
  const row={scenario:'empty',viewport:'390x844',caption:'narrow',revision:'head',path:'example.png',approvedDigest:digest(bytes),reviewedForSharing:true};
  const captures=await captureVisuals(store,root,target.pin,{purpose:'render',visuals:[row,{...row,reviewedForSharing:false},{...row,revision:'other'},{...row,approvedDigest:digest('other')}]},'PASS');
  assert.equal(captures.filter(x=>x.withheld).length,3);
  const missing=await visualAssets(target,captures);
  assert.match(missing.warnings[0],/Upgrade GitHub CLI/u);
  assert.equal(missing.attachments.length,0);
  let count=0;
  target.run=async(root,args)=>{
    if(args.includes('--help'))return '  --attach string';
    count++;
    const path=args[args.indexOf('--body-file')+1];
    assert.deepEqual(await readFile(args.at(-1)),bytes);
    pr.body=(await readFile(path,'utf8')).replace(/\(\.\/[^)]+\)/u,'(https://github.com/user-attachments/assets/fixture)');
    throw Error('lost response');
  };
  const first=await visualAssets(target,captures);
  assert.equal(first.attachments[0].digest,row.approvedDigest);
  assert.ok(pr.body.startsWith('Author'));
  assert.deepEqual(await visualAssets(target,captures),first);
  assert.equal(count,1);
  const runner=await store.putJson({receipts:[{repository:'app',evaluatedSource:'head',purpose:'test',command:'node',ciCheck:'Ubuntu acceptance',outcome:'PASS',visuals:captures},
    {repository:'app',evaluatedSource:'head',ciCheck:'remote',outcome:'PASS'}]});
  const facts=await localFacts(store,{...target.pin,files:[]},[await store.putJson({runner,gate:'verification',outcome:'PASS'})]);
  assert.equal(facts.receipts.length,1);
  assert.equal(facts.visuals.length,1);
  assert.equal(facts.withheld,true);
});

test('separate observed outcome, applicable coverage, matching rerun and waiver. A reuse is not a fix',async()=>{
  const {target,store}=mock();
  target.candidate={repositories:[target.pin],scope:'FEATURE'};
  target.pin.identity={path:'repo'};
  const prior=await store.putJson(target.candidate), input=await store.putJson({candidate:prior});
  const old=await store.putJson({input,gate:'dependency-scan',dependencyScan:{outcome:'FAIL',manifests:[{manifest:'pkg'}],
    introduced:[{id:'GHSA',vulnId:'GHSA',repository:'app',manifest:'pkg',package:'pkg',severity:'high',versions:['1']}]}});
  const ref=await store.putJson({outcome:'PASS'});
  target.state.results=[old,ref];target.state.candidate=prior;
  const scan={outcome:'PASS',manifests:['pkg'],scanner:null,reusedFrom:null,unsupported:[],unavailable:[],unscannableBases:[],introduced:[]};
  target.dependencyScan={ref,scan};
  const rows=[{id:'dependency-scan',result:ref,outcome:'PASS'}];
  const read=async()=> (await gateEvidence({store},target,rows))[0];
  assert.equal((await read()).findings[0].disposition,'fixed by rerun');
  scan.reusedFrom=old;
  assert.equal((await read()).findings.length,0);
  target.dependencyScan=null;rows[0].exception={reason:'unsupported manifest'};
  const gap=await read();
  assert.equal(gap.observed,'UNAVAILABLE');
  assert.ok(gap.waiver);
  const report={assessment:{reports:[],trace:[],residual:'unknown',disqualifiers:[],expertise:[]},verdict:'PASS',facts:{head:'head',policy:{hard:[],floors:[]},visuals:[],paths:[],modules:[],checks:[]},gates:[gap],exceptions:[],findings:[],material:[]};
  assert.match(renderRisk(report,[],[]).summary,/Gate findings/u);
  report.gates=[{...gap,observed:'PASS',waiver:null}];
  assert.doesNotMatch(renderRisk(report,[],[]).summary,/Gate findings/u);
});

test('first usable publication controls latency, corrections and decisions do not alter the assessment',async()=>{
  const {target,store}=mock();
  const report={subject:'same',groups:[],assessment:{labels:['risk:low','review:standard'],residual:'low',recommendation:'standard',disqualifiers:['waiver'],disagreement:true}};
  const a=await publishedAssessment(store,target,report,{hash:'first'});
  assert.equal(await publishedAssessment(store,target,report,{hash:'second'}),a);
  const core={store,state:async()=>({state:target.state}),context:{repositories:[{alias:'app',path:'.'}]}};
  const op={id:'feedback',hash:identity('feedback')};
  const initial=await calibration(core,{},op,async()=> '[]');
  assert.equal(initial.rows.length,1);
  assert.equal(initial.rows[0].activeMs,null);
  const submitted_at=new Date(Date.parse(initial.rows[0].published)+43200000).toISOString();
  const input={id:a,feedback:'underclassified',activeMs:600000};
  const current=await calibration(core,input,op,async()=> JSON.stringify([[{commit_id:'head',submitted_at,state:'APPROVED'}]]));
  assert.equal(current.rows[0].latencyMs,43200000);
  assert.equal(current.rows[0].activeMs,600000);
  assert.equal(current.rows[0].original.hash,'first');
  assert.equal(current.rows[0].incrementalTokens,null);
  assert.equal(current.risks.low,1);
});
