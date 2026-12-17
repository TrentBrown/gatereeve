import { contentIdentity } from './evidence.js';
import { latestImplementation } from './contracts.js';
import { planningRequests, planningEvidence } from './planning-replay.js';
export { planningRequests };
import { assessmentRound, boundaryScope, recordAttempt, recordContinuation, scheduledRound, scopeEpoch } from './round-policy.js';
import { countedMerge, deliveryMerged, outsideMerges } from './outside-merge.js';

// Old job starts only linked their review slot via the immutable input.
// Read it without changing the historical event, hash or retained report.
async function retained(store, ref) {
  try { return await store.json(ref); } catch { return null; }
}
async function delivery(store, ref) {
  const pinned = await retained(store, ref);
  return { scope: pinned?.scope, repositories: pinned?.repositories?.map(repo => repo.alias) ?? [] };
}
async function legacyJob(store, value, candidate) {
  const input = await retained(store, value.input);
  if (input?.roundPolicy) return input.roundPolicy;
  if (input?.configuration?.reviewerSelection) return null; // A tagged start before round-policy/1.
  const pinned = await retained(store, input?.candidate ?? candidate);
  if (input && pinned?.scope) {
    try { return { scope: boundaryScope(pinned), revision: contentIdentity(pinned) }; }
    catch { /* An incomplete candidate cannot safely identify the slot. */ }
  }
  return { missing: pinned?.scope ? [boundaryScope(pinned)] : ['slice', 'feature-final'] };
}

export async function retainedRounds(store, events) {
  const facts = planningRequests(events, await planningEvidence(store, events, retained));
  let candidate = null;
  for (const { type, payload, hash } of events) {
    if (type === 'CANDIDATE') candidate = payload;
    if (type === 'JOB_STARTED' && !payload.slot && payload.gates.includes('review'))
      facts.set(hash, await legacyJob(store, payload, candidate));
    if (type === 'INTEGRATED' && !payload.scope)
      facts.set(hash, await delivery(store, payload.candidate));
  }
  return facts;
}

// A legacy amendment incremented the epoch without an explicit split. Map
// only those recorded decisions to their cumulative rounds. A mapped grant
// qualifies already counted results only, never a future start.
export function noteAmendment(state, value) {
  if (value.authority?.kind !== 'human-confirmed') return;
  const previous = latestImplementation(state);
  const changedBrief = value.kind === 'authorize-implementation' && state.dials.rigor.value === 'light'
    && previous && previous.subject !== value.subject;
  if (value.kind !== 'amend' && !changedBrief) return;
  for (const scope of Object.keys(state.reviewScopes)) {
    const entry = state.reviewScopes[scope];
    if (entry.amendedAt === entry.round) continue;
    entry.amendedAt = entry.round;
    const shifts = state.amendmentEpochs ??= {};
    shifts[scope] = (shifts[scope] ?? 0) + 1;
  }
}
export function projectContinuation(state, value, event) {
  const scope = value.reviewScope, epoch = scopeEpoch(state, scope);
  if (value.epoch === epoch) return recordContinuation(state, value, event);
  if (value.epoch !== epoch + (state.amendmentEpochs?.[scope] ?? 0)) return;
  const round = scheduledRound(state, scope, value.revision);
  if (round) recordContinuation(state, { ...value, historicalRound: value.round, round, epoch }, event);
}

// Replay pre-cutoff attempts at their original journal position. Earlier
// versions restarted numbering after amendments. Placement follows cumulative
// counted revisions and only actual closures change the scope instance.
export function legacySlot(state, slot) {
  if (!slot) return null;
  const { scope, revision } = slot;
  const entry = state.reviewScopes[scope];
  const round = entry && entry.amendedAt === entry.round ? entry.round + 1 : scheduledRound(state, scope, revision) ?? 1;
  return { scope, revision, epoch: scopeEpoch(state, scope), round };
}
export function projectGap(state, gaps) {
  for (const scope of gaps) {
    (state.reviewAttempts ??= {})[scope] ??= {};
    (state.unplacedReviews ??= {})[scope] = true;
  }
}
export function projectPlanningRequest(state, slot) {
  if (slot?.missing) projectGap(state, slot.missing);
  else if (slot) recordAttempt(state, legacySlot(state, slot));
}
export function projectStart(state, event, retainedSlot) {
  const value = event.payload;
  const gaps = retainedSlot?.missing;
  if (gaps) {
    projectGap(state, gaps);
    const epochs = Object.fromEntries(gaps.map(scope => [scope, scopeEpoch(state, scope)]));
    state.jobs[value.jobId] = { ...value, gaps: epochs, sequence: event.sequence, finished: false };
    return;
  }
  const slot = value.slot ?? legacySlot(state, retainedSlot);
  if (slot) recordAttempt(state, slot);
  state.jobs[value.jobId] = { ...value, ...(slot ? { slot } : {}), sequence: event.sequence, finished: false };
}
export function sliceIntegrated(state, delivery) {
  if (delivery?.scope !== 'SLICE') return false;
  const { repositories } = delivery;
  if (outsideMerges(state).length) return deliveryMerged(state);
  return repositories?.length && repositories.every(alias => countedMerge(state, alias));
}

// Closed reviews remain in finding history. They cannot supply a qualifying
// verdict, a reusable answer or the initial pair for a redesigned scope.
export function openEvidence(state, scope, key) {
  const closed = state.reviewScopeHistory?.findLast(entry => entry.scope === scope)?.closed;
  return state[key].slice(closed?.[key] ?? 0);
}

// Only historical qualification uses the original amendment window. The
// admission and convergence ledgers always retain cumulative spend.
export function assessmentRevisions(state, scope, round) {
  const revisions = state.reviewScopes?.[scope]?.revisions ?? [];
  const offset = round - assessmentRound(state, scope, round);
  return offset ? revisions.filter(row => row.round > offset) : revisions;
}

// A review job's place: its input, provider and round, and whether it is a
// selection-tagged review of this scope and epoch. Null when its input is
// unreadable.
function outsideScope(job, scope, epoch) {
  if (job.slot) return job.slot.scope !== scope || job.slot.epoch !== epoch;
  return job.gaps && job.gaps[scope] !== epoch;
}
export async function placeJob(store, job, scope, epoch) {
  if (outsideScope(job, scope, epoch)) return { counted: false };
  const input = await retained(store, job.input);
  if (!input) return null;
  const policy = job.slot ?? input.roundPolicy;
  return { input, provider: input.configuration?.provider ?? 'unknown', round: policy?.round,
    counted: Boolean(policy && input.configuration?.reviewerSelection && policy.scope === scope && (policy.epoch ?? 0) === epoch) };
}
