import { json, safe } from './evidence.js';
import { lane } from './findings.js';

function selected(state, configuration) {
  const selection = state.reviewerSelection;
  return (
    selection &&
    selection.event === configuration?.reviewerSelection &&
    selection.selection.reviewers.some(
      (r) =>
        r.provider === configuration.provider &&
        r.model === configuration.model &&
        r.reasoningEffort === (configuration.reasoningEffort ?? 'high'),
    )
  );
}

function sameSlot(slot, expected) {
  return (
    slot?.scope === expected.scope &&
    slot.epoch === expected.epoch &&
    slot.revision === expected.revision &&
    slot.round === expected.round
  );
}

// Individual assessments share the charged revision with their paired peers.
// Never apply a result for another reviewer configuration or candidate.
export async function perspectives(ctx) {
  const groups = new Map();
  for (const job of Object.values(ctx.state.jobs)) {
    if (!job.gates.includes('review') || job.recovery) continue;
    const input = await json(ctx.core.store, job.input);
    if (input?.reviewRound !== null || !selected(ctx.state, input.configuration)) continue;
    const ref = input.candidate?.hash;
    const rows = groups.get(ref) || [];
    const report = [...ctx.results.values()].findLast((r) => r.attempt === job.jobId && r.gate === 'review');
    rows.push({ job, report, slot: job.slot || input.roundPolicy, provider: input.configuration.provider });
    groups.set(ref, rows);
  }
  return groups;
}
export function includeSolo(ctx, expected, lanes, file, known) {
  const earlier = [];
  for (const { job, report, slot, provider } of ctx.solo.get(expected.hash) || []) {
    if (!sameSlot(slot, expected)) continue;
    const item = report
      ? lane({ provider, results: [{ hash: report.trace }] }, ctx.results, file, known)
      : {
          name: safe(provider),
          attempt: job.jobId,
          status: job.abandoned ? 'Interrupted' : job.finished ? 'Unknown' : 'Pending',
        };
    const index = lanes.findIndex((l) => l.name === item.name);
    if (index < 0) lanes.push(item);
    else if (item.order < lanes[index].order) earlier.push(item);
    else earlier.push(...lanes.splice(index, 1, item));
  }
  return earlier
    .filter((x) => ctx.solo.get(expected.hash).some((a) => a.job.jobId === x.attempt))
    .map((x) => ({ ...x, name: x.name + ' · earlier attempt', historical: true }));
}
