// R7 process receipt; see process.sh. Any read failure fails the receipt.
const fs=require('fs'),{execFileSync}=require('child_process');
const [pr,created,file,head]=process.argv.slice(2),data=JSON.parse(fs.readFileSync(file,'utf8')).data;
const all=[];(function walk(v){if(v&&typeof v==='object'){if(v.type&&v.sequence)all.push(v);for(const x of Object.values(v))walk(x)}})(data);
const events=[...new Map(all.map(e=>[e.sequence,e])).values()].sort((a,b)=>a.sequence-b.sequence);
const git=args=>execFileSync('git',args,{encoding:'utf8'}).trim();
const ancestor=(a,b)=>{try{execFileSync('git',['merge-base','--is-ancestor',a,b]);return true}catch{return false}};
let ok=true;const say=(label,pass)=>{console.log(label+':',pass?'PASS':'FAIL');ok&&=pass;};
// The PR was opened before the first boundary review.
const rounds=events.filter(e=>e.type==='BOUNDARY_REVIEWED'||e.type==='REVIEW_ROUND_STARTED');
console.log(`PR #${pr} created ${created}; boundary review events at ${rounds.map(e=>e.recordedAt).join(', ')||'none yet'}`);
say('PR opened before boundary review round 1',rounds.length===0||Date.parse(created)<Date.parse(rounds[0].recordedAt));
// featureBaseSha is the merge base with origin/main and in HEAD.
const config=JSON.parse(fs.readFileSync('.agentic-workflow.json','utf8')).repositories.repository;
const mergeBase=git(['merge-base',head,'refs/remotes/origin/main']);
console.log(`featureBaseSha ${config.featureBaseSha}; merge base with origin/main ${mergeBase}; origin/main ${git(['rev-parse','refs/remotes/origin/main'])}`);
say('featureBaseSha equals the merge base with origin/main and is an ancestor of HEAD',config.featureBaseSha===mergeBase&&ancestor(config.featureBaseSha,head));
// Each Verification: its candidate's target is the main tip when the
// candidate was prepared, inside the candidate head; its declared checks.
const status=JSON.parse(execFileSync('node',['cli/bin/workflow.js','status','--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:64*1024*1024}).replace(/^[^{]*/,'')).data;
const object=ref=>JSON.parse(fs.readFileSync(`${status.runStore.directory}/objects/${ref.hash.replace('sha256:','')}`,'utf8'));
const prepared=new Map(events.filter(e=>e.type==='CANDIDATE').map(e=>[e.payload.hash,e.recordedAt]));
const runs=events.filter(e=>e.type==='JOB_STARTED'&&JSON.stringify(e.payload.gates)==='["verification"]').map(e=>{
  const input=object(e.payload.input),checks=input.configuration?.checks;
  if(!Array.isArray(checks)||!checks.length)throw new Error(`Verification job ${e.payload.jobId} has no declared checks`);
  const candidate=object(input.candidate),pin=candidate.repositories.find(row=>row.alias==='repository');
  return {seq:e.sequence,at:e.recordedAt,kind:input.configuration.validation?.kind,pin,preparedAt:prepared.get(input.candidate.hash),
    finished:events.some(x=>x.type==='JOB_FINISHED'&&x.payload.jobId===e.payload.jobId),ids:checks.map(c=>JSON.stringify([c.repository,c.command,c.args,c.purpose==='code-health'?'code-health':null]))};
});
let stable=runs.length>0,targets=runs.length>0;
runs.forEach((run,i)=>{
  const tip=run.preparedAt?git(['rev-list','-1','--first-parent',`--before=${run.preparedAt}`,'refs/remotes/origin/main']):null;
  const pinned=run.pin?.target===tip&&ancestor(run.pin.target,run.pin.head);
  const codeHealthBase=run.pin?.target??run.pin?.base;
  console.log(`Verification #${i+1} (${run.kind}, event ${run.seq}, ${run.at}, ${run.finished?'finished':'running: this receipt'}): candidate prepared ${run.preparedAt}, target ${run.pin?.target}, main tip then ${tip}: ${pinned?'PASS':'FAIL'}; code-health --base ${codeHealthBase} (candidate base ${run.pin?.base})`);
  targets&&=pinned&&codeHealthBase===run.pin.base;
  const ids=new Set(run.ids);
  const missing=new Set(runs.slice(0,i).flatMap(prev=>prev.ids.filter(id=>!ids.has(id))));
  console.log(`  ${ids.size} declared check identities, ${i?run.ids.filter(id=>!runs[i-1].ids.includes(id)).length:run.ids.length} new, ${missing.size} earlier identities missing`);
  for(const id of missing){stable=false;console.log('  missing:',id)}
});
console.log(`Declared identities of the latest Verification (event ${runs.at(-1)?.seq}):`);
for(const id of runs.at(-1)?.ids??[])console.log('  ',id);
say('each Verification candidate targets the main tip at its preparation, and code-health --base equals that candidate\'s feature base',targets);
say('agent-specified check identities (repository, command, complete arguments) of every earlier Verification appear unchanged in every later one, including the running one',stable);
process.exit(ok?0:1);
