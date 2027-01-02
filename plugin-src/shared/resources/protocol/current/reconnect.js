import { identity, requireThat } from './contracts.js';
import { VerificationRequiredError } from './review-proof.js';
import { outstandingPair } from './one-pair.js';
import { executeBoundaryReviews } from './boundary-review.js';

function unpublished(state, start) {
  return start && state.candidate?.hash === start.candidate.hash && state.reviewerSelection?.event === start.selection
    && !state.boundaryReviewHistory.some(pair => pair.round === start.event);
}

// Resumption can publish two retained jobs. There is no launch path here,
// even if a concurrent resume or scope change wins the race.
export async function reconnectPairs(core) {
  const { state, events } = await core.state();
  if (state.paused || state.park || state.warren) return;
  for (const scope of Object.keys(state.reviewScopes)) {
    const { start, grant } = outstandingPair(state, scope) ?? {};
    if (!unpublished(state, start)) continue;
    const jobs = Object.values(state.jobs).filter(job => job.pairGrant === grant.event);
    if (jobs.length !== 2 || !jobs.every(job => job.finished && !job.abandoned && job.results?.length === 1)) continue;
    const { originalInput } = await core.store.json(start.baseline).catch(error => {
      if (error.code === 'ENOENT') return {};
      throw error;
    });
    if (!originalInput) continue; // Legacy reservations need an explicit reconnect.
    const operation = { id: start.request, hash: identity({ operation: 'review.execute', input: originalInput }) };
    requireThat(events.find(row => row.hash === start.event).operation.hash === identity({ operation }),
      'Retained review request differs from the reservation.');
    try { await executeBoundaryReviews(core, originalInput, operation, true); }
    catch (error) {
      // A later failed verification leaves the reservation spent. Resume
      // the workspace for remediation without publishing or retrying it.
      if (!(error instanceof VerificationRequiredError) && error.code !== 'ENOENT') throw error;
    }
  }
}
