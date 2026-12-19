// Narrow, pure post-reap replay of a deterministic file-existence receipt.
// No arbitrary project executable, shell, network, untracked path or secret
// can enter this host runner. Other uncovered receipts remain blockers.
import { identity,requireThat } from './contracts.js';
import { CODE_HEALTH,CODE_HEALTH_POLICY,isWrapperReceipt,receiptVerdict } from './code-health.js';

export const HOST_RECEIPT_PATH='/usr/bin:/bin';
export function safeWarrenFileReceipt(check,candidate){
  const args=check?.args,repo=candidate.repositories?.find(row=>row.alias===check?.repository);
  if(check?.command!=='test'||!Array.isArray(args)||args.length!==2||args[0]!=='-f'||typeof args[1]!=='string'
    ||!args[1].split('/').every(part=>/^[A-Za-z0-9._-]+$/u.test(part)&&part!=='.'&&part!=='..'&&!part.startsWith('-'))
    ||typeof check.purpose!=='string'||!check.purpose.trim()||!repo?.files?.some(file=>file.path===args[1]&&['100644','100755'].includes(file.mode)))return null;
  return {repository:check.repository,purpose:check.purpose,command:'test',args:[...args],timeoutMs:10000};
}

// Host-only retained proof, not a rerun. The frozen delivery handoff already
// qualified both native reviewers against the exact local Verification.
// Require that same passing proof, exact source, policy and approval list.
export async function retainedWarrenCodeHealth(store,handoff,state,candidate){
  if(!state.optionalGates?.includes(CODE_HEALTH))return null;
  requireThat(state.codeHealth?.policy===CODE_HEALTH_POLICY,'Retained code-health requires the current code-health policy');
  requireThat(candidate.scope==='FEATURE'&&candidate.repositories.length===1,'Retained code-health is limited to the managed single-repository FEATURE');
  requireThat(identity(await store.json(state.candidate))===identity(candidate),'Retained code-health requires the exact delivered candidate');
  const health=handoff.outcomes.find(row=>row.id===CODE_HEALTH),
    verification=handoff.outcomes.find(row=>row.id==='verification'),
    pair=handoff.outcomes.find(row=>row.id==='review');
  requireThat(health?.required&&health.satisfied&&health.outcome==='PASS'
    &&verification?.satisfied&&verification.outcome==='PASS'&&health.result&&verification.result&&identity(health.result)===identity(verification.result)
    &&pair?.satisfied&&pair.reviews?.length===2&&pair.reviews[0].hash!==pair.reviews[1].hash,
    'Required retained code-health needs the exact passing independently reviewed local Verification');
  const ref=verification.result;
  requireThat(state.results.some(row=>identity(row)===identity(ref)),'Retained code-health Verification is not recorded');
  await store.closure(ref);
  const result=await store.json(ref),input=await store.json(result.input),runner=await store.json(result.runner);
  requireThat(result.gate==='verification'&&result.outcome==='PASS'
    &&identity(input.candidate)===identity(state.candidate)
    &&identity(input.codeHealthApprovals)===identity(state.codeHealth?.approvals??[])
    &&runner.validation?.kind!=='ci'&&!runner.retainedCodeHealth,
    'Retained code-health does not bind the exact local candidate and approvals');
  for(const review of pair.reviews){
    const report=await store.json(review),reviewInput=await store.json(report.input);
    requireThat(report.gate==='review'&&identity(reviewInput.candidate)===identity(state.candidate)
      &&reviewInput.consumed?.some(other=>identity(other)===identity(ref)),
      'Both exact boundary reviews must consume the retained code-health Verification');
  }
  const receipts=[];
  for(const repo of candidate.repositories){
    const matches=(runner.receipts??[]).filter(row=>row.repository===repo.alias&&row.purpose===CODE_HEALTH);
    requireThat(matches.length===1,'Required code-health receipt is missing or ambiguous');
    const receipt=matches[0],expected=['run','--base',repo.target??repo.base,'--json',
      ...(state.codeHealth?.approvals??[]).flatMap(subject=>['--approved',subject])];
    requireThat(isWrapperReceipt(receipt)&&receipt.evaluatedSource===repo.head
      &&receipt.exitCode===0&&identity(receipt.args.slice(1))===identity(expected)
      &&(await receiptVerdict(store,receipt)).outcome==='PASS',
      'Retained code-health receipt must pass on the exact delivered head, baseline and approvals');
    receipts.push({repository:repo.alias,head:repo.head,target:repo.target??repo.base,receipt:identity(receipt)});
  }
  return {kind:'warren-retained-code-health',candidate:state.candidate,verification:ref,receipts};
}
