import { json, safe } from './evidence.js';
import { findingBlocks } from '../../../plugin-src/shared/resources/protocol/current/execution.js';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';

function finding(x, file) {
  return {
    key: x.id ? identity(x.id) : null,
    title: safe(x.classStatement || x.id, 150),
    text: safe(x.failureScenario || x.evidence),
    blocking: findingBlocks(x),
    heading: safe(x.criterion, 100),
    file: file?.id,
  };
}
function lane(row, results, file, known) {
  const report = results.get(row.results?.[0]?.hash);
  const items = report?.findings?.map((f) => finding(f, file));
  for (const d of report?.dispositions || []) {
    const key = identity(d.id);
    if (!items || items.some((x) => x.key === key)) continue;
    const prior = known.get(key);
    if (d.status === 'resolved' || d.status === 'present')
      items.push({
        key,
        title: prior?.title || safe(d.id),
        text: safe(d.evidence),
        state: d.status === 'resolved' ? 'Verified' : undefined,
        blocking: d.status === 'present',
        file: file?.id,
        heading: prior?.heading,
      });
  }
  return {
    name: safe(row.provider),
    status: report?.outcome || 'Unknown',
    items,
    trace: report?.trace,
    attempt: report?.attempt,
    output: safe(report?.summary),
    proof: report?.trace,
    order: report?.order,
    obligation: 'Independent review',
  };
}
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
function checksFor(hash, results, qualified, records) {
  const checks = [];
  if (!hash) return checks;
  for (const row of results.values()) {
    if (row.candidate !== hash || row.gate === 'review') continue;
    const prior = checks.some((c) => c.name === row.gate);
    const reuse = row.dependencyScan?.reusedFrom?.result?.hash;
    const source = reuse && records.find((r) => r.checks.some((c) => c.trace === reuse))?.id;
    const proof = qualified.find((x) => x.id === row.gate && x.result?.hash === row.trace);
    checks.push({
      name: row.gate,
      rule: row.gate,
      trace: row.trace,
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
        ...scanDetails(row.dependencyScan),
        ...(row.findings || []).map((x) =>
          safe([x.severity, x.path, x.classStatement, x.failureScenario].join(' · ')),
        ),
      ].join('\n'),
      order: row.order,
      proof: reuse || row.trace,
    });
  }
  for (const q of qualified) {
    if (q.id === 'review' && !q.exception) continue;
    if (checks.some((c) => c.trace === q.result?.hash && c.name === q.id)) continue;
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
  return checks;
}
// ROUND_COUNTED can precede BOUNDARY_REVIEWED. Join by the budget epoch,
// charged revision and round, never by title or the event that reserved it.
function completed(state, entry, revision, epoch) {
  return state.boundaryReviewHistory.filter((h) => {
    const p = h.roundPolicy;
    if (p?.scope !== entry.scope || p.revision !== revision.revision) return false;
    if (p.epoch == null || p.round == null) return h.event === revision.event;
    return p.epoch === epoch && p.round === revision.round;
  });
}
export async function roundsFor(core, state, results, files, events = []) {
  const records = [],
    epochs = new Map();
  const entries = state.reviewScopeHistory.concat(Object.values(state.reviewScopes));
  for (const entry of entries) {
    if (!['slice', 'feature-final'].includes(entry.scope)) continue;
    const epoch = epochs.get(entry.scope) || 0;
    epochs.set(entry.scope, epoch + 1);
    const known = new Map();
    for (const rev of entry.revisions) {
      const attempts = completed(state, entry, rev, epoch);
      const last = attempts.at(-1);
      const ref = last?.candidate || rev.candidate;
      const candidate = await json(core.store, ref);
      const began = state.reviewRounds.find((r) => r.event === last?.round)?.at;
      const elapsed = Date.parse(last?.at) - Date.parse(began);
      const spec = candidate?.requirements?.['spec.md'];
      const file = files.find((f) => f.name === 'spec.md' && f.hash === spec?.hash && f.label !== 'Working');
      const lanes = (last?.outcomes ?? []).map((o) => lane(o, results, file, known));
      for (const l of lanes) for (const x of l.items || []) if (x.key) known.set(x.key, x);
      const qualified =
        events.findLast(
          (e) =>
            e.type === 'MILESTONE' &&
            e.payload.name === 'acceptance' &&
            e.payload.candidate?.hash === ref?.hash,
        )?.payload.outcomes || [];
      const checks = checksFor(ref?.hash, results, qualified, records);
      for (const o of attempts.flatMap((h) => h.outcomes))
        for (const a of o.attempts || [o]) {
          if (a.results?.[0] && lanes.some((l) => l.trace === a.results[0].hash)) continue;
          checks.push({
            ...lane({ ...a, provider: o.provider }, results, file, known),
            name: o.provider + ' · earlier attempt',
            historical: true,
          });
        }
      records.push({
        id: rev.event,
        number: rev.round,
        scope: entry.scope + '-' + epoch,
        rev: candidate?.repositories?.map((r) => r.head.slice(0, 8)).join(' / ') || rev.revision.slice(7, 15),
        invalidated: !entry.closed && state.candidate?.hash !== ref?.hash,
        minutes: Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed / 60000)) : null,
        lanes,
        checks,
      });
    }
  }
  return records;
}
