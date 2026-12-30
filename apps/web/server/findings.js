import { safe } from './evidence.js';
import { findingBlocks } from '../../../plugin-src/shared/resources/protocol/current/execution.js';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';

function finding(x, file) {
  return {
    key: x.id ? identity(x.id) : null,
    classId: x.classId ? identity(x.classId) : null,
    title: safe(x.classStatement || x.id, 150),
    text: safe(x.failureScenario || x.evidence),
    blocking: findingBlocks(x),
    heading: safe(x.criterion, 100),
    file: file?.id,
  };
}

function dispositions(items, entries, known, file) {
  for (const d of entries) {
    const key = identity(d.id);
    // Keep contradictory evidence even within one report.
    if (
      items.some(
        (x) => x.key === key && (d.status === 'present' || (d.status === 'present-low' && !x.blocking)),
      )
    )
      continue;
    const prior = known.get(key);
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

  if (items) dispositions(items, report.dispositions || [], known, file);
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
