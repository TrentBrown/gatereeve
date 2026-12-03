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
  const invalid=dir('unregistered');await mkdir(invalid,{mode:0o700});
  await writeFile(path,JSON.stringify({...config,scratchRoot:invalid}));
  await assert.rejects(openWarrenOperator(path),/owner.json/);
  const cancel=await openWarrenOperator(path,{cancellationOnly:true});cancel.close();
});
