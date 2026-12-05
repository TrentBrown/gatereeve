import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, readFile, readdir, writeFile, symlink, mkdir } from 'node:fs/promises';
import { tmpdir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { MetricsStore } from '../../plugin-src/shared/resources/performance/store.js';
import { observe, record } from '../../plugin-src/shared/resources/performance/observe.js';
import { report, renderReport } from '../../plugin-src/shared/resources/performance/report.js';
import { importMetrics } from '../../plugin-src/shared/resources/performance/import.js';
import { metricsRequest } from '../../plugin-src/shared/resources/performance/service.js';
import { createSession } from '../../plugin-src/shared/resources/performance/mcp.js';
const repositoryRoot=resolve(import.meta.dirname,'../..');
async function fixture(t) {
  const parent=await realpath(await mkdtemp(join(tmpdir(),'gatereeve-metrics-test-')));t.after(()=>rm(parent,{recursive:true,force:true}));
  return {parent,store:new MetricsStore(join(parent,'metrics'))};
}
function child(argv, env={}) {
  return new Promise((resolve,reject)=>{const p=spawn(process.execPath,argv,{env:{...process.env,...env},stdio:['pipe','pipe','pipe']});let stdout='',stderr='';p.stdout.on('data',c=>stdout+=c);p.stderr.on('data',c=>stderr+=c);p.once('error',reject);p.once('close',(code,signal)=>resolve({code,signal,stdout,stderr}));p.stdin.end();});
}
const base={project:'project',category:'unit',startedAt:Date.now(),durationMs:100,outcome:'PASS',worker:true,clock:'fixture'};
test('read-only fresh store has no writes and defaults are enabled',async t=>{
  const {parent,store}=await fixture(t);const s=await metricsRequest('status',{},store);assert.equal(s.settings.enabled,true);assert.deepEqual(await readdir(parent),[]);
});
test('private metadata and idempotent imports do not copy secrets',async t=>{
  const {store}=await fixture(t);const secret='CUSTOMER_SECRET_123';
  await store.put({...base,id:'job',project:secret,command:secret,feature:secret,input:secret,evidence:secret,raw:secret});
  await store.put({...base,id:'job',command:secret});
  const r=await report({},store);assert.equal(r.totals.records,1);assert.equal(JSON.stringify(r).includes(secret),false);
  for(const file of await readdir(store.root))assert.equal((await readFile(join(store.root,file),'utf8')).includes(secret),false);
  assert.equal(renderReport(r,'html').includes(secret),false);
});
test('parallel/nested accounting separates elapsed from worker time',async t=>{
  const {store}=await fixture(t);const startedAt=Date.now();
  await store.put({...base,id:'parent',startedAt,durationMs:6000});
  await store.put({...base,id:'one',parentId:'parent',startedAt,durationMs:6000});
  await store.put({...base,id:'two',parentId:'parent',startedAt,durationMs:4000});
  const r=await report({},store);assert.equal(r.totals.workerMs,10000);assert.equal(r.totals.observedElapsedMs,6000);
});
test('unknown identities do not establish equivalence and clocks do not fabricate elapsed time',async t=>{
  const {store}=await fixture(t);await store.put({...base,id:'a',command:'test'});await store.put({...base,id:'b',command:'test',clock:'remote'});
  const r=await report({},store);assert.equal(r.repetitions[0].classification,'possible-repeat');assert.equal(r.totals.observedElapsedMs,null);assert.equal(r.coverage.knownExecutionDenominator,null);
});
test('observer preserves success, throw identity and unfinished attempts',async t=>{
  const {store}=await fixture(t);const value={outcome:'PASS',answer:42};assert.equal(await observe({...base},()=>value,store),value);
  const error=new Error('private error');await assert.rejects(observe({...base},()=>{throw error;},store),e=>e===error);
  await store.put({...base,id:'killed',outcome:'RUNNING',durationMs:null,pid:99999999});
  const r=await report({},store);assert.equal(r.coverage.incomplete,1);assert.equal(r.records.some(x=>x.outcome==='UNAVAILABLE'),true);
});
test('off switch bypasses storage and collection failure does not replace result',async t=>{
  const {parent,store}=await fixture(t);await store.setConfig({enabled:false});let calls=0;
  await assert.rejects(observe(base,()=>{calls++;throw new Error('expected');},store),/expected/);assert.equal(calls,1);assert.equal((await report({},store)).totals.records,0);
  const bad=new MetricsStore(join(parent,'bad'));await mkdir(bad.root);await writeFile(join(bad.root,'unowned'),'leave');
  assert.equal(await observe(base,()=>42,bad),42);assert.equal(await readFile(join(bad.root,'unowned'),'utf8'),'leave');
});
test('retention summarizes expired details and protects live producers',async t=>{
  const {store}=await fixture(t);await store.setConfig({detailDays:1,summaryDays:3});
  await store.put({...base,id:'old',startedAt:Date.now()-2*86400000});
  await store.put({...base,id:'active',outcome:'RUNNING',durationMs:null,pid:process.pid,startedAt:Date.now()-4*86400000});
  const preview=await store.cleanup();await store.cleanup({apply:true});const r=await report({},store);
  assert.equal(preview.protected,1);assert.equal(r.records.find(x=>x.summary)?.commandId,null);assert.equal(r.records.length,2);
  const before=r.totals.workerMs;await store.cleanup({apply:true,now:Date.now()+5*86400000});assert.equal((await report({},store)).totals.records,1);assert.ok(before>=0);
});
test('small budget remains bounded and cleanup never traverses links',async t=>{
  const {parent,store}=await fixture(t);await store.setConfig({maxBytes:65536});
  for(let i=0;i<100;i++)await store.put({...base,id:`job${i}`});
  assert.ok((await store.read()).bytes<=65536);const outside=join(parent,'evidence');await writeFile(outside,'preserve');await symlink(outside,join(store.root,'escape'));
  await assert.rejects(store.cleanup({apply:true}),/Unsafe/);assert.equal(await readFile(outside,'utf8'),'preserve');
});
test('a writer waits for another writer and reports busy only after its timeout',async t=>{
  const {store}=await fixture(t);await store.put({...base,id:'seed'});
  const blocker=new MetricsStore(store.root,{privateConnection:true}),quick=new MetricsStore(store.root,{privateConnection:true,busyTimeoutMs:50});
  t.after(()=>{blocker.close();quick.close();});
  let release;const held=new Promise(r=>release=r);let entered;const ready=new Promise(r=>entered=r);
  const pending=blocker.lock(async()=>{entered();await held;});await ready;
  await assert.rejects(quick.put(base),/busy/);release();await pending;
  assert.ok(await quick.put({...base,id:'after-release'}),'the write succeeds once the lock is released');
  await assert.rejects(metricsRequest('cleanup',{path:'/tmp',apply:true},store),/only/);
  await assert.rejects(metricsRequest('config',{maxBytes:1},store),/Invalid/);
});
test('concurrent writers in separate processes lose no observations',async t=>{
  const {store}=await fixture(t);const module=new URL('../../plugin-src/shared/resources/performance/observe.js',import.meta.url).href;
  const script=`import {record} from ${JSON.stringify(module)};for(let i=0;i<250;i++)await record({project:'project',category:'unit',startedAt:Date.now(),durationMs:1,outcome:'PASS',worker:true,id:process.argv[1]+':'+i});`;
  const results=await Promise.all([0,1,2,3].map(n=>child(['--input-type=module','-e',script,`writer-${n}`],{GATEREEVE_METRICS_DIR:store.root,GATEREEVE_METRICS:''})));
  assert.ok(results.every(r=>r.code===0&&!/capture incomplete/.test(r.stderr)),results.map(r=>r.stderr).join('\n'));
  const r=await report({},store);assert.equal(r.totals.records,1000);assert.equal(r.coverage.captureIncomplete,false);
});
test('framework imports accept initial adapters and preserve incomplete data',async t=>{
  const {store}=await fixture(t);const now=Date.now();
  await importMetrics('vitest',{testResults:[{name:'secret file',startTime:now,endTime:now+5,status:'passed',assertionResults:[{}]}]},{execution:'vitest'},store);
  await importMetrics('playwright',{suites:[{file:'secret file',specs:[{tests:[{results:[{startTime:new Date(now).toISOString(),duration:7,status:'passed'}]}]}]}]},{execution:'pw'},store);
  const node=await importMetrics('node',[{type:'test:pass',data:{name:'secret title',nesting:0,details:{duration_ms:4}}}],{execution:'node'},store);assert.ok(node.gaps.length);
  await importMetrics('verification',{steps:[{command:'secret command',startedAt:new Date(now).toISOString(),finishedAt:new Date(now+5).toISOString(),exitCode:0}]},{execution:'mlm'},store);
  const r=await report({},store);assert.equal(r.totals.records,4);assert.equal(JSON.stringify(r).includes('secret'),false);
  await assert.rejects(importMetrics('vitest',{}, {execution:'bad'},store),/Expected/);
});
test('CI reimports count one attempt and distinct attempts stay distinct',async t=>{
  const {store}=await fixture(t);const now=new Date().toISOString();const jobs={jobs:[{id:42,name:'secret-job',started_at:now,completed_at:null,conclusion:null,steps:[]}]};
  await importMetrics('github',jobs,{execution:'run:1:attempt:1'},store);await importMetrics('github',jobs,{execution:'run:1:attempt:1'},store);await importMetrics('github',jobs,{execution:'run:1:attempt:2'},store);
  const r=await report({},store);assert.equal(r.totals.records,2);assert.equal(r.coverage.incomplete,2);
});
test('MCP requires handshake and management is disabled by default',async t=>{
  const {store}=await fixture(t);const session=createSession({store});const call=(id,method,params)=>session({jsonrpc:'2.0',id,method,params});
  assert.ok((await call(1,'tools/list')).error);
  await call(2,'initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'test',version:'1'},capabilities:{}});await session({jsonrpc:'2.0',method:'notifications/initialized'});
  const tools=(await call(3,'tools/list')).result.tools;assert.ok(tools.some(t=>t.name==='metrics_reevaluate'));assert.ok(!tools.some(t=>['metrics_config','metrics_cleanup','metrics_snapshot-import'].includes(t.name)));assert.ok(tools.filter(t=>['metrics_status','metrics_report','metrics_reevaluate','metrics_databases'].includes(t.name)).every(t=>t.annotations.readOnlyHint));
  assert.ok((await call(4,'tools/call',{name:'metrics_config',arguments:{enabled:false}})).error);
  const response=(await call(5,'tools/call',{name:'metrics_report',arguments:{limit:1}})).result;assert.deepEqual(response.structuredContent,await report({limit:1},store));
});
test('actual MCP stdio process supports initialization and tools',async t=>{
  const {store}=await fixture(t);const path=resolve(repositoryRoot,'plugin-src/shared/resources/performance/mcp.js');
  const p=spawn(process.execPath,['--input-type=module','-e',`import {serve} from ${JSON.stringify(path)}; await serve();`],{env:{...process.env,GATEREEVE_METRICS_DIR:store.root},stdio:['pipe','pipe','pipe']});
  let output='';p.stdout.on('data',c=>output+=c);p.stdin.end([
    {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',clientInfo:{name:'fixture',version:'1'},capabilities:{}}},
    {jsonrpc:'2.0',method:'notifications/initialized'}, {jsonrpc:'2.0',id:2,method:'tools/list'}, {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'metrics_status',arguments:{}}},
  ].map(x=>JSON.stringify(x)).join('\n')+'\n');
  const code=await new Promise(r=>p.once('close',r));assert.equal(code,0);const messages=output.trim().split('\n').map(JSON.parse);assert.equal(messages.length,3);assert.equal(messages[2].result.structuredContent.records,0);
});
test('CLI wrapper preserves argv, output and nonzero exit',async t=>{
  const {store}=await fixture(t);const script='console.log(process.argv[1]); process.exit(7)';const args=['-e',script,'literal $(touch nope)'];
  const direct=await child(args);const wrapped=await child([join(repositoryRoot,'cli/bin/workflow.js'),'metrics','run','--',process.execPath,...args],{GATEREEVE_METRICS_DIR:store.root});
  assert.equal(wrapped.code,direct.code);assert.equal(wrapped.stdout,direct.stdout);assert.equal(wrapped.stderr,'');assert.equal((await report({},store)).records[0].outcome,'FAIL');
});
test('collector reports bounded diagnostics only when explicitly enabled',async t=>{
  const {store}=await fixture(t);const data={suites:[{file:'private-file',specs:[{tests:Array.from({length:30},()=>({results:[{retry:0,startTime:new Date().toISOString(),duration:1,status:'passed'}]}))}]}]};
  await importMetrics('playwright',data,{execution:'normal'},store);assert.equal((await report({},store)).records.length,1);
  await store.setConfig({diagnosticDetails:true});await importMetrics('playwright',data,{execution:'detail'},store);
  const r=await report({},store);assert.equal(r.records.length,12);assert.equal(JSON.stringify(r).includes('private-file'),false);
});
test('nested worker accounting retains exclusive parent setup',async t=>{
  const {store}=await fixture(t);await store.put({...base,id:'p',durationMs:6000});await store.put({...base,id:'operation',parentId:'p',durationMs:4000,worker:false});await store.put({...base,id:'child',parentId:'operation',durationMs:2000});
  assert.equal((await report({},store)).totals.workerMs,6000);
});
// Issue #184: a bounded wait for an event, failing with a message instead of hanging.
function within(ms,message,wait){
  let timer;return Promise.race([wait,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})]).finally(()=>clearTimeout(timer));
}
const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}};
// The wrapper runs in its own process group, which its child inherits; killing
// the group in t.after also reaches a child whose PID was never reported.
function killGroup(p){try{process.kill(-p.pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}}
async function gone(pid,ms){for(const end=Date.now()+ms;Date.now()<end;await new Promise(r=>setTimeout(r,25)))if(!alive(pid))return true;return !alive(pid);}
for(const signal of ['SIGTERM','SIGINT','SIGHUP'])test(`wrapper forwards termination and preserves terminal signal (${signal})`,{timeout:60000},async t=>{
  const {store}=await fixture(t);
  const p=spawn(process.execPath,[join(repositoryRoot,'cli/bin/workflow.js'),'metrics','run','--',process.execPath,'-e',"console.log('ready '+process.pid);setInterval(()=>{},1000)"],{env:{...process.env,GATEREEVE_METRICS_DIR:store.root},stdio:['ignore','pipe','pipe'],detached:true});
  let wrapped=null;
  // The wrapped child inherits the pipes, so it is killed with the group (and by
  // PID once known): a leak must never keep this test (or the suite) waiting on 'close'.
  t.after(()=>{p.stdout.destroy();p.stderr.destroy();killGroup(p);if(wrapped&&alive(wrapped))process.kill(wrapped,'SIGKILL');});
  const exited=new Promise(resolve=>p.once('exit',(code,signal)=>resolve({code,signal})));
  let output='';
  wrapped=await within(30000,'Wrapper did not become ready within 30 s',new Promise((resolve,reject)=>{
    p.stdout.on('data',chunk=>{output+=chunk;const ready=/ready (\d+)/u.exec(output);if(ready)resolve(Number(ready[1]));});
    p.once('error',reject);exited.then(({code,signal})=>reject(new Error(`Wrapper exited before readiness: ${code??signal}`)));
  }));
  p.kill(signal);
  // 'exit', not 'close': a surviving grandchild holding the pipes must fail below, not hang here.
  const result=await within(30000,`Wrapper did not exit within 30 s of ${signal}`,exited);
  assert.equal(result.signal,signal);
  assert.ok(await gone(wrapped,5000),`wrapped child ${wrapped} survived its wrapper's termination (orphaned, holding the test's pipes)`);
  assert.equal((await report({},store)).records[0].outcome,'CANCELLED');
});
// A child that handles the forwarded signal and exits on its own keeps its
// exit code: the wrapper stays transparent and does not end by the signal.
test('a child that handles a forwarded signal keeps its exit code',{timeout:60000},async t=>{
  const {store}=await fixture(t);
  const p=spawn(process.execPath,[join(repositoryRoot,'cli/bin/workflow.js'),'metrics','run','--',process.execPath,'-e',"process.on('SIGTERM',()=>process.exit(3));console.log('ready '+process.pid);setInterval(()=>{},1000)"],{env:{...process.env,GATEREEVE_METRICS_DIR:store.root},stdio:['ignore','pipe','pipe'],detached:true});
  let wrapped=null;
  t.after(()=>{p.stdout.destroy();p.stderr.destroy();killGroup(p);if(wrapped&&alive(wrapped))process.kill(wrapped,'SIGKILL');});
  const exited=new Promise(resolve=>p.once('exit',(code,signal)=>resolve({code,signal})));
  let output='';
  wrapped=await within(30000,'Wrapper did not become ready within 30 s',new Promise((resolve,reject)=>{
    p.stdout.on('data',chunk=>{output+=chunk;const ready=/ready (\d+)/u.exec(output);if(ready)resolve(Number(ready[1]));});p.once('error',reject);
  }));
  p.kill('SIGTERM');
  assert.deepEqual(await within(30000,'Wrapper did not exit within 30 s of SIGTERM',exited),{code:3,signal:null});
  assert.ok(await gone(wrapped,5000),`wrapped child ${wrapped} survived its wrapper's exit`);
  assert.equal((await report({},store)).records[0].outcome,'FAIL');
});
// Issue #184 root cause: a signal that arrives before the child exists must
// cancel the launch, never meet Node's default handler. The injected store
// holds setup until the driver's own SIGTERM listener has run, so runMeasured
// can only reach spawn after the signal was dispatched: the ordering is
// established by the gate, not by event-loop timing.
test('a termination signal before the child exists cancels the launch',{timeout:60000},async t=>{
  const {parent,store}=await fixture(t);const marker=join(parent,'launched');
  const run=new URL('../../plugin-src/shared/resources/performance/run.js',import.meta.url).href;
  const storeModule=new URL('../../plugin-src/shared/resources/performance/store.js',import.meta.url).href;
  const driver=`import { runMeasured } from ${JSON.stringify(run)};
import { MetricsStore } from ${JSON.stringify(storeModule)};
// Signal handles do not keep the event loop alive; hold it open until the signal is dispatched.
const hold = setInterval(() => {}, 1000);
let signalled; const dispatched = new Promise(resolve => { signalled = resolve; }).finally(() => clearInterval(hold));
const real = new MetricsStore(${JSON.stringify(store.root)});
const gated = Object.create(real);
gated.config = async () => { await dispatched; return real.config(); };
process.on('SIGTERM', () => signalled());
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'], base = signals.map(signal => process.listenerCount(signal));
const pending = runMeasured(process.execPath, ['-e', ${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(marker)},'')`)}], { store: gated, execution: 'early-signal' });
process.kill(process.pid, 'SIGTERM');
const result = await pending;
process.stdout.write(JSON.stringify({ result, leaked: signals.filter((signal, index) => process.listenerCount(signal) !== base[index]) }));`;
  const result=await within(30000,'Driver did not finish within 30 s',child(['--input-type=module','-e',driver]));
  assert.equal(result.signal,null,`driver must not die by the signal: ${result.stderr}`);
  assert.deepEqual(JSON.parse(result.stdout),{result:{outcome:'CANCELLED',code:null,signal:'SIGTERM'},leaked:[]});
  await assert.rejects(readFile(marker),{code:'ENOENT'},'the command must not have been launched');
  const records=(await report({},store)).records;assert.equal(records.length,1);assert.equal(records[0].outcome,'CANCELLED');
});
// The cancellation does not depend on the metrics store: with an enabled
// store that fails (config and writes), a pre-spawn signal still cancels the
// launch; the lost record follows the existing capture-loss contract.
test('a termination signal before the child exists cancels the launch when the metrics store fails',{timeout:60000},async t=>{
  const {parent}=await fixture(t);const marker=join(parent,'launched');
  const run=new URL('../../plugin-src/shared/resources/performance/run.js',import.meta.url).href;
  const driver=`import { runMeasured } from ${JSON.stringify(run)};
const hold = setInterval(() => {}, 1000);
let signalled; const dispatched = new Promise(resolve => { signalled = resolve; }).finally(() => clearInterval(hold));
const failing = { config: async () => { await dispatched; throw new Error('metrics store unavailable'); }, put: async () => { throw new Error('metrics store unavailable'); }, markIncomplete: async () => {} };
process.on('SIGTERM', () => signalled());
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'], base = signals.map(signal => process.listenerCount(signal));
const pending = runMeasured(process.execPath, ['-e', ${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(marker)},'')`)}], { store: failing, execution: 'early-signal-failing-store' });
process.kill(process.pid, 'SIGTERM');
const result = await pending;
process.stdout.write(JSON.stringify({ result, leaked: signals.filter((signal, index) => process.listenerCount(signal) !== base[index]) }));`;
  const result=await within(30000,'Driver did not finish within 30 s',child(['--input-type=module','-e',driver],{GATEREEVE_METRICS:''}));
  assert.equal(result.signal,null,`driver must not die by the signal: ${result.stderr}`);
  assert.deepEqual(JSON.parse(result.stdout),{result:{outcome:'CANCELLED',code:null,signal:'SIGTERM'},leaked:[]});
  await assert.rejects(readFile(marker),{code:'ENOENT'},'the command must not have been launched');
  assert.match(result.stderr,/capture incomplete/u,'the lost record is reported as incomplete capture');
});
// The post-exit phase: a signal that arrives while the final record is being
// written can no longer reach the child, so it is returned for the caller to
// re-raise and the recorded outcome stays the child's own. The injected store
// sends the signal from that final put and waits until it has been dispatched.
test('a termination signal after the child exited keeps its outcome and is returned',{timeout:60000},async t=>{
  const {store}=await fixture(t);
  const run=new URL('../../plugin-src/shared/resources/performance/run.js',import.meta.url).href;
  const storeModule=new URL('../../plugin-src/shared/resources/performance/store.js',import.meta.url).href;
  const driver=`import { runMeasured } from ${JSON.stringify(run)};
import { MetricsStore } from ${JSON.stringify(storeModule)};
const hold = setInterval(() => {}, 1000);
let signalled; const dispatched = new Promise(resolve => { signalled = resolve; }).finally(() => clearInterval(hold));
const real = new MetricsStore(${JSON.stringify(store.root)});
const gated = Object.create(real);
let sent = false;
gated.put = async value => {
  if (value.outcome !== 'RUNNING' && !sent) { sent = true; process.kill(process.pid, 'SIGTERM'); await dispatched; }
  return real.put(value);
};
process.on('SIGTERM', () => signalled());
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'], base = signals.map(signal => process.listenerCount(signal));
const result = await runMeasured(process.execPath, ['-e', ''], { store: gated, execution: 'late-signal' });
process.stdout.write(JSON.stringify({ result, leaked: signals.filter((signal, index) => process.listenerCount(signal) !== base[index]) }));`;
  const result=await within(30000,'Driver did not finish within 30 s',child(['--input-type=module','-e',driver]));
  assert.equal(result.signal,null,`driver must not die by the signal: ${result.stderr}`);
  assert.deepEqual(JSON.parse(result.stdout),{result:{outcome:'PASS',code:0,signal:'SIGTERM'},leaked:[]});
  const records=(await report({},store)).records;assert.equal(records.length,1);assert.equal(records[0].outcome,'PASS');
});
test('poll observations accumulate without unbounded per-poll records',async t=>{
  const {store}=await fixture(t);for(let i=0;i<4;i++)await store.put({...base,id:'bucket',category:'poll',worker:false,durationMs:5});
  const r=await report({},store);assert.equal(r.records.length,1);assert.equal(r.records[0].count,4);assert.equal(r.records[0].durationMs,20);
});
test('shared execution keeps multiple feature inclusions without duplicate cost',async t=>{
  const {store}=await fixture(t);await store.put({...base,id:'shared-ci',feature:'one'});await store.put({...base,id:'shared-ci',feature:'two'});
  const all=await report({},store);assert.equal(all.totals.workerMs,100);assert.equal(all.featureAttribution.length,2);
  assert.equal((await report({feature:'one'},store)).totals.workerMs,100);assert.equal((await report({feature:'two'},store)).totals.workerMs,100);
});
test('summary retention preserves nested accounting',async t=>{
  const {store}=await fixture(t);const startedAt=Date.now();await store.setConfig({detailDays:1,summaryDays:3});
  await store.put({...base,id:'parent',startedAt,durationMs:6000});await store.put({...base,id:'child',parentId:'parent',startedAt,durationMs:4000});
  const before=await report({},store);await store.cleanup({apply:true,now:startedAt+2*86400000});const after=await report({},store);
  assert.equal(after.totals.workerMs,before.totals.workerMs);assert.ok(after.records.every(r=>r.summary));
});

test('unavailable importer timing remains visible after the import response is gone',async t=>{
  const {store}=await fixture(t);
  await importMetrics('github',{jobs:[{id:1,started_at:null,steps:[{number:1}]}]},{execution:'missing'},store);
  await importMetrics('vitest',{testResults:[{name:'private'}]},{execution:'missing'},store);
  await importMetrics('playwright',{suites:[{specs:[{tests:[{results:[{status:'passed'}]}]}]}]},{execution:'missing'},store);
  await importMetrics('verification',{steps:[{command:'private'}]},{execution:'missing'},store);
  const r=await report({},store);assert.equal(r.coverage.incomplete,5);assert.ok(r.coverage.gaps.some(g=>g.includes('unavailable timing')));assert.equal(r.totals.workerMs,null);assert.equal(r.totals.observedElapsedMs,null);
});
test('Playwright retries remain separate idempotent attempts with recovered success',async t=>{
  const {store}=await fixture(t);const now=Date.now();
  const data={suites:[{file:'private',specs:[{tests:[{results:[{retry:0,startTime:now,duration:5,status:'failed'},{retry:1,startTime:now+10,duration:7,status:'passed'}]}]}]}]};
  for(let i=0;i<2;i++)await importMetrics('playwright',data,{execution:'pw-retry'},store);
  const r=await report({},store);assert.equal(r.totals.records,2);assert.equal(r.totals.workerMs,12);assert.deepEqual(r.records.map(x=>x.outcome),['FAIL','PASS']);assert.notEqual(r.records[0].attemptId,r.records[1].attemptId);assert.equal(r.records[1].reason,'retry');
});
test('collector loss has persistent bounded health even when a whole span was dropped',async t=>{
  const {store}=await fixture(t);await store.lock(async()=>{assert.equal(await record(base,store),null);});
  const r=await report({},store);assert.equal(r.coverage.captureIncomplete,true);assert.ok(r.coverage.gaps.some(g=>g.includes('dropped')));assert.equal(r.totals.records,0);
});
test('real command receipt correlates with its wrapper without duplicate worker time',async t=>{
  const {store,parent}=await fixture(t);const receipt=join(parent,'receipt.json');
  const script="const fs=require('node:fs');const startedAt=Date.now();setTimeout(()=>fs.writeFileSync(process.argv[1],JSON.stringify({steps:[{command:'actual-node-check',startedAt,finishedAt:Date.now(),exitCode:0}]})),20)";
  const result=await child([join(repositoryRoot,'cli/bin/workflow.js'),'metrics','run','--execution','real-wrapper','--',process.execPath,'-e',script,receipt],{GATEREEVE_METRICS_DIR:store.root});assert.equal(result.code,0);
  const before=await report({},store);const source=JSON.parse(await readFile(receipt,'utf8'));
  await importMetrics('verification',source,{execution:'real-child',parentId:'real-wrapper',clock:hostname()},store);
  const after=await report({},store);assert.equal(after.totals.records,2);assert.equal(after.totals.workerMs,before.totals.workerMs);assert.equal(after.coverage.incomplete,0);
});
test('retained native runner receipt reconciles exactly and reimport does not duplicate work',async t=>{
  const {store}=await fixture(t);const receiptFixture=JSON.parse(await readFile(new URL('./fixtures/performance/native-receipt.json',import.meta.url),'utf8'));
  const expected=receiptFixture.receipts.reduce((sum,r)=>sum+Date.parse(r.completedAt)-Date.parse(r.startedAt),0);
  for(let i=0;i<2;i++)await importMetrics('verification',receiptFixture,{execution:receiptFixture.provenance.receiptHash},store);
  const r=await report({},store);assert.equal(r.totals.records,receiptFixture.receipts.length);assert.equal(r.totals.workerMs,expected);assert.equal(r.coverage.incomplete,0);assert.ok(r.records.every(x=>x.outcome==='PASS'));
  console.log(JSON.stringify({reconciliation:'native-runner',receiptHash:receiptFixture.provenance.receiptHash,expectedChecks:receiptFixture.receipts.length,observedChecks:r.totals.records,expectedWorkerMs:expected,observedWorkerMs:r.totals.workerMs}));
});

test('writes never rescan the store and per-record legacy files migrate once',async t=>{
  const {store}=await fixture(t);
  // rc.23 layout: owner marker, key, config.json, budget.json and one JSON file per record.
  await mkdir(store.root,{recursive:true,mode:0o700});await writeFile(join(store.root,'owner'),'gatereeve-performance/1\n',{mode:0o600});
  const key='a'.repeat(64);await writeFile(join(store.root,'key'),key,{mode:0o600});
  const { createHmac }=await import('node:crypto');const h=v=>createHmac('sha256',key).update(String(v)).digest('hex');
  const legacy=i=>({schemaVersion:1,id:h(`legacy-${i}`),parentId:null,sourceId:null,environmentId:null,workflowId:null,attemptId:null,scope:'unknown',projectId:h('project'),featureId:h('feature'),featureIds:[h('feature')],commandId:null,inputId:null,evidenceId:null,label:'unit',category:'unit',outcome:'PASS',reason:'unknown',startedAt:Date.now()-i,durationMs:5,clock:h('fixture'),location:'local',provenance:'observed',worker:true,pid:null,count:null,tokens:null,cost:null,workMs:null,summary:false});
  for(let i=0;i<30;i++){const r=legacy(i);await writeFile(join(store.root,`${r.id}.json`),JSON.stringify(r),{mode:0o600});}
  await writeFile(join(store.root,'config.json'),JSON.stringify({detailDays:30}),{mode:0o600});await writeFile(join(store.root,'budget.json'),'{}',{mode:0o600});
  const migrated=await report({feature:'feature'},store);
  assert.equal(migrated.totals.records,30,'legacy records are selectable by their unchanged private identities');
  assert.equal((await store.config()).detailDays,30,'settings migrate');
  assert.deepEqual((await readdir(store.root)).filter(n=>/\.json$/.test(n)),[],'legacy record, config and budget files are removed');
  let scans=0;const rows=store.rows.bind(store);store.rows=(...args)=>{scans++;return rows(...args);};
  for(let i=0;i<40;i++)await store.put({...base,id:`steady-${i}`});
  assert.ok(scans<=1,`steady writes performed ${scans} retention scans`);
  assert.equal((await report({},store)).totals.records,70);
});
test('records from a newer collector with unknown vocabulary stay readable',async t=>{
  const {store}=await fixture(t);const written=await store.put({...base,id:'known',label:'gate.execute'});
  const db=await store.database(true);store.write(db,{...written,id:'b'.repeat(64),label:'future-span',category:'future-category',outcome:'FUTURE_OUTCOME'});
  const r=await report({},store);assert.equal(r.totals.records,2);assert.ok(r.records.some(x=>x.label==='future-span'));assert.equal(r.coverage.incomplete,0);
});
test('a feature query on a large store reads only that feature',async t=>{
  const {store}=await fixture(t);await store.setConfig({maxBytes:1024**3});await store.put({...base,id:'seed'});
  const db=await store.database(true),[seed]=(await store.read()).records.map(x=>x.record);
  const { createHmac }=await import('node:crypto');const key=await store.key();const h=v=>createHmac('sha256',key).update(String(v)).digest('hex');
  let started=performance.now();
  store.transaction(db,()=>{for(let i=0;i<50000;i++){const feature=`feature-${i%50}`;store.write(db,{...seed,id:h(`bulk-${i}`),featureId:h(feature),featureIds:[h(feature)],startedAt:Date.now()-i*1000});}});
  const loadMs=performance.now()-started;started=performance.now();
  const one=await report({feature:'feature-7'},store);const queryMs=performance.now()-started;
  assert.equal(one.totals.records,1000);
  started=performance.now();for(let i=0;i<100;i++)await store.put({...base,id:`latency-${i}`});const writeMs=(performance.now()-started)/100;
  started=performance.now();const s=await metricsRequest('status',{},store);const statusMs=performance.now()-started;assert.equal(s.records,50101);
  t.diagnostic(`50k load=${Math.round(loadMs)}ms featureReport=${Math.round(queryMs)}ms put=${writeMs.toFixed(2)}ms status=${Math.round(statusMs)}ms bytes=${s.bytes}`);
});
test('estimated timestamps retain measured work without inventing elapsed placement or overlap',async t=>{
  const {store}=await fixture(t);
  await importMetrics('node',[{type:'test:pass',data:{nesting:0,details:{duration_ms:4}}}],{execution:'missing-start'},store);
  let r=await report({},store);assert.equal(r.totals.workerMs,4);assert.equal(r.totals.observedElapsedMs,null);assert.equal(r.totals.elapsedByClock[0].ms,null);
  await store.put({...base,id:'parent',durationMs:100});await store.put({...base,id:'unplaced-child',parentId:'parent',provenance:'estimated',durationMs:10});
  r=await report({},store);assert.equal(r.totals.workerMs,null);assert.equal(r.operationCost.find(x=>x.label==='unit').exclusiveMs,null);assert.match(renderReport(r,'markdown'),/Worker time: unknown/);
});
test('live Node reporter preserves normal output and treats delivery timestamps as estimates',async t=>{
  const {store,parent}=await fixture(t);const file=join(parent,'sample.test.mjs');
  await writeFile(file,"import test from 'node:test'; test('private-live-case',()=>{});\n");
  // This reporter emits no text. Use the stream destination: recent Node versions
  // fsync file destinations, which fails for /dev/null on Linux.
  const r=await child(['--test','--test-reporter=spec',`--test-reporter=${resolve(repositoryRoot,'plugin-src/shared/resources/performance/node-reporter.js')}`,'--test-reporter-destination=stdout','--test-reporter-destination=stderr',file],{GATEREEVE_METRICS_DIR:store.root,NODE_TEST_CONTEXT:undefined});
  assert.equal(r.code,0,`Reporter child failed: ${r.stderr}\n${r.stdout}`);assert.match(r.stdout,/private-live-case/);const value=await report({},store);assert.ok(value.totals.records>0);assert.equal(value.totals.observedElapsedMs,null);assert.equal(JSON.stringify(value).includes('private-live-case'),false);
});
