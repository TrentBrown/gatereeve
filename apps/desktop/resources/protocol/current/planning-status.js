import { identity } from './contracts.js';
import { mandateVerdict, planningProof } from './planning-replay.js';
import { isAutonomous, isGoal, planningDecisions, planningSchedule, planningSubject } from './delegation.js';

// The journal describes the proposal, but an edit can precede the next
// journal event. Fingerprint the same documents the planning review reads.
async function currentInputs(core, state, scope) {
  const artifact = scope.slice('planning:'.length);
  const { subject, documents } = await planningSubject(core, state, artifact, false);
  const decisions = isGoal(state) ? await planningDecisions(core, state) : null;
  return { subject, documents, decisions, mandate: state.dials.autonomy.mandate ?? null };
}

async function outcome(core, state, row, current) {
  const revision = state.reviewScopes[row.scope]?.revisions.at(-1);
  const cited = state.planningReviews.find(item => item.event === revision?.event);
  if (row.attempts.next || !cited || !row.recent.at(-1)?.complete || cited.subject !== current.subject) return 'UNAVAILABLE';
  const result = await planningProof(core, cited);
  if (isAutonomous(state) && mandateVerdict(state, result) !== 'PASS')
    return 'UNAVAILABLE';
  if (current.decisions && identity(result.agentDecisions ?? null) !== current.decisions) return 'UNAVAILABLE';
  if (cited.documents && identity(cited.documents) !== identity(current.documents)) return 'UNAVAILABLE';
  const schedule = await planningSchedule(core, state, cited.artifact, cited, result);
  return schedule.handBack ? 'UNAVAILABLE' : schedule.outcome;
}

export async function planningStatus(core, state, row) {
  row.planningOutcome = 'UNAVAILABLE';
  try {
    const current = await currentInputs(core, state, row.scope);
    row.planningSubject = current.subject;
    row.planningEvidence = identity(current);
    row.planningOutcome = await outcome(core, state, row, current);
  } catch { /* Unreadable documents or results cannot supply a current PASS. */ }
  // A complete report may no longer authorize these documents. A changed
  // document can use the next slot, but stale proof cannot refill this one.
  const same = !row.planningSubject || row.planningSubject === row.recent.at(-1)?.revision;
  if (same && row.planningOutcome === 'UNAVAILABLE' && row.attempts.current >= row.attempts.limit)
    row.exhausted = true;
}
