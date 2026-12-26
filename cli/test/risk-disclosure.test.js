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
import { issueReference, issueText, redactor } from '../../plugin-src/shared/resources/protocol/current/follow-ups.js';
import { summaryFindings } from '../../plugin-src/shared/resources/protocol/current/risk-scope.js';
import { publicationDetail,renderSummary,withHumanAmendments,withDependencyScan,withFollowUps,SUMMARY_START,SUMMARY_END } from '../../plugin-src/shared/resources/protocol/current/publication.js';

const store={json:async value=>value,get:async value=>Buffer.from(JSON.stringify(value))};
const pin={alias:'app',head:'abc',base:'base',target:'target',identity:{repository:'app'},
  files:[{path:'app.js'}],risk:{...facts,paths:[],modules:[],checks:[]}};
const packet={facts:pin.risk,assessment:assess({facts,reports:[]}),gates:[],exceptions:[],findings:[],material:[],
  removed:[],ownerRepo:'owner/repo',detail:''};
const state={runId:'24',decisions:[]};
const core={context:{repositories:[{alias:'app',followUpRedactions:['client-name']},{alias:'private-sibling'}]}};
const clean=redactor(core,state,'app','repo',[publicText]);

test('#202: mask complete spaced paths before replacing configured roots, run IDs or traversal', () => {
  const clean = redactor({ context: { workspaceRoot: '/fixture root', repositories: [] } }, { runId: 'run-42' }, 'app');
  for (const path of ['/volume/Team Folder/secret file.txt', '/one spaced leaf', '/[Team Name]/private notes', '~/Example Space/private notes',
    'C:\\Program Files (x86)\\Hidden Folder\\secret file.txt', '\\\\files\\Team Share\\hidden notes',
    '/fixture root/private folder/name', '/volume/run-42/private folder/name', '/volume/../private folder/name']) {
    assert.equal(clean('open ' + path + '\nnext line'), 'open <path>\nnext line');
    for (const quote of ['"', "'", '`']) {
      assert.equal(clean('open ' + quote + path + quote + ' failed'), 'open ' + quote + '<path>' + quote + ' failed');
    }
  }
  assert.equal(clean('open "/ Leading space/file" failed'), 'open "<path>" failed');
  assert.equal(clean('show "\\u0000", \\\\u0001, \\u001B and \\u0085 \\u0041 \\U0000 \\x00'), 'show "\\u0000", \\\\u0001, \\u001B and \\u0085 \\u0041 \\U0000 \\x00');
  assert.equal(clean('open \\\\u0001\\Team Share\\private file'), 'open <path>');
  assert.equal(clean('read / write'), 'read / write');
  assert.equal(clean('src/public folder/file.js'), 'src/public folder/file.js');
});

test('#202: withhold slug references across repositories without changing safe references', () => {
  const core = { context: { repositories: [{ alias: 'app' }, { alias: 'tools', followUpRedactions: ['Example  Corp'] }] } };
  const clean = redactor(core, {}, 'tools');
  assert.equal(clean('Example  Corp EXAMPLE-Corp Example-Corporate'), '<redacted> <redacted> Example-Corporate');
  const tracking = { kind: 'issue', repository: 'app', number: 9, url: 'https://github.com/fixture/Example-Corp/issues/9' };
  assert.equal(issueReference(core, tracking, null), 'issue 9 (repository name withheld)');
  assert.equal(issueReference(core, tracking, 'tools'), 'issue 9 (repository name withheld)');
  assert.equal(issueReference(core, tracking, 'app'), '#9');
  const safe = tracking.url.replace('Corp', 'Corporate');
  assert.equal(issueReference(core, { ...tracking, url: safe }, 'tools'), safe);
  assert.equal(clean.issue(tracking.url), '<redacted>');
  assert.equal(clean.repositoryPath('src/example-corp/file.js'), false);
});

test('#202: overlapping names and whitespace variants leave no private suffix', () => {
  const names = ['Example Corp', 'Example Corp Aurora'];
  for (const terms of [names, [...names].reverse()]) {
    const filter = redactor({ context: { repositories: [{ alias: 'app', followUpRedactions: terms }] } }, { runId: 'Corp' }, 'app');
    for (const name of ['Example   Corp', 'Example\tCorp Aurora', 'EXAMPLE-Corp-Aurora', 'Example Corp Aurora'])
      assert.equal(filter(name + ' fails'), '<redacted> fails');
  }
});

test('#202: mask apostrophes, leading spaces and encoded quotes but keep route separators', () => {
  assert.equal(clean("open '/vol/Team's Drafts/private notes.txt' failed"), "open '<path>' failed");
  assert.equal(clean('open / Leading space/private notes.txt'), 'open <path>');
  assert.equal(clean('calls &#96;/usr/bin/env node&#96; then checks'), 'calls &#96;<path>&#96; then checks');
  for (const path of ['src/[id]/[slug].tsx', 'src/(tabs)/index.js']) assert.equal(clean(path), path);
  assert.doesNotMatch(publicText('missing /home/demo/Client Plans/notes.txt'), /Plans|notes/u);
});

test('#202: recognize quoted path endings across possessives, punctuation and Windows separators', () => {
  for (const [value, expected] of [
    ["open '/vol/Parents' Evening/notes draft.txt' failed", "open '<path>' failed"],
    ["read '/tmp/Designers' Plans/private notes.txt' then '/opt/Next File' failed", "read '<path>' then '<path>' failed"],
    ['open `C:\\Program Files\\Example App\\` then retry', 'open `<path>` then retry'],
    ['check "/opt/Secret Folder"—retry', 'check "<path>"—retry'],
    ['open / Leading file.txt', 'open <path>'],
    ['error:/volume/Team Name/private.txt', 'error:<path>'],
  ]) assert.equal(clean(value), expected);
});

test('#202: relative locations and separator prose survive Markdown encoding and line folding', () => {
  const paths = ['src/café/[slug].tsx', 'src/home/page.tsx', 'src/[id]/page.tsx', 'src/(tabs)/index.js'];
  for (const path of paths) {
    const value = path + ' calls client-name in src/dashboard/page.tsx';
    const finding = { id: 'sample', severity: 'medium', failureScenario: value };
    const record = { id: 'fu-123456abcdef', finding: { severity: 'medium', class: value + '\nread / write\nsee src/docs' }, status: 'open' };
    const render = fields => withFollowUps(SUMMARY_START + '\n' + SUMMARY_END, { records: [record], unavailable: [] }, fields);
    const detail = publicationDetail({ state, pin, render, references: [] }, clean);
    assert.match(detail, /read \/ write see src\/docs/u);
    const { summary } = renderRisk({ ...packet, findings: [finding] }, [], [], clean);
    for (const text of [detail, summary]) {
      assert.ok(text.replaceAll('&#91;', '[').replaceAll('&#93;', ']').includes(path + ' calls &lt;redacted&gt; in src/dashboard/page.tsx'), text);
    }
  }
  assert.equal(clean('counts pass / fail / skip per suite'), 'counts pass / fail / skip per suite');
});

test('#202: distinguish closing quotes from later settings and adjacent non-Latin text', () => {
  for (const quote of ['"', "'", '`']) {
    const instruction = ' then set mode=' + quote + 'safe' + quote + ' and retry';
    const open = 'Open ' + quote;
    const path = '/vol/Team Notes/file.txt';
    assert.equal(clean(open + path + quote + instruction), open + '<path>' + quote + instruction);
    assert.equal(clean(open + path + quote + 'を開く'), open + '<path>' + quote + 'を開く');
  }
  assert.equal(clean("'/volume/Parents' Evening/private notes.txt'を開く"), "'<path>'を開く");
});

test('#202: rescanning published text preserves masked relative segments, prose and change counts', () => {
  const value = 'read / write, then src/client-name/test.js\nretry client-name in src/safe.js';
  const record = { id: 'fu-123456abcdef', finding: { class: clean(value), severity: 'medium' }, status: 'open' };
  const render = fields => withFollowUps(SUMMARY_START + '\n' + SUMMARY_END, { records: [record], unavailable: [] }, fields);
  const detail = publicationDetail({ state, pin, render, references: [] }, clean);
  const findings = [{ id: 'f', severity: 'medium', failureScenario: value }];
  const facts = { ...packet.facts, counts: { added: 349, deleted: 89 } };
  const { summary, sections } = renderRisk({ ...packet, facts, findings }, [], [], clean);
  for (const text of [detail, summary]) {
    assert.ok(text.includes('read / write, then src/&lt;redacted&gt;/test.js retry &lt;redacted&gt; in src/safe.js'), text);
  }
  assert.match(sections.join(' '), /\+349 \/ −89 · 0 top-level areas · consumer count unavailable/u);
  assert.equal(clean('cli/test/**/*.test.js misses the case'), 'cli/test/**/*.test.js misses the case');
  assert.equal(clean(publicText('cli/test/**/*.test.js misses the case')), publicText('cli/test/**/*.test.js misses the case'));
  assert.doesNotMatch(clean('see _/volume/Team Folder/notes.txt_'), /Folder|notes/u);
  assert.doesNotMatch(clean(publicText('see _/volume/Team Folder/notes.txt_')), /Folder|notes/u);
});

test('#202: expanded review filters paths before traversal and line folding', () => {
  const evidence = "Open '/vol/../Team Notes/private file.txt' failed\nread /vol/Team Docs/test.txt\nretry in src/safe.js";
  const result = { outcome: 'PASS', summary: 'Check names', findings: [{ id: 'f', path: 'app.js', evidence }] };
  const review = { result, ref: { hash: identity('review') }, receipt: {} };
  const render = fields => renderSummary({ fields, pin, review, candidate: { criteria: [], scope: 'FEATURE' }, candidateRef: { hash: identity('candidate') } });
  const detail = publicationDetail({ state, pin, render, references: [] }, clean);
  assert.doesNotMatch(detail, /Team|Notes|Docs|private file|test\.txt/u);
  assert.match(detail, /failed .*retry in src\/safe\.js/u);
});

test('#202: quoted prose, URLs and glob patterns keep following instructions', () => {
  for (const prefix of ["Open '/vol/Team Notes/file.txt' then check users' permissions", 'Use `read / write`',
    'Compare CI / CD', 'Use `**/*.test.js`', 'Use `https://example.test/docs`']) {
    const value = prefix + ' before client-name in src/help.js';
    const record = { repository: 'app', origin: { kind: 'review' }, dedupKey: 'sample',
      finding: { class: value, severity: 'medium', path: 'app/__/auth/handler.js' } };
    const { title, body } = issueText(record, clean);
    assert.ok(title.endsWith(' before <redacted> in src/help.js'), title);
    assert.ok(body.includes('`__/auth/handler.js`'), body);
    if (prefix.startsWith('Open')) assert.ok(title.includes("then check users' permissions"), title);
    const summary = renderRisk({ ...packet, findings: [{ severity: 'medium', failureScenario: value }] }, [], [], clean).summary;
    assert.ok(summary.includes(' before &lt;redacted&gt; in src/help.js'), summary);
  }
  for (const value of ['see (_/vol/Team Docs/private notes.txt_)', "Open '/vol/Team's Docs/private notes.txt's details",
    "Open '/vol/Team's Drafts/private notes.txt failed", 'Open "/vol/12\\" Monitor/private notes.txt" failed', 'open / 2025 Plan/private notes.txt'])
    assert.doesNotMatch(clean(value), /private notes/u);
});

test('#202: only a generated withheld reference keeps a number containing the run ID', () => {
  const reference = 'issue 124 (repository name withheld)';
  const record = { id: 'fu-123456abcdef', finding: { class: reference, severity: 'medium' }, status: 'new-work',
    decision: { authorityKind: 'policy-default', tracking: { kind: 'issue', reference } } };
  const render = fields => withFollowUps(SUMMARY_START + '\n' + SUMMARY_END, { records: [record], unavailable: [] }, fields);
  const detail = publicationDetail({ state, pin, render, references: [reference] }, clean);
  assert.ok(detail.endsWith(' — ' + reference), detail);
  assert.equal(detail.split(reference).length, 2);
});

test('#202: risk summary filters complete paths before formatting current and retained follow-ups',()=>{
  const findings=[{id:'sample',severity:'medium',followUp:'new-work',failureScenario:'Open "/tmp/Hidden Folder/private file" failed'}];
  const material=['fu-abcdef123456 · Read C:\\Hidden Folder\\private file'];
  const summary=renderRisk({...packet,findings,material,followUpIds:['fu-abcdef123456']},[],[],clean).summary;
  assert.doesNotMatch(summary,/Hidden|Folder|private file/u);
  assert.match(summary,/failed/u);
  assert.match(summary,/fu-abcdef123456/u);
});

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
  const record={id,repository:'app',origin:{},finding:{severity:'medium',class:'check run 24 '+untrusted+' '+id+' '+ref.hash},status:'open'};
  const sibling={...record,repository:'other',id:'fu-aabbcc24ddee'};
  const records=[record,sibling],followUps={records:[record],ids:records.map(row=>row.id)};
  const review={pair:{members:[]}};
  const summary=renderRisk({...packet,...summaryFindings({pin,followUps,review})},[],[],clean).summary;
  assert.ok(summary.includes(id),summary);
  assert.doesNotMatch(summary,/run 24|fu-aaaa24|fu-aabb/);
  const amended={...state,decisions:[{kind:'amend',authority:{kind:'human-confirmed',context:'CLI answer Q1',instruction:'revise'},
    previousDocuments:{'spec.md':{hash:scan.reusedFrom.result}},documents:{'spec.md':ref}}]};
  const render=fields=>withHumanAmendments(withFollowUps(withDependencyScan(SUMMARY_START+'\n'+SUMMARY_END,dependencyScan,true,fields),
    {records,unavailable:[]},fields),amended,fields);
  const detail=publicationDetail({state:amended,section:render(),render,references:[],pin,dependencyScan,followUps,review},clean);
  for(const value of [ref.hash,scan.reusedFrom.result,id,sibling.id,'spec.md 24bbbbbbbbbb'])assert.ok(detail.includes(value),detail);
  assert.equal(summary.split(id).length-1,1);
  assert.equal(detail.split(id).length-1,1);
  assert.equal(detail.split(ref.hash).length-1,1);
  assert.ok(!detail.includes(untrusted));
  assert.doesNotMatch(detail,/run 24/);
});

function fileLinks(paths,removed=[],filter=clean) {
  const files=renderRisk({...packet,facts:{...pin.risk,paths},removed},[],[],filter).sections.at(-1);
  return [...files.matchAll(/^- \[([^\]]+)\]\(([^)]+)\)$/gmu)].map(([,label,url])=>[label,url]);
}

test('#310 home routes retain escaped labels and exact GitHub destinations at both revisions',()=>{
  const paths=['app/home/page.tsx','app/start/page.tsx','app/(tabs)/home/[id]/page.tsx','app/[id]/home/a #1.tsx'];
  const labels=[paths[0],paths[1],'app/(tabs)/home/&#91;id&#93;/page.tsx','app/&#91;id&#93;/home/a &#35;1.tsx'];
  const urls=[paths[0],paths[1],'app/%28tabs%29/home/%5Bid%5D/page.tsx','app/%5Bid%5D/home/a%20%231.tsx'];
  for(const [revision,removed] of [['abc',[]],['base',paths]]) {
    assert.deepEqual(fileLinks(paths,removed),labels.map((label,i)=>[label,'https://github.com/owner/repo/blob/'+revision+'/'+urls[i]]));
  }
  assert.deepEqual(fileLinks(['/home/user/private','/Users/me/key','~/secret','C:\\Users\\name','app/../home/x','app//home/x','file /home/user/x','tmp/~/home/user',
    'app/home/client-name/key','app/home/private-sibling/test','app/home/ghp_aaaaaaaaaaa/file','app/file://host/a']),[]);
});

const scanTime='2026-12-20T11:24:00Z', reuseTime='2026-12-20T12:24:12.456Z';
const pathsForRun = {'24':'icons/24px.svg',auth:'src/auth/login.js'};
const filterFor = (runId,terms=[])=>redactor({context:{repositories:[{alias:'app',followUpRedactions:terms}]}},
  {runId},'app','project',[publicText]);

test('#311 public file links survive run names while configured terms and arbitrary prose stay private',()=>{
  for(const [runId,path] of Object.entries(pathsForRun)) {
    const filter=filterFor(runId);
    assert.deepEqual(fileLinks([path],[],filter),[[path,'https://github.com/owner/repo/blob/abc/'+path]]);
    assert.deepEqual(fileLinks([path],[],filterFor(runId,[path.split('/')[1]])),[]);
    assert.ok(!filter('run '+runId+' saw '+path).includes(runId));
  }
});

async function disclosed(runId,reuse,filter=filterFor(runId)) {
  const publication=await import('../../plugin-src/shared/resources/protocol/current/publication.js');
  const paths=[pathsForRun[runId],'app/home/page.tsx','/home/private/local','../escape'];
  const guard='lib/'+runId+'/guard.js',manifest='lib/'+runId+'/package.json';
  const current={...pin,risk:{...pin.risk,paths},baseFiles:[guard,manifest].map(path=>({path,oid:'same'})),
    files:[...paths,guard,manifest].map(path=>({path,oid:paths.includes(path)?'new':'same'}))};
  const scanId='dependency-scan:app/'+manifest+':EXAMPLE:lib';
  const introduced=[{id:scanId,repository:'app',manifest:'app/'+manifest,vulnId:'EXAMPLE',package:'lib',
    versions:['1'],severity:'high',suppressedOnBranch:{reason:'fixture'}}];
  const times={scannedAt:scanTime,reusedFrom:reuse?{result:identity('old'),scannedAt:scanTime,reusedAt:reuseTime}:null};
  const dependencyScan={ref:{hash:identity('scan')},scan:{...times,outcome:'FAIL',declarations:[],targets:0,
    manifests:['app/'+manifest],introduced,preExisting:[],
    unsupported:[{repository:'app',path:guard,ecosystem:'fixture'}],unavailable:[]}};
  const records=[124,125].map(number=>({id:'fu-'+String(number).padStart(12,'0'),repository:'app',origin:{},
    finding:{severity:'medium',class:'review run '+runId},status:'open',decision:{authorityKind:'policy-default',
      tracking:{kind:'issue',reference:'#'+number}}}));
  const url='https://github.com/owner/other/issues/124';
  records.push({...records[0],id:'fu-123456789abc',decision:{tracking:{kind:'issue',reference:url}}});
  const followUps={records,unavailable:[]};
  const question='https://warren.example/questions/q1';
  const decisions=[{kind:'amend',authority:{kind:'human-confirmed',instruction:'Update scope',context:'Warren question q1 ('+question+')'}}];
  const diagnostic='`../quoted/settings.json` [../bracket/file] **../emphasized/file** __../underlined/file__ #125 #987 owner/other#456 www.example.test/copy GH-987 gh-567 &#987 &#x23;125 &num;125 &#X0023;125';
  const summary='Quoted '+question+' '+diagnostic+' ../shared/config.json Untrusted run '+runId+' #124 #924 '+scanTime+' '+paths[0]+' https://other.test/24 /home/private/leak';
  const findings=[{path:'app/'+paths[0],id:'f',criterion:'R4',evidence:'ghp_abcdefghijk '+url+' token=private-value'}];
  const review={ref:{hash:identity('review')},receipt:{},result:{outcome:'PASS',summary,findings}};
  const target={state:{runId,decisions},references:['#124','#125',url],pin:current,review,dependencyScan,followUps,
    candidate:{criteria:['R1'],scope:'FEATURE'},candidateRef:{hash:identity('pin')}};
  const render=fields=>withFollowUps(withDependencyScan(
    withHumanAmendments(publication.renderSummary({...target,fields}),target.state,fields),dependencyScan,true,fields),followUps,fields);
  const detail=publicationDetail({...target,section:render(),render},filter);
  const gates=[{gate:'code-health',version:1,observed:'FAIL',impact:'review',gaps:[],coverage:[paths[0]],
    findings:[{path:paths[0],severity:'high',disposition:'introduced',label:'large'}]}];
  const proof={verified:true,reason:'enforced',reference:guard};
  const example={...scenario(),evidence:[paths[0],guard],approval:{...proof,independentlyEnforced:true}};
  example.immediate.credits={severity:proof,reach:{reason:'invented',reference:'fake/'+runId+'/claim.js'}};
  example.activation=example.immediate;
  const risk=JSON.stringify([report({purpose:diagnostic+' Check app/../../hidden/output.txt',scenarios:[example]})]);
  const input=await assessmentInputs(store,current,[{reviewer:{modelProvider:'a'},result:{outcome:'PASS',risk}}]);
  assert.ok(input.reports[0].value);
  const exceptions=[{gate:'dependency-scan',reason:'sample',findings:[scanId],coverage:[]}];
  const rendered=renderRisk({...packet,pin:current,gates,detail,exceptions,facts:input.facts,assessment:assess(input)},[],[],filter);
  return [rendered.summary,...rendered.sections].join('\n');
}

test('#311 preserve tracked issue autolinks, scan and reuse times and changed paths only in their public fields',async()=>{
  for(const reuse of [false,true]) {
    const body=await disclosed('24',reuse);
    assert.match(body,/ — #124\n/u);
    assert.match(body,/ — #125\n/u);
    assert.ok(body.includes(reuse?'from '+scanTime+' (reused at '+reuseTime+')':'**Scanned:** '+scanTime+';'),body);
    assert.ok(body.includes('`icons/24px.svg`') && body.includes('`app/home/page.tsx`'));
    assert.equal(body.split(scanTime).length-1,1);
    assert.equal(body.split('#124').length-1,1);
    assert.doesNotMatch(body,/run 24|#924|other\.test|private\/|escape|\/home\/private/);
  }
  const auth=await disclosed('auth',true);
  assert.ok(auth.includes('`src/auth/login.js`'));
  assert.doesNotMatch(auth,/run auth|Untrusted.*src\/auth/u);
  const hidden=await disclosed('24',true,filterFor('24',['124','24px','home',scanTime]));
  assert.doesNotMatch(hidden,/#124|24px|app\/home|11:24:00Z/u);
});


test('#311 pinned gate and finding paths survive, quoted issue URLs and escaped secrets do not',async()=>{
  for(const [runId,path] of Object.entries(pathsForRun)) {
    const body=await disclosed(runId,true);
    assert.ok(body.includes('large — '+path+' · review'),body);
    assert.ok(body.includes('files or manifests · '+path),body);
    assert.ok(body.includes('large · '+path+' · introduced'),body);
    assert.ok(body.includes('`app/'+path+'`'),body);
    assert.equal(body.split('https://github.com/owner/other/issues/124').length-1,1);
    assert.doesNotMatch(body,/abcdefghijk|private-value/u);
  }
});

test('#311 scenario citations, guard claims, approvals and scan paths use only pinned provenance',async()=>{
  for(const [runId,path] of Object.entries(pathsForRun)) {
    const body=await disclosed(runId,true), guard='lib/'+runId+'/guard.js';
    assert.ok(body.includes('(reader) · '+path+', '+guard));
    assert.ok(body.includes('mitigation claim · enforced · '+guard));
    assert.ok(body.includes('Activation approval claim · enforced · '+guard));
    assert.ok(body.includes('**Manifests:** `app/lib/'+runId+'/package.json`'));
    assert.ok(!body.includes('fake/'+runId+'/claim.js'));
    const hidden=await disclosed(runId,true,filterFor(runId,['guard.js','package.json']));
    assert.doesNotMatch(hidden,/guard\.js|package\.json/u);
  }
});

test('#311 only the amendment field may publish the recorded human question URL',async()=>{
  const body=await disclosed('24',false);
  const link='https://warren.example/questions/q1';
  assert.ok(body.includes('('+link+'; spec.md unchanged)'));
  assert.equal(body.split(link).length-1,1);
});

test('#310 traversal in review prose, risk summaries and follow-up text is filtered',async()=>{
  assert.doesNotMatch(await disclosed('24',true),/shared\/config|hidden\/output/u);
  for(const path of ['../shared/config','app/../../shared/config','..\\shared\\config','folder\\..\\shared']) {
    assert.doesNotMatch(clean('See ('+path+') in the log'),/shared/u);
  }
  assert.equal(clean('See the log... and foo..bar/baz'),'See the log... and foo..bar/baz');
});

test('#310 parent paths remain filtered inside quoted Markdown in expanded and risk prose',async()=>{
  assert.doesNotMatch(await disclosed('24',true),/quoted\/settings|bracket\/file|emphasized\/file|underlined\/file/u);
});

test('#311 only tracked occurrences create issue autolinks, even for numbers unrelated to the run',async()=>{
  const body=await disclosed('24',true);
  assert.equal(body.split('#125').length-1,1);
  assert.doesNotMatch(body,/#987|#456|www\.example/u);
});

test('#311 scan instructions and exception IDs retain the pinned manifest directory',async()=>{
  for(const runId of Object.keys(pathsForRun)) {
    const body=await disclosed(runId,true);
    assert.equal(body.split('--target lib/'+runId+'`').length-1,2);
    assert.equal(body.split('dependency-scan:app/lib/'+runId+'/package.json:EXAMPLE:lib').length-1,2);
    const hidden=await disclosed(runId,true,filterFor(runId,['lib/'+runId]));
    assert.ok(!hidden.includes('lib/'+runId));
  }
});

test('#311 exclusions apply across alias and path boundaries and compound scan IDs',async()=>{
  for(const runId of Object.keys(pathsForRun)) {
    const group='app/'+pathsForRun[runId].split('/')[0];
    const body=await disclosed(runId,true,filterFor(runId,['app/lib',group]));
    assert.ok(!body.includes(group+'/'));
    assert.doesNotMatch(body,/app\/lib\/|--target lib\//u);
    const hidden=await disclosed(runId,true,filterFor(runId,['package.json:EXAMPLE']));
    assert.doesNotMatch(hidden,/package\.json:EXAMPLE/u);
  }
});

test('#311 issue shorthand and entity-prefixed numbers in untrusted text stay inert',async()=>{
  assert.doesNotMatch(await disclosed('24',false),/GH-987|gh-567|&#987|&#x0*23;125|&num;125/iu);
});

test('#311 the paired review protects only the originating head, candidate and member receipt fields',()=>{
  const head='a'.repeat(38)+'44', hash='sha256:'+'b'.repeat(62)+'44', candidate='sha256:'+'c'.repeat(62)+'44';
  const ids=[head,hash,candidate], summary='Copied '+ids.join(' ');
  const members=['a','b'].map((modelProvider,i)=>({reviewer:{modelProvider},ref:{hash:i?identity('second'):hash},
    receipt:{},result:{outcome:'PASS',summary,findings:[]}}));
  const target={pin:{...pin,head},review:{pair:{members,outcome:'PASS',selection:{selection:{reason:summary}}}},
    state:{runId:'44',decisions:[],candidate:{hash:candidate}},candidate:{scope:'FEATURE'},candidateRef:{hash:candidate},references:[]};
  const render=fields=>renderSummary({...target,fields});
  const detail=publicationDetail({...target,render,section:render()},filterFor('44'));
  for(const id of ids) assert.equal(detail.split(id).length-1,1,detail);
  assert.doesNotMatch(detail,/Copied .*44/u);
  const excluded=publicationDetail({...target,render,section:render()},filterFor('44',[head,hash,candidate]));
  for(const id of ids) assert.ok(!excluded.includes(id));
});

test('#311 risk evidence keeps real revisions and receipt IDs while masking copies in prose',()=>{
  const head='e'.repeat(38)+'44', hash='sha256:'+'a'.repeat(62)+'44', id='sha256:'+'b'.repeat(62)+'44';
  const copy='Copied '+[head,hash,id].join(' ');
  const current={...pin.risk,head,checks:[{id,outcome:'PASS',test:copy}],receipts:[id]};
  const gates=[{gate:'code-health',version:1,observed:'PASS',receipt:{hash},gaps:[],coverage:[],findings:[]}];
  const proof={reference:id,verified:true,reason:copy};
  const s={...scenario(),evidence:[id],approval:{...proof,independentlyEnforced:true}};
  s.immediate.credits={severity:proof};
  const parsed=parseRisk(JSON.stringify([report({scenarios:[s],purpose:copy},current)]),current);
  assert.ok(parsed.value);
  const assessment=assess({facts:current,reports:[{provider:'a',...parsed}]});
  const rendered=renderRisk({...packet,facts:current,assessment,gates,limitations:[copy]},[],[],filterFor('44'));
  const body=[rendered.summary,...rendered.sections].join('\n');
  assert.equal(body.split(head).length-1,1);
  assert.equal(body.split(hash).length-1,1);
  assert.equal(body.split(id).length-1,4);
  assert.ok(body.includes('Activation approval claim · Copied '));
  assert.ok(body.includes('mitigation claim · Copied '));
  const copies=body.split('\n').filter(line=>line.includes('Copied '));
  assert.equal(copies.length,5);
  for(const line of copies) assert.doesNotMatch(line.split('Copied ')[1].split(' · ')[0],/44/u);
});
