import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warrenHostClient, buildWorkloadRequest, matchingWarrenRuns, reconcileReservedRun, governedAuthorization, observeGovernedDelivery } from '../../plugin-src/shared/resources/protocol/current/warren-api.js';

const workflowId='wf-'+ 'a'.repeat(32), requestId='dispatch-1', head='b'.repeat(40);
const admission={workflowId,admissionId:'admission-id',warren:{instanceId:'fixture',projectId:'prj_fixture'},
  preparation:{source:{head,target:'main',branch:'tb-feature'}}};
const lifecycle={pending:{requestId},checkpoint:{checkpointId:'checkpoint'},workloads:[],cancelled:false};
const build=options=>buildWorkloadRequest({admission,lifecycle,bootstrap:'Fixed host bootstrap',baseCommit:head,branchName:'warren/gatereeve-fixture',...options});
const observed=body=>({id:'run_fixture',projectId:body.project,prompt:body.prompt,ref:body.ref,baseCommit:body.baseCommit,targetBranch:body.targetBranch,deliveryMode:'governed'});

test('host API sends scoped lifecycle requests, explicit idempotency and refuses insecure endpoints',async()=>{
  const calls=[];
  const api=warrenHostClient({baseUrl:'http://127.0.0.1:8090',token:'fixture-only',fetcher:async(url,opts)=>{
    calls.push({url:String(url),opts});
    return new Response(JSON.stringify(url.pathname==='/instance'?{version:'0.19.3',capabilities:{governedDelivery:true}}:opts.method==='POST'?{run:{deliveryMode:'governed'}}:{runs:[]}),{status:200});
  }});
  await api.runs('prj_fixture');await api.dispatch(build(),requestId);
  assert.match(calls[0].url,/\/runs\?project=prj_fixture/);
  assert.match(calls[1].url,/\/instance$/);
  assert.equal(calls[2].opts.headers['idempotency-key'],requestId);
  assert.equal(calls[2].opts.redirect,'error');
  assert.doesNotMatch(calls[2].opts.body,/fixture-only/);
  assert.throws(()=>warrenHostClient({baseUrl:'http://example.com',token:'fixture'}),/trusted HTTPS/);
  assert.throws(()=>api.run('../other'),/Invalid run/);
});
test('dispatch requires retained checkpoint and exact initial source with safe topic target',()=>{
  const body=build();
  assert.equal(body.baseCommit,head);
  assert.deepEqual(body.delivery,{mode:'governed'});
  assert.throws(()=>build({existingBranch:true}),/pinned topic/);
  assert.equal(body.ref,'main');
  assert.equal(body.metadata.gatereeve.requestId,requestId);
  assert.match(body.prompt,/^\[gatereeve-workflow:/);
  assert.throws(()=>build({baseCommit:'c'.repeat(40)}),/approved preparation/);
  assert.throws(()=>build({branchName:'development-stage'}),/pinned topic/);
  assert.throws(()=>build({lifecycle:{...lifecycle,checkpoint:null}}),/retained authoritative/);
  assert.throws(()=>build({lifecycle:{...lifecycle,cancelled:true}}),/retained authoritative/);
});
test('lost response reconciliation requires exactly one matching observed run and never reposts',async()=>{
  const body=build();
  const row=observed(body), calls=[];
  const ledger={status:()=>({admission,lifecycle}),observe:(...args)=>{calls.push(args);return 'recorded'}};
  const client={runs:async()=>[row],run:async()=>({run:row}),dispatch:()=>assert.fail('must not redispatch')};
  assert.equal(await reconcileReservedRun(client,ledger,workflowId,body,'observe'), 'recorded');
  assert.equal(calls[0][3].runId,row.id);
  assert.equal(matchingWarrenRuns([{...row,baseCommit:'c'.repeat(40)},row],body).length,1);
  await assert.rejects(reconcileReservedRun({...client,runs:async()=>[]},ledger,workflowId,body,'observe'),/unresolved or ambiguous/);
  await assert.rejects(reconcileReservedRun({...client,runs:async()=>[row,{...row,id:'run_duplicate'}]},ledger,workflowId,body,'observe'),/unresolved or ambiguous/);
  await assert.rejects(reconcileReservedRun({...client,run:async()=>({run:{...row,prompt:'changed'}})},ledger,workflowId,body,'observe'),/no longer matches/);
  await assert.rejects(reconcileReservedRun({...client,run:async()=>({run:{...row,deliveryMode:'standard'}})},ledger,workflowId,body,'observe'),/governed dispatch/);
});


test('authority and terminal delivery are separately observed on exact pins and explicit remote lease',async()=>{
  const requested={commit:head,branch:'warren/fixture',openPr:true,expectedRemoteSha:null};
  const authorization={...requested,authorizedAt:'2026-12-02T00:00:00Z'};
  const run={id:'run_fixture',state:'succeeded',branch:requested.branch,deliveryMode:'governed',deliveryAuthorization:authorization};
  const calls=[];
  const api=warrenHostClient({baseUrl:'http://127.0.0.1:8090',token:'fixture-only',fetcher:async(url,opts)=>{
    calls.push({url:String(url),opts});
    const body=opts.method==='DELETE'?{run:{...run,deliveryAuthorization:null},revoked:true}
      :{run,authorization,replayed:false};
    return new Response(JSON.stringify(body),{status:200});
  }});
  assert.equal((await api.authorizeDelivery(run.id,requested)).replayed,false);
  assert.equal((await api.revokeDeliveryAuthorization(run.id)).revoked,true);
  assert.match(calls[0].url,/delivery-authorization$/);
  assert.deepEqual(JSON.parse(calls[0].opts.body),requested);
  assert.equal(calls[1].opts.method,'DELETE');
  assert.throws(()=>governedAuthorization({...requested,expectedRemoteSha:undefined}),/observed remote lease/);
  assert.throws(()=>governedAuthorization({...requested,branch:'development'}),/topic branch/);
  assert.throws(()=>governedAuthorization({...requested,commit:'abc'}),/exact reviewed commit/);
  const delivered={outcome:'delivered',commit:head,branch:requested.branch,tree:'c'.repeat(40),
    headAtFinalize:head,headMatchesCommit:true,expectedRemoteSha:null,at:'2026-12-02T00:00:01Z'};
  assert.deepEqual(observeGovernedDelivery({...run,deliveryResult:delivered},requested),delivered);
  assert.throws(()=>observeGovernedDelivery({...run,deliveryResult:{...delivered,commit:'d'.repeat(40)}},requested),/differs/);
  assert.throws(()=>observeGovernedDelivery({...run,state:'cancelled',deliveryResult:delivered},requested),/differs/);
  const withheld={outcome:'withheld',reason:'cancelled',commit:head,branch:requested.branch,tree:null,headAtFinalize:null,headMatchesCommit:false,at:delivered.at};
  assert.equal(observeGovernedDelivery({...run,state:'cancelled',deliveryResult:withheld},requested).outcome,'withheld');
  assert.throws(()=>observeGovernedDelivery({...run,deliveryResult:null},requested),/no qualifying terminal/);
});


test('no substantive dispatch on missing or false capability, even for a matching version',async()=>{
  for(const instance of [{version:'0.19.3'},{version:'0.19.3',capabilities:{governedDelivery:false}}]){
    const calls=[];
    const api=warrenHostClient({baseUrl:'http://127.0.0.1:8090',token:'fixture-only',fetcher:async(url,opts)=>{
      calls.push({url:String(url),method:opts.method});
      return new Response(JSON.stringify(instance),{status:200});
    }});
    await assert.rejects(api.dispatch(build(),requestId),/affirmatively advertise/);
    assert.deepEqual(calls.map(call=>call.method),['GET']);
  }
  const badResponse=warrenHostClient({baseUrl:'http://127.0.0.1:8090',token:'fixture-only',fetcher:async(url,opts)=>
    new Response(JSON.stringify(url.pathname==='/instance'?{capabilities:{governedDelivery:true}}:{run:{deliveryMode:'standard'}}),{status:200})});
  await assert.rejects(badResponse.dispatch(build(),requestId),/reconcile the reserved run/);
});

test('a cancellation during the capability read refuses the HTTP POST at its final synchronous guard',async()=>{
  const calls=[];let release,observedCapability;
  const pending=new Promise(resolve=>{release=resolve});
  const reached=new Promise(resolve=>{observedCapability=resolve});
  const api=warrenHostClient({baseUrl:'http://127.0.0.1:8090',token:'fixture-only',fetcher:async(url,opts)=>{
    calls.push([url.pathname,opts.method]);
    if(url.pathname==='/instance'){observedCapability();await pending;}
    return new Response(JSON.stringify({capabilities:{governedDelivery:true}}),{status:200});
  }});
  let cancelled=false;
  const result=api.dispatch(build(),requestId,()=>{if(cancelled)throw Error('durably cancelled');});
  await reached;cancelled=true;release();
  await assert.rejects(result,/durably cancelled/);
  assert.deepEqual(calls,[['/instance','GET']]);
});
