// Hosted check-set observations of one delivered head (#212 R14). The host
// records what it observed last: re-observing the latest set for a commit
// (including the coordinator-then-finalize pair of one pass) records nothing,
// and any other set appends. Green A, red B, green A therefore keeps all
// three observations and A is the latest. The operation identity binds the
// set and its position, so a recurring set is never mistaken for a replay.
import { identity } from './contracts.js';

// One observation's content: head, run attempts with jobs, commit checks and
// any retained code-health reference.
export const hostedSetIdentity = ({ commit, rows, checks, retainedCodeHealth }) =>
  identity({ head: commit, rows, checks, ...(retainedCodeHealth ? { retainedCodeHealth } : {}) });

// The last hosted set the host observed for a delivered commit (status).
export const latestHostedSet = (lifecycle, commit) => lifecycle.hostedSets?.findLast(row => row.commit === commit) ?? null;

export function recordLatestHostedSet(ledger, workflowId, observation) {
  const { lifecycle } = ledger.status(workflowId), set = hostedSetIdentity(observation);
  const latest = latestHostedSet(lifecycle, observation.commit);
  if (latest && hostedSetIdentity(latest) === set) return { state: lifecycle, replayed: true, unchanged: true };
  const position = (lifecycle.hostedSets ?? []).length;
  return ledger.recordHostedSet(workflowId, 'ci-set-' + identity({ set, position }).slice(7), observation);
}
