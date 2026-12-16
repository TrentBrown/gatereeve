// A human answer to a refused goal boundary authorizes one paired dispatch.
// The recorded answer remains evidence for qualification after dispatch. Only
// REVIEW_ROUND_STARTED spends it and only the winner may start the two jobs.
import { identity, requireThat } from './contracts.js';

export function pairPins(state, scope, nextRevision, nextRound) {
  if (!nextRound || !nextRevision || scope.startsWith('planning:') || state.dials.autonomy.value !== 'goal') return null;
  return { version: 1, candidate: state.candidate?.hash ?? null, selection: state.reviewerSelection?.event ?? null,
    autonomy: state.dials.autonomy.event, park: state.lastPark ?? null, evidence: identity(state.results) };
}

export function pairGrant(state, { scope, round }) {
  return state.reviewScopes[scope]?.decisions.findLast(row => row.pair && row.nextRound === round);
}

function pairStart(state, grant) {
  return grant && state.reviewRounds.find(row => row.pairGrant === grant.event);
}

export function pairHold(state, row) {
  const grant = pairGrant(state, { scope: row.scope, round: row.round + 1 }) ?? pairGrant(state, row);
  if (!grant) return null;
  const start = pairStart(state, grant);
  if (!start) {
    const live = pairPins(state, row.scope, grant.nextRevision, grant.nextRound);
    if (identity(live) === identity(grant.pair)) return null;
    return 'The approved candidate, evidence or authority changed. Stop, split or redesign.';
  }
  const pair = state.boundaryReviewHistory.find(result => result.round === start.event);
  if (pair?.outcomes.length === 2 && pair.outcomes.every(o => o.status === 'completed')) return null;
  const recovery = pair ? 'The results are incomplete.' : `Reconnect review.execute with operation ID ${start.request} to read retained results.`;
  return `One pair spent. ${recovery} No relaunch. Stop, split or redesign.`;
}

export function admitPair(state, slot, launch) {
  const grant = pairGrant(state, slot);
  if (!grant) {
    // Results can reach JOB_FINISHED before the paired summary is durable.
    // A clear count alone must not open the following revision in that gap.
    const hold = pairHold(state, { scope: slot.scope, round: slot.round - 1 });
    requireThat(!hold, hold);
    return;
  }
  const start = pairStart(state, grant);
  requireThat(launch, 'This decision permits one pair through review.execute only, never an individual gate.');
  requireThat(grant.nextRevision === slot.revision && grant.pair.candidate === state.candidate?.hash
    && grant.pair.selection === state.reviewerSelection?.event && grant.pair.autonomy === state.dials.autonomy.event
    && grant.pair.version === 1 && grant.pair.park === (state.lastPark ?? null) && !state.park && !state.paused, 'One pair requires the approved candidate, selection and active goal. Inspect the current scope.');
  if (launch.begin) {
    requireThat(!start, 'One pair already spent. Reconnect the original review operation or stop, split or redesign.');
    requireThat(grant.pair.evidence === identity(state.results), 'Verification or review evidence changed after approval.');
    requireThat(!Object.values(state.jobs).some(job => !job.finished && !job.abandoned), 'Finish outstanding jobs before starting the approved pair.');
    return;
  }
  requireThat(start && start.event === launch.round && launch.attempt === 'initial',
    'Only the two reserved initial jobs may launch. No retries or repairs.');
}

// A counted round is not necessarily a completed pair. Never combine a new
// result with a previous assessment or qualify before durable publication.
export function checkPairEvidence(state, schedule, members) {
  const grant = pairGrant(state, schedule);
  if (!grant) return;
  const start = pairStart(state, grant);
  const pair = start && state.boundaryReviewHistory.find(row => row.round === start.event);
  const matches = pair && state.candidate?.hash === grant.pair.candidate && pair.selection === grant.pair.selection && pair.candidate.hash === grant.pair.candidate
    && pair.roundPolicy.revision === grant.nextRevision && pair.outcomes.length === 2
    && members.every(({ reviewer, ref }) => pair.outcomes.some(row => row.provider === reviewer.provider
      && row.status === 'completed' && !row.reused && row.results?.length === 1 && row.results[0].hash === ref?.hash));
  if (!matches) for (const member of members) member.qualification ??= 'Missing complete results from the authorized pair.';
}
