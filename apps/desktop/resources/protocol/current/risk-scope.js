import { compactDependencyScan, DEPENDENCY_SCAN_GATE as scanId } from './dependency-scan.js';

// Scope both the concise report and the legacy detail before rendering.
export function scopedScan(report,alias,single) {
  const original = report?.result?.dependencyScan;
  if (single || !original) return report;
  const local = { ...original };
  for (const key of ['introduced','preExisting','declarations','manifests','targets','skipped','unsupported','unavailable'])
    local[key] = (original[key] ?? []).filter(item => !item.repository || item.repository === alias);
  local.outcome = local.unavailable.length || local.unsupported.length ? 'UNAVAILABLE' : local.introduced.length ? 'FAIL' : 'PASS';
  if (!local.manifests.length && local.outcome === 'PASS') local.applicability = 'no-dependency-change';
  const scan = compactDependencyScan(local);
  return { ...report, scan, result:{ ...report.result, dependencyScan:local } };
}

// A hosted run qualifies delivery. Only local command outcomes from it
// apply to review effort, including when hosted coverage is incomplete.
async function localVerification(store,row,alias) {
  if (row.id !== 'verification' || !row.result || row.outcome === 'PASS') return row;
  const result = await store.json(row.result);
  if (!result.runner || !result.input) return row;
  const input = await store.json(result.input);
  if (input.configuration?.validation?.kind !== 'ci') return row;
  const runner = await store.json(result.runner);
  const own = item => !item.repository || item.repository === alias;
  const local = runner.receipts.filter(own);
  const expected = (input.configuration.checks ?? []).filter(own);
  if (local.length < expected.length || local.some(r => r.outcome !== 'PASS')) return row;
  return { ...row, outcome:'PASS' };
}

export async function scopedOutcomes(store,target,outcomes) {
  const rows = [];
  for (const row of outcomes) {
    if (row.id === scanId && row.exception?.findings && target.candidate.repositories.length > 1 && target.dependencyScan?.scan?.introduced) {
      const ids = target.dependencyScan.scan.introduced.filter(item => !item.repository || item.repository === target.pin.alias).map(item => item.id);
      const findings = row.exception.findings.filter(id => ids.includes(id));
      rows.push({ ...row, exception:findings.length ? { ...row.exception,findings } : null });
    } else rows.push(await localVerification(store,row,target.pin.alias));
  }
  return rows;
}

export function outstanding(row,alias) {
  return row.repository === alias && row.finding.severity !== 'low' && !row.origin.preExisting && row.status !== 'fixed';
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
    if (outstanding(row,pin.alias))
      reasons.push('Outstanding follow-up');
  }
}

export function limitations(target,outcomes,gates) {
  const reasons = [];
  for (const row of outcomes) {
    if (row.exception || row.waivedCoverage?.length) reasons.push(row.id+' waiver');
    if (row.required && row.outcome !== 'PASS' && !['code-health',scanId].includes(row.id)) reasons.push(row.id+' incomplete');
  }
  for (const row of gates) {
    if (row.observed !== 'PASS' || row.gaps.length) reasons.push(row.gate+' verification gap');
    if (row.findings.some(item => item.disposition === 'introduced' && item.severity !== 'low')) reasons.push(row.gate+' material finding');
  }
  reviewLimitations(target,reasons);
  return [...new Set(reasons)];
}
