import { json, safe } from './evidence.js';
import { lane } from './findings.js';

function selected(selections, configuration) {
  const selection = selections.get(configuration?.reviewerSelection);
  if (!selection) return Boolean(configuration?.reviewerSelection);
  return selection.reviewers.some(
    (r) =>
      r.provider === configuration.provider &&
      r.model === configuration.model &&
      r.reasoningEffort === (configuration.reasoningEffort ?? 'high'),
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
  const selections = new Map(
    ctx.events.filter((e) => e.type === 'REVIEWERS_SELECTED').map((e) => [e.hash, e.payload.selection]),
  );
  if (ctx.state.reviewerSelection)
    selections.set(ctx.state.reviewerSelection.event, ctx.state.reviewerSelection.selection);
  for (const job of Object.values(ctx.state.jobs)) {
    if (!job.gates.includes('review') || job.recovery) continue;
    const input = await json(ctx.core.store, job.input);
    if (input?.reviewRound !== null || !selected(selections, input.configuration)) continue;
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

export function recoveries(state, records) {
  for (const job of Object.values(state.jobs)) {
    if (!job.recovery || job.finished || job.abandoned) continue;
    const publication = state.boundaryReviewHistory.find((h) => h.event === job.recovery.publication);
    const round = records.find((r) => r.start === publication?.round);
    if (!round) continue;
    const name = safe(job.recovery.provider);
    const prior = round.lanes.find((l) => l.name === name);
    if (prior) round.checks.push({ ...prior, name: name + ' · earlier attempt', historical: true });
    round.lanes = round.lanes.filter((l) => l.name !== name);
    round.lanes.push({ name, status: 'Pending', attempt: job.jobId, output: 'Recovery pending' });
    round.pending = true;
  }
}

// A result can outlive its input. Preserve the known outcome and its slot
// without guessing the reviewer or allowing an older pass to mask the gap.
export function markGaps(state, results, records) {
  for (const report of results.values()) {
    if (report.gate !== 'review' || !report.missingInput) continue;
    const slot = state.jobs[report.attempt]?.slot;
    const round = records.find(
      (r) => slot && r.scope === slot.scope + '-' + slot.epoch && r.number === slot.round,
    );
    if (!round) continue;
    round.incomplete = true;
    if ([...round.lanes, ...round.checks].some((c) => c.trace === report.trace)) continue;
    round.checks.push({
      name: 'Unattributed review',
      status: report.outcome,
      trace: report.trace,
      job: report.attempt,
      output: 'Review input unavailable',
    });
  }
}
