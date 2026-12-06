import './helpers/private-scratch.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {digest} from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import {openWarrenOperator} from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';

test('operator initializes its absent private scratch root; never adopts an unregistered directory',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-operator-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const before=process.env.GATEREEVE_SCRATCH_ROOT;
  t.after(()=>{if(before===undefined)delete process.env.GATEREEVE_SCRATCH_ROOT;else process.env.GATEREEVE_SCRATCH_ROOT=before});
  const dir=name=>join(root,name);
  for(const name of ['ledger','checkpoint','source','reviews','lease','codex-home','package'])await mkdir(dir(name),{mode:0o700});
  await writeFile(join(dir('package'),'package.json'),JSON.stringify({name:'@quality-code/gatereeve',version:'0.1.0'}));
  const archive=dir('package.tgz');execFileSync('tar',['-czf',archive,'-C',root,'package']);
  const tokenFile=dir('token.json');await writeFile(tokenFile,JSON.stringify({token:'fixture-only'}),{mode:0o600});
  const config={schemaVersion:1,instanceId:'fixture',projectId:'prj_fixture',baseUrl:'http://127.0.0.1:8090',tokenFile,dataRoot:root,
    ledgerRoot:dir('ledger'),checkpointRoot:dir('checkpoint'),sourceRoot:dir('source'),reviewRoot:dir('reviews'),leaseDirectory:dir('lease'),scratchRoot:dir('scratch'),
    installation:{archive,packageRoot:dir('package'),nodePath:process.execPath},package:{version:'0.1.0',digest:digest(await readFile(archive))},
    reviewers:{'claude-code':{executable:'/usr/bin/true',model:'fixture'},codex:{executable:'/usr/bin/true',model:'fixture',home:dir('codex-home')}}};
  const path=dir('host.json');await writeFile(path,JSON.stringify(config),{mode:0o600});
  const host=await openWarrenOperator(path);host.close();
  assert.equal(JSON.parse(await readFile(join(dir('scratch'),'owner.json'),'utf8')).kind,'gatereeve-scratch/1');
  // #248: an optional external console origin; anything else is refused.
  await writeFile(path,JSON.stringify({...config,consoleUrl:'https://playpen.tail.example'}));
  const withConsole=await openWarrenOperator(path);assert.equal(withConsole.config.consoleUrl,'https://playpen.tail.example');withConsole.close();
  for(const consoleUrl of ['http://playpen.tail.example','https://127.0.0.1:8090','https://playpen.tail.example/inbox']){
    await writeFile(path,JSON.stringify({...config,consoleUrl}));
    await assert.rejects(openWarrenOperator(path),/consoleUrl must be an https origin/,consoleUrl);
  }
  await writeFile(path,JSON.stringify({...config,unknownKey:true}));
  await assert.rejects(openWarrenOperator(path),/Invalid dedicated Warren operator configuration/);
  await writeFile(path,JSON.stringify(config));
  const invalid=dir('unregistered');await mkdir(invalid,{mode:0o700});
  await writeFile(path,JSON.stringify({...config,scratchRoot:invalid}));
  await assert.rejects(openWarrenOperator(path),/owner.json/);
  const cancel=await openWarrenOperator(path,{cancellationOnly:true});cancel.close();
});

test('explicit restart replaces only dead controller exact stale leases, never a live or foreign writer',async t=>{
  const {acquireWarrenControllerLock}=await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const {spawn}=await import('node:child_process');const {once}=await import('node:events');
  const {unlink,readdir}=await import('node:fs/promises');
  const root=await realpath(await mkdtemp(join(tmpdir(),'warren-restart-')));t.after(()=>rm(root,{recursive:true,force:true}));
  const leaseDirectory=join(root,'lease');await mkdir(leaseDirectory,{mode:0o700});
  const workflowId='wf-'+'1'.repeat(32),writer={runId:'run_fixture',requestId:'dispatch'},lockPath=join(root,'controller.lock');
  const options={leaseDirectory,workflowId,writer,recover:true};
  await writeFile(lockPath,String(process.pid),{mode:0o600});
  await assert.rejects(acquireWarrenControllerLock(options),/still be alive/);
  const dead=spawn(process.execPath,['-e','process.exit(0)']);await once(dead,'exit');
  await writeFile(lockPath,String(dead.pid));
  const bogus=join(leaseDirectory,'foreign.txt');await writeFile(bogus,'must preserve',{mode:0o600});
  await assert.rejects(acquireWarrenControllerLock(options),/Foreign scoped lease/);
  assert.equal(await readFile(bogus,'utf8'),'must preserve');await unlink(bogus);
  const lease={schemaVersion:1,endpoint:'http://127.0.0.1:12345/v1/checkpoint',token:'0'.repeat(64),workflowId,writer};
  await writeFile(join(leaseDirectory,'checkpoint.json'),JSON.stringify({lease:{...lease,writer:{...writer,runId:'other'}}}),{mode:0o600});
  await assert.rejects(acquireWarrenControllerLock(options),/different or unverified/);
  await writeFile(join(leaseDirectory,'checkpoint.json'),JSON.stringify({lease}));
  await writeFile(join(leaseDirectory,'review.json'),JSON.stringify({...lease,endpoint:'http://127.0.0.1:12345/v1/review'}),{mode:0o600});
  const acquired=await acquireWarrenControllerLock(options);
  assert.deepEqual(await readdir(leaseDirectory),[]);
  await acquired.lock.writeFile(String(process.pid));await acquired.lock.close();
  await assert.rejects(acquireWarrenControllerLock(options),/still be alive/);
});
