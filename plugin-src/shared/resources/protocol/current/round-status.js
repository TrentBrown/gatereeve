import { decisionDigest, pairPins, pairHold } from './one-pair.js';
import { identity, requireThat } from './contracts.js';
import { needsBoundedGrant, continuationOutcome, GOAL_ROUND_CAP } from './goal-continuation-rule.js';
import { planningSchedule } from './delegation.js';
import { terminalReview } from './round-admission.js';
import { scopeRounds } from './round-continuation.js';
import { HANDBACK_AT, NARROW_FROM, ROUND_CHOICES, ROUND_LIMIT, ROUND_POLICY, attemptCount, attemptLimit, attemptsSpent,
  assessmentRound, band, budgetScope, cutoff, humanRoundDecision, roundDecision, roundHandBack, scopeEpoch } from './round-policy.js';

function proposed(state, entry, latest = entry.continuations?.at(-1)) {
  if (entry.round === ROUND_LIMIT - 1 && state.reviewReservations?.[entry.scope]) return state.reviewReservations[entry.scope];
  return latest?.round === entry.round + 1 && latest.outcome === 'hand-back' ? latest.revision ?? null : null;
}
function promptTarget(state, entry, row) {
  const { scope, round } = entry;
  const nextRevision = proposed(state, entry, row.continuation ? entry.continuations.at(-1) : null);
  const reserved = round === ROUND_LIMIT - 1 && state.reviewReservations?.[scope];
  const canContinue = !row.pending && (round >= HANDBACK_AT || nextRevision);
  const recovery = reserved && humanRoundDecision(state, scope, ROUND_LIMIT, reserved) && !attemptsSpent(state, scope, ROUND_LIMIT);
  const nextRound = canContinue && !recovery && round < ROUND_LIMIT && !attemptsSpent(state, scope, round + 1) ? round + 1 : null;
  return { nextRevision, nextRound, recovery, reserved };
}
function decisionEvidence(state, entry, row) {
  return { attempts: row.attempts, recent: row.recent ?? null, authority: state.dials?.autonomy?.event ?? null,
    assessment: entry.revisions.at(-1)?.event ?? null, continuation: row.continuation?.event ?? null,
    recovery: row.recovery ?? null, outcome: row.planningOutcome ?? null };
}
function roundPrompt(state, entry, row, decisions) {
  const { scope, round } = entry;
  const revision = entry.revisions.at(-1)?.revision ?? null;
  const target = promptTarget(state, entry, row);
  const { nextRevision, nextRound } = target;
  const needsRevision = nextRound && !nextRevision && needsBoundedGrant(state, scope);
  const pair = pairPins(state, scope, nextRevision, nextRound, decisions);
  const subject = identity({ pair, evidence: decisionEvidence(state, entry, row),
    nextRevision, run: state.runId ?? null, scope, epoch: scopeEpoch(state, scope), nextRound, round, revision,
    candidate: scope.startsWith('planning:') ? null : state.candidate?.hash ?? null });
  if (needsRevision) return { subject, nextRound, nextRevision, choices: ROUND_CHOICES.slice(1),
    question: `Propose a specific revision for ${scope} round ${nextRound} before granting a pair, or split or redesign.` };
  const choices = nextRound === null ? ROUND_CHOICES.slice(1) : ROUND_CHOICES;
  return { subject, nextRound, nextRevision, choices, ...(pair ? { pair } : {}),
    question: promptQuestion(entry, target, pair) };
}

function promptQuestion({ scope, round }, { nextRound, recovery, reserved }, pair) {
  return pair ? `Authorize one pair for ${scope} round ${nextRound} only, without retries? This upgrades the store and blocks older clients.`
    : round >= ROUND_LIMIT ? cutoff(scope, round)
    : recovery ? `Review scope ${scope} has used ${round} of ${ROUND_LIMIT} rounds. Recover only ${reserved} or stop, split or redesign.`
    : nextRound === null ? `Review scope ${scope} has used ${round} of ${ROUND_LIMIT} rounds. Attempts exhausted. Stop, split or redesign?`
    : `Review scope ${scope} has used ${round} of ${ROUND_LIMIT} rounds. Stop, split, redesign or authorize round ${nextRound} only?`;
}

// Answers can only consume a question still present in the same evidence
// projection that status and delivery expose. Never reconstruct a withdrawn
// prompt from journal counters or a historical refusal.
export function bindRoundDecision(budget, value) {
  requireThat(value.authority.kind === 'human-confirmed', 'A review-rounds decision needs an observed human instruction');
  requireThat(ROUND_CHOICES.includes(value.choice), 'Choose continue or split or redesign');
  const row = budget.scopes.find(item => item.scope === value.reviewScope);
  const prompt = row?.prompt;
  requireThat(prompt, 'Stale review-rounds decision. There is no live prompt for this scope. Check status.');
  requireThat(value.subject === prompt.subject, `Stale review-rounds decision. Use the current prompt subject ${prompt.subject}. ${prompt.question}`);
  requireThat(prompt.choices.includes(value.choice), prompt.question);
  if (value.choice === 'continue') {
    value.nextRound = prompt.nextRound;
    value.nextRevision = prompt.nextRevision;
    if (prompt.pair) value.pair = prompt.pair;
  }
  value.round = Math.max(row.round, HANDBACK_AT);
}

function continuationStatus({ round, outcome, kind, reason, policy, event }) {
  return { round, outcome, kind, reason, cap: policy?.cap ?? GOAL_ROUND_CAP, event };
}

function requestedPrompt(state, entry, row, goal, decisions) {
  const waiting = row.continuation?.round === row.round + 1 && row.continuation.outcome === 'hand-back';
  const needsDecision = row.handBack || row.round >= (goal ? GOAL_ROUND_CAP : HANDBACK_AT) || waiting;
  return row.exhausted || (!row.pending && needsDecision) || state.reviewReservations?.[entry.scope] ? roundPrompt(state, entry, row, decisions) : null;
}
function scopeStatus(state, entry, goal) {
  const { scope, round } = entry;
  const revision = entry.revisions.at(-1)?.revision ?? null;
  const latest = entry.continuations?.at(-1);
  const remaining = Math.max(0, ROUND_LIMIT - round);
  const exhausted = !remaining || attemptsSpent(state, scope, round + 1);
  const pending = exhausted ? null : humanRoundDecision(state, scope, round + 1, proposed(state, entry));
  const handBack = roundHandBack(state, scope, round, goal, revision);
  const row = { scope, round, band: band(assessmentRound(state, scope, round)), remaining, exhausted, pending,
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
  if (entry.prompt && entry.prompt.question !== entry.handBack) advice.push(entry.prompt.question);
  if (goal && !entry.pending && entry.continuation?.outcome === 'hand-back' && entry.continuation.round > entry.round)
    advice.push(`Goal continuation of ${entry.scope} round ${entry.continuation.round}: ${entry.continuation.reason}`);
  return advice;
}

// Counters alone never produce an actionable question. reviewBudget adds
// prompts only after reading and reconciling the retained evidence.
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
  } else {
    row.continuation = { ...prior, kind: live.kind, reason: live.reason };
  }
}
function budgetAdvice(row, options) {
  const advice = scopeAdvice(row, options.light, options.goal);
  if (row.exhausted) advice.push(row.handBack);
  return advice;
}

function recoveryRevision(state, row, latest) {
  if (state.unplacedReviews?.[row.scope]) return null;
  const reserved = state.reviewReservations?.[row.scope];
  if (row.round === ROUND_LIMIT - 1 && reserved) return row.pending ? reserved : null;
  if (row.round > ROUND_LIMIT || !latest || latest.complete || row.attempts.current >= row.attempts.limit) return null;
  if (row.round === ROUND_LIMIT && terminalReview(state, row.scope, latest)) return null;
  return latest.revision;
}
function explainStop(state, row, latest) {
  if (state.unplacedReviews?.[row.scope]) {
    row.handBack = 'An earlier review input is unreadable. Restore retained evidence before starting another review.';
    row.risk = row.handBack;
  } else if (row.exhausted) {
    const recovery = row.recovery ? ' Only bounded recovery of this unfinished revision is possible.' : '';
    const lost = row.round === ROUND_LIMIT && !latest?.complete && terminalReview(state, row.scope, latest);
    row.handBack = `${row.prompt.question} ${row.risk}${recovery}${lost ? ' Restore the retained evidence for the completed review.' : ''}`;
  }
}

// Derive the same handback after a restart without writing on status reads.
export async function reviewBudget(core, state, events, options = {}) {
  const status = roundStatus(state, options);
  const decisions = options.goal && status.scopes.some(row => !row.scope.startsWith('planning:')) && core.context?.featureHome
    ? await decisionDigest(core, state) : null;
  for (const row of status.scopes) {
    const rounds = await scopeRounds(core, state, events, row.scope);
    const hold = pairHold(state, row.scope, decisions);
    if (!hold) refreshRefusal(row, rounds, options.goal);
    row.recent = rounds.slice(-2);
    const latest = row.recent.at(-1);
    if (attemptsSpent(state, row.scope, row.round) && !latest?.complete) row.exhausted = true;
    row.risk = outstandingRisk(row, latest);
    if (row.scope.startsWith('planning:')) row.planningOutcome = await planningOutcome(core, state, row);
    row.recovery = recoveryRevision(state, row, latest);
    row.prompt = requestedPrompt(state, budgetScope(state, row.scope), row, options.goal, decisions);
    explainStop(state, row, latest);
    if (hold) {
      row.pending = null;
      row.recovery = null;
      row.handBack = hold;
      const subject = identity({ run: state.runId, scope: row.scope, hold, journal: events.at(-1)?.hash ?? null });
      row.prompt = { subject, nextRound: null, nextRevision: null, choices: ['split', 'redesign'], question: hold };
    }
  }
  status.advice = status.scopes.flatMap(row => budgetAdvice(row, options));
  return status;
}
