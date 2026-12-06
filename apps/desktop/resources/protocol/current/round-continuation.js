import { identity } from './contracts.js';
import { HANDBACK_AT, currentRevision, humanRoundDecision, latestContinuation, scopeEpoch } from './round-policy.js';
import { GOAL_ROUND_CAP, GOAL_CONTINUATION_POLICY, GOAL_CONTINUATION_RULE, roundEvidence, continuationOutcome, openBlocking } from './goal-continuation-rule.js';

// Goal round continuation (issue #230): before a review of a new revision
// starts round 6 or later of a scope in a goal run, evaluate the policy over
// the scope's retained reviews and record the outcome as ROUND_CONTINUATION.

// The counted round a review belongs to: the latest round of its revision
// counted no later than the review.
const roundOfReview = (entry, revision, at) => entry.revisions.findLast(item => item.revision === revision && (!item.at || !at || item.at <= at)) ?? null;
const readJson = async (core, ref) => { try { return await core.store.json(ref); } catch { return null; } };
// A journal-linked object known only by its hash (as `read activity` reads it).
async function readLinked(core, hash) {
  try {
    const bytes = await core.store.localBytes(`.gatereeve-current/objects/${String(hash).slice(7)}`);
    return await core.store.json({ hash, bytes: bytes.length, format: 'json' });
  } catch { return null; }
}

// Collects per-round reports in run order. Each report's open blocking count
// is fixed when it is added, against the findings of earlier reports only
// (provider-qualified ID first wins, raw ID latest wins, as review history
// reads it), so a later report never rewrites an earlier round's count. Every
// earlier review of the run is learned, whatever its scope or epoch, because a
// later report may mark any earlier finding present.
function collector() {
  const reports = new Map(), known = new Map();
  const learn = (provider, report) => {
    for (const finding of (report?.findings ?? []).filter(item => item?.id)) {
      if (!known.has(`${provider}/${finding.id}`)) known.set(`${provider}/${finding.id}`, finding);
      known.set(finding.id, finding);
    }
  };
  return { reports, known, learn,
    add(round, provider, report) {
      if (!reports.has(round)) reports.set(round, []);
      reports.get(round).push({ provider, report, blocking: report ? openBlocking(report, known) : null });
      learn(provider, report);
    } };
}
const reviewResults = async (core, job) => {
  const reports = [];
  for (const ref of job.results ?? []) {
    const report = await readJson(core, ref);
    if (!report || report.gate === 'review') reports.push(report);
  }
  return reports.length ? reports : [null];
};
// Boundary reviews by their recorded jobs, in run order: a job's own input
// names its round and provider, so an unreadable result still counts as an
// incomplete report, as does a job that ended without a result. A review job
// whose input is unreadable cannot be placed in a round, so no convergence can
// be shown at all.
async function boundaryRounds(core, state, scope) {
  const entry = state.reviewScopes[scope], epoch = scopeEpoch(state, scope);
  const rounds = collector();
  let unplaced = false;
  const jobs = Object.values(state.jobs ?? {}).filter(job => job.gates?.includes('review') && (job.finished || job.abandoned)).sort((a, b) => a.sequence - b.sequence);
  for (const job of jobs) {
    const input = await readJson(core, job.input);
    if (!input) { unplaced = true; continue; }
    const policy = input.roundPolicy, provider = input.configuration?.provider ?? 'unknown';
    const counted = policy && input.configuration?.reviewerSelection && policy.scope === scope && (policy.epoch ?? 0) === epoch;
    for (const report of await reviewResults(core, job)) {
      if (counted) rounds.add(policy.round, provider, report); else rounds.learn(provider, report);
    }
  }
  return entry.revisions.map(row => unplaced ? { round: row.round, revision: row.revision, complete: false, blocking: null }
    : roundEvidence(row.round, row.revision, rounds.reports.get(row.round) ?? [], rounds.known, 2));
}
// A planning round is its latest attempt (one reviewer): a completed review
// (PLANNING_REVIEWED) or a launched attempt that ended without one (its
// retained failed-attempt record, linked by an artifact observation), which
// counts as incomplete.
async function planningAttempt(core, event, artifact) {
  if (event.type === 'PLANNING_REVIEWED')
    return event.payload.artifact === artifact ? { subject: event.payload.subject, report: await readJson(core, event.payload.result) } : null;
  if (event.type !== 'OBSERVATION' || event.payload?.kind !== 'artifact') return null;
  for (const link of event.payload.links ?? []) {
    const attempt = await readLinked(core, link);
    if (attempt?.kind === 'planning-review' && attempt.failedAttempt === true && attempt.artifact === artifact) return { subject: attempt.subject, report: null };
  }
  return null;
}
async function planningRounds(core, state, events, scope) {
  const entry = state.reviewScopes[scope], artifact = scope.slice('planning:'.length);
  const rounds = collector();
  for (const event of events) {
    const attempt = await planningAttempt(core, event, artifact);
    const row = attempt ? roundOfReview(entry, attempt.subject, event.recordedAt) : null;
    if (row) rounds.add(row.round, 'planning', attempt.report);
    else if (attempt) rounds.learn('planning', attempt.report);
  }
  return entry.revisions.map(row => roundEvidence(row.round, row.revision, rounds.reports.get(row.round) ?? [], rounds.known, 1));
}
export async function scopeRounds(core, state, events, scope) {
  if (!state.reviewScopes?.[scope]) return [];
  return scope.startsWith('planning:') ? planningRounds(core, state, events, scope) : boundaryRounds(core, state, scope);
}

const decisive = row => identity({ revision: row.revision, outcome: row.outcome, kind: row.kind, compared: row.evidence?.compared ?? null, autonomy: row.autonomy });
// The round a new `revision` would start under the goal policy, or null when
// the policy does not apply (not goal, no open scope, a re-review, before
// round 6, or a human review-rounds decision covers the scope).
function pendingRound(state, scope, revision) {
  const entry = state.reviewScopes?.[scope];
  if (state.dials?.autonomy?.value !== 'goal' || !entry || currentRevision(state, scope, revision) || humanRoundDecision(state, scope)) return null;
  return entry.round + 1 >= HANDBACK_AT ? entry.round + 1 : null;
}
async function evaluation(core, { state, events }, scope, revision, round) {
  const result = continuationOutcome(await scopeRounds(core, state, events, scope), round);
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
    const view = await core.state(), { state } = view;
    const round = pendingRound(state, scope, revision);
    if (round === null) return state;
    const payload = await evaluation(core, view, scope, revision, round);
    const latest = latestContinuation(state, scope, round);
    if (latest && decisive(latest) === decisive(payload)) return state;
    const id = identity({ scope, epoch: payload.epoch, round, after: state.reviewScopes[scope].continuations?.length ?? 0, decisive: decisive(payload) });
    try { return (await core.append(state, 'ROUND_CONTINUATION', payload, { id: `round_continuation_${id.slice(7, 71)}`, hash: identity(payload) })).state; }
    catch (error) { if (!/^Concurrent update;/u.test(error.message)) throw error; }
  }
}
