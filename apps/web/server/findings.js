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

function dispositions(items, report, known, file) {
  for (const d of report?.dispositions || []) {
    const key = identity(d.id);
    if (items.some((x) => x.key === key)) continue;
    const prior = known.get(key);
    if (d.status === 'resolved' || d.status === 'present')
      items.push({
        key,
        title: prior?.title || safe(d.id),
        text: safe(d.evidence),
        state: d.status === 'resolved' ? 'Verified' : undefined,
        blocking: d.status === 'present' ? prior?.blocking : false,
        uncertain: d.status === 'present' && !prior,
        file: file?.id,
        heading: prior?.heading,
      });
  }
}
export function lane(row, results, file, known) {
  const report = results.get(row.results?.[0]?.hash);
  const items = report?.findings?.map((f) => finding(f, file));

  if (items) dispositions(items, report, known, file);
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
