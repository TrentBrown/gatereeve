import { requireThat } from './contracts.js';
import { GOAL_ROUND_CAP, GOAL_CONTINUATION_POLICY } from './goal-continuation-rule.js';

// Round policy (spec AC6, interview D7, D14, D23). One review scope is a slice
// PR candidate scope, the feature-final review or one planning document. One
// round counts one consecutive substantive revision. Only an explicit human
// split or redesign, or integration of a slice, closes a scope.
//
// Rounds recorded before this policy carry no `roundPolicy` marker and are not
// counted, so a resumed earlier-contract run starts at round 1 (spec AC11).
export const ROUND_POLICY = 'round-policy/1';
export const NARROW_FROM = 4;
export const HANDBACK_AT = 6;
export const ROUND_LIMIT = 12;
export const PAIR_VERSION = 2;
export const ROUND_CHOICES = Object.freeze(['continue', 'split', 'redesign']);
// A boundary round recorded with this marker is charged only when some
// reviewer's outcome row is substantive: a contract-valid verdict (#135).
export const ROUND_CHARGE = 'substantive';
export const SUBSTANTIVE_ROWS = Object.freeze(['completed', 'could-not-assess']);

export const boundaryScope = candidate => candidate.scope === 'FEATURE' ? 'feature-final' : 'slice';
export const planningScope = artifact => `planning:${artifact}`;
// Findings from earlier contracts have no severity and block exactly as before.
export const severityOf = finding => ['high', 'medium', 'low'].includes(finding?.severity) ? finding.severity : 'unrated';

// Projection hooks, called from core.js project() in event order.
// Only consecutive reviews of one revision share a round; returning to an
// earlier revision is a new round, so the counter never moves backwards.
const emptyScope = scope => ({ scope, round: 0, revisions: [], decisions: [], continuations: [] });
// A failed attempt before the first verdict has a budget but no counted scope.
export function budgetScope(state, scope) {
  return state.reviewScopes[scope] ?? (state.reviewAttempts?.[scope] ? emptyScope(scope) : null);
}
export function countRound(state, scope, revision, details) {
  const entry = state.reviewScopes[scope] ??= emptyScope(scope);
  // An old reset charged its first assessment even on identical content.
  const oldReset = !details.reserved && entry.amendedAt === entry.round;
  if (!oldReset && entry.revisions.at(-1)?.revision === revision) return;
  const round = ++entry.round;
  if (round === ROUND_LIMIT) (state.reviewReservations ??= {})[scope] = revision;
  const originalRound = details.reserved ? null : round - (entry.amendedAt ?? 0);
  entry.revisions.push({ round, revision, originalRound, ...details });
}
export function closeScope(state, scope, reason, event) {
  const entry = budgetScope(state, scope);
  if (!entry) return;
  if (state.reviewAttempts) delete state.reviewAttempts[scope];
  if (state.unplacedReviews) delete state.unplacedReviews[scope];
  if (state.reviewReservations) delete state.reviewReservations[scope];
  state.reviewScopeHistory.push({ ...entry, closed: { reason, event,
    results: state.results?.length ?? 0, planningReviews: state.planningReviews?.length ?? 0,
    boundaryReviewHistory: state.boundaryReviewHistory?.length ?? 0 } });
  delete state.reviewScopes[scope];
}
export function needsBoundedGrant(state, scope) {
  return state.dials?.autonomy?.value === 'goal' && !scope.startsWith('planning:');
}

function historicalGrant(state, scope, row) {
  return row.historicalOnly || (needsBoundedGrant(state, scope) && row.pair?.version !== PAIR_VERSION);
}

export function recordRoundDecision(state, value, event) {
  const entry = budgetScope(state, value.reviewScope);
  if (!entry) return;
  if (value.choice === 'continue') {
    // Older decisions named the current round (or a refused next round).
    // Keep their historical qualification, never infer future permission.
    const offset = value.nextRound ? 0 : entry.amendedAt ?? 0;
    const legacy = value.nextRound && historicalGrant(state, value.reviewScope, value);
    entry.decisions.push({ ...(legacy ? { historicalOnly: true } : {}), choice: value.choice, round: value.round ? offset + value.round : entry.round,
      ...(value.pair ? { pair: value.pair } : {}),
      ...(value.nextRound ? { nextRound: value.nextRound, nextRevision: value.nextRevision ?? null } : { offset }), event });
  } else if (['split', 'redesign'].includes(value.choice)) closeScope(state, value.reviewScope, value.choice, event);
}

export const attemptLimit = scope => scope.startsWith('planning:') ? 2 : 12;
export const attemptCount = (state, scope, round) => state.reviewAttempts?.[scope]?.[round] ?? 0;
export const attemptsSpent = (state, scope, round) => attemptCount(state, scope, round) >= attemptLimit(scope);
export function recordAttempt(state, { scope, round, revision }) {
  if (round === ROUND_LIMIT) (state.reviewReservations ??= {})[scope] ??= revision;
  const attempts = (state.reviewAttempts ??= {})[scope] ??= {};
  attempts[round] = (attempts[round] ?? 0) + 1;
}
export const cutoff = (scope, round) => `Review scope ${scope} has used ${round} rounds (hard ceiling ${ROUND_LIMIT}, 0 remaining). Preserve evidence and findings. If blocked, stop before repairs and park for a human decision to stop, split or redesign.`;

// A goal continuation evaluation of one round (ROUND_CONTINUATION). Records
// from an earlier epoch of the scope never apply.
export function recordContinuation(state, value, event) {
  const entry = budgetScope(state, value.reviewScope);
  if (!entry || value.epoch !== scopeEpoch(state, value.reviewScope)) return;
  (entry.continuations ??= []).push({ ...value, event });
}
export const latestContinuation = (state, scope, round, revision = null) =>
  state.reviewScopes?.[scope]?.continuations?.findLast(row => row.round === round && (revision === null || row.revision === revision)) ?? null;

export function roundOf(state, scope, revision) {
  return state.reviewScopes?.[scope]?.revisions.findLast(row => row.revision === revision)?.round ?? null;
}
export const scopeEpoch = (state, scope) => (state.reviewScopeHistory ?? []).filter(entry => entry.scope === scope).length;
// Whether a revision is the scope's current round (a re-review of it is not a new round).
export const currentRevision = (state, scope, revision) => state.reviewScopes?.[scope]?.revisions.at(-1)?.revision === revision;
// Retain the severity band of historical assessments without resetting spend.
export function assessmentRound(state, scope, round) {
  return state.reviewScopes?.[scope]?.revisions.find(row => row.round === round)?.originalRound ?? round;
}
export function scheduledRound(state, scope, revision) {
  const scoped = state.reviewScopes?.[scope];
  if (!scoped) return null;
  return currentRevision(state, scope, revision) ? scoped.round : scoped.round + 1;
}
export function assertSlot(state, { scope, revision, round, epoch }) {
  requireThat(scopeEpoch(state, scope) === epoch && (scheduledRound(state, scope, revision) ?? 1) === round,
    'Review scope or round changed during execution. Inspect the current review budget.');
}
// Check the hard stop and retry allowance before authority.
export function assertRoundOpen(state, scope, revision, goal = false) {
  const scoped = state.reviewScopes?.[scope];
  const round = scheduledRound(state, scope, revision) ?? 1;
  requireThat(round <= ROUND_LIMIT, cutoff(scope, scoped?.round));
  requireThat(!state.unplacedReviews?.[scope], 'An earlier review input is unreadable. Restore retained evidence before starting another review.');
  const reserved = state.reviewReservations?.[scope];
  requireThat(!reserved || reserved === revision,
    `Review scope ${scope} round ${ROUND_LIMIT} is reserved for recovery of revision ${reserved}. Stop, split or redesign.`);
  requireThat(!attemptsSpent(state, scope, round),
    `Review scope ${scope} round ${round} exhausted its ${attemptLimit(scope)} attempts. Stop before repairs and decide whether to stop, split or redesign.`);
  if (!scoped || currentRevision(state, scope, revision)) return;
  if (goal) {
    requireThat(round < HANDBACK_AT || roundDecision(state, scope, round, revision), goalRefusal(state, scope, round));
    return;
  }
  requireThat(round <= HANDBACK_AT || humanRoundDecision(state, scope, round, revision),
    roundHandBack(state, scope, scoped.round, false) ?? `Review scope ${scope} requires human approval for round ${round} only. Use the current status.rounds prompt.`);
}
export function previousRevision(state, scope, round) {
  return state.reviewScopes?.[scope]?.revisions.find(row => row.round === round - 1) ?? null;
}
// Qualification of a held result and permission to spend the next round
// are separate. An old grant may qualify past work, never a new launch.
export function humanRoundDecision(state, scope, round, revision = null) {
  const entry = state.reviewScopes?.[scope];
  const counted = entry?.revisions.find(row => row.round === round);
  const historical = round <= entry?.round && counted?.originalRound !== null;
  const offset = counted?.originalRound ? round - counted.originalRound : 0;
  return entry?.decisions.findLast(row => row.choice === 'continue' &&
    (round <= entry.round || !historicalGrant(state, scope, row)) &&
    (row.nextRound === round ? !row.nextRevision || row.nextRevision === revision
      : row.nextRound ? row.round === round && round <= entry.round : historical && (row.offset ?? 0) === offset && row.round <= round)) ?? null;
}
// Only the evaluated revision and autonomy grant can use a policy decision.
export function roundDecision(state, scope, round = state.reviewScopes?.[scope]?.round ?? null, revision = null) {
  return humanRoundDecision(state, scope, round, revision) ?? goalContinuationDecision(state, scope, round, revision);
}
function automaticRoundAllowed(state, scope, round, latest) {
  if (latest?.historicalRound && round > state.reviewScopes[scope].round) return false;
  return (latest?.historicalRound ?? round) <= GOAL_ROUND_CAP;
}
function goalContinuationDecision(state, scope, round, revision) {
  const autonomy = state.dials?.autonomy;
  if (round === null || round < HANDBACK_AT || autonomy?.value !== 'goal') return null;
  const latest = latestContinuation(state, scope, round, currentRevision(state, scope, revision) ? revision : null);
  if (!automaticRoundAllowed(state, scope, round, latest)) return null;
  if (latest?.outcome !== 'continue' || latest.autonomy !== autonomy.event || (revision !== null && latest.revision !== revision)) return null;
  return { choice: 'continue', round, policy: GOAL_CONTINUATION_POLICY, revision: latest.revision, event: latest.event };
}
// Why a goal run may not start round `next`: a recoverable incomplete round
// names its recovery; the cap and findings that stopped going down park.
function goalRefusal(state, scope, next) {
  const latest = latestContinuation(state, scope, next);
  if (latest?.kind === 'incomplete' && attemptsSpent(state, scope, next - 1))
    return `Review scope ${scope} round ${next - 1} exhausted recovery attempts. Stop before repairs and park for a human scope decision.`;
  if (latest?.outcome === 'hand-back' && latest.kind === 'incomplete')
    return `Review scope ${scope} cannot start round ${next}: ${latest.reason}. Re-review the round ${next - 1} revision (prepare that same candidate content again if the source moved) to complete it, then retry; park only if its reviews stay incomplete`;
  return `Review scope ${scope} cannot start round ${next}: ${latest?.reason ?? `no goal continuation was recorded for round ${next}`}. A goal run records goal.park with the PR and round evidence; a human review-rounds decision can authorize this round only`;
}
export function band(round) {
  if (round === null || round === undefined) return 'legacy';
  return round < NARROW_FROM ? 'all-non-low' : round < HANDBACK_AT ? 'high-and-medium-regressions' : 'hand-back';
}

// Whether a finding blocks under the schedule. The reviewer's `blocking` flag
// stays the in-scope, failure-scenario judgment; low never blocks (B1 also
// forces it false). Rounds 4-5, and later rounds after a human continue or
// split, keep only high findings and medium regressions of the previous fix.
export function scheduledBlocking(finding, { round = null, regression = false } = {}) {
  if (!finding?.blocking) return false;
  const severity = severityOf(finding);
  if (severity === 'low') return false;
  if (round === null || round < NARROW_FROM || severity === 'unrated') return true;
  return severity === 'high' || (severity === 'medium' && regression);
}

// Historical qualification never permits a new launch.
export function roundHandBack(state, scope, round, goal, revision = null) {
  if (round === null || round < HANDBACK_AT || roundDecision(state, scope, round, revision)) return null;
  const counted = state.reviewScopes?.[scope]?.revisions.find(row => row.round === round);
  if (counted?.originalRound && counted.originalRound < HANDBACK_AT && counted.revision === revision) return null;
  if (round > ROUND_LIMIT) return cutoff(scope, state.reviewScopes[scope].round);
  const latest = goal ? latestContinuation(state, scope, round) : null;
  return goal
    ? `Review scope ${scope} reached round ${round}${latest ? ` (${latest.reason})` : ''}: a goal run records goal.park with the PR and round evidence; adjudication past round ${HANDBACK_AT - 1} is refused`
    : `Review scope ${scope} reached round ${round}: the review is not qualifying until the human records continue or split or redesign (human.decide kind review-rounds)`;
}
export function refuseLateAdjudication(round) {
  requireThat(round === null || round === undefined || round < HANDBACK_AT,
    `Adjudication at round ${round} is refused: from round ${HANDBACK_AT} the review hands back to the human (goal runs record goal.park)`);
}
