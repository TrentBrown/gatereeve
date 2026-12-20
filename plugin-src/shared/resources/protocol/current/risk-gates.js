import { scopedScan, scopedScanOutcome } from './risk-scope.js';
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

async function earlierCheck(core,target,id,ref) {
  const { pin,candidate } = target;
  const result = await core.store.json(ref);
  if (result.gate !== (id === healthId ? 'verification' : scanId)) return null;
  const input = await core.store.json(result.input);
  const old = await core.store.json(input.candidate);
  const source = old.repositories.find(repo => repo.alias === pin.alias);
  if (!compatibleSource(source,pin,old,candidate)) return null;
  const sameHead = source.head === pin.head;
  if (id === scanId) {
    const single = old.repositories.length === 1;
    const { scan } = scopedScan({result,scan:compactDependencyResult(result)},pin.alias,single);
    return { ref,sameHead,outcome:scan.outcome,reused:scan.reusedFrom,
      rows:dependencyRows(scan,pin.alias,single),tool:dependencyTool(scan) };
  }
  const health = await consumedCodeHealth(core.store,[ref],[pin.alias]);
  return { ref,sameHead,outcome:health.outcome,rows:healthRows(health.record,pin.alias),tool:healthTool(health.record) };
}

async function previousFailures(core,target,record) {
  const { results } = target.state;
  const end = results.findIndex(ref => ref.hash === record.receipt.hash);
  // A cached scan cannot establish a repair. Its original execution may
  // already have proved one on this head, before the cache was consulted.
  const failures = [];
  let confirmed = !record.reuse;
  for (let index=end-1; index>=0; index--) {
    try {
      const prior = await earlierCheck(core,target,record.gate,results[index]);
      if (!prior) continue;
      // An unrelated unavailable manifest does not erase known introductions.
      const partial = record.gate === scanId && prior.outcome === 'UNAVAILABLE';
      if (confirmed && (prior.outcome === 'FAIL' || partial)) failures.push(prior);
      if (!confirmed && !prior.reused && prior.ref.hash === record.reuse.result)
        confirmed = prior.sameHead && prior.outcome === 'PASS' && identity(prior.tool) === identity(record.tool);
    } catch { break; }
  }
  return failures;
}

function dependencyTool(scan) {
  const node = scan.tool && scan.scanner && !scan.scanner.includes('unknown');
  return { node:node ? identity([scan.tool,scan.scanner]) : null,
    python:scan.python?.version ? identity(scan.python) : null };
}

function sameTool(record,old,path) {
  if (record.gate === healthId) return record.tool === old.tool;
  // Only the scanner responsible for this manifest can establish a repair.
  const family = path.endsWith('pyproject.toml') ? 'python' : 'node';
  return record.tool[family] && record.tool[family] === old.tool[family];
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
  if (single) return;
  if (!original || scan.introduced.some(x=>!x.repository)) {
    record.gaps.push('Unscoped dependency evidence');
    record.observed = 'UNAVAILABLE';
    return;
  }
  record.observed = scopedScanOutcome(local);
  if (record.observed === 'PASS' && !record.coverage.length && record.applicability === 'required')
    record.applicability = 'no-dependency-change';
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
  return row.result && record.observed === 'PASS' && record.applicability === 'required' && !record.gaps.length;
}

function stillPresent(record,item) {
  // Health compares counts. A return to the baseline closes the regression
  // even though the original occurrences remain in the pre-existing bucket.
  return record.findings.some(x => x.key === item.key &&
    (record.gate !== healthId || x.disposition !== 'pre-existing'));
}

async function findFixes(core,target,row,record) {
  if (!canConfirm(row,record) || !record.tool) return;
  // Newest failure per finding wins. Other repaired findings remain visible.
  for (const old of await previousFailures(core,target,record)) {
    for (const item of old.rows) {
      if (item.disposition !== 'introduced' || stillPresent(record,item)) continue;
      if (!record.coverage.includes(item.path) || !sameTool(record,old,item.path)) continue;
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
