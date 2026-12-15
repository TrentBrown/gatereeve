import { identity, requireThat } from './contracts.js';
import { continuationOutcome, GOAL_ROUND_CAP } from './goal-continuation-rule.js';
import { planningSchedule } from './delegation.js';
import { scopeRounds } from './round-continuation.js';
import { HANDBACK_AT, NARROW_FROM, ROUND_CHOICES, ROUND_LIMIT, ROUND_POLICY, attemptCount, attemptLimit, attemptsSpent,
  assessmentRound, band, budgetScope, cutoff, humanRoundDecision, latestContinuation, roundDecision, roundHandBack, scopeEpoch } from './round-policy.js';

function proposed(state, entry) {
  if (entry.round === ROUND_LIMIT - 1 && state.reviewReservations?.[entry.scope]) return state.reviewReservations[entry.scope];
  const latest = entry.continuations?.at(-1);
  return latest?.round === entry.round + 1 && latest.outcome === 'hand-back' ? latest.revision ?? null : null;
}
function promptTarget(state, entry) {
  const { scope, round } = entry;
  const nextRevision = proposed(state, entry);
  const reserved = round === ROUND_LIMIT - 1 && state.reviewReservations?.[scope];
  const canContinue = round >= HANDBACK_AT || nextRevision;
  const recovery = reserved && humanRoundDecision(state, scope, ROUND_LIMIT, reserved) && !attemptsSpent(state, scope, ROUND_LIMIT);
  const nextRound = canContinue && !recovery && round < ROUND_LIMIT && !attemptsSpent(state, scope, round + 1) ? round + 1 : null;
  return { nextRevision, nextRound, recovery, reserved };
}
function roundPrompt(state, entry) {
  const { scope, round } = entry;
  const revision = entry.revisions.at(-1)?.revision ?? null;
  const { nextRevision, nextRound, recovery, reserved } = promptTarget(state, entry);
  const subject = identity({ nextRevision, run: state.runId ?? null, scope, epoch: scopeEpoch(state, scope), nextRound, round, revision,
    candidate: scope.startsWith('planning:') ? null : state.candidate?.hash ?? null });
  const choices = nextRound === null ? ROUND_CHOICES.slice(1) : ROUND_CHOICES;
  return { subject, nextRound, nextRevision, choices, question: round >= ROUND_LIMIT ? cutoff(scope, round)
    : recovery ? `Review scope ${scope} has used ${round} of ${ROUND_LIMIT} rounds. Recover only ${reserved} or stop, split or redesign.`
    : nextRound === null ? `Review scope ${scope} has used ${round} of ${ROUND_LIMIT} rounds. Attempts exhausted. Stop, split or redesign?`
    : `Review scope ${scope} has used ${round} of ${ROUND_LIMIT} rounds. Stop, split, redesign or authorize round ${nextRound} only?` };
}

export function bindRoundDecision(state, value) {
  requireThat(value.authority.kind === 'human-confirmed', 'A review-rounds decision needs an observed human instruction');
  requireThat(ROUND_CHOICES.includes(value.choice), 'Choose continue or split or redesign');
  const entry = budgetScope(state, value.reviewScope);
  const earlyStop = entry?.round === HANDBACK_AT - 1 && latestContinuation(state, entry.scope, HANDBACK_AT)?.outcome === 'hand-back';
  requireThat(entry && (entry.round >= HANDBACK_AT || earlyStop || attemptsSpent(state, entry.scope, entry.round) || attemptsSpent(state, entry.scope, entry.round + 1)),
  `Review scope ${value.reviewScope} has not reached round ${HANDBACK_AT}`);
  const prompt = roundPrompt(state, entry);
  requireThat(prompt.choices.includes(value.choice), prompt.question);
  requireThat(value.subject === prompt.subject, `Stale review-rounds decision. Use the current prompt subject ${prompt.subject}. ${prompt.question}`);
  if (value.choice === 'continue') {
    requireThat(entry.round >= HANDBACK_AT || earlyStop, 'No continuation is needed before the review handback');
    requireThat(!humanRoundDecision(state, entry.scope, prompt.nextRound, prompt.nextRevision), 'That round is already authorized');
    value.nextRound = prompt.nextRound;
    value.nextRevision = prompt.nextRevision;
  }
  value.round = Math.max(entry.round, HANDBACK_AT);
}

function continuationStatus({ round, outcome, kind, reason, policy, event }) {
  return { round, outcome, kind, reason, cap: policy?.cap ?? GOAL_ROUND_CAP, event };
}

function requestedPrompt(state, entry, exhausted, pending, needsDecision) {
  return exhausted || (!pending && needsDecision) || state.reviewReservations?.[entry.scope] ? roundPrompt(state, entry) : null;
}
function scopeStatus(state, entry, goal) {
  const { scope, round } = entry;
  const revision = entry.revisions.at(-1)?.revision ?? null;
  const latest = entry.continuations?.at(-1);
  const remaining = Math.max(0, ROUND_LIMIT - round);
  const exhausted = !remaining || attemptsSpent(state, scope, round + 1);
  const pending = exhausted ? null : humanRoundDecision(state, scope, round + 1, proposed(state, entry));
  const waiting = latest?.round === round + 1 && latest.outcome === 'hand-back';
  const handBack = roundHandBack(state, scope, round, goal, revision);
  const needsDecision = handBack || round >= (goal ? GOAL_ROUND_CAP : HANDBACK_AT) || waiting;
  const prompt = requestedPrompt(state, entry, exhausted, pending, needsDecision);
  const row = { scope, round, band: band(assessmentRound(state, scope, round)), remaining, exhausted, prompt, pending,
    attempts: { limit: attemptLimit(scope), current: attemptCount(state, scope, round), next: attemptCount(state, scope, round + 1) },
    decision: roundDecision(state, scope, round, revision), handBack };
  if (latest) row.continuation = continuationStatus(latest);
  return row;
}

function scopeAdvice(entry, light, goal) {
  const advice = [];
  if (light && entry.round >= NARROW_FROM) advice.push(`Light run review scope ${entry.scope} is at round ${entry.round}: consider raising rigor (run.set-dial rigor full); this is advice only`);
  if (entry.exhausted) return advice;
  if (entry.handBack) advice.push(entry.handBack);
  if (entry.prompt) advice.push(entry.prompt.question);
  if (goal && !entry.pending && entry.continuation?.outcome === 'hand-back' && entry.continuation.round > entry.round)
    advice.push(`Goal continuation of ${entry.scope} round ${entry.continuation.round}: ${entry.continuation.reason}`);
  return advice;
}

export function roundStatus(state, { light = false, goal = false } = {}) {
  const names = new Set([...Object.keys(state.reviewScopes ?? {}), ...Object.keys(state.reviewAttempts ?? {})]);
  const scopes = [...names].map(name => scopeStatus(state, budgetScope(state, name), goal));
  const advice = scopes.flatMap(row => scopeAdvice(row, light, goal));
  return { policy: ROUND_POLICY, limit: ROUND_LIMIT, automaticLimit: GOAL_ROUND_CAP, scopes, advice };
}

function outstandingRisk(row, latest) {
  if (row.attempts.next) return 'The next revision has no verdict. Its outstanding blocking count is unknown.';
  return latest?.complete ? `${latest.blocking} open blocking findings. Check the retained gate outcomes.`
    : 'Incomplete evidence. The outstanding blocking count is unknown.';
}

async function planningOutcome(core, state, row) {
  const current = state.reviewScopes[row.scope]?.revisions.at(-1);
  const cited = state.planningReviews.find(item => item.event === current?.event);
  if (row.attempts.next || !cited || !row.recent.at(-1)?.complete) return 'UNAVAILABLE';
  try {
    const schedule = await planningSchedule(core, state, cited.artifact, cited, await core.store.json(cited.result));
    return schedule.handBack ? 'UNAVAILABLE' : schedule.outcome;
  }
  catch { return 'UNAVAILABLE'; }
}

// A completed recovery can supersede the last recorded refusal. Report the
// live policy without writing or granting permission on a status read.
function refreshRefusal(row, rounds, goal) {
  const prior = row.continuation;
  if (!goal || row.pending || prior?.outcome !== 'hand-back' || prior.round !== row.round + 1) return;
  const live = continuationOutcome(rounds, prior.round);
  if (live.outcome === 'continue') {
    delete row.continuation;
    if (!row.exhausted && !row.handBack) row.prompt = null;
  } else {
    row.continuation = { ...prior, kind: live.kind, reason: live.reason };
  }
}
function budgetAdvice(row, options) {
  const advice = scopeAdvice(row, options.light, options.goal);
  if (row.exhausted) advice.push(row.handBack);
  return advice;
}

// Derive the same handback after a restart without writing on status reads.
export async function reviewBudget(core, state, events, options = {}) {
  const status = roundStatus(state, options);
  for (const row of status.scopes) {
    const spent = attemptsSpent(state, row.scope, row.round);
    const rounds = await scopeRounds(core, state, events, row.scope);
    refreshRefusal(row, rounds, options.goal);
    row.recent = rounds.slice(-2);
    const latest = row.recent.at(-1);
    if (spent && !latest?.complete && !row.exhausted) {
      row.exhausted = true;
      row.prompt = roundPrompt(state, budgetScope(state, row.scope));
    }
    row.risk = outstandingRisk(row, latest);
    if (row.scope.startsWith('planning:')) row.planningOutcome = await planningOutcome(core, state, row);
    if (state.unplacedReviews?.[row.scope]) {
      row.handBack = 'An earlier review input is unreadable. Restore retained evidence before starting another review.';
      row.risk = row.handBack;
    } else if (row.exhausted) {
      const recover = row.round === ROUND_LIMIT && !latest?.complete && row.attempts.current < row.attempts.limit;
      const recovery = recover ? ' Only bounded recovery of this unfinished revision is possible.' : '';
      row.handBack = `${row.prompt.question} ${row.risk}${recovery}`;
    }
  }
  status.advice = status.scopes.flatMap(row => budgetAdvice(row, options));
  return status;
}
