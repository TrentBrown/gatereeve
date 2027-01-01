import { checkRecovery } from './pair-recovery.js';
import { admitPair, assertPairSlot } from './one-pair.js';
import { requireThat, identity } from './contracts.js';
import { continuationOutcome } from './goal-continuation-rule.js';
import { HANDBACK_AT, humanRoundDecision, ROUND_POLICY, ROUND_LIMIT, assertRoundOpen, assertSlot, cutoff, currentRevision } from './round-policy.js';
import { scopeRounds } from './round-continuation.js';

async function checkConvergence(core, { state, events }, { scope, revision, round }) {
  if (state.dials.autonomy.value !== 'goal' || round < HANDBACK_AT || currentRevision(state, scope, revision)
    || humanRoundDecision(state, scope, round, revision)) return;
  const result = continuationOutcome(await scopeRounds(core, state, events, scope), round);
  requireThat(result.outcome === 'continue', `Review evidence changed before launch. Re-evaluate round ${round}: ${result.reason}`);
}

// Recheck the live slot at the same journal sequence used for admission.
// A resumed pair can carry a much older frozen history snapshot.
export async function checkAdmission(core, { state, events }, slot, launch = null) {
  const { scope, revision, round } = slot;
  assertSlot(state, slot);
  assertPairSlot(state, slot, launch);
  assertRoundOpen(state, scope, revision, state.dials.autonomy.value === 'goal');
  if (launch?.recovery) await checkRecovery(core, { state, events }, scope, launch.recovery);
  const proof = await admitPair(core, { state, events }, slot, launch);
  await checkConvergence(core, { state, events }, slot);
  const pending = Object.values(state.jobs).filter(job => job.slot?.scope === scope && job.slot.epoch === slot.epoch
    && !job.finished && !job.abandoned);
  requireThat(pending.every(job => job.slot.revision === revision && job.slot.round === round),
    'Another revision is under review. Finish or abandon its pending jobs first.');
  if (round !== ROUND_LIMIT || !currentRevision(state, scope, revision)) return proof;
  // At the ceiling a same-revision rerun is recovery only. A completed
  // negative assessment is just as final as a clean one.
  const latest = (await scopeRounds(core, state, events, scope)).at(-1);
  requireThat(!terminalReview(state, scope, latest), cutoff(scope, round));
  return proof;
}

// A lost result can make evidence incomplete. It cannot reopen a completed
// review. Both admission and guidance use the journal as a second witness.
export function terminalReview(state, scope, latest) {
  if (latest?.complete || latest?.recoveryClosed) return true;
  const revision = state.reviewScopes[scope]?.revisions.at(-1);
  if (!revision) return false;
  if (scope.startsWith('planning:'))
    return state.planningReviews.some(row => row.event === revision.event && ['PASS', 'FAIL'].includes(row.outcome));
  return state.boundaryReviewHistory.some(row => row.roundPolicy?.scope === scope && row.roundPolicy.revision === revision.revision
    && (row.recoveredAt ?? row.at) >= revision.at && row.outcomes?.length === 2 && row.outcomes.every(peer => peer.status === 'completed'));
}

// Count the round once a review of a new revision returns a substantive
// result (a contract-valid verdict), on every entry path (review.execute, an
// individual gate.execute review, a planning review), so individual
// reviews advance the counter and provider failures do not (#135). Rounds
// counted at launch by earlier versions replay unchanged.
// Idempotent: concurrent peers of one round record it once.
export async function countReviewRound(core, slot, candidate = null, documents = null) {
  const { scope, revision, epoch } = slot;
  while (true) {
    const { state } = await core.state();
    assertSlot(state, slot);
    if (currentRevision(state, scope, revision)) return state;
    const after = state.reviewScopes?.[scope]?.round ?? 0;
    // A planning round keeps its documents: the next round's regression baseline.
    const payload = { reserved: true, roundPolicy: { policy: ROUND_POLICY, scope, revision, epoch }, candidate, after,
      ...(after + 1 === ROUND_LIMIT ? { handBack: cutoff(scope, ROUND_LIMIT) } : {}), ...(documents ? { documents } : {}) };
    try { return (await core.append(state, 'ROUND_COUNTED', payload, { id: `round_count_${identity({ scope, revision, epoch, after }).slice(7, 71)}`, hash: identity(payload) })).state; }
    catch (error) { if (!/^Concurrent update;/u.test(error.message)) throw error; }
  }
}
