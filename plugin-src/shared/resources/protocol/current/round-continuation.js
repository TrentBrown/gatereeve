import { identity } from './contracts.js';
import { HANDBACK_AT, GOAL_ROUND_CAP, GOAL_CONTINUATION_POLICY, GOAL_CONTINUATION_RULE, currentRevision, humanRoundDecision,
  latestContinuation, scopeEpoch, roundEvidence, continuationOutcome } from './round-policy.js';

// Goal round continuation (issue #230): before a review of a new revision
// starts round 6 or later of a scope in a goal run, evaluate the policy over
// the scope's retained reviews and record the outcome as ROUND_CONTINUATION.

// Each review's per-round report, keyed by round, in run order. Boundary
// reviews are attributed by the round their input recorded; an unreadable
// result is attributed through its BOUNDARY_REVIEWED outcome row, and counts
// as an incomplete report of that provider.
async function boundaryRounds(core, state, scope, epoch) {
  const entry = state.reviewScopes[scope];
  const attributed = new Map();
  for (const round of state.boundaryReviewHistory ?? []) {
    if (round.roundPolicy?.scope !== scope) continue;
    const row = entry.revisions.findLast(item => item.revision === round.roundPolicy.revision && (!item.at || !round.at || item.at <= round.at));
    if (!row) continue;
    for (const outcome of round.outcomes ?? []) for (const ref of outcome.results ?? []) attributed.set(ref.hash, { round: row.round, provider: outcome.provider });
  }
  const reports = new Map(), known = new Map();
  const add = (round, provider, report) => { if (!reports.has(round)) reports.set(round, []); reports.get(round).push({ provider, report }); };
  for (const ref of state.results ?? []) {
    let report = null, input = null;
    try { report = await core.store.json(ref); } catch { /* attributed below */ }
    if (report) {
      if (report.gate !== 'review') continue;
      try { input = await core.store.json(report.input); } catch { input = null; }
      const policy = input?.roundPolicy;
      if (policy) {
        if (policy.scope !== scope || (policy.epoch ?? 0) !== epoch) continue;
        const provider = input.configuration?.provider ?? 'unknown';
        // Later reports disposition a finding by its raw or provider-qualified ID.
        for (const finding of report.findings ?? []) if (finding?.id) for (const id of [finding.id, `${provider}/${finding.id}`]) if (!known.has(id)) known.set(id, finding);
        add(policy.round, provider, report);
        continue;
      }
    }
    const attribution = attributed.get(ref.hash);
    if (attribution) add(attribution.round, attribution.provider, null);
  }
  return entry.revisions.map(row => roundEvidence(row.round, row.revision, reports.get(row.round) ?? [], known, 2));
}

// A planning round is its latest review (one reviewer); a review belongs to
// the latest counted round of its document revision recorded before it.
async function planningRounds(core, state, scope) {
  const entry = state.reviewScopes[scope], artifact = scope.slice('planning:'.length);
  const reports = new Map(), known = new Map();
  for (const review of state.planningReviews ?? []) {
    if (review.artifact !== artifact) continue;
    const row = entry.revisions.findLast(item => item.revision === review.subject && (!item.at || !review.at || item.at <= review.at));
    if (!row) continue;
    let report = null;
    try { report = await core.store.json(review.result); } catch { report = null; }
    if (!reports.has(row.round)) reports.set(row.round, []);
    reports.get(row.round).push({ provider: 'planning', report });
    for (const finding of report?.findings ?? []) if (finding?.id && !known.has(finding.id)) known.set(finding.id, finding);
  }
  return entry.revisions.map(row => roundEvidence(row.round, row.revision, reports.get(row.round) ?? [], known, 1));
}

export async function scopeRounds(core, state, scope) {
  if (!state.reviewScopes?.[scope]) return [];
  return scope.startsWith('planning:') ? planningRounds(core, state, scope) : boundaryRounds(core, state, scope, scopeEpoch(state, scope));
}

const decisive = row => identity({ outcome: row.outcome, kind: row.kind, compared: row.evidence?.compared ?? null, autonomy: row.autonomy });

// Record the policy's evaluation of the round a new `revision` would start.
// Appended only when it differs from the latest evaluation of that scope,
// epoch and round, so concurrent peers and repeated attempts record it once,
// while new evidence (a completed same-revision re-review) is re-assessed.
export async function evaluateContinuation(core, scope, revision) {
  while (true) {
    const { state } = await core.state();
    const entry = state.reviewScopes?.[scope];
    if (state.dials?.autonomy?.value !== 'goal' || !entry || currentRevision(state, scope, revision)) return state;
    const round = entry.round + 1;
    if (round < HANDBACK_AT || humanRoundDecision(state, scope)) return state;
    const epoch = scopeEpoch(state, scope);
    const result = continuationOutcome(await scopeRounds(core, state, scope), round);
    const payload = { reviewScope: scope, epoch, round, revision, outcome: result.outcome, kind: result.kind, reason: result.reason,
      policy: { id: GOAL_CONTINUATION_POLICY, cap: GOAL_ROUND_CAP, rule: GOAL_CONTINUATION_RULE }, evidence: { compared: result.compared },
      autonomy: state.dials.autonomy.event };
    const latest = latestContinuation(state, scope, round);
    if (latest && decisive(latest) === decisive(payload)) return state;
    const after = entry.continuations?.length ?? 0;
    try {
      return (await core.append(state, 'ROUND_CONTINUATION', payload,
        { id: `round_continuation_${identity({ scope, epoch, round, after, decisive: decisive(payload) }).slice(7, 71)}`, hash: identity(payload) })).state;
    } catch (error) { if (!/^Concurrent update;/u.test(error.message)) throw error; }
  }
}
