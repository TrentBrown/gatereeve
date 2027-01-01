// One recovery per missing perspective, by fresh instruction or explicit startup consent.
// The original reservation remains spent. The job start itself is the durable
// claim, including if execution or publication is later interrupted.
import { authority, identity, requireThat } from './contracts.js';
import { decisionDigest, outstandingPair } from './one-pair.js';
import { planningChange } from './review-proof.js';
import { PAIR_VERSION } from './goal-continuation-rule.js';
import { attemptsSpent, ROUND_LIMIT, scopeEpoch } from './round-policy.js';

function matchesSlot(state, scope, slot, grant) {
  return slot && slot.scope === scope && slot.epoch === scopeEpoch(state, scope)
    && slot.round === grant.nextRound && slot.round <= ROUND_LIMIT
    && slot.revision === grant.nextRevision && !attemptsSpent(state, scope, slot.round);
}

function matchesInputs(state, pair, grant, decisions, start) {
  const pins = grant.pair;
  if (state.candidate?.hash !== pins.candidate || pair.candidate.hash !== pins.candidate
    || state.reviewerSelection?.event !== pins.selection || state.dials.autonomy.event !== pins.autonomy
    || decisions !== pins.decisions || pair.selection !== pins.selection) return false;
  const jobs = Object.values(state.jobs);
  if (jobs.some(job => !job.finished && !job.abandoned)) return false;
  const results = new Set(jobs.filter(job => job.pairGrant === grant.event)
    .flatMap(job => (job.results ?? []).map(ref => ref.hash)));
  return identity(state.results.filter(ref => !results.has(ref.hash))) === (start.refresh?.evidence ?? pins.evidence);
}

function pendingRecovery(state, scope, decisions) {
  const { grant, start } = outstandingPair(state, scope) ?? {};
  if (!start || grant.pair.version !== PAIR_VERSION || state.paused || state.park || state.unplacedReviews?.[scope]) return;
  const pair = state.boundaryReviewHistory.find(row => row.round === start.event);
  if (!matchesSlot(state, scope, pair?.roundPolicy, grant) || !matchesInputs(state, pair, grant, decisions, start)) return;
  return { grant, start, pair };
}

// Ignore bookkeeping only. Every unknown event invalidates the subject.
const administrative = new Set(['ACTION_CLAIMED', 'ACTION_RELEASED', 'REPORTED', 'TRANSITION_RECORDED']);
function recoveryTip(events) {
  return events.findLast(event => !administrative.has(event.type)
    && !(event.type === 'DECISION_PENDING' && event.payload.asked === true)).hash;
}

function recoveryOptions(state, scope, decisions, events) {
  const pending = pendingRecovery(state, scope, decisions);
  if (!pending) return [];
  const { grant, start, pair } = pending;
  const index = events.findIndex(row => row.hash === start.event);
  if (index < 0 || events.slice(index + 1).some(planningChange)) return [];
  const tip = recoveryTip(events);
  return pair.outcomes.flatMap(row => {
    if (row.status === 'completed' || row.reused || row.results?.length !== 1 || row.attempts?.length !== 1) return [];
    const spent = Object.values(state.jobs).some(job => job.pairGrant === grant.event && job.recovery?.provider === row.provider);
    if (spent) return [];
    const timeoutSeconds = 1800;
    const subject = identity({ run: state.runId, scope, tip, decisions, grant: grant.event, publication: pair.event,
      provider: row.provider, failed: row.results[0].hash, timeoutSeconds });
    const preauthorized = grant.pair.startupRecovery === row.provider && Boolean(row.spawnFailure)
      && grant.pair.park === (state.lastPark ?? null) && row.status === 'refused';
    return [{ provider: row.provider, round: grant.nextRound, subject, timeoutSeconds, originalOperation: start.request,
      ...(preauthorized ? { preauthorized: true } : {}) }];
  });
}

export async function checkRecovery(core, view, scope, input) {
  const { state, events } = view;
  const decisions = await decisionDigest(core, state);
  const option = recoveryOptions(state, scope, decisions, events)
    .find(item => item.provider === input.provider && item.subject === input.subject);
  requireThat(option, 'Missing, spent or stale recovery. Check the current provider recovery options.');
  requireThat(!input.preauthorized || option.preauthorized, 'No matching preauthorized native spawn recovery.');
  return { ...pendingRecovery(state, scope, decisions), option };
}

export function recoveryAuthority(input) {
  if (input?.preauthorized === true) {
    requireThat(Object.keys(input).every(key => ['provider', 'subject', 'preauthorized'].includes(key)),
      'Startup recovery uses the retained request only.');
    return { provider: input.provider, subject: input.subject, preauthorized: true };
  }
  requireThat(input && Object.keys(input).every(key => ['provider', 'subject', 'authority', 'originalInput'].includes(key)),
    'Recovery takes only the current subject, provider, observed human authority and original review input.');
  return { provider: input.provider, subject: input.subject, authority: authority(input.authority) };
}

// The original publication stays in the journal. Its projected outcome gains
// one attempt without a second boundary event or a new counted round.
export function projectRecovery(state, job, value, recordedAt) {
  if (!job?.recovery || !value.recovered) return;
  const pair = state.boundaryReviewHistory.find(row => row.event === job.recovery.publication);
  requireThat(pair && value.recovered.provider === job.recovery.provider, 'Recovery publication mismatch.');
  pair.recoveredAt = recordedAt;
  pair.outcomes = pair.outcomes.map(row => row.provider === job.recovery.provider
    ? { ...(value.recovered.status === 'refused' ? row : value.recovered), attempts: [...row.attempts, ...value.recovered.attempts] } : row);
}

export function describePairHold(row, state, decisions, hold, events) {
  const tip = recoveryTip(events);
  row.pending = null;
  row.recovery = null;
  row.handBack = hold;
  const options = recoveryOptions(state, row.scope, decisions, events);
  if (options.length) {
    row.providerRecovery = options;
    row.handBack = options.some(item => item.preauthorized)
      ? 'Pair spent. Use review.recover with preauthorized: true only on the named startup option. Other recoveries need fresh approval.'
      : 'Pair spent. Only review.recover with fresh human approval may repeat a failed provider once on this revision.';
  }
  const subject = identity({ run: state.runId, scope: row.scope, hold, journal: tip });
  row.prompt = { subject, nextRound: null, nextRevision: null, choices: ['split', 'redesign'], question: row.handBack };
}
