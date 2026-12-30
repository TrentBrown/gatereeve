import { GATES, identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { safe } from './evidence.js';
function scanDetails(scan) {
  if (!scan) return [];
  const lines = [
    scan.scanner?.name,
    scan.scanner?.version,
    scan.tool?.name,
    scan.tool?.version,
    scan.scannedAt,
    scan.reusedFrom ? 'Reused from ' + scan.reusedFrom.scannedAt : null,
  ];
  for (const key of ['introduced', 'preExisting'])
    for (const item of scan[key] ?? []) {
      lines.push(
        [
          key,
          item.repository,
          item.vulnId,
          item.severity,
          item.package,
          item.versions,
          item.manifest,
          item.fixedIn?.length ? 'Fixed in ' + item.fixedIn.join(', ') : null,
          item.status,
        ].join(' · '),
      );
    }
  return lines.filter(Boolean).map((x) => safe(x));
}

function comparisonRule(row) {
  if (row.gate === 'verification') {
    const failures = (row.tests || []).filter((t) => t.outcome === 'FAIL' && t.rule);
    return failures.length === 1 ? identity(failures[0].rule) : null;
  }
  if (row.gate === 'dependency-scan') return scanRule(row);
  return row.rule ? identity([row.repo || '', row.rule]) : null;
}
function scanRule(row) {
  const { scanner, python } = row.dependencyScan || {};
  return scanner?.name || python?.scanner
    ? identity([
        scanner || null,
        python?.scanner ? [python.scanner, python.version || null, python.excludes || []] : null,
      ])
    : null;
}
function sourceFor(row, records) {
  const reuse = row.reuse || row.dependencyScan?.reusedFrom?.result?.hash;
  return { reuse, source: reuse && records.find((r) => r.checks.some((c) => c.trace === reuse))?.id };
}
function provider(row) {
  const audit = row.dependencyScan;
  if (!audit) return safe(row.provider);
  const scanner = audit.scanner;
  return safe(
    [scanner?.name, scanner?.version, audit.python?.scanner, audit.python?.version]
      .filter(Boolean)
      .join(' ') || row.provider,
  );
}
function obligation(gate, proof) {
  if (proof?.required === false || GATES.find((g) => g.id === gate)?.supplemental) return 'Supplemental';
  return proof?.required ? 'Required' : 'Recorded attempt';
}
function recordedCheck(row, prior, records, proof) {
  const { reuse, source } = sourceFor(row, records);

  return {
    name: row.gate,
    rule: comparisonRule(row),
    rules: (row.tests || []).filter((t) => t.outcome === 'FAIL' && t.rule).map((t) => identity(t.rule)),
    repo: safe(row.repo),
    trace: row.trace,
    parent: row.parent,
    provider: provider(row),
    job: row.attempt,
    attempt: (prior ? 'Retry · ' : '') + row.attempt,
    status: proof?.exception
      ? 'Accepted exception'
      : reuse && row.outcome === 'PASS'
        ? 'Reused'
        : row.outcome,
    source,
    required: proof?.required ?? !GATES.find((g) => g.id === row.gate)?.supplemental,
    obligation: obligation(row.gate, proof),
    output: [
      safe(row.summary),
      ...(row.tests || []).map((t) => [t.repository, t.purpose, t.outcome].join(' · ')),
      ...scanDetails(row.dependencyScan),
      ...(row.findings || []).map((x) =>
        safe([x.severity, x.path, x.classStatement, x.failureScenario].join(' · ')),
      ),
    ].join('\n'),
    order: row.order,
    reused: Boolean(reuse),
    proof: reuse || row.trace,
  };
}
function alreadyShown(checks, q) {
  const hash = q.result?.hash;
  return hash && checks.some((c) => (c.trace === hash || c.parent === hash) && c.name === q.id);
}
function adjudicated(q) {
  return (
    q.id === 'review' &&
    q.outcome === 'FAIL' &&
    q.satisfied === true &&
    q.adjudication?.event &&
    q.reviewPair &&
    q.reviewPair === q.adjudication.pair
  );
}
function adjudicationCheck(q) {
  return {
    name: 'review',
    status: 'Adjudicated',
    required: q.required,
    obligation: 'Required',
    output: 'Core accepted the adjudication of this review pair. Original reviewer findings are retained.',
    proof: /^sha256:[0-9a-f]{64}$/u.test(q.adjudication.event) ? q.adjudication.event : undefined,
  };
}
function addObligations(checks, qualified, records) {
  for (const q of qualified) {
    if (adjudicated(q)) {
      checks.push(adjudicationCheck(q));
      continue;
    }
    if (['context', 'packet'].includes(q.id) || (q.id === 'review' && !q.exception)) continue;
    if (alreadyShown(checks, q)) continue;
    const source = q.result?.hash && records.find((r) => r.checks.some((c) => c.trace === q.result.hash));
    checks.push({
      name: q.id,
      status: q.exception ? 'Accepted exception' : source ? 'Reused' : q.outcome,
      required: q.required,
      obligation: q.required ? 'Required' : 'Optional',
      source: source?.id,
      proof: q.result?.hash,
      trace: q.result?.hash,
      output: safe(q.reason),
    });
  }
}
export function checksFor(hash, results, qualified, records, evidenceEnd) {
  const checks = [];
  if (!hash) return checks;
  for (const row of results.values()) {
    if (row.order > evidenceEnd || row.candidate !== hash || row.gate === 'review') continue;
    const prior = checks.some((c) => c.name === row.gate && c.repo === safe(row.repo));

    const proof = qualified.find((x) => x.id === row.gate && x.result?.hash === (row.parent || row.trace));

    const check = recordedCheck(row, prior, records, proof);
    connectRecheck(check, records, checks);
    checks.push(check);
  }
  const selected =
    checks.findLast((c) => c.name === 'verification')?.trace ||
    qualified.find((q) => q.id === 'verification')?.result?.hash;
  for (const c of checks) if (c.name === 'code-health' && c.parent !== selected) c.historical = true;
  addObligations(checks, qualified, records);
  return checks;
}

function connectRecheck(check, records, checks) {
  if (!['code-health', 'dependency-scan'].includes(check.name) || check.status !== 'PASS' || check.reused)
    return;
  const matches = (c) => c.name === check.name && c.repo === check.repo && !c.historical;
  const previous = records.at(-1);
  const same = checks.findLast(matches);
  const prior = same || previous?.checks.findLast(matches);
  if (!prior || prior.status !== 'FAIL' || !prior.rule || prior.rule !== check.rule || !prior.trace) return;
  check.recheck = { round: same ? null : previous.id, trace: prior.trace };
  check.output += '\nFresh check passed · compare ' + (same ? 'earlier' : 'R' + previous.number) + ' failure';
  prior.retested = { round: null, trace: check.trace };
}
