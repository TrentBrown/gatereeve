import { planningScope, recordAttempt, scheduledRound, scopeEpoch } from './round-policy.js';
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
export async function retainedRounds(store, events) {
  const facts = new Map();
  for (const { type, payload, hash } of events) {
    if (type === 'JOB_STARTED' && !payload.slot && payload.gates.includes('review')) {
      const input = await retained(store, payload.input);
      if (input?.roundPolicy) facts.set(hash, input.roundPolicy);
    }
    if (type === 'INTEGRATED' && !payload.repositories)
      facts.set(hash, await aliases(store, payload.candidate));
    if (type === 'OBSERVATION' && payload.kind === 'artifact' && payload.outcome === 'UNAVAILABLE') {
      const slot = await failedPlanning(store, payload.links?.[0]);
      if (slot) facts.set(hash, slot);
    }
  }
  return facts;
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
  const value = event.payload, slot = value.slot ?? legacySlot(state, retainedSlot);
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
