const fs=require('fs'),{execFileSync}=require('child_process');
const created=process.argv[2],data=JSON.parse(fs.readFileSync(process.argv[3],'utf8')).data;
const all=[];(function walk(v){if(v&&typeof v==='object'){if(v.type&&v.sequence)all.push(v);for(const x of Object.values(v))walk(x)}})(data);
const events=[...new Map(all.map(e=>[e.sequence,e])).values()].sort((a,b)=>a.sequence-b.sequence);
const rounds=events.filter(e=>e.type==='BOUNDARY_REVIEWED');
let ok=true;
console.log('PR #263 created',created,'; boundary rounds recorded at',rounds.map(e=>e.recordedAt).join(', '));
const before=rounds.length>0&&Date.parse(created)<Date.parse(rounds[0].recordedAt);
console.log('PR opened before round 1:',before?'PASS':'FAIL');ok&&=before;
const runs=[];
for(const e of events.filter(e=>e.type==='JOB_FINISHED')){
  const ref=e.payload?.results?.[0];if(!ref)continue;
  const r=JSON.parse(execFileSync('gatereeve',['read','result',ref.hash,'--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:64*1024*1024})).data?.data?.result;
  if(r?.gate!=='verification')continue;
  // The protocol builds the code-health check itself from the run's
  // featureBaseSha; its --base follows the required main merges (#261, #262).
  const bases=[];
  const ids=(r.provenance?.agentRun??[]).map(c=>{
    const at=c.args.indexOf('--base'),generated=c.args.some(a=>a.endsWith('/code-health/cli.js'))&&at>=0;
    if(generated)bases.push(c.args[at+1]);
    return JSON.stringify([c.repository,c.command,generated?c.args.map((a,k)=>k===at+1?'<featureBaseSha>':a):c.args]);
  });
  runs.push({seq:e.sequence,at:e.recordedAt,outcome:r.outcome,ids:new Set(ids),bases});
}
runs.forEach((run,i)=>{
  const dropped=runs.slice(0,i).flatMap(prev=>[...prev.ids].filter(id=>!run.ids.has(id)));
  const added=i?[...run.ids].filter(id=>!runs[i-1].ids.has(id)).length:run.ids.size;
  console.log(`Verification #${i+1} (event ${run.seq}, ${run.at}, ${run.outcome}): ${run.ids.size} checks, ${added} new, ${new Set(dropped).size} earlier identities missing; generated code-health base ${run.bases.join(',')||'-'}`);
  if(dropped.length){ok=false;for(const id of new Set(dropped))console.log('  missing:',id)}
});
console.log('check identities stable across rounds:',runs.length&&ok?'PASS':'FAIL');
process.exit(ok&&runs.length?0:1);
