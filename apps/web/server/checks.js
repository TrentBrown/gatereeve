import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { safe } from './evidence.js';
function scanDetails(scan) {
  if (!scan) return [];
  const lines = [
    scan.scanner?.name,
    scan.scannedAt,
    scan.reusedFrom ? 'Reused from ' + scan.reusedFrom.scannedAt : null,
  ];
  for (const key of ['introduced', 'preExisting'])
    for (const item of scan[key] ?? []) {
      lines.push(
        [key, item.vulnId, item.severity, item.package, item.versions, item.manifest, item.status].join(
          ' · ',
        ),
      );
    }
  return lines.filter(Boolean).map((x) => safe(x));
}

function comparisonRule(row) {
  if (row.gate === 'verification') {
    const failures = (row.tests || []).filter((t) => t.outcome === 'FAIL' && t.rule);
    return failures.length === 1 ? identity(failures[0].rule) : null;
  }
  if (row.gate === 'dependency-scan')
    return row.dependencyScan?.scanner?.name ? identity(row.dependencyScan.scanner) : null;
  return row.rule ? identity([row.repo || '', row.rule]) : null;
}
function sourceFor(row, records) {
  const reuse = row.dependencyScan?.reusedFrom?.result?.hash;
  return { reuse, source: reuse && records.find((r) => r.checks.some((c) => c.trace === reuse))?.id };
}
function recordedCheck(row, prior, records, proof) {
  const { reuse, source } = sourceFor(row, records);

  return {
    name: row.gate,
    rule: comparisonRule(row),
    repo: safe(row.repo),
    trace: row.trace,
    parent: row.parent,
    provider: safe(row.provider || row.dependencyScan?.scanner?.name),
    attempt: (prior ? 'Retry · ' : '') + row.attempt,
    status: proof?.exception
      ? 'Accepted exception'
      : reuse && row.outcome === 'PASS'
        ? 'Reused'
        : row.outcome,
    source,
    obligation: proof?.required ? 'Required' : 'Recorded attempt',
    output: [
      safe(row.summary),
      ...(row.tests || []).map((t) => [t.repository, t.purpose, t.outcome].join(' · ')),
      ...scanDetails(row.dependencyScan),
      ...(row.findings || []).map((x) =>
        safe([x.severity, x.path, x.classStatement, x.failureScenario].join(' · ')),
      ),
    ].join('\n'),
    order: row.order,
    proof: reuse || row.trace,
  };
}
function addObligations(checks, qualified, records) {
  for (const q of qualified) {
    if (q.id === 'review' && !q.exception) continue;
    if (checks.some((c) => (c.trace === q.result?.hash || c.parent === q.result?.hash) && c.name === q.id))
      continue;
    const source = records.find((r) => r.checks.some((c) => c.trace === q.result?.hash));
    checks.push({
      name: q.id,
      status: q.exception ? 'Accepted exception' : source ? 'Reused' : q.outcome,
      obligation: q.required ? 'Required' : 'Optional',
      source: source?.id,
      proof: q.result?.hash,
      trace: q.result?.hash,
      output: safe(q.reason),
    });
  }
}
export function checksFor(hash, results, qualified, records) {
  const checks = [];
  if (!hash) return checks;
  for (const row of results.values()) {
    if (row.candidate !== hash || row.gate === 'review') continue;
    const prior = checks.some((c) => c.name === row.gate);

    const proof = qualified.find((x) => x.id === row.gate && x.result?.hash === (row.parent || row.trace));

    checks.push(recordedCheck(row, prior, records, proof));
  }
  addObligations(checks, qualified, records);
  return checks;
}
