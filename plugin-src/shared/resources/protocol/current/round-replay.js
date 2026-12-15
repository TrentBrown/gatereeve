import { contentIdentity } from './evidence.js';
import { latestImplementation } from './contracts.js';
import { boundaryScope, planningScope, recordAttempt, recordContinuation, scheduledRound, scopeEpoch } from './round-policy.js';
import { countedMerge, deliveryMerged, outsideMerges } from './outside-merge.js';

// Old job starts only linked their review slot via the immutable input.
// Read it without changing the historical event, hash or retained report.
async function retained(store, ref) {
  try { return await store.json(ref); } catch { return null; }
}
async function failedPlanning(store, hash, reason) {
  try {
    const bytes = await store.localBytes(`.gatereeve-current/objects/${hash.slice(7)}`);
    const report = await store.json({ hash, bytes: bytes.length, format: 'json' });
    if (report.kind === 'planning-review' && report.failedAttempt && !report.reserved && report.attempt !== 'repair')
      return { scope: planningScope(report.artifact), revision: report.subject, activity: report.activity };
  } catch {
    const artifact = /^Planning review (?:repair )?attempt \((design|brief|spec)\) ended without a review record/u.exec(reason)?.[1];
    if (artifact) return { missing: [planningScope(artifact)] };
  }
  return null;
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

// Count an old planning request once. A successful repair links the first
// failure, and a count without a terminal publication still spent a request.
const oldPlanningCount = (type, payload) => type === 'ROUND_COUNTED' && !payload.reserved && payload.roundPolicy.scope.startsWith('planning:');
function nextIntent(type, payload) {
  return type === 'WARREN_REVIEW_INTENT' && payload.kind === 'planning-review' && !payload.attempt;
}
export function interruptedCounts(events) {
  const facts = new Map(), counts = new Map();
  for (const { type, payload, hash, recordedAt } of events) {
    if (nextIntent(type, payload)) counts.delete(planningScope(payload.artifact));
    if (oldPlanningCount(type, payload)) {
      const { scope, revision } = payload.roundPolicy;
      counts.set(scope, { revision, hash });
      facts.set(hash, { scope, revision, recordedAt });
    }
    if (type === 'PLANNING_REVIEWED' && payload.roundPolicy && !payload.slot) {
      const scope = planningScope(payload.artifact), count = counts.get(scope);
      if (count?.revision === payload.subject) facts.delete(count.hash);
      counts.delete(scope);
    }
  }
  addInterruptedIntents(events, facts);
  return facts;
}

// Warren journals before explicit starts retained the operation and subject.
// A repair shares the initial request. A terminal record or orphan charge is
// already a witness to the same request.
function addInterruptedIntents(events, facts) {
  const started = new Set(), intents = new Map();
  for (const { type, payload, hash, operation } of events) {
    if (type === 'PLANNING_REVIEW_STARTED') started.add(payload.request);
    if (nextIntent(type, payload) && !started.has(payload.operationId))
      intents.set(payload.operationId, { hash, scope: planningScope(payload.artifact), revision: payload.subject });
    if (type === 'PLANNING_REVIEWED') intents.delete(operation?.id);
    if (type === 'OBSERVATION' && operation?.id.startsWith('activity_')) intents.delete(operation.id.slice(9));
    if (oldPlanningCount(type, payload)) {
      const slot = payload.roundPolicy;
      const prior = [...intents.entries()].findLast(([, row]) => row.scope === slot.scope && row.revision === slot.revision);
      if (prior) intents.delete(prior[0]);
    }
  }
  for (const { hash, scope, revision } of intents.values()) facts.set(hash, { scope, revision });
}
async function failedPublication(store, prior, slot) {
  if (!prior || prior.revision !== slot.revision) return false;
  if (!slot.activity) return true;
  const activity = await retained(store, slot.activity);
  return Boolean(activity?.output && activity.startedAt <= prior.recordedAt);
}
async function planningFacts(store, events, facts) {
  const failures = new Map(), counts = new Map();
  for (const { type, payload, hash } of events) {
    if (nextIntent(type, payload)) counts.delete(planningScope(payload.artifact));
    if (oldPlanningCount(type, payload)) counts.set(payload.roundPolicy.scope, facts.get(hash));
    if (type === 'OBSERVATION' && payload.kind === 'artifact' && payload.outcome === 'UNAVAILABLE') {
      const link = payload.links?.[0], slot = await failedPlanning(store, link, payload.reason);
      if (!slot) continue;
      const prior = counts.get(slot.scope);
      if (await failedPublication(store, prior, slot)) {
        counts.delete(slot.scope);
        continue; // Failed publication after charging the request.
      }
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
export function projectPlanningFailure(state, slot) {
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
