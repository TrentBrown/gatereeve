// Abandoning a pending job (spec AC13 of the robustness work; issue #198).
// A runner or independent-assessment job that will never finish stops
// invalidating proof recorded before it once it is abandoned. Delivery jobs
// still need reconciliation, and a job with a retained outcome is reconciled,
// never abandoned.
//
// - A job with an owner record is abandoned only when its owning process is
//   verified gone; no authority can replace that check.
// - A job started before owner records existed cannot be verified gone. It is
//   abandoned only with an observed human instruction (human-confirmed
//   authority) and only once its JOB_STARTED record is at least 24 hours old,
//   longer than any local verification runs.
import { authority as humanAuthority, gate, requireThat } from './contracts.js';
import { processIdentity } from '../../storage/scratch.js';

export const OWNERLESS_MIN_AGE_MS = 24 * 60 * 60 * 1000;
const FIELDS = ['jobId', 'reason', 'authority'];

export async function abandonJob(core, input, operation) {
  requireThat(input && Object.keys(input).every(key => FIELDS.includes(key)), 'job.abandon accepts only jobId, reason and authority');
  requireThat(typeof input.reason === 'string' && input.reason.trim().length > 0 && input.reason.length <= 4096, 'job.abandon needs a reason');
  await core.reconcileCompletedJobs();
  const { state, events } = await core.state();
  const job = state.jobs[input.jobId];
  requireThat(job, 'Unknown job');
  requireThat(!job.finished, 'The job already finished; its outcome is recorded');
  requireThat(!job.abandoned, 'The job is already abandoned');
  requireThat(job.gates.every(id => { const definition = gate(id); return definition.at === 'acceptance' && ['runner', 'independent', 'assessment'].includes(definition.role); }),
    'Delivery jobs cannot be abandoned; reconcile their retained outcome');
  requireThat(!job.ready && !await core.store.job(input.jobId), 'The job has a retained outcome; reconcile it instead');
  const observedAt = new Date((core.runtime.now ?? Date.now)()).toISOString();
  if (job.owner) {
    requireThat(input.authority === undefined, 'The job has an owner record; its process must be verified gone, and authority cannot replace that check');
    const observed = await processIdentity(job.owner.processId);
    requireThat(observed !== job.owner.processStartedAt, 'The job\'s process is still running');
    return core.append(state, 'JOB_ABANDONED', { jobId: input.jobId, reason: input.reason, owner: job.owner, observedAt }, operation);
  }
  requireThat(input.authority !== undefined, 'The job predates owner records; its process cannot be verified gone. Abandoning it needs an observed human instruction (authority) once it is 24 hours old');
  const authority = humanAuthority(input.authority);
  const startedAt = events.find(event => event.type === 'JOB_STARTED' && event.payload.jobId === input.jobId)?.recordedAt;
  requireThat(typeof startedAt === 'string' && Number.isFinite(Date.parse(startedAt)), 'The job\'s start time is not recorded');
  const age = Date.parse(observedAt) - Date.parse(startedAt);
  requireThat(age >= OWNERLESS_MIN_AGE_MS, `The ownerless job started at ${startedAt}; it can be abandoned 24 hours after that, not at ${observedAt}`);
  return core.append(state, 'JOB_ABANDONED', { jobId: input.jobId, reason: input.reason, owner: null, authority, startedAt, basis: 'ownerless-age', observedAt }, operation);
}
