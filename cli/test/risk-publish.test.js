import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile,realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openPr } from './helpers/lightweight-fixture.js';
import { prepared, pairedAdapters, passingReviewRefs } from './helpers/paired-review-fixture.js';
import { digest,identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { classify,visualAssets,budgetSections,checkComments } from '../../plugin-src/shared/resources/protocol/current/risk-github.js';
import { captureVisuals,localFacts,freshOutputs } from '../../plugin-src/shared/resources/protocol/current/risk-input.js';
import { publishedAssessment,calibration } from '../../plugin-src/shared/resources/protocol/current/risk-observation.js';
import { renderRisk, publicText } from '../../plugin-src/shared/resources/protocol/current/risk-render.js';
import { scopedScan,scopedOutcomes,limitations } from '../../plugin-src/shared/resources/protocol/current/risk-scope.js';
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
  const pr = { headRefOid:'head', headRefName:'feature', state:'OPEN',body:'Author',labels:[{name:'other'}] };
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

  const row={scenario:'empty',viewport:'390x844',caption:'narrow',revision:'head',path:'example.png',approvedDigest:digest(bytes),reviewedForSharing:true};
  const duplicates=[row,{...row,revision:'base'}];
  assert.equal((await freshOutputs(root,{visuals:duplicates})).size,0);
  const absent=await freshOutputs(root,{visuals:[row]});
  await writeFile(join(root,'example.png'),bytes);
  const stale=await freshOutputs(root,{visuals:[row]});
  assert.deepEqual(await captureVisuals(store,root,target.pin,{absent:stale,visuals:[row]},'PASS'),[{withheld:true}]);
  const captures=await captureVisuals(store,root,target.pin,{purpose:'render',absent,visuals:[row,{...row,reviewedForSharing:false},{...row,revision:'other'},{...row,approvedDigest:digest('other')}]},'PASS');
  assert.equal(captures.filter(x=>x.withheld).length,3);
  const missing=await visualAssets(target,captures);
  assert.match(missing.warnings[0],/Upgrade GitHub CLI/u);
  assert.equal(missing.attachments.length,0);
  const {hostAssetJournal}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  target.assetStore=await hostAssetJournal(root,'workflow');
  target.run=async(root,args)=>{ if(args.includes('--help'))return '  --attach string'; throw Error('permission denied'); };
  assert.equal((await visualAssets(target,captures)).attachments.length,0);
  let count=0;
  target.run=async(root,args)=>{
    if(args.includes('--help'))return '  --attach string';
    count++;
    const path=args[args.indexOf('--body-file')+1];
    assert.deepEqual(await readFile(args.at(-1)),bytes);
    pr.body=(await readFile(path,'utf8')).replace(/\(\.\/[^)]+\)/u,'(https://github.com/user-attachments/assets/fixture)');
    throw Error('lost response');
  };
  target.assetStore=await hostAssetJournal(root,'workflow');
  delete pr.headRefName;
  await assert.rejects(visualAssets(target,captures),/without the PR branch/);
  assert.equal(count,0);
  pr.headRefName='feature';
  const first=await visualAssets(target,captures);
  assert.equal(first.attachments[0].digest,row.approvedDigest);
  assert.ok(pr.body.startsWith('Author'));
  pr.body='Interrupted before comment';
  const fresh={...target,store:mock().store,assetStore:await hostAssetJournal(root,'workflow')};
  assert.deepEqual(await visualAssets(fresh,captures),first);
  assert.equal(count,1);
  const runner=await store.putJson({receipts:[{repository:'app',evaluatedSource:'head',purpose:'test',command:'node',ciCheck:'Ubuntu acceptance',outcome:'PASS',visuals:captures},
    {repository:'app',evaluatedSource:'head',ciCheck:'remote',outcome:'PASS'}]});
  const facts=await localFacts(store,{...target.pin,files:[]},[await store.putJson({runner,gate:'verification',outcome:'PASS'})]);
  assert.equal(facts.receipts.length,1);
  assert.equal(facts.visuals.length,1);
  assert.equal(facts.withheld,true);
});

for (const family of ['node','python']) test('only the relevant scanner can confirm a '+family+' repair',async()=>{
  const {target,store}=mock();
  target.candidate={repositories:[target.pin],scope:'FEATURE'};
  target.pin.identity={path:'repo'};
  const candidate=await store.putJson(target.candidate),input=await store.putJson({candidate});
  const node='package.json',py='pyproject.toml',python={version:'1',coverage:'runtime',excludes:[]};
  const manifest=family==='node'?node:py;
  const other=family==='node'?py:node;
  const failed={outcome:'UNAVAILABLE',manifests:[{manifest:node},{manifest:py}],
    scanner:{name:'snyk',version:family==='node'?'1':null},tool:{version:'1'},
    python:{...python,version:family==='python'?'1':null},unavailable:[{manifest:other,reason:'scanner unavailable'}],
    introduced:[{id:'A',vulnId:'A',package:'pkg',manifest,repository:'app',severity:'high',versions:['1']}]};
  const current=await store.putJson({outcome:'PASS'});
  const scan={outcome:'PASS',manifests:[node,py],scanner:'snyk 1',tool:'1',python,
    reusedFrom:null,unsupported:[],unavailable:[],unscannableBases:[],introduced:[]};
  target.dependencyScan={ref:current,scan};
  const read=async()=>{
    const prior=await store.putJson({input,gate:'dependency-scan',dependencyScan:failed});
    target.state={candidate,results:[prior,current]};
    const rows=await gateEvidence({store},target,[{id:'dependency-scan',result:current,outcome:'PASS'}]);
    return rows[0].findings.map(item=>[item.disposition,item.path]);
  };
  assert.deepEqual(await read(),[['fixed by rerun',manifest]]);
  scan.manifests=[manifest];
  assert.deepEqual(await read(),[['fixed by rerun',manifest]]);
  const tool=family==='node'?failed.scanner:failed.python;
  tool.version='different';
  assert.deepEqual(await read(),[]);
  tool.version=null;
  assert.deepEqual(await read(),[]);
});

test('separate observed outcome, applicable coverage, matching rerun and waiver. A reuse is not a fix',async()=>{
  const {target,store}=mock();
  target.candidate={repositories:[target.pin],scope:'FEATURE'};
  target.pin.identity={path:'repo'};
  const prior=await store.putJson(target.candidate), input=await store.putJson({candidate:prior});
  const old=await store.putJson({input,gate:'dependency-scan',dependencyScan:{outcome:'FAIL',scanner:{name:'snyk',version:'1'},tool:{version:'1'},manifests:[{manifest:'pkg'}],
    introduced:[{id:'GHSA',vulnId:'GHSA',repository:'app',manifest:'pkg',package:'pkg',severity:'high',versions:['1']}]}});
  const ref=await store.putJson({outcome:'PASS'});
  target.state.results=[old,ref];target.state.candidate=prior;
  const scan={outcome:'PASS',manifests:['pkg'],scanner:'snyk 1',tool:'1',reusedFrom:null,unsupported:[],unavailable:[],unscannableBases:[],introduced:[]};
  target.dependencyScan={ref,scan};
  const rows=[{id:'dependency-scan',result:ref,outcome:'PASS'}];
  const read=async()=> (await gateEvidence({store},target,rows))[0];
  assert.equal((await read()).findings[0].disposition,'fixed by rerun');
  const partial=await store.putJson({input,gate:'dependency-scan',dependencyScan:{
    ...(await store.json(old)).dependencyScan,outcome:'UNAVAILABLE',unavailable:[{repository:'app',manifest:'other',reason:'missing lockfile'}]}});
  target.state.results=[partial,ref];
  scan.manifests=['other'];
  assert.deepEqual((await read()).findings,[]);
  scan.manifests=['pkg','other'];
  assert.deepEqual((await read()).findings.map(row=>[row.disposition,row.prior.hash]),[['fixed by rerun',partial.hash]]);
  scan.manifests=['pkg'];
  const passing=await store.putJson({input,gate:'dependency-scan',dependencyScan:{
    ...(await store.json(old)).dependencyScan,outcome:'PASS',introduced:[]}});
  target.state.results=[old,passing,ref];
  assert.equal((await read()).findings[0].prior.hash,old.hash);
  const later=structuredClone(await store.json(old));
  later.dependencyScan.introduced[0].vulnId='OTHER';
  const secondFailure=await store.putJson(later);
  target.state.results=[old,passing,secondFailure,ref];
  assert.deepEqual((await read()).findings.map(x=>x.prior.hash).sort(),[old.hash,secondFailure.hash].sort());
  target.state.results=[old,passing,old,ref];
  assert.equal((await read()).findings.length,1);
  target.state.results=[old,passing,ref];
  scan.reusedFrom={result:passing.hash};
  assert.equal((await read()).findings[0].prior.hash,old.hash);
  target.state.results=[old,ref];
  assert.equal((await read()).findings.length,0);
  scan.reusedFrom={result:old.hash};
  assert.equal((await read()).findings.length,0);
  scan.reusedFrom=null;
  scan.manifests=['app/pyproject.toml'];
  const python={version:'1',coverage:'runtime',excludes:[]};
  const pythonFailure=await store.putJson({input,gate:'dependency-scan',dependencyScan:{outcome:'FAIL',python,
    manifests:[{manifest:scan.manifests[0]}],introduced:[{repository:'app',manifest:scan.manifests[0],package:'p',vulnId:'A',severity:'unknown'}]}});
  target.state.results=[pythonFailure,ref];
  scan.python={...python,version:'2'};
  assert.equal((await read()).findings.length,0);
  scan.python=python;
  assert.equal((await read()).findings[0].disposition,'fixed by rerun');
  target.dependencyScan=null;rows[0].exception={reason:'unsupported manifest'};
  const gap=await read();
  assert.equal(gap.observed,'UNAVAILABLE');
  assert.ok(gap.waiver);
  const report={assessment:{reports:[],trace:[],residual:'unknown',disqualifiers:[],expertise:[]},verdict:'PASS',facts:{head:'head',policy:{hard:[],floors:[]},visuals:[],paths:[],modules:[],checks:[]},gates:[gap],exceptions:[],findings:[],material:[]};
  report.adjudication={reason:'Review interpretation',dispositions:[
    {findingId:'F1',outcome:'unsupported',residualRisk:'Dissent retained'}]};
  const visible=()=>renderRisk(report,[],[]).summary;
  assert.match(visible(),/F1 · unsupported/);
  assert.doesNotMatch(visible(),/accepted residual risk/);
  report.adjudication.dispositions.push({findingId:'F2',outcome:'accepted-risk',residualRisk:'Deferred'});
  assert.match(visible(),/mixed dispositions/);
  assert.match(visible(),/F2 · accepted-risk/);
  assert.match(visible(),/F1 · unsupported/);
  report.limitations=['Untested comparison view'];
  report.facts.visuals=[{digest:'image',type:'png',revision:'head',outcome:'PASS',scenario:'Client',viewport:'Client',caption:'### Client',test:'Client'}];
  const rendered=renderRisk(report,[{digest:'image',url:'https://github.com/user-attachments/assets/test'}],[],value=>value.replaceAll('Client','<redacted>'));
  assert.doesNotMatch(rendered.sections.join(' '),/Client|### /u);
  assert.match(renderRisk(report,[],[]).summary,/Gate findings/u);
  assert.match(renderRisk(report,[],[]).summary,/Review limitation · Untested comparison view/u);
  report.gates=[{...gap,observed:'PASS',waiver:null}];
  assert.doesNotMatch(renderRisk(report,[],[]).summary,/Gate findings/u);
});

test('first usable publication controls latency, corrections and decisions do not alter the assessment',async()=>{
  const {target,store}=mock();
  const report={subject:'same',groups:[],assessment:{labels:['risk:low','review:standard'],residual:'low',recommendation:'standard',disqualifiers:['waiver'],disagreement:true}};
  report.groups=[{repository:'app',ids:['a/one','b/one'],reason:'same'}];
  const a=await publishedAssessment(store,target,report,{hash:'first'},'2026-12-15T09:00:00Z');
  report.groups[0].ids.reverse();
  assert.equal(await publishedAssessment(store,target,report,{hash:'second'},'2026-12-15T11:00:00Z'),a);
  const core={store,state:async()=>({state:target.state}),context:{repositories:[{alias:'app',path:'.'}]}};
  const op={id:'feedback',hash:identity('feedback')};
  const initial=await calibration(core,{},op,async()=> '[]');
  assert.equal(initial.rows.length,1);
  assert.equal(initial.rows[0].activeMs,null);
  assert.equal(initial.rows[0].published,'2026-12-15T09:00:00Z');
  const submitted_at='2026-12-15T21:00:00Z';
  const reviews=async()=>JSON.stringify([[
    {commit_id:'head',submitted_at:'2026-12-15T22:00:00Z',state:'APPROVED'},
    {commit_id:'other',submitted_at:'2026-12-15T10:00:00Z',state:'APPROVED'},
    {commit_id:'head',submitted_at:'2026-12-15T08:30:00Z',state:'CHANGES_REQUESTED'},
    {commit_id:'head',submitted_at,state:'CHANGES_REQUESTED'}]]);
  const passive=await calibration(core,{},op,reviews);
  assert.equal(passive.rows[0].activeMs,null);
  assert.equal(passive.rows[0].outcome,'CHANGES_REQUESTED');
  assert.equal(passive.rows[0].latencyMs,43200000);
  const input={id:a,feedback:'underclassified',activeMs:600000};
  const current=await calibration(core,input,op,async()=> JSON.stringify([[{commit_id:'head',submitted_at,state:'APPROVED'}]]));
  assert.equal(current.rows[0].latencyMs,43200000);
  assert.equal(current.rows[0].activeMs,600000);
  assert.equal(current.rows[0].original.hash,'first');
  assert.equal(current.rows[0].incrementalTokens,null);
  assert.equal(current.risks.low,1);
});

test('real CLI actions send scoped group, feedback and display review warnings',async t=>{
  const { currentCommands }=await import('../src/commands/current.js');
  const calls=[],printed=[];
  t.mock.method(console,'log',line=>printed.push(line));
  t.mock.method(console,'warn',line=>printed.push(line));
  const commands=currentCommands(async req=>{
    calls.push(req);
    return {ok:true,data:req.operation==='risk.observe'?{rows:[]}:
      {ownerRepo:'a/b',number:12,handoff:{},classification:['risk:low','review:standard'],warnings:['missing label']}};
  });
  const dir=await mkdtemp(join(tmpdir(),'arguments-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'input.json');
  await writeFile(file,'[]');
  await commands.find(c=>c.name()==='publish-review').parseAsync(['--source-repository','app','--number','12','--groups',file],{from:'user'});
  assert.deepEqual(calls[0].input,{repository:'app',number:12,groups:[]});
  assert.ok(printed[0].includes('https://github.com/a/b/pull/12 · risk:low'));
  assert.equal(printed[1],'missing label');
  await writeFile(file,'{"id":"sample","activeMs":42}');
  await commands.find(c=>c.name()==='risk-observe').parseAsync([file,'--json'],{from:'user'});
  assert.equal(calls[1].operation,'risk.observe');
  assert.deepEqual(calls[1].input,{id:'sample',activeMs:42});
  assert.deepEqual(JSON.parse(printed.at(-1)).data.rows,[]);
});

test('Warren publication uses a retained health receipt and limits managed effects to its own PR',async()=>{
  const {warrenPublicationGithub}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {target,store,pr}=mock();
  target.candidate={repositories:[target.pin]};
  target.state.results=[];
  target.state.candidate=await store.putJson(target.candidate);
  const stdout=await store.putJson({verdict:'PASS',scope:{files:[{head:'app.js'}]},findings:{preExisting:[{file:'old.js',smell:'nested'}],advisory:[{file:'new.js',smell:'complex'},{file:'new.js',smell:'complex'}]}});
  const runner=await store.putJson({receipts:[{repository:'app',purpose:'code-health',outcome:'PASS',stdout}]});
  const verification=await store.putJson({gate:'verification',runner});
  const hosted=await store.putJson({gate:'verification',runner:await store.putJson({retainedCodeHealth:{verification},receipts:[]})});
  const [row]=await gateEvidence({store},target,[{id:'code-health',result:hosted,outcome:'PASS'}]);
  assert.equal(row.observed,'PASS');
  assert.equal(row.retained.hash,verification.hash);
  assert.deepEqual(row.findings.map(r=>[r.path,r.label,r.count]),[['old.js','nested',1],['new.js','complex',2]]);
  assert.deepEqual([row.preExisting,row.advisory,row.coverage],[1,2,['app.js']]);
  let writes=0;
  target.run=warrenPublicationGithub('a/b',2,async(root,args)=>{
    writes++;
    pr.labels.push({name:args.at(-1).slice(9)});
  });
  assert.deepEqual((await classify(target,pr,['risk:low'])).labels,['risk:low']);
  await assert.rejects(target.run('.',['api','repos/a/b/issues/2/labels','--method','POST']),/restricted/);
  assert.equal(writes,1);
});

test('an unrelated sibling gap and a fixed follow-up stay local. Current failed verification blocks expedited',async()=>{
  const {target,store}=mock();
  target.candidate={repositories:[target.pin,{alias:'other'}]};
  target.state.candidate=await store.putJson(target.candidate);
  target.state.results=[];
  const ref=await store.putJson({gate:'dependency-scan'});
  const other={repository:'other',manifest:'other/package.json',baseUnscannable:'no base'};
  const scan={outcome:'PASS',reusedFrom:null,unsupported:[],unavailable:[],introduced:[],manifests:[other.manifest],unscannableBases:[other]};
  target.dependencyScan={ref,result:{dependencyScan:{manifests:[other]}},scan};
  const [gate]=await gateEvidence({store},target,[{id:'dependency-scan',outcome:'PASS',result:ref}]);
  assert.deepEqual(gate.gaps,[]);
  assert.equal(gate.applicability,'no-dependency-change');
  target.review={pair:{outcome:'PASS',members:[]}};
  const issue={status:'fixed',repository:'app',origin:{},finding:{severity:'medium'}};
  target.followUps={records:[issue]};
  assert.deepEqual(limitations(target,[],[gate]),[]);
  assert.deepEqual(limitations(target,[{id:'verification',required:true,outcome:'FAIL'}],[gate]),['verification incomplete']);
  issue.status='undecided';
  assert.deepEqual(limitations(target,[],[gate]),['Outstanding follow-up']);
  issue.origin.preExisting=true;
  assert.deepEqual(limitations(target,[],[gate]),[]);
});

test('the final label read refuses a head change after a successful write',async()=>{
  const {target,pr}=mock();
  let reads=0;
  target.run=async()=>pr.labels.push({name:'risk:low'});
  target.read=async()=>({...pr,headRefOid:++reads===1?'head':'other'});
  await assert.rejects(classify(target,pr,['risk:low']),/PR changed/);
});

test('health fixes require the same target, covered file and tool',async()=>{
  const {target,store}=mock();
  target.pin.identity={repository:'app'};
  target.pin.target='target';
  target.candidate={scope:'FEATURE',repositories:[target.pin]};
  target.state.candidate=await store.putJson(target.candidate);
  const input=await store.putJson({candidate:target.state.candidate});
  async function result(verdict,head='app.js',wrapper='v1',policy='enforced',smell='complexity'){
    const groups=verdict==='FAIL'?[{file:'app.js',smell,source:'rule',base:0,head:1}]:[];
    const stdout=await store.putJson({verdict,scope:{files:[{head}]},tools:{wrapper},governed:{hashes:{config:policy}},groups});
    const runner=await store.putJson({receipts:[{repository:'app',purpose:'code-health',outcome:verdict,stdout}]});
    return store.putJson({gate:'verification',input,runner});
  }
  const old=await result('FAIL');
  async function fixes(ref,intervening=[]){
    target.state.results=[old,...intervening,ref];
    const [row]=await gateEvidence({store},target,[{id:'code-health',result:ref,outcome:'PASS'}]);
    return row.findings.filter(item=>item.disposition==='fixed by rerun').length;
  }
  assert.equal(await fixes(await result('PASS')),1);
  const ci=await store.putJson({...await store.json(await result('PASS')),origin:'final'});
  assert.equal(await fixes(ci,[await result('PASS')]),1);
  const another=await result('FAIL','app.js','v1','enforced','different');
  assert.equal(await fixes(ci,[await result('PASS'),another]),2);
  assert.equal(await fixes(await result('PASS','other.js')),0);
  assert.equal(await fixes(await result('PASS','app.js','v2')),0);
  assert.equal(await fixes(await result('PASS','app.js','v1','suggested')),0);
  const baseline={file:'app.js',smell:'complexity',source:'rule'};
  const repeated=async(ref,groups)=>{
    const run=await store.json(ref),runner=await store.json(run.runner);
    const item=runner.receipts[0],health=await store.json(item.stdout);
    item.stdout=await store.putJson({...health,groups,findings:{preExisting:[baseline],advisory:[]}});
    return store.putJson({...run,runner:await store.putJson(runner)});
  };
  const fail=await repeated(old,[{...baseline,base:1,head:2}]);
  const pass=await repeated(await result('PASS'),[]);
  target.state.results=[fail,pass];
  const [health]=await gateEvidence({store},target,[{id:'code-health',result:pass,outcome:'PASS'}]);
  assert.deepEqual(health.findings.map(x=>x.disposition),['pre-existing','fixed by rerun']);
  target.pin.target='advanced';
  assert.equal(await fixes(await result('PASS')),0);
});

test('hosted gaps stay out of effort and finding waivers stay in the affected PR',async()=>{
  const {store,target}=mock();
  target.candidate={repositories:[target.pin,{alias:'tools'}]};
  const input=await store.putJson({configuration:{validation:{kind:'ci'},checks:[{repository:'app'}]}});
  const runner=await store.putJson({hostedFailure:true,receipts:[{repository:'app',outcome:'PASS'}]});
  const result=await store.putJson({input,runner});
  const check={id:'verification',required:true,result,outcome:'UNAVAILABLE'};
  const issue={id:'A',repository:'tools',manifest:'tools.json',vulnId:'HIGH',package:'lib',versions:['1']};
  const scan={result:{dependencyScan:{outcome:'FAIL',introduced:[issue],manifests:[{repository:'tools',manifest:'tools.json'}]}}};
  const waiver={id:'dependency-scan',exception:{findings:['A'],reason:'accepted'}};
  target.dependencyScan=scopedScan(scan,'app',false);
  assert.deepEqual(target.dependencyScan.scan.introduced,[]);
  const partial={...scan.result.dependencyScan,unavailable:[{repository:'tools',reason:'missing lockfile'}]};
  const ref=await store.putJson({gate:'dependency-scan',dependencyScan:partial});
  target.state={results:[ref],candidate:{hash:'c'}};
  target.pin.alias='tools';
  target.dependencyScan=scopedScan({result:await store.json(ref),ref},'tools',false);
  const [detail]=await gateEvidence({store},target,[{id:'dependency-scan',result:ref,outcome:'UNAVAILABLE'}]);
  assert.equal(detail.observed,'UNAVAILABLE');
  assert.equal(detail.observed,target.dependencyScan.scan.outcome);
  assert.equal(detail.findings[0].disposition,'introduced');
  target.pin.alias='app';
  target.dependencyScan=scopedScan(scan,'app',false);
  scan.result.dependencyScan.declarations=[{repository:'app',scanner:'none',reason:'elsewhere'}];
  scan.result.dependencyScan.targets=['a','b','a','b'].map(repository=>({repository,testsConsumed:1}));
  scan.result.dependencyScan.testsConsumed=4;
  assert.equal(scopedScan(scan,'app',false).scan.applicability,'declined-by-repository');
  assert.equal(scopedScan(scan,'a',false).scan.testsConsumed,2);
  const rows=await scopedOutcomes(store,target,[check,waiver]);
  assert.equal(rows[0].outcome,'PASS');
  assert.equal(rows[1].exception,null);
  target.pin.alias='tools';
  target.dependencyScan=scopedScan(scan,'tools',false);
  assert.deepEqual((await scopedOutcomes(store,target,[waiver]))[0].exception,waiver.exception);
});

test('host finalization clears an obsolete rating on its own previously published PR',async()=>{
  const {invalidateHostPublication}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const {target,pr}=mock();
  Object.assign(pr,{number:2,headRefName:'feature',labels:[{name:'risk:low'}],body:target.wrap('old')});
  await assert.rejects(invalidateHostPublication('a/b',2,{commit:'old',branch:'feature'},async(_,args)=>{
    if(args[1]==='view')return JSON.stringify(pr);
    if(args.includes('PATCH'))pr.body=args.at(-1).slice(5);
    if(args.includes('DELETE'))pr.labels=[];
    return '';
  }),/differs from the reviewed candidate/);
  assert.match(pr.body,/Assessment stale/);
  assert.deepEqual(pr.labels,[]);
});

test('combined publication keeps trusted issue and question links and filters protected text',async()=>{
  const {publicationDetail,withHumanAmendments}=await import('../../plugin-src/shared/resources/protocol/current/publication.js');
  const {redactor}=await import('../../plugin-src/shared/resources/protocol/current/follow-ups.js');
  const issue='https://github.com/example/second-repo/issues/99';
  const question='https://warren.test/questions/q_1';
  const state={runId:'run',decisions:[{kind:'amend',authority:{kind:'human-confirmed',
    instruction:'Add export',context:'Warren question q_1 ('+question+') answer revision 2'}}]};
  const core={context:{workspaceRoot:'/src/example',repositories:[{alias:'app',followUpRedactions:['CLIENTNAME']},{alias:'second-repo',followUpRedactions:['Z']}]},store:{}};
  const clean=redactor(core,state,'app','project',[publicText]);
  assert.doesNotMatch(clean('a second-repo dependency'),/second-repo/);
  const hidden='https://github.com/example/CLIENTNAME/issues/1';
  assert.notEqual(clean.issue('github.com/example/Z_repo/issues/3'),'github.com/example/Z_repo/issues/3');
  const section=withHumanAmendments(SUMMARY_START+'\n'+issue+' '+hidden+' /srv /Users/somebody https://elsewhere.example/no\n'+SUMMARY_END,state);
  const detail=publicationDetail({state,section,references:[issue,hidden]},clean);
  assert.ok(detail.includes(issue),detail);
  assert.ok(detail.includes(question),detail);
  assert.doesNotMatch(detail,/CLIENTNAME|\/srv|somebody|elsewhere/);
  const render=(link,approved=true)=>publicationDetail({state,references:approved?[link]:[],
    section:SUMMARY_START+'\n'+link+'\n'+SUMMARY_END},clean);
  for (const segment of ['home','root','Users','var','private','opt','tmp']) {
    for (const name of [segment+'/app','acme/'+segment]) {
      const link='https://github.com/'+name+'/issues/42';
      assert.equal(render(link),link);
      assert.ok(!render(link,false).includes(link));
    }
  }
  assert.doesNotMatch(render('https://github.com/home/CLIENTNAME/issues/42'),/CLIENTNAME/);
  assert.doesNotMatch(render('https://github.com/home/ghp_abcdefghijk/issues/42'),/abcdefghijk/);
});

for (const mode of ['checkpoint','first write','foreign','absent','wrong head'])
test('active Warren coordination checks ownership before rejecting drift · '+mode,async t=>{
  const {deliveredOperatorFixture}=await import('./helpers/warren-delivered-fixture.js');
  const {CurrentStore}=await import('../../plugin-src/shared/resources/protocol/current/store.js');
  const {observeWarrenBlockedDelivery,observeWarrenFinalDelivery}=await import('../../plugin-src/shared/resources/protocol/current/warren-ci-host.js');
  const f=await deliveredOperatorFixture(t,'drift');
  const {proof,pr,host}=f;
  const changed='a'.repeat(40);
  const published={repository:'app',head:proof.commit,number:pr.number,receiptDigest:identity('report')};
  const events=[{type:'STARTED',payload:{optionalGates:[]}},
    {type:'CANDIDATE',payload:proof.candidate},
    {type:'WARREN_DELIVERY_READY',hash:proof.eventId,payload:{commit:proof.commit,candidate:proof.candidate}},
    {type:'REVIEW_PUBLISHED',payload:published}];
  if(mode!=='checkpoint') events.pop();
  t.mock.method(CurrentStore.prototype,'events',async()=>events);
  t.mock.method(CurrentStore.prototype,'closure',async()=>{});
  t.mock.method(CurrentStore.prototype,'json',async()=>({scope:'FEATURE',repositories:[{alias:'app',head:proof.commit,target:proof.target}]}));
  host.tracker.observeBranch=async()=>changed;
  host.tracker.observeTopicPullRequests=async()=>[{...pr,head:changed}];
  const live={number:pr.number,headRefOid:changed,headRefName:proof.branch,state:'OPEN',
    body:SUMMARY_START+'\nold\n'+SUMMARY_END,labels:[{name:'review:expedited'}]};
  const old=mode==='wrong head'?'f'.repeat(40):proof.commit;
  const marker=identity([mode==='foreign'?'other':'run-one',proof.candidate.hash,'app','example/project',pr.number,proof.branch,old]);
  if (!['checkpoint','absent'].includes(mode)) live.body=[SUMMARY_START,'<!-- gatereeve:head:'+old+' -->',
    '<!-- gatereeve:publication:'+marker+' -->','Low',SUMMARY_END].join('\n');
  const before=structuredClone(live);
  const transport=async(_,args)=>{
    if(args[1]==='view')return JSON.stringify(live);
    if(args.includes('PATCH'))live.body=args.at(-1).slice(5);
    if(args.includes('DELETE'))live.labels=[];
    return '';
  };
  if (mode==='first write') {
    const {invalidateHostPublication}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
    const options={...host,workflowId:f.id};
    await assert.rejects(observeWarrenFinalDelivery(options),/Delivered source/);
    assert.deepEqual(live,before);
    await assert.rejects(observeWarrenFinalDelivery({...options,
      invalidatePublication:(...args)=>invalidateHostPublication(...args,transport)}),/differs from the reviewed candidate/);
    assert.match(live.body,/Assessment stale/);
    assert.deepEqual(live.labels,[]);
    Object.assign(live,structuredClone(before));
  }
  const result=await f.run({observeBlocked:options=>observeWarrenBlockedDelivery({...options,
    invalidatePublication:(...args)=>options.invalidatePublication(...args,transport)})});
  assert.equal(result.ready,false);
  if(!['checkpoint','first write'].includes(mode)) return assert.deepEqual(live,before);
  assert.match(live.body,/Assessment stale/,JSON.stringify(result));
  assert.deepEqual(live.labels,[]);
});

test('#311 review.publish preserves the candidate field but masks reviewer copies and encoded issue mentions', async t => {
  // Use the digest prefix as the private run name so every candidate collides.
  const f = await prepared(t, 'light', 'FEATURE', { runId: 'sha256' });
  const { state } = await f.core.state();
  const id = state.candidate.hash;
  pairedAdapters(f, { summary: `Copied ${id} with &#x23;125 and &num;126` });
  const receipts = await passingReviewRefs(f, 'reviews');
  openPr(f, f.integration, f.release, f.base, 'Closes #124');
  await f.request('review.publish', { repository: 'app', number: 12 }, 'publish');

  const { body } = f.gh.pr;
  assert.ok(body.startsWith('Closes #124'));
  assert.ok(body.includes(`**Candidate:** \`${id}\``));
  for (const ref of receipts) assert.ok(body.includes(`**Evidence:** \`${ref.hash}\``));
  const copies = body.split('\n').filter(line => line.includes('Copied '));
  const masked = id.replace(state.runId, '&lt;path&gt;');
  const expected = `Copied ${masked} with [issue reference] and [issue reference]`;
  assert.deepEqual(copies, [expected, expected]);
});

test('numeric run redaction preserves exact reviewed revisions and receipts while filtering prose',async()=>{
  const {redactor}=await import('../../plugin-src/shared/resources/protocol/current/follow-ups.js');
  const {publicationDetail,renderSummary}=await import('../../plugin-src/shared/resources/protocol/current/publication.js');
  const state={runId:'24',decisions:[],candidate:{hash:'sha256:'+'24'.repeat(32)}};
  const pin={alias:'app',head:'24'.repeat(20),base:'24'+'f'.repeat(38),target:'c'.repeat(62)+'24'};
  const ref={hash:'sha256:'+'a'.repeat(62)+'24'};
  const core={context:{repositories:[{alias:'app',followUpRedactions:['private-term']}]}};
  const clean=redactor(core,state,'app','project',[publicText]);
  const ids=[pin.head,pin.base,pin.target,state.candidate.hash,ref.hash];
  const summary='run 24 private-term /tmp/hidden '+ids.join(' ');
  const review={ref,receipt:{},result:{outcome:'PASS',summary}};
  const render=fields=>renderSummary({fields,pin,review,candidateRef:state.candidate,candidate:{criteria:[],scope:'FEATURE'}});
  const detail=publicationDetail({state,pin,review,render,section:render(),references:[]},clean);
  for(const id of ids)assert.equal(detail.split('`'+id+'`').length-1,1,detail);
  const copied=detail.split('run ').at(-1);
  for(const id of ids)assert.ok(!copied.includes(id),copied);
  assert.doesNotMatch(detail,/run 24|private-term|hidden/);
  const id='sha256:'+'b'.repeat(62)+'24';
  const facts={...pin,policy:{hard:[],floors:[]},checks:[{id,outcome:'PASS',test:'run 24 private-term'}],paths:[],modules:[],visuals:[]};
  const assessment={reports:[],residual:'unknown',trace:[],expertise:[],disqualifiers:[]};
  const rendered=renderRisk({assessment,facts,gates:[],findings:[],material:[],exceptions:[]},[],[],clean);
  assert.ok(rendered.summary.includes(pin.head));
  assert.ok(rendered.sections.join(' ').includes(id));
  assert.doesNotMatch(rendered.sections.join(' '),/run 24|private-term/);
  assert.notEqual(clean(id),id);
});

test('a push during the first attachment edit leaves an identifiable draft for stale cleanup',async()=>{
  const {observeHead}=await import('../../plugin-src/shared/resources/protocol/current/publication.js');
  const {target,store,pr}=mock();
  const head='a'.repeat(40),next='b'.repeat(40),branch='feature';
  target.pin.head=head;
  const state={runId:'run',candidate:{hash:identity('candidate')},publications:[],publicationHistory:[]};
  Object.assign(pr,{number:2,headRefName:branch,headRefOid:head});
  const repository={alias:'app',path:'.'};
  target.wrap=(body,name)=>[SUMMARY_START,'<!-- gatereeve:head:'+head+' -->',
    '<!-- gatereeve:publication:'+identity(['run',state.candidate.hash,'app','a/b',2,name??null,head])+' -->',body,SUMMARY_END].join('\n');
  const gh=async(_,args)=>{
    if(args[1]==='view')return JSON.stringify(pr);
    if(args.includes('--help'))return '  --attach string';
    if(args.includes('--attach')){
      pr.body=await readFile(args[args.indexOf('--body-file')+1],'utf8');
      pr.headRefOid=next;
    }else if(args.includes('--body'))pr.body=args.at(-1);
    return '';
  };
  const core={runtime:{gh},state:async()=>({state,events:[]})};
  const observe=()=>observeHead(core,repository,'a/b',2,head);
  target.run=gh;
  target.read=observe;
  const media=await store.put(Buffer.from('fixture'));
  await assert.rejects(visualAssets(target,[{approved:true,media,digest:media.hash,type:'png'}]),/differs from the reviewed candidate/);
  assert.match(pr.body,/^Author/);
  assert.match(pr.body,/Assessment stale/);
  assert.doesNotMatch(pr.body,/capture|in progress/);
  const body=pr.body;
  await assert.rejects(observe(),/differs from the reviewed candidate/);
  assert.equal(pr.body,body);
});
