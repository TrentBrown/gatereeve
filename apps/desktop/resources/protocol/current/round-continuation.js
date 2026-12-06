import { identity } from './contracts.js';
import { HANDBACK_AT, currentRevision, humanRoundDecision, latestContinuation, scopeEpoch } from './round-policy.js';
import { GOAL_ROUND_CAP, GOAL_CONTINUATION_POLICY, GOAL_CONTINUATION_RULE, roundEvidence, continuationOutcome } from './goal-continuation-rule.js';

// Goal round continuation (issue #230): before a review of a new revision
// starts round 6 or later of a scope in a goal run, evaluate the policy over
// the scope's retained reviews and record the outcome as ROUND_CONTINUATION.

// The counted round a review belongs to: the latest round of its revision
// counted no later than the review.
const roundOfReview = (entry, revision, at) => entry.revisions.findLast(item => item.revision === revision && (!item.at || !at || item.at <= at)) ?? null;
const readJson = async (core, ref) => { try { return await core.store.json(ref); } catch { return null; } };

// Collects per-round reports in run order and every finding by its raw and
// provider-qualified ID (later reports disposition either form).
function collector() {
  const reports = new Map(), known = new Map();
  return { reports, known,
    add(round, provider, report) {
      if (!reports.has(round)) reports.set(round, []);
      reports.get(round).push({ provider, report });
      for (const finding of report?.findings ?? []) {
        if (!finding?.id) continue;
        for (const id of [finding.id, `${provider}/${finding.id}`]) if (!known.has(id)) known.set(id, finding);
      }
    } };
}
// Result reference -> {round, provider} from the scope's BOUNDARY_REVIEWED
// outcome rows, so an unreadable result still counts against its round.
function attributions(state, entry, scope) {
  const attributed = new Map();
  for (const round of state.boundaryReviewHistory ?? []) {
    const row = round.roundPolicy?.scope === scope ? roundOfReview(entry, round.roundPolicy.revision, round.at) : null;
    if (!row) continue;
    for (const outcome of round.outcomes ?? []) for (const ref of outcome.results ?? []) attributed.set(ref.hash, { round: row.round, provider: outcome.provider });
  }
  return attributed;
}
// A boundary review is attributed by the round its input recorded; an
// unreadable result counts as an incomplete report of its provider.
async function boundaryReport(core, ref, scope, epoch, attributed) {
  const unreadable = attributed.has(ref.hash) ? { ...attributed.get(ref.hash), report: null } : null;
  const report = await readJson(core, ref);
  if (report && report.gate !== 'review') return null;
  const input = report ? await readJson(core, report.input) : null;
  const policy = input?.roundPolicy;
  if (!policy) return unreadable;
  if (policy.scope !== scope || (policy.epoch ?? 0) !== epoch) return null;
  return { round: policy.round, provider: input.configuration?.provider ?? 'unknown', report };
}
async function boundaryRounds(core, state, scope) {
  const entry = state.reviewScopes[scope], epoch = scopeEpoch(state, scope), attributed = attributions(state, entry, scope);
  const rounds = collector();
  for (const ref of state.results ?? []) {
    const found = await boundaryReport(core, ref, scope, epoch, attributed);
    if (found) rounds.add(found.round, found.provider, found.report);
  }
  return entry.revisions.map(row => roundEvidence(row.round, row.revision, rounds.reports.get(row.round) ?? [], rounds.known, 2));
}
// A planning round is its latest review (one reviewer).
async function planningRounds(core, state, scope) {
  const entry = state.reviewScopes[scope], artifact = scope.slice('planning:'.length);
  const rounds = collector();
  for (const review of (state.planningReviews ?? []).filter(item => item.artifact === artifact)) {
    const row = roundOfReview(entry, review.subject, review.at);
    if (row) rounds.add(row.round, 'planning', await readJson(core, review.result));
  }
  return entry.revisions.map(row => roundEvidence(row.round, row.revision, rounds.reports.get(row.round) ?? [], rounds.known, 1));
}
export async function scopeRounds(core, state, scope) {
  if (!state.reviewScopes?.[scope]) return [];
  return scope.startsWith('planning:') ? planningRounds(core, state, scope) : boundaryRounds(core, state, scope);
}

const decisive = row => identity({ outcome: row.outcome, kind: row.kind, compared: row.evidence?.compared ?? null, autonomy: row.autonomy });
// The round a new `revision` would start under the goal policy, or null when
// the policy does not apply (not goal, no open scope, a re-review, before
// round 6, or a human review-rounds decision covers the scope).
function pendingRound(state, scope, revision) {
  const entry = state.reviewScopes?.[scope];
  if (state.dials?.autonomy?.value !== 'goal' || !entry || currentRevision(state, scope, revision) || humanRoundDecision(state, scope)) return null;
  return entry.round + 1 >= HANDBACK_AT ? entry.round + 1 : null;
}
async function evaluation(core, state, scope, revision, round) {
  const result = continuationOutcome(await scopeRounds(core, state, scope), round);
  return { reviewScope: scope, epoch: scopeEpoch(state, scope), round, revision, outcome: result.outcome, kind: result.kind, reason: result.reason,
    policy: { id: GOAL_CONTINUATION_POLICY, cap: GOAL_ROUND_CAP, rule: GOAL_CONTINUATION_RULE }, evidence: { compared: result.compared },
    autonomy: state.dials.autonomy.event };
}
// Record the policy's evaluation of the round a new `revision` would start.
// Appended only when it differs from the latest evaluation of that scope,
// epoch and round, so concurrent peers and repeated attempts record it once,
// while new evidence (a completed same-revision re-review) is re-assessed.
export async function evaluateContinuation(core, scope, revision) {
  while (true) {
    const { state } = await core.state();
    const round = pendingRound(state, scope, revision);
    if (round === null) return state;
    const payload = await evaluation(core, state, scope, revision, round);
    const latest = latestContinuation(state, scope, round);
    if (latest && decisive(latest) === decisive(payload)) return state;
    const id = identity({ scope, epoch: payload.epoch, round, after: state.reviewScopes[scope].continuations?.length ?? 0, decisive: decisive(payload) });
    try { return (await core.append(state, 'ROUND_CONTINUATION', payload, { id: `round_continuation_${id.slice(7, 71)}`, hash: identity(payload) })).state; }
    catch (error) { if (!/^Concurrent update;/u.test(error.message)) throw error; }
  }
}
