const fs=require('fs'),{execFileSync}=require('child_process');
const [pr,created,file,head]=process.argv.slice(2),data=JSON.parse(fs.readFileSync(file,'utf8')).data;
const all=[];(function walk(v){if(v&&typeof v==='object'){if(v.type&&v.sequence)all.push(v);for(const x of Object.values(v))walk(x)}})(data);
const events=[...new Map(all.map(e=>[e.sequence,e])).values()].sort((a,b)=>a.sequence-b.sequence);
let ok=true;const say=(label,pass)=>{console.log(label+':',pass?'PASS':'FAIL');ok&&=pass;};
const git=(...args)=>{try{execFileSync('git',args,{stdio:'ignore'});return true}catch{return false}};
const mergeBase=commit=>{try{return execFileSync('git',['merge-base',commit,'origin/main'],{encoding:'utf8'}).trim()}catch{return null}};
// Constraint: the run's feature base is origin/main at run start, and the
// current featureBaseSha (after any main merge) is on origin/main and in HEAD.
const ws=events.find(e=>e.type==='STARTED')?.payload?.workspace;
const base=ws?.observed?.featureBase,sha=ws?.configuration?.repositories?.repository?.featureBaseSha;
const current=JSON.parse(fs.readFileSync('.agentic-workflow.json','utf8')).repositories.repository.featureBaseSha;
console.log('run start: feature base',sha,'observed',JSON.stringify(base),'; current featureBaseSha',current);
say('branch starts from origin/main (recorded ref, same commit, ancestor of HEAD)',base?.ref==='refs/remotes/origin/main'&&base?.sha===sha&&git('merge-base','--is-ancestor',sha,head));
console.log('merge base of HEAD and origin/main',mergeBase(head),'; origin/main',execFileSync('git',['rev-parse','origin/main'],{encoding:'utf8'}).trim());
say('origin/main (fetched by this receipt) is an ancestor of HEAD: main is merged in',git('merge-base','--is-ancestor','origin/main',head));
say('current featureBaseSha is the merge base of HEAD and origin/main and descends from the run-start base',
  current===mergeBase(head)&&git('merge-base','--is-ancestor',sha,current));
// Constraint: PR opened before the first boundary review.
const rounds=events.filter(e=>e.type==='BOUNDARY_REVIEWED'||e.type==='REVIEW_ROUND_STARTED');
console.log(`PR #${pr} created ${created}; boundary review events at ${rounds.map(e=>e.recordedAt).join(', ')||'none yet'}`);
say('PR opened before boundary review round 1',rounds.length===0||Date.parse(created)<Date.parse(rounds[0].recordedAt));
// Constraint: check identities. Each Verification's declared checks come
// from its retained input in the run store, including the running one.
const status=JSON.parse(execFileSync('gatereeve',['status','--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:64*1024*1024}).replace(/^[^{]*/,'')).data;
const store=status.runStore.directory;
const healthOf=c=>JSON.stringify([c.command,...(c.args??[])]).includes('code-health');
const baseOf=c=>{const i=(c.args??[]).indexOf('--base');return i>=0?c.args[i+1]:null};
const runs=events.filter(e=>e.type==='JOB_STARTED'&&JSON.stringify(e.payload.gates)==='["verification"]').map(e=>{
  const input=JSON.parse(fs.readFileSync(`${store}/objects/${e.payload.input.hash.replace('sha256:','')}`,'utf8'));
  const checks=input.configuration?.checks;
  if(!Array.isArray(checks)||!checks.length)throw new Error(`Verification job ${e.payload.jobId} has no declared checks`);
  const finished=events.some(x=>x.type==='JOB_FINISHED'&&x.payload.jobId===e.payload.jobId);
  const health=checks.filter(healthOf);
  // The featureBaseSha the Verification's retained candidate records.
  const candidate=JSON.parse(fs.readFileSync(`${store}/objects/${input.candidate.hash.replace('sha256:','')}`,'utf8'));
  const recorded=candidate.repositories?.[0]?.identity?.featureBaseSha??null,candidateHead=candidate.repositories?.[0]?.head??null;
  return {seq:e.sequence,at:e.recordedAt,finished,recorded,candidateHead,ids:checks.filter(c=>!healthOf(c)).map(c=>JSON.stringify([c.repository,c.command,c.args])),
    health:health.map(c=>({base:baseOf(c),rest:JSON.stringify([c.repository,c.command,(c.args??[]).filter((a,i,all)=>a!=='--base'&&all[i-1]!=='--base')])}))};
});
let stable=runs.length>0;
runs.forEach((run,i)=>{
  const ids=new Set(run.ids);
  const missing=new Set(runs.slice(0,i).flatMap(prev=>prev.ids.filter(id=>!ids.has(id))));
  const added=i?run.ids.filter(id=>!runs[i-1].ids.includes(id)).length:run.ids.length;
  console.log(`Verification #${i+1} (event ${run.seq}, ${run.at}, ${run.finished?'finished':'running: this receipt'}): ${ids.size} declared check identities, ${added} new, ${missing.size} earlier identities missing; code-health base ${run.health.map(h=>h.base).join(',')||'none'}, candidate featureBaseSha ${run.recorded} (merge base of candidate head ${run.candidateHead} and origin/main)`);
  for(const id of missing){stable=false;console.log('  missing:',id)}
  if(run.health.length!==1||run.health[0].base!==run.recorded){stable=false;console.log(`  code-health --base ${run.health.map(h=>h.base).join(',')||'missing'} differs from the candidate's featureBaseSha ${run.recorded}`)}
  if(!run.candidateHead||run.recorded!==mergeBase(run.candidateHead)){stable=false;console.log(`  candidate featureBaseSha ${run.recorded} is not the merge base of its head ${run.candidateHead} and origin/main`)}
  if(i&&runs[i-1].health.length){
    const [prev,cur]=[runs[i-1].health[0],run.health[0]];
    const good=cur&&cur.rest===prev.rest&&cur.base&&git('merge-base','--is-ancestor',cur.base,'origin/main')&&git('merge-base','--is-ancestor',cur.base,head)&&git('merge-base','--is-ancestor',prev.base,cur.base);
    if(!good){stable=false;console.log('  code-health check changed beyond its --base, or its base is not a later origin/main commit in HEAD:',JSON.stringify(cur))}
  }
});
const latest=runs.at(-1);
console.log(`Identities of the latest Verification (event ${latest?.seq}):`);
for(const id of latest?.ids??[])console.log('  ',id);
for(const h of latest?.health??[])console.log('   code-health',h.rest,'--base',h.base);
say("declared check identities of every earlier Verification appear unchanged in every later one, and the code-health check differs only in its --base, which equals each Verification candidate's featureBaseSha, the merge base of that candidate's head and origin/main, and never moves back",stable);
process.exit(ok?0:1);
