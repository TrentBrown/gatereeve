import {
  policyTimeline,
  roundAuthority,
} from '../../../plugin-src/shared/resources/protocol/current/observer-round.js';
import { markGaps, perspectives, includeSolo, recoveries } from './perspectives.js';
import { checksFor } from './checks.js';
import { json, safe } from './evidence.js';
import { lane } from './findings.js';
// ROUND_COUNTED can precede BOUNDARY_REVIEWED. Join by the budget epoch,
// charged revision and round, never by title or the event that reserved it.
function revisionName(candidate, rev) {
  return candidate?.repositories?.map((r) => r.head.slice(0, 8)).join(' / ') || rev.revision.slice(7, 15);
}
function completed(state, entry, revision, epoch) {
  return state.boundaryReviewHistory.filter((h) => {
    const p = h.roundPolicy;
    if (p?.scope !== entry.scope || p.revision !== revision.revision) return false;
    if (!Number.isInteger(p.epoch) || !Number.isInteger(p.round)) return h.event === revision.event;
    return p.epoch === epoch && p.round === revision.round;
  });
}

function earlierAttempts(attempts, lanes, checks, context) {
  const { results, file, known } = context;
  for (const o of attempts.flatMap((h) => h.outcomes))
    for (const a of o.attempts || [o]) {
      if (a.results?.[0] && lanes.some((l) => l.trace === a.results[0].hash)) continue;
      checks.push({
        ...lane({ ...a, provider: o.provider }, results, file, known),
        name: o.provider + ' · earlier attempt',
        historical: true,
      });
    }
}
function reviewers(last, candidate, ctx, known) {
  const { files, results } = ctx;
  const name = candidate?.requirements?.['brief.md'] ? 'brief.md' : 'spec.md';
  const spec = candidate?.requirements?.[name];
  const file = files.find((f) => f.name === name && f.hash === spec?.hash && f.label !== 'Working');
  const lanes = (last?.outcomes ?? []).map((o) => lane(o, results, file, known));

  return { lanes, file };
}
function remember(lanes, known) {
  for (const l of lanes) for (const x of l.items || []) if (x.key && !x.fromDisposition) known.set(x.key, x);
}
function invalidated(state, entry, rev, ref) {
  return !entry.closed && (state.candidate?.hash !== ref?.hash || entry.amendedAt === rev.round);
}
async function roundFor(ctx, entry, rev, epoch, known) {
  const { state, core, results, records } = ctx;
  const attempts = completed(state, entry, rev, epoch);
  const last = attempts.at(-1);
  const ref = last?.candidate || rev.candidate;
  const candidate = await json(core.store, ref);
  const began = state.reviewRounds.find((r) => r.event === last?.round)?.at;
  const elapsed = Date.parse(last?.at) - Date.parse(began);

  const { lanes, file } = reviewers(last, candidate, ctx, known);
  const prior = includeSolo(
    ctx,
    { scope: entry.scope, round: rev.round, revision: rev.revision, epoch, hash: ref?.hash },
    lanes,
    file,
    known,
  );
  remember(lanes, known);
  const { closed, policy, outcomes, qualified } = roundAuthority(ctx, entry, rev, ref);
  const stale = lanes.some((l) => {
    const selection = results.get(l.trace)?.selection || last?.selection;
    return selection && selection !== (policy ? policy.selection : state.reviewerSelection?.event);
  });
  const checks = checksFor(ref?.hash, results, outcomes, records);

  checks.push(...prior);
  earlierAttempts(attempts, lanes, checks, { results, file, known });
  return {
    closed,
    policy,
    qualified,
    id: attempts[0]?.round || rev.event,
    start: last?.round,
    number: rev.round,
    scope: entry.scope + '-' + epoch,
    rev: revisionName(candidate, rev),
    invalidated: stale || invalidated(state, entry, rev, ref),
    minutes: Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed / 60000)) : null,
    lanes,
    checks,
  };
}
function authorityChange({ type, payload }) {
  return (
    type === 'CANDIDATE' ||
    (type === 'DECIDED' && payload.kind === 'amend') ||
    (type === 'DIAL_SET' &&
      payload.dial === 'rigor' &&
      payload.previous === 'light' &&
      payload.value === 'full')
  );
}
export async function roundsFor(core, state, results, files, source = []) {
  const { events = [], liveCheck } = Array.isArray(source) ? { events: source } : source;
  const policies = policyTimeline(events);
  const solo = await perspectives({ core, state, results, events });
  const records = [],
    epochs = new Map();
  const history = new Map();
  const entries = state.reviewScopeHistory.concat(Object.values(state.reviewScopes));
  for (const entry of entries) {
    if (!['slice', 'feature-final'].includes(entry.scope)) continue;
    const epoch = epochs.get(entry.scope) || 0;
    epochs.set(entry.scope, epoch + 1);
    const known = new Map();
    history.set(entry.scope + '-' + epoch, known);
    for (const rev of entry.revisions) {
      records.push(
        await roundFor(
          { core, state, events, results, records, files, solo, policies, liveCheck },
          entry,
          rev,
          epoch,
          known,
        ),
      );
    }
  }
  await pending(core, state, results, records, history);
  recoveries(state, records);
  const change = events.findLast(authorityChange);
  if (change && change.type !== 'CANDIDATE' && records.length && !records.at(-1).closed)
    records.at(-1).invalidated = true;
  markGaps(state, results, records);
  return records;
}

// A reserved review has a journal identity before its first verdict. Show it
// without charging a round, assuming a pass, or collapsing an earlier attempt.
async function pending(core, state, results, records, history) {
  const start = state.reviewRounds.at(-1);
  if (!start || state.boundaryReviewHistory.some((h) => h.round === start.event)) return;
  const { lanes, slot } = await running(core, state, results, start, history);
  if (!slot || !['feature-final', 'slice'].includes(slot.scope)) return;
  const scope = slot.scope + '-' + slot.epoch;
  const charged = records.find((r) => r.scope === scope && r.number === slot.round);
  if (charged) {
    for (const old of charged.lanes)
      charged.checks.push({ ...old, name: old.name + ' · earlier attempt', historical: true });
    if (!charged.lanes.length) charged.id = start.event;
    Object.assign(charged, { lanes, pending: true, start: start.event, minutes: null });
    return;
  }
  const candidate = await json(core.store, start.candidate);
  records.push({
    id: start.event,
    start: start.event,
    pending: true,
    number: slot.round,
    scope,
    rev: candidate?.repositories?.map((r) => r.head.slice(0, 8)).join(' / ') || 'Unknown',
    minutes: null,
    invalidated: state.candidate?.hash !== start.candidate.hash,
    lanes,
    checks: checksFor(start.candidate.hash, results, [], records),
  });
}

async function running(core, state, results, start, history) {
  const lanes = [];
  let slot;
  for (const job of Object.values(state.jobs)
    .filter((j) => j.slot && j.gates.includes('review'))
    .reverse()) {
    const input = await json(core.store, job.input);
    if (input?.reviewRound !== start.event || input.candidate?.hash !== start.candidate.hash) continue;
    const name = safe(input.configuration.provider);
    if (lanes.some((l) => l.name === name)) continue;
    slot = job.slot;
    const report = [...results.values()].findLast((r) => r.attempt === job.jobId && r.gate === 'review');
    lanes.unshift(
      report
        ? lane(
            { provider: name, results: [{ hash: report.trace }], status: report.outcome },
            results,
            null,
            history.get(slot.scope + '-' + slot.epoch) || new Map(),
          )
        : {
            name,
            status: job.abandoned ? 'Interrupted' : job.finished ? 'Unknown' : 'Pending',
            attempt: job.jobId,
            output: job.finished ? 'Awaiting paired verdict' : 'See Activity for progress',
          },
    );
  }
  return { lanes, slot };
}
