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
// The code-health check is declared with purpose "code-health"; the core runs
// its own wrapper with `--base <candidate target>`, so the base is read from
// the retained receipt (finished Verifications) or the candidate target (the
// running one), never from the declared arguments.
const healthOf=c=>c.purpose==='code-health';
const obj=h=>JSON.parse(fs.readFileSync(`${store}/objects/${h.replace('sha256:','')}`,'utf8'));
const baseOf=args=>{const i=(args??[]).indexOf('--base');return i>=0?args[i+1]:null};
const runs=events.filter(e=>e.type==='JOB_STARTED'&&JSON.stringify(e.payload.gates)==='["verification"]').map(e=>{
  const input=obj(e.payload.input.hash);
  const checks=input.configuration?.checks;
  if(!Array.isArray(checks)||!checks.length)throw new Error(`Verification job ${e.payload.jobId} has no declared checks`);
  const finishedEvent=events.find(x=>x.type==='JOB_FINISHED'&&x.payload.jobId===e.payload.jobId);
  // The featureBaseSha and target the Verification's retained candidate records.
  const candidate=obj(input.candidate.hash),repo=candidate.repositories?.[0]??{};
  const recorded=repo.identity?.featureBaseSha??null,candidateHead=repo.head??null;
  let healthBase=null,healthSource='none',healthShape=null;
  if(checks.some(healthOf)){
    if(finishedEvent){
      const result=obj(finishedEvent.payload.results[0].hash),receipts=result.runner?obj(result.runner.hash).receipts:[];
      const receipt=receipts.find(r=>r.purpose==='code-health');
      healthBase=baseOf(receipt?.args);healthSource='receipt';
      // The executed command and every argument but the --base value.
      // GateReeve recognizes code-health receipts by command shape, not by one
      // installation's wrapper path, so the node binary and wrapper location are
      // reduced to their names (the CLI moved from rc.40 to the rc.46 plugin).
      const shape=a=>/resources\/code-health\/cli\.js$/u.test(a)?'<install>/resources/code-health/cli.js':a;
      healthShape=receipt?JSON.stringify([receipt.repository,receipt.command.split('/').at(-1),receipt.args.map((a,i,all)=>all[i-1]==='--base'?'<base>':shape(a))]):null;
    }else{healthBase=repo.target??null;healthSource='candidate target (running)'}
  }
  return {seq:e.sequence,at:e.recordedAt,finished:Boolean(finishedEvent),recorded,candidateHead,health:checks.some(healthOf),healthBase,healthSource,healthShape,
    ids:checks.map(c=>JSON.stringify([c.repository,c.command,c.args]))};
});
let stable=runs.length>0;
const firstHealth=runs.findIndex(run=>run.health);
runs.forEach((run,i)=>{
  const ids=new Set(run.ids);
  const missing=new Set(runs.slice(0,i).flatMap(prev=>prev.ids.filter(id=>!ids.has(id))));
  const added=i?run.ids.filter(id=>!runs[i-1].ids.includes(id)).length:run.ids.length;
  console.log(`Verification #${i+1} (event ${run.seq}, ${run.at}, ${run.finished?'finished':'running: this receipt'}): ${ids.size} declared check identities, ${added} new, ${missing.size} earlier identities missing; code-health ${run.health?`base ${run.healthBase} (${run.healthSource})`:'not declared'}; candidate featureBaseSha ${run.recorded} (head ${run.candidateHead})`);
  for(const id of missing){stable=false;console.log('  missing:',id)}
  if(!run.candidateHead||run.recorded!==mergeBase(run.candidateHead)){stable=false;console.log(`  candidate featureBaseSha ${run.recorded} is not the merge base of its head and origin/main`)}
  if(firstHealth>=0&&i>=firstHealth){
    if(!run.health){stable=false;console.log('  code-health check missing after its first Verification')}
    else if(run.healthBase!==run.recorded){stable=false;console.log(`  code-health --base ${run.healthBase} differs from the candidate's featureBaseSha ${run.recorded}`)}
    const prev=runs.slice(firstHealth,i).filter(r=>r.healthBase).at(-1);
    if(prev&&!git('merge-base','--is-ancestor',prev.healthBase,run.healthBase??'')){stable=false;console.log('  code-health base moved back')}
    const shapes=runs.slice(firstHealth,i+1).map(r=>r.healthShape).filter(Boolean);
    if(new Set(shapes).size>1){stable=false;console.log('  executed code-health command or non-base arguments changed:',[...new Set(shapes)].join(' | '))}
  }
});
if(firstHealth<0){stable=false;console.log('No Verification declares the code-health check')}
else if(firstHealth>0){
  const early=runs.slice(0,firstHealth),reviewed=events.filter(e=>e.type==='BOUNDARY_REVIEWED'),firstReview=reviewed[0]?.sequence??Infinity;
  console.log(`Exception (scratchpad entry 19, disputed in boundary round 2): Verification ${early.map((r,i)=>`#${i+1} (event ${r.seq}, ${r.finished?'finished':'running'})`).join(', ')} did not declare the code-health check; every later one does.`);
  // The exception is bounded: only Verifications before the first boundary review may lack it.
  if(early.some(r=>r.seq>firstReview)){stable=false;console.log('  a Verification after the first boundary review lacks the code-health check')}
}
const shape=runs.find(r=>r.healthShape)?.healthShape;if(shape)console.log('Executed code-health command (base normalized):',shape);
const latest=runs.at(-1);
console.log(`Identities of the latest Verification (event ${latest?.seq}):`);
for(const id of latest?.ids??[])console.log('  ',id);
console.log('   code-health check (purpose code-health), --base',latest?.healthBase);
say("declared check identities of every earlier Verification appear unchanged in every later one, and from its first Verification on the code-health check runs in every Verification with --base equal to the candidate's featureBaseSha, the merge base of that candidate's head and origin/main, never moving back",stable);
process.exit(ok?0:1);
