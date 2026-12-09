// The automatic repair turn on gate.execute (#135, spec AC2). The paired
// review runs its own attempt sequence (boundary-review.js); this wrapper
// gives every other reviewer execution the same single repair turn.
import { identity, gate, requireThat } from './contracts.js';
import { executeGates } from './execution.js';

const REVIEWER_ROLES = Object.freeze(['independent', 'assessment']);
const roleOf = id => { try { return gate(id).role; } catch { return null; } };

// The results an execution value names: a finished job's event, or a reused one.
const resultsOf = value => value?.event?.payload?.results ?? value?.results ?? [];

// The repair executions for one original execution: one per invalid verdict.
// A verdict whose original was retained is repaired with the existing
// `repair` input; with no parseable verdict at all, the whole request runs
// once more; an invalid gate without a retained verdict beside parseable
// peers runs once more on its own. Each keeps the call's configuration and
// consumed proof.
export function repairPlan(input, rows) {
  const invalid = rows.filter(row => row.verdict?.invalidVerdictContract && row.verdict.outcome === 'UNAVAILABLE');
  if (!invalid.length) return [];
  if (invalid.length === rows.length && !rows.some(row => row.verdict.unvalidatedVerdict)) {
    return [{ gates: [...input.gates], original: rows.map(row => row.ref), request: { ...input } }];
  }
  // A single gate split from a multi-gate call names the consumed proof the
  // original execution actually bound, which repair requires unchanged.
  return invalid.map(row => ({ gates: [row.verdict.gate], original: [row.ref],
    request: { ...input, gates: [row.verdict.gate], ...(row.consumed && input.gates.length > 1 ? { consumed: row.consumed } : {}),
      ...(row.verdict.unvalidatedVerdict ? { repair: row.ref } : {}) } }));
}

// gate.execute: execute, then give each contract-invalid or malformed reviewer
// verdict exactly one repair execution under a derived operation identity, so
// repeating the operation reconnects to the same executions. Runner gates and
// an explicit repair execute as before.
// An operation-ID replay returns each retained execution (the original and
// its repairs) instead of executing again; a repair that never ran runs now.
export async function replayOrExecute(core, input, operation) {
  const { state, events } = await core.state();
  const existing = events.find(event => event.operation.id === operation.id);
  if (!existing) return executeGates(core, input, operation);
  requireThat(existing.operation.hash === operation.hash, 'Operation identity reused for different input');
  return { event: existing, state };
}
export async function executeWithRepair(core, input, operation, execute = replayOrExecute) {
  const reviewer = Array.isArray(input?.gates) && input.gates.length > 0 && input.gates.every(id => REVIEWER_ROLES.includes(roleOf(id)));
  // Every gate.execute value names its outcome in `results` (PROTOCOL.md);
  // runner gates and an explicit repair get no automatic repair.
  if (!reviewer || input.repair !== undefined) {
    const value = await execute(core, input, operation);
    return { ...value, results: resultsOf(value) };
  }
  const value = await execute(core, input, operation);
  const original = resultsOf(value);
  const rows = await Promise.all(original.map(async ref => {
    try {
      const verdict = await core.store.json(ref);
      return { ref, verdict, consumed: (await core.store.json(verdict.input)).consumed ?? null };
    } catch { return { ref, verdict: null }; }
  }));
  const repairs = [];
  for (const plan of repairPlan(input, rows.filter(row => row.verdict))) {
    const derived = { id: `repair_${identity([operation.id, plan.gates]).slice(7, 71)}`, hash: identity({ operation, repair: plan.request }) };
    try {
      repairs.push({ gate: plan.gates.join('+'), original: plan.original, value: await execute(core, plan.request, derived) });
    } catch (error) {
      // The original stays the gate's latest result; the refusal is reported.
      repairs.push({ gate: plan.gates.join('+'), original: plan.original, error: error.message });
    }
  }
  // Each requested gate's latest result, in request order (spec AC2).
  const latest = new Map(rows.map(row => [row.verdict?.gate, row.ref]));
  for (const repair of repairs) {
    for (const ref of resultsOf(repair.value)) {
      try { latest.set((await core.store.json(ref)).gate, ref); } catch { /* An unreadable repair result leaves the original. */ }
    }
  }
  const results = original.length ? input.gates.map(id => latest.get(id)).filter(Boolean) : original;
  return { ...value, results, repairs, ...(repairs.length ? { repairOf: original } : {}) };
}
