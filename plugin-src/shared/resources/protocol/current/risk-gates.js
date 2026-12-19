import { gate, identity } from './contracts.js';
import { consumedCodeHealth } from './code-health.js';
import { compactDependencyResult } from './dependency-scan.js';

const scanId = 'dependency-scan';
const healthId = 'code-health';
const belongs = (row, alias, single) => row.repository === alias || (!row.repository && single);
function dependencyRows(scan,alias,single) {
  const rows = [];
  for (const [kind,items] of [['introduced',scan?.introduced],['pre-existing',scan?.preExisting]]) {
    for (const item of items ?? []) {
      if (!belongs(item,alias,single)) continue;
      rows.push({ key: identity([alias,item.vulnId,item.manifest,item.package]), path:item.manifest,
        label: item.vulnId+' in '+item.package, severity:item.severity, disposition:kind });
    }
  }
  return rows;
}
function healthRows(record,alias) {
  return (record?.groups ?? []).map(item => ({ key: identity([alias,item.file,item.smell]), path:item.file,
    label:item.smell+' ('+item.base+' → '+item.head+')', severity:item.enforced === false ? 'low' : 'high',
    disposition:item.head > item.base ? 'introduced' : 'pre-existing' }));
}

async function previousFailures(core, target, id, currentRef) {
  const { pin,state,candidate } = target;
  const end = state.results.findIndex(ref => ref.hash === currentRef.hash);
  if (end < 1) return null;
  const earlier = state.results.slice(0,end);
  for (const ref of earlier.reverse()) {
    try {
      const result = await core.store.json(ref);
      if (result.gate !== (id === healthId ? 'verification' : scanId)) continue;
      const input = await core.store.json(result.input);
      const old = await core.store.json(input.candidate);
      const source = old.repositories.find(repo => repo.alias === pin.alias);
      if (source?.base !== pin.base || old.scope !== candidate.scope || identity(source.identity) !== identity(pin.identity)) continue;
      if (id === scanId) {
        const scan = compactDependencyResult(result);
        return scan.outcome === 'FAIL' ? { ref, rows:dependencyRows(scan,pin.alias,old.repositories.length === 1),
          tool: scan.scanner } : null;
      }
      const health = await consumedCodeHealth(core.store,[ref],[pin.alias]);
      return health.outcome === 'FAIL' ? { ref, rows:healthRows(health.record,pin.alias) } : null;
    } catch { return null; }
  }
  return null;
}

async function describeGate(core,target,row,record) {
  const { pin,candidate } = target;
  const id = record.gate;
  const single = candidate.repositories.length === 1;
  const scan = target.dependencyScan?.scan;
  if (id === healthId) {
    const health = await consumedCodeHealth(core.store,row.result?[row.result]:[],[pin.alias]);
    record.observed = health.outcome;
    record.findings = healthRows(health.record,pin.alias);
    record.coverage = health.receipt ? [health.receipt.purpose] : [];
    record.applicability = 'required';
  } else if (scan && !scan.interrupted && row.result?.hash === target.dependencyScan.ref.hash) {
    record.applicability = scan.applicability ?? 'required';
    record.coverage = single ? scan.manifests : (target.dependencyScan.result.dependencyScan?.manifests ?? [])
      .filter(m => m.repository === pin.alias).map(m => m.manifest);
    record.reuse = scan.reusedFrom;
    record.findings = dependencyRows(scan,pin.alias,single);
    record.gaps = [...scan.unsupported.filter(item => belongs(item,pin.alias,single)).map(item => item.path),
      ...scan.unavailable.map(item => item.reason),...scan.unscannableBases.map(item => item.manifest)];
    if (!single && scan.introduced.some(x=>!x.repository)) record.gaps.push('Unscoped dependency evidence');
  } else {
    record.applicability = 'unknown';
    record.observed = 'UNAVAILABLE';
  }
}

async function findFixes(core,target,row,record) {
  const id = record.gate;
  const scan = target.dependencyScan?.scan;
  if (row.result && record.observed === 'PASS' && record.applicability === 'required' && !record.reuse && !record.gaps.length) {
    const old = await previousFailures(core,target,id,row.result);
    for (const item of old?.rows ?? []) {
      if (item.disposition !== 'introduced' || record.findings.some(x => x.key === item.key)) continue;
      if (id === scanId && (!record.coverage.includes(item.path) || old.tool !== scan.scanner)) continue;
      record.findings.push({ ...item, disposition:'fixed by rerun', prior:old.ref });
    }
  }
}

export async function gateEvidence(core,target,outcomes) {
  const { pin,state } = target;
  const evidence = [];
  for (const id of [healthId,scanId]) {
    const row = outcomes.find(item => item.id === id);
    if (!row) continue;
    const record = { gate:id, ...gate(id).disclosure, repository:pin.alias, candidate:state.candidate.hash,
      observed:row.outcome, receipt:row.result ?? null, waiver:row.exception ?? null, coverage:[], findings:[], gaps:[] };
    await describeGate(core,target,row,record);
    await findFixes(core,target,row,record);
    evidence.push(record);
  }
  return evidence;
}

function reviewLimitations(target,reasons) {
  const { pin,review,followUps } = target;
  if (review.pair.outcome !== 'PASS') reasons.push('Review did not pass');
  for (const { result } of review.pair.members) {
    for (const f of result.findings ?? []) {
      if (target.candidate.repositories.some(p => p.alias !== pin.alias && f.path.startsWith(p.alias+'/'))) continue;
      if (f.severity !== 'low') reasons.push('Outstanding '+f.severity+' finding');
    }
  }
  for (const row of followUps?.records ?? []) {
    if (row.repository === pin.alias && row.finding.severity !== 'low' && !row.origin.preExisting && row.status !== 'resolved')
      reasons.push('Outstanding follow-up');
  }
}

export function limitations(target,outcomes,gates) {
  const reasons = [];
  for (const row of outcomes) {
    if (row.exception || row.waivedCoverage?.length) reasons.push(row.id+' waiver');
    if (row.required && row.outcome !== 'PASS' && ![healthId,scanId,'verification'].includes(row.id)) reasons.push(row.id+' incomplete');
  }
  for (const row of gates) {
    if (row.observed !== 'PASS' || row.gaps.length) reasons.push(row.gate+' verification gap');
    if (row.findings.some(item => item.disposition === 'introduced' && item.severity !== 'low')) reasons.push(row.gate+' material finding');
  }
  reviewLimitations(target,reasons);
  return [...new Set(reasons)];
}
