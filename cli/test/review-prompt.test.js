import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prepared, pairedAdapters } from './helpers/paired-review-fixture.js';
import { reviewers, revise } from './helpers/round-fixture.js';
import { fixed, disputed } from './helpers/sweep-fixture.js';
import { promptCharacters, MAX_PROMPT_CHARACTERS_LIMIT as limit } from '../../plugin-src/shared/resources/protocol/local-agent-adapters.js';
import { fitReviewPrompt, writeRepairEvidence } from '../../plugin-src/shared/resources/protocol/current/review-prompt.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { shapeHistory,HISTORY_TIERS } from '../../plugin-src/shared/resources/protocol/current/review-history.js';

test('oversized mandatory content refuses the pair before reservation or launch', async t => {
  const f = await prepared(t, 'full');
  const calls = pairedAdapters(f);
  await writeFile(join(f.home, 'tracker.md'), 'x'.repeat(limit));
  const before = (await f.core.state()).events.length;
  await assert.rejects(f.request('review.execute', {}, 'too-large'), /prompt.*\d+.*524288/i);
  assert.equal(calls(), 0);
  assert.deepEqual((await f.core.state()).events.slice(before).map(e => e.type), []);
});

test('a large pair retains complete repeated sites and sealed originals for each reviewer', async t => {
  const f = await prepared(t);
  reviewers(f, { findings: { codex: [{ path: 'app/app.js', evidence: '[high] Incorrect value' }] } });
  await f.request('review.execute', {}, 'original');
  await revise(f, { 'app.js': 'export const answer = 42;\n' }, 'repaired');
  const sites = Array.from({length:256}, (_,i) => ({path:'app/'+'長'.repeat(1010),line:1+i%3}));
  const claims = [fixed('codex/codex-finding-0','Corrected value',{sites})];
  const resolved = verdict => { verdict.dispositions = [{ id:claims[0].findingId, status:'resolved', evidence:'app.js now exports 42.' }]; };
  const calls = reviewers(f,{ patch:{codex:resolved,'claude-code':resolved} });
  const seen = [];
  for (const adapter of Object.values(f.core.runtime.evaluators)) {
    const run = adapter.runStage.bind(adapter);
    adapter.runStage = async request => {
      const {repositoryPath:root,input} = request;
      const file = join(root,'history/repairs.json');
      seen.push({root, size:promptCharacters(request), input, data:JSON.parse(await readFile(file)), mode:(await stat(file)).mode});
      return run(request);
    };
  }
  const retained = [];
  const put = f.core.store.putJson.bind(f.core.store);
  t.mock.method(f.core.store,'putJson',async value => {
    if (value?.sweepRecords && value.gates?.includes('review')) retained.push(value.reviewRound);
    return put(value);
  });
  const {event} = await f.request('review.execute', {claims}, 'repair');
  assert.equal(retained.length,2,'Only dispatched jobs persist the full review input');
  assert.ok(retained[0] && retained[0] === retained[1]);
  const reused = await f.request('review.execute', {claims}, 'reuse-repair');
  assert.ok(reused.event.payload.outcomes.every(row => row.reused));
  assert.equal(retained.length,2,'Reusing both verdicts must not persist another pair of full inputs');
  assert.equal(seen.length, 2, event.payload.outcomes.map(o=>o.reason).join(' '));
  assert.equal(calls(), 2);
  assert.notEqual(seen[0].root,seen[1].root);
  for (const item of seen) {
    assert.ok(item.size <= limit);
    assert.equal(item.mode & 0o222,0);
    assert.deepEqual(item.data.claims,claims);
    assert.deepEqual(item.data.sweepRecords.records[0].sites,sites);
    assert.match(item.input.sweepRecords.guide,/history\/repairs.json/);
    assert.equal(item.input.sweepRecords.records.length,1);
  }
  for (const row of event.payload.outcomes) {
    const report = await f.core.store.json(row.results[0]);
    const input = await f.core.store.json(report.input);
    assert.deepEqual(input.claims,claims);
    assert.deepEqual(input.sweepRecords,seen[0].data.sweepRecords);
  }
});

const envelope = { instructions:'Inspect the change.', outputSchema:{type:'object'} };
const fit = (packet,cap) => fitReviewPrompt(packet,[],new Map(),envelope,cap);
const chars = input => promptCharacters({...envelope,input});

test('already fitting large input survives equality, Unicode and one-character overflow', () => {
  const summary = shapeHistory([],new Map(),HISTORY_TIERS[0]).summary;
  for (const on of [false,true]) {
    const packet = {history:[],historyIndex:summary, claims:[],text:'👋',...(on?{selfValidation:{tool:'validate_verdict'}}:{})};
    packet.text += 'x'.repeat(limit-chars(packet));
    assert.deepEqual(fit(packet).input,packet);
    assert.throws(()=>fit({...packet,text:packet.text+'x'}),/524289.*524288/);
  }
  const claim=fixed('X','current',{sites:Array.from({length:256},()=>({path:'a'.repeat(710),line:7}))});
  const packet={claims:[claim],sweepRecords:{records:[{...claim.sweep,round:1,classId:'x',findingId:'X'}]},
    roundPolicy:{round:1},history:[],historyIndex:summary};
  assert.deepEqual(fit(packet,chars(packet)).input,packet);
  const compact=fit(packet,chars(packet)-1);
  assert.equal(compact.input.sweepRecords.records[0].claimIndex,0);
  assert.equal(compact.fitted.characters,chars(compact.input));
  assert.equal(compact.input.claims[0].sweep.sites[0].lines.length,256);
});

test('compact references preserve exact claim identity, historical order and equal lines', () => {
  const sites=[...[1,1,2].map(line=>({path:'a',line})),{path:'b',line:1},{path:'a',line:1}];
  const claims=[fixed('x'),fixed('x','new',{sites,fix:'a'.repeat(3000)})];
  const records=[1,2,3].map(round=>({round,classId:'C',findingId:'x',...claims[1].sweep}));
  const packet={claims,sweepRecords:{records},roundPolicy:{round:3}};
  const projected=fit(packet,chars(fit(packet).input)-1);
  const rows=projected.input.sweepRecords.records;
  assert.equal(rows[2].claimIndex,1);
  for (const [i,row] of rows.slice(0,2).entries()) {
    assert.equal(row.round,i+1);
    assert.deepEqual(row.sites.flatMap(s=>s.lines.map(line=>({path:s.path,line}))),sites);
  }
  assert.deepEqual(projected.repairs,{claims,sweepRecords:{records}});
});

test('file fallback identifies all records and claims, including disputed-only evidence', async t => {
  const f=await prepared(t);
  for (const fixedClaim of [true,false]) {
    const claims=Array.from({length:6},()=>fixedClaim?fixed('f','a'.repeat(4000)):disputed('f','b'.repeat(4000)));
    const packet={claims};
    if(fixedClaim)packet.sweepRecords={records:[1,2].map(round=>({round,findingId:'f',classId:'C',...claims[0].sweep}))};
    const {input,repairs,fitted}=fit(packet,4000);
    const pointer=input.sweepRecords??input.claims;
    assert.equal(pointer.file,'history/repairs.json');
    assert.equal(pointer.digest,identity(repairs));
    assert.equal(pointer.claimCount,6);
    assert.equal(pointer.recordCount,fixedClaim?2:0);
    assert.equal(chars(input),fitted.characters);
    assert.match(pointer.guide,/UNAVAILABLE/);
    assert.deepEqual(repairs.claims,claims);
    await assert.rejects(writeRepairEvidence(f.root,repairs),{code:'ENOENT'});
  }
});

for (const larger of ['codex','claude-code']) test(larger+' alone can prevent reservation at the character boundary', async t => {
  const f=await prepared(t,'full');
  const calls=pairedAdapters(f);
  const adapters=f.core.runtime.evaluators;
  adapters[larger].selfValidation=true;
  const {preflightReview}=await import('../../plugin-src/shared/resources/protocol/current/execution.js');
  const {state,events}=await f.core.state();
  const tracker=join(f.home,'tracker.md');
  await writeFile(tracker,'x');
  const measure=async provider=>{
    const {modelProvider,reason,...configuration}=state.reviewerSelection.selection.reviewers.find(r=>r.provider===provider);
    configuration.reviewerSelection=state.reviewerSelection.event;
    return preflightReview(f.core,{gates:['review'],configuration},{id:'preview-'+provider},
      {state,events,initialEstablished:false,onePair:false,adapter:adapters[provider]});
  };
  // Risk evidence moves to a sealed file near the cap. Measure again
  // after that transition so the exact one-character probe remains exact.
  const inline=await Promise.all(Object.keys(adapters).map(measure));
  const offset=limit-Math.max(...inline);
  await writeFile(tracker,'x'.repeat(offset+1));
  const sizes=await Promise.all(Object.keys(adapters).map(measure));
  const pad=limit-Math.max(...sizes);
  assert.ok(sizes[0]!==sizes[1]);
  await writeFile(tracker,'x'.repeat(offset+pad+2));
  await assert.rejects(f.request('review.execute',{},'overflow'),/524289.*524288/);
  assert.equal(calls(),0);
  assert.equal((await f.core.state()).events.length,events.length);
  await writeFile(tracker,'x'.repeat(offset+pad+1));
  const observed={};
  for(const [provider,adapter] of Object.entries(adapters)){
    const run=adapter.runStage.bind(adapter);
    adapter.runStage=async request=>{
      observed[provider]=promptCharacters(request);
      assert.equal(Boolean(request.selfValidation),provider===larger);
      return run(request);
    };
  }
  const result=await f.request('review.execute',{},'fits');
  assert.equal(calls(),2,JSON.stringify(result.event.payload.outcomes));
  assert.deepEqual(Object.keys(adapters).map(p=>observed[p]),sizes.map(size=>size+pad));
  assert.equal(observed[larger],limit);
});

async function verifyProjection(request,fitted,packet) {
  const {claims}=packet;
  assert.equal(promptCharacters(request),fitted.characters);
  assert.ok(fitted.fits);
  const pointer=request.input.sweepRecords;
  assert.equal(pointer.recordCount,6);
  assert.equal(pointer.claimCount,3);
  assert.equal(pointer.records,undefined);
  assert.match(pointer.guide,/every record/);
  const path=join(request.repositoryPath,pointer.file);
  const original=JSON.parse(await readFile(path));
  assert.deepEqual(original,{claims,sweepRecords:packet.sweepRecords});
  assert.equal(pointer.digest,identity(original));
  assert.equal((await stat(path)).mode&0o222,0);
  assert.ok((await readFile(join(request.repositoryPath,'validation/context.json'),'utf8')).includes(claims[0].sweep.sites[1].path));
}

// Exercise the same sealed materialization entry used on a Warren host,
// including its relocated-source callback, and compare local reconstruction.
test('managed and local views agree on indexed repairs, validation and isolated read-only files', async t=>{
  const { materializeIndependentReview } = await import('../../plugin-src/shared/resources/protocol/current/execution.js');
  const { reviewRequestIdentity } = await import('../../plugin-src/shared/resources/protocol/current/warren-review-request.js');
  const {core}=await prepared(t);
  const {state}=await core.state(), candidate=await core.store.json(state.candidate);
  const sites=Array.from({length:256},(_,i)=>({path:String(i)+'a'.repeat(1010),line:i+1}));
  const claims=['F1','F2','F3'].map(id=>fixed(id,'changed',{sites}));
  const records=[2,3].flatMap(round=>claims.map(c=>({...c.sweep,findingId:c.findingId,classId:'class',round})));
  const contractContext={gates:['review'],claims,candidate,changes:null,history:[],reconsiderClosures:[],replacements:[]};
  const packet={claims,sweepRecords:{records,guide:'Verify each record.'},roundPolicy:{round:3},criteria:candidate.criteria,
    gates:['review'],consumedReferences:[],history:[],historyIndex:null};
  const roots=[],digests=[];
  let checks=0;
  for(const managed of [false,true]){
    const shaped=await materializeIndependentReview({core,state,candidate,prepared:state.candidate,configuration:{},
      packet:structuredClone(packet),jobId:identity({managed}).slice(7),history:[],priorities:new Map(),ledgers:{},
      contractContext,documents:[],selfValidation:true,...(managed?{sourceCheck:async s=>{checks++;assert.deepEqual(s,candidate);},
        sourceFeatureHome:core.context.featureHome}:{})});
    try {
      const {request}=shaped;
      await verifyProjection(request,shaped.fitted,packet);
      roots.push(request.repositoryPath);
      digests.push(reviewRequestIdentity(request));
    } finally { await shaped.view.close(); }
  }
  assert.equal(checks,1);
  assert.notEqual(roots[0],roots[1]);
  assert.equal(digests[0],digests[1]);
});
