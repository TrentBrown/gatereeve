import { identity, requireThat } from './contracts.js';
import { HANDBACK_AT, ROUND_LIMIT, roundStatus, assertRoundOpen, assertSlot, cutoff, currentRevision, humanRoundDecision, latestContinuation, scopeEpoch } from './round-policy.js';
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

// Planning reviews in run order. One reviewer reviews the document's
// revisions in turn, so each report is counted against the findings of every
// earlier review of the artifact (latest definition of an ID wins).
function collector() {
  const reports = new Map(), known = new Map();
  const learn = report => { for (const finding of (report?.findings ?? []).filter(item => item?.id)) known.set(finding.id, finding); };
  return { reports, learn,
    add(round, report) {
      if (!reports.has(round)) reports.set(round, []);
      reports.get(round).push({ provider: 'planning', report, blocking: report ? openBlocking(report, known) : null });
      learn(report);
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
// The finding definitions a boundary reviewer was given: its retained input
// history, in order, the latest validated definition of an ID winning, as the
// verdict validator's ledger reads it. Unvalidated findings of a
// contract-invalid result never define or override one. Null when an entry is
// unreadable: what the reviewer saw cannot be shown.
async function historyDefinitions(core, refs) {
  const known = new Map();
  for (const ref of refs ?? []) {
    const entry = await readJson(core, ref);
    if (!entry) return null;
    if (entry.gate !== 'review') continue;
    for (const finding of entry.findings ?? []) if (finding?.id) known.set(finding.id, finding);
  }
  return known;
}
const hasPresent = report => (report?.dispositions ?? []).some(row => row?.status === 'present');
// A boundary report's open blocking count against the history it was given;
// unknown (null) when it marks a finding present but that history is unreadable.
function boundaryCount(report, known) {
  if (!report) return null;
  if (!known) return hasPresent(report) ? null : openBlocking(report, new Map());
  return openBlocking(report, known);
}
// A review job's place: its input, provider and round, and whether it is a
// selection-tagged review of this scope and epoch. Null when its input is
// unreadable.
async function placeJob(core, job, scope, epoch) {
  const input = await readJson(core, job.input);
  if (!input) return null;
  const policy = input.roundPolicy;
  return { input, provider: input.configuration?.provider ?? 'unknown', round: policy?.round,
    counted: Boolean(policy && input.configuration?.reviewerSelection && policy.scope === scope && (policy.epoch ?? 0) === epoch) };
}
// Boundary reviews by their recorded jobs, in run order: a job's own input
// names its round, provider and the history it was given, so each report is
// counted against exactly the definitions its reviewer saw (a retry or repair
// turn shares its round's baseline). An unreadable result counts as an
// incomplete report, as does a job that ended without a result. A review job
// whose input is unreadable cannot be placed in a round, so no convergence can
// be shown at all.
async function boundaryRounds(core, state, scope) {
  const entry = state.reviewScopes[scope], epoch = scopeEpoch(state, scope);
  const reports = new Map();
  let unplaced = false;
  const jobs = Object.values(state.jobs ?? {}).filter(job => job.gates?.includes('review') && (job.finished || job.abandoned)).sort((a, b) => a.sequence - b.sequence);
  for (const job of jobs) {
    const placed = await placeJob(core, job, scope, epoch);
    if (!placed) { unplaced = true; continue; }
    if (!placed.counted) continue;
    const revision = placed.input.roundPolicy.revision;
    if (revision && entry.revisions.find(row => row.round === placed.round)?.revision !== revision) continue;
    const known = await historyDefinitions(core, placed.input.history);
    if (!reports.has(placed.round)) reports.set(placed.round, []);
    for (const report of await reviewResults(core, job)) reports.get(placed.round).push({ provider: placed.provider, report, blocking: boundaryCount(report, known) });
  }
  return entry.revisions.map(row => unplaced ? { round: row.round, revision: row.revision, complete: false, blocking: null }
    : roundEvidence(row.round, row.revision, reports.get(row.round) ?? [], new Map(), 2));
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
    // One reviewer per planning review: it saw every earlier review.
    if (row) rounds.add(row.round, attempt.report);
    else if (attempt) rounds.learn(attempt.report);
  }
  return entry.revisions.map(row => roundEvidence(row.round, row.revision, rounds.reports.get(row.round) ?? [], new Map(), 1));
}
export async function scopeRounds(core, state, events, scope) {
  if (!state.reviewScopes?.[scope]) return [];
  return scope.startsWith('planning:') ? planningRounds(core, state, events, scope) : boundaryRounds(core, state, scope);
}

const decisive = row => identity({ revision: row.revision, outcome: row.outcome, kind: row.kind, compared: row.evidence?.compared ?? null, autonomy: row.autonomy });
// The round a new `revision` would start under the goal policy, or null when
// the policy does not apply (not goal, no open scope, a re-review, before
// round 6, or a human decision covers that next round).
function pendingRound(state, scope, revision) {
  const entry = state.reviewScopes?.[scope];
  if (state.dials?.autonomy?.value !== 'goal' || !entry || entry.round >= ROUND_LIMIT || currentRevision(state, scope, revision) || humanRoundDecision(state, scope, entry.round + 1)) return null;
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

// Recheck the live slot at the same journal sequence used for admission.
// A resumed pair can carry a much older frozen history snapshot.
export async function checkAdmission(core, { state, events }, slot) {
  const { scope, revision, round } = slot;
  assertSlot(state, slot);
  assertRoundOpen(state, scope, revision, state.dials.autonomy.value === 'goal');
  const pending = Object.values(state.jobs).filter(job => job.slot?.scope === scope && job.slot.epoch === slot.epoch
    && !job.finished && !job.abandoned);
  requireThat(pending.every(job => job.slot.revision === revision && job.slot.round === round),
    'Another revision is under review. Finish or abandon its pending jobs first.');
  if (round !== ROUND_LIMIT || !currentRevision(state, scope, revision)) return;
  // At the ceiling a same-revision rerun is recovery only. A completed
  // negative assessment is just as final as a clean one.
  const latest = (await scopeRounds(core, state, events, scope)).at(-1);
  const entry = state.reviewScopes[scope];
  const finalized = scope.startsWith('planning:')
    ? state.planningReviews.some(row => row.event === entry.revisions.at(-1).event && ['PASS', 'FAIL'].includes(row.outcome))
    : state.boundaryReviewHistory.some(row => row.roundPolicy?.scope === scope && row.roundPolicy.revision === revision
      && row.at >= entry.revisions.at(-1).at && row.outcomes?.length === 2 && row.outcomes.every(peer => peer.status === 'completed'));
  requireThat(!finalized && !latest?.complete, cutoff(scope, round));
}

// Derive the same handback after a restart without writing on status reads.
export async function reviewBudget(core, state, events, options) {
  const status = roundStatus(state, options);
  for (const row of status.scopes) {
    if (row.round < HANDBACK_AT - 1 && !row.exhausted) continue;
    const rounds = await scopeRounds(core, state, events, row.scope);
    row.recent = rounds.slice(-2);
    const latest = row.recent.at(-1);
    row.risk = latest?.complete ? `${latest.blocking} open blocking findings. Check the retained gate outcomes.`
      : 'Incomplete evidence. The outstanding blocking count is unknown.';
    if (row.exhausted) {
      const recover = row.round === ROUND_LIMIT && !latest?.complete && row.attempts.current < row.attempts.limit;
      const recovery = recover ? ' Only bounded recovery of this unfinished revision is possible.' : '';
      row.handBack = `${row.prompt.question} ${row.risk}${recovery}`;
      status.advice.push(row.handBack);
    }
  }
  return status;
}
