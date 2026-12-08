const fs=require('fs'),{execFileSync}=require('child_process');
const [pr,created,file,head]=process.argv.slice(2),data=JSON.parse(fs.readFileSync(file,'utf8')).data;
const all=[];(function walk(v){if(v&&typeof v==='object'){if(v.type&&v.sequence)all.push(v);for(const x of Object.values(v))walk(x)}})(data);
const events=[...new Map(all.map(e=>[e.sequence,e])).values()].sort((a,b)=>a.sequence-b.sequence);
let ok=true;const say=(label,pass)=>{console.log(label+':',pass?'PASS':'FAIL');ok&&=pass;};
// Constraint 1: the run's feature base is origin/main at run start and in HEAD.
const ws=events.find(e=>e.type==='STARTED')?.payload?.workspace;
const base=ws?.observed?.featureBase,sha=ws?.configuration?.repositories?.repository?.featureBaseSha;
console.log('run start: feature base',sha,'observed',JSON.stringify(base));
let ancestor=false;try{execFileSync('git',['merge-base','--is-ancestor',sha,head]);ancestor=true}catch{}
say('branch starts from origin/main (recorded ref, same commit, ancestor of HEAD)',base?.ref==='refs/remotes/origin/main'&&base?.sha===sha&&ancestor);
// Constraint 2a: PR opened before the first boundary review.
const rounds=events.filter(e=>e.type==='BOUNDARY_REVIEWED'||e.type==='REVIEW_ROUND_STARTED');
console.log(`PR #${pr} created ${created}; boundary review events at ${rounds.map(e=>e.recordedAt).join(', ')||'none yet'}`);
say('PR opened before boundary review round 1',rounds.length===0||Date.parse(created)<Date.parse(rounds[0].recordedAt));
// Constraint 2b: exact check identities are stable across Verifications.
const runs=[];
for(const e of events.filter(e=>e.type==='JOB_FINISHED')){
  const ref=e.payload?.results?.[0];if(!ref)continue;
  let r;try{r=JSON.parse(execFileSync('gatereeve',['read','result',ref.hash,'--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:64*1024*1024}).replace(/^[^{]*/,'')).data?.data?.result}catch{continue}
  if(r?.gate!=='verification')continue;
  const ids=(r.provenance?.agentRun??[]).map(c=>JSON.stringify([c.repository,c.command,c.args]));
  runs.push({seq:e.sequence,at:e.recordedAt,outcome:r.outcome,ids:new Set(ids)});
}
let stable=true;
runs.forEach((run,i)=>{
  const missing=new Set(runs.slice(0,i).flatMap(prev=>[...prev.ids].filter(id=>!run.ids.has(id))));
  console.log(`Verification #${i+1} (event ${run.seq}, ${run.at}, ${run.outcome}): ${run.ids.size} check identities, ${missing.size} earlier identities missing`);
  for(const id of missing){stable=false;console.log('  missing:',id)}
});
say('check identities (repository, command, complete arguments) stable across Verifications',stable);
process.exit(ok?0:1);
