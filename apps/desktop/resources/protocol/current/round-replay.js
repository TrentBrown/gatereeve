import { latestImplementation } from './contracts.js';
import { boundaryScope, planningScope, recordAttempt, recordContinuation, scheduledRound, scopeEpoch } from './round-policy.js';
import { countedMerge, deliveryMerged, outsideMerges } from './outside-merge.js';

// Old job starts only linked their review slot via the immutable input.
// Read it without changing the historical event, hash or retained report.
async function retained(store, ref) {
  try { return await store.json(ref); } catch { return null; }
}
async function failedPlanning(store, hash) {
  try {
    const bytes = await store.localBytes(`.gatereeve-current/objects/${hash.slice(7)}`);
    const report = await store.json({ hash, bytes: bytes.length, format: 'json' });
    if (report.kind === 'planning-review' && report.failedAttempt && !report.reserved && report.attempt !== 'repair')
      return { scope: planningScope(report.artifact), revision: report.subject };
  } catch { /* Unreadable observations cannot establish an attempt. */ }
  return null;
}
async function aliases(store, ref) {
  return (await retained(store, ref))?.repositories?.map(repo => repo.alias) ?? [];
}
async function legacyJob(store, value, candidate) {
  const input = await retained(store, value.input);
  if (input) return input.roundPolicy;
  const pinned = await retained(store, candidate);
  return { missing: pinned?.scope ? [boundaryScope(pinned)] : ['slice', 'feature-final'] };
}

// Count an old planning request once. A successful repair links the first
// failure, and a count without a terminal publication still spent a request.
const oldPlanningCount = (type, payload) => type === 'ROUND_COUNTED' && !payload.reserved && payload.roundPolicy.scope.startsWith('planning:');
export function interruptedCounts(events) {
  const facts = new Map(), counts = new Map();
  for (const { type, payload, hash } of events) {
    if (oldPlanningCount(type, payload)) {
      const { scope, revision } = payload.roundPolicy;
      counts.set(scope, { revision, hash });
      facts.set(hash, { scope, revision });
    }
    if (type === 'PLANNING_REVIEWED' && payload.roundPolicy && !payload.slot) {
      const scope = planningScope(payload.artifact), count = counts.get(scope);
      if (count?.revision === payload.subject) facts.delete(count.hash);
      counts.delete(scope);
    }
  }
  return facts;
}
async function planningFacts(store, events, facts) {
  const failures = new Map();
  for (const { type, payload, hash } of events) {
    if (type === 'OBSERVATION' && payload.kind === 'artifact' && payload.outcome === 'UNAVAILABLE') {
      const link = payload.links?.[0], slot = await failedPlanning(store, link);
      if (!slot) continue;
      failures.set(link, hash);
      facts.set(hash, slot);
    }
    if (type === 'PLANNING_REVIEWED' && payload.roundPolicy && !payload.slot) {
      const report = await retained(store, payload.result);
      facts.delete(failures.get(report?.repairOf?.hash));
    }
  }
}
export async function retainedRounds(store, events) {
  const facts = interruptedCounts(events);
  await planningFacts(store, events, facts);
  let candidate = null;
  for (const { type, payload, hash } of events) {
    if (type === 'CANDIDATE') candidate = payload;
    if (type === 'JOB_STARTED' && !payload.slot && payload.gates.includes('review'))
      facts.set(hash, await legacyJob(store, payload, candidate));
    if (type === 'INTEGRATED' && !payload.repositories)
      facts.set(hash, await aliases(store, payload.candidate));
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
  return { scope, revision, epoch: scopeEpoch(state, scope), round: scheduledRound(state, scope, revision) ?? 1 };
}
export function projectStart(state, event, retainedSlot) {
  const value = event.payload;
  const gaps = retainedSlot?.missing;
  if (gaps) {
    for (const scope of gaps) (state.reviewAttempts ??= {})[scope] ??= {};
    const epochs = Object.fromEntries(gaps.map(scope => [scope, scopeEpoch(state, scope)]));
    state.unplacedReviews = { ...state.unplacedReviews, ...Object.fromEntries(gaps.map(scope => [scope, true])) };
    state.jobs[value.jobId] = { ...value, gaps: epochs, sequence: event.sequence, finished: false };
    return;
  }
  const slot = value.slot ?? legacySlot(state, retainedSlot);
  if (slot) recordAttempt(state, slot);
  state.jobs[value.jobId] = { ...value, ...(slot ? { slot } : {}), sequence: event.sequence, finished: false };
}
export function sliceIntegrated(state, repositories) {
  if (outsideMerges(state).length) return deliveryMerged(state);
  return repositories?.length && repositories.every(alias => countedMerge(state, alias));
}

// Closed reviews remain in finding history. They cannot supply a qualifying
// verdict, a reusable answer or the initial pair for a redesigned scope.
export function openEvidence(state, scope, key) {
  const closed = state.reviewScopeHistory?.findLast(entry => entry.scope === scope)?.closed;
  return state[key].slice(closed?.[key] ?? 0);
}
