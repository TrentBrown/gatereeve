import { scopedScan } from './risk-scope.js';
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
  const regressions = (record?.groups ?? []).map(item => ({ key: identity([alias,item.file,item.smell,item.source ?? null]), path:item.file,
    label:item.smell+' ('+item.base+' → '+item.head+')', severity:item.enforced === false ? 'low' : 'high',
    disposition:item.head > item.base ? 'introduced' : 'pre-existing' }));
  const other = new Map();
  for (const bucket of ['preExisting','advisory']) {
    for (const item of record?.findings?.[bucket] ?? []) {
      if (!item.file || !item.smell) continue;
      const key = identity([alias,item.file,item.smell,item.source ?? null]);
      const id = bucket+key;
      const row = other.get(id) ?? { key, path:item.file, label:item.smell+(item.source ? ' ('+item.source+')' : ''),
        severity:'low', disposition:bucket === 'preExisting' ? 'pre-existing' : 'advisory', count:0 };
      row.count++;
      other.set(id,row);
    }
  }
  return [...regressions,...other.values()];
}

function compatibleSource(source,pin,old,candidate) {
  return source?.base === pin.base && source.target === pin.target &&
    old.scope === candidate.scope && identity(source.identity) === identity(pin.identity);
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
      if (!compatibleSource(source,pin,old,candidate)) continue;
      if (id === scanId) {
        const { scan } = scopedScan({result,scan:compactDependencyResult(result)},pin.alias,old.repositories.length === 1);
        return scan.outcome === 'FAIL' ? { ref, rows:dependencyRows(scan,pin.alias,old.repositories.length === 1),
          tool: dependencyTool(scan) } : null;
      }
      const health = await consumedCodeHealth(core.store,[ref],[pin.alias]);
      // Hosted delivery may repeat the same local health check after a
      // successful repair. Preserve the prior failure through those passes.
      if (health.outcome === 'PASS' && source.head === pin.head) continue;
      return health.outcome === 'FAIL' ? { ref, rows:healthRows(health.record,pin.alias), tool:healthTool(health.record) } : null;
    } catch { return null; }
  }
  return null;
}

function dependencyTool(scan) {
  const node = scan.manifests.some(path => !path.endsWith('pyproject.toml'));
  const python = scan.manifests.some(path => path.endsWith('pyproject.toml'));
  if ((node && (!scan.tool || !scan.scanner || scan.scanner.includes('unknown'))) || (python && !scan.python?.version)) return null;
  return identity([node ? [scan.tool,scan.scanner] : null,python ? scan.python : null]);
}

function healthTool(record) {
  return record?.tools && record.governed?.hashes ? identity([record.tools,record.thresholds ?? null,record.governed.hashes]) : null;
}

async function healthReferences(store,row,record) {
  const refs = row.result ? [row.result] : [];
  if (row.result) {
    const result = await store.json(row.result);
    const runner = result.runner ? await store.json(result.runner) : null;
    if (runner?.retainedCodeHealth?.verification) {
      record.retained = runner.retainedCodeHealth.verification;
      refs.push(record.retained);
    }
  }
  return refs;
}
async function healthDetail(store,row,pin,record) {
  const refs = await healthReferences(store,row,record);
  const health = await consumedCodeHealth(store,refs,[pin.alias]);
  const detail = health.record;
  record.observed = health.outcome;
  record.findings = healthRows(detail,pin.alias);
  record.coverage = (detail?.scope?.files ?? []).map(file => file.head).filter(Boolean);
  record.tool = healthTool(detail);
  record.applicability = 'required';
  record.preExisting = detail?.findings?.preExisting?.length ?? null;
  record.advisory = detail?.findings?.advisory?.length ?? null;
}

function dependencyDetail(target,record,scan,single) {
  const alias = target.pin.alias;
  const original = target.dependencyScan.result?.dependencyScan;
  const relevant = items => (items ?? []).filter(item => belongs(item,alias,single));
  const local = single ? scan : {
    ...scan, introduced:relevant(scan.introduced), preExisting:relevant(original?.preExisting),
    manifests:relevant(original?.manifests).map(m => m.manifest),
    unscannableBases:relevant(original?.manifests).filter(m => m.baseUnscannable),
    unavailable:(original?.unavailable ?? []).filter(m => !m.repository || m.repository === alias),
    unsupported:relevant(scan.unsupported),
  };
  record.applicability = local.applicability ?? 'required';
  record.coverage = local.manifests;
  record.reuse = local.reusedFrom;
  record.tool = dependencyTool(local);
  record.findings = dependencyRows(local,alias,single);
  record.gaps = [...local.unsupported.map(item => item.path), ...local.unavailable.map(item => item.reason),
    ...local.unscannableBases.map(item => item.manifest)];
  if (!single) scopeOutcome(record,scan,local,original);
}
function scopeOutcome(record,scan,local,original) {
  if (!original || scan.introduced.some(x=>!x.repository)) {
    record.gaps.push('Unscoped dependency evidence');
    record.observed = 'UNAVAILABLE';
  } else if (local.introduced.length) record.observed = 'FAIL';
  else if (local.unavailable.length || local.unsupported.length) record.observed = 'UNAVAILABLE';
  else {
    record.observed = 'PASS';
    if (!record.coverage.length && record.applicability === 'required') record.applicability = 'no-dependency-change';
  }
}

async function describeGate(core,target,row,record) {
  const { pin,candidate } = target;
  const id = record.gate;
  const single = candidate.repositories.length === 1;
  const scan = target.dependencyScan?.scan;
  if (id === healthId) {
    await healthDetail(core.store,row,pin,record);
  } else if (scan && !scan.interrupted && row.result?.hash === target.dependencyScan.ref.hash) {
    dependencyDetail(target,record,scan,single);
  } else {
    record.applicability = 'unknown';
    record.observed = 'UNAVAILABLE';
  }
}

function canConfirm(row,record) {
  return row.result && record.observed === 'PASS' && record.applicability === 'required' && !record.reuse && !record.gaps.length;
}

async function findFixes(core,target,row,record) {
  const id = record.gate;
  if (canConfirm(row,record)) {
    const old = await previousFailures(core,target,id,row.result);
    for (const item of old?.rows ?? []) {
      if (item.disposition !== 'introduced' || record.findings.some(x => x.key === item.key)) continue;
      if (!record.coverage.includes(item.path) || old.tool !== record.tool) continue;
      if (!record.tool) continue;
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
