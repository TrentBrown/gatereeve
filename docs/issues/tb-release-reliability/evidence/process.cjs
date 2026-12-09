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
// Constraint: main is never merged into the branch, and the configured
// feature base is still the one recorded at run start.
const configured=JSON.parse(fs.readFileSync('.agentic-workflow.json','utf8')).repositories.repository.featureBaseSha;
const merges=execFileSync('git',['rev-list','--merges',`${sha}..${head}`],{encoding:'utf8'}).trim();
console.log('configured featureBaseSha',configured,'merge commits since the feature base:',merges||'none');
say('no merge commit since the feature base and featureBaseSha unchanged since run start',merges===''&&configured===sha);
// Constraint 2a: PR opened before the first boundary review.
const rounds=events.filter(e=>e.type==='BOUNDARY_REVIEWED'||e.type==='REVIEW_ROUND_STARTED');
console.log(`PR #${pr} created ${created}; boundary review events at ${rounds.map(e=>e.recordedAt).join(', ')||'none yet'}`);
say('PR opened before boundary review round 1',rounds.length===0||Date.parse(created)<Date.parse(rounds[0].recordedAt));
// Constraint 2b: exact check identities are stable across Verifications.
// Each Verification's declared checks come from its retained input in the
// run store, including the Verification running this receipt (its
// JOB_STARTED is already recorded). Any read failure fails the receipt.
const status=JSON.parse(execFileSync('gatereeve',['status','--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:64*1024*1024}).replace(/^[^{]*/,'')).data;
const store=status.runStore.directory;
const runs=events.filter(e=>e.type==='JOB_STARTED'&&JSON.stringify(e.payload.gates)==='["verification"]').map(e=>{
  const input=JSON.parse(fs.readFileSync(`${store}/objects/${e.payload.input.hash.replace('sha256:','')}`,'utf8'));
  const checks=input.configuration?.checks;
  if(!Array.isArray(checks)||!checks.length)throw new Error(`Verification job ${e.payload.jobId} has no declared checks`);
  const finished=events.some(x=>x.type==='JOB_FINISHED'&&x.payload.jobId===e.payload.jobId);
  return {seq:e.sequence,at:e.recordedAt,finished,ids:checks.map(c=>JSON.stringify([c.repository,c.command,c.args]))};
});
let stable=runs.length>0;
runs.forEach((run,i)=>{
  const ids=new Set(run.ids);
  const missing=new Set(runs.slice(0,i).flatMap(prev=>prev.ids.filter(id=>!ids.has(id))));
  const added=i?run.ids.filter(id=>!runs[i-1].ids.includes(id)).length:run.ids.length;
  console.log(`Verification #${i+1} (event ${run.seq}, ${run.at}, ${run.finished?'finished':'running: this receipt'}): ${ids.size} check identities, ${added} new, ${missing.size} earlier identities missing`);
  for(const id of missing){stable=false;console.log('  missing:',id)}
});
const latest=runs.at(-1);
console.log(`Identities of the latest Verification (event ${latest?.seq}):`);
for(const id of latest?.ids??[])console.log('  ',id);
say('check identities (repository, command, complete arguments) of every earlier Verification appear unchanged in every later one, including the running one',stable);
process.exit(ok?0:1);
