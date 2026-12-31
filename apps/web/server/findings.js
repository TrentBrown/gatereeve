import { safe } from './evidence.js';
import { findingBlocks } from '../../../plugin-src/shared/resources/protocol/current/execution.js';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';

// A local ID identifies the disposition target. Only matching defect
// evidence may also join two raises in the history and reopening signals.
function finding(x, file) {
  const localId = x.id ? identity(x.id) : null;
  const evidence =
    x.classId || x.path
      ? [x.classId ?? null, x.path ?? null]
      : [x.classStatement ?? null, x.criterion ?? null];
  return {
    localId,
    key: localId && identity([localId, ...evidence]),
    classId: x.classId ? identity(x.classId) : null,
    title: safe(x.classStatement || x.id, 150),
    text: safe(x.failureScenario || x.evidence),
    blocking: findingBlocks(x),
    heading: safe(x.criterion, 100),
    file: file?.id,
  };
}

export function remember(lanes, known) {
  for (const lane of lanes)
    for (const item of lane.items || []) {
      if (!item.localId || item.fromDisposition) continue;
      known.set(item.localId, item);
      if (lane.trace) known.set(item.localId + '@' + lane.trace, item);
    }
}
function priorFinding(known, id, history) {
  if (!Array.isArray(history)) return known.get(id);
  const ref = history.findLast((r) => known.has(id + '@' + r.hash));
  return ref && known.get(id + '@' + ref.hash);
}
function alreadyRaised(items, key, status) {
  return items.some(
    (x) => x.key === key && (status === 'present' || (status === 'present-low' && !x.blocking)),
  );
}
function dispositionTarget(items, known, localId, history) {
  const prior = priorFinding(known, localId, history);
  const key = prior?.key || items.find((x) => x.localId === localId)?.key || localId;
  return { prior, key };
}
function dispositions(items, entries, known, file, history) {
  for (const d of entries) {
    const { prior, key } = dispositionTarget(items, known, identity(d.id), history);
    // Keep contradictory evidence even within one report.
    if (alreadyRaised(items, key, d.status)) continue;
    const present = d.status === 'present';
    if (['resolved', 'present', 'present-low', 'unsupported', 'unaffected'].includes(d.status))
      items.push({
        key,
        fromDisposition: true,
        classId: prior?.classId,
        title: prior?.title || safe(d.id),
        text: safe(d.evidence),
        disposition: d.status,
        state: {
          resolved: 'Verified',
          'present-low': 'Still present · low',
          unsupported: 'Unsupported',
          unaffected: 'Unaffected',
        }[d.status],
        blocking: present ? prior?.blocking : false,
        uncertain: present && typeof prior?.blocking !== 'boolean',
        file: file?.id,
        heading: prior?.heading,
      });
  }
}
export function lane(row, results, file, known) {
  const report = results.get(row.results?.[0]?.hash);
  const items = report?.findings?.map((f) => finding(f, file));

  if (items) dispositions(items, report.dispositions || [], known, file, report.priorReports);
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
