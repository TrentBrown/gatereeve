// One-shot park sweep (spec AC2, AC3, AC4, AC8; design §2). Run every few
// minutes by Dagu. For each non-terminal workflow it records the park,
// notifies each channel at most once per posted question, turns an answer into
// recorded human authority and resumes, latches cancel on a console
// withdrawal, restarts a dead controller, and sends one daily digest. Its
// state is the lifecycle ledger, so a missed, killed or repeated sweep is
// harmless. It never reads the live policy file (only dispatch snapshots).
import { requireThat } from './contracts.js';
import { listWorkflows, terminalWorkflow, recordPark, recordEffect, closePark, currentPark, questionKey, hostRecord, setHostRecord, policySnapshot,
  occurrenceId, acknowledgeHandback }
  from './warren-park-ledger.js';
import { autoExtendedAllowance, policyAuthority } from './warren-policy.js';
import { redactDeep } from './warren-questions.js';
import { answerRecorder } from './warren-answer.js';
import { iso, impliedPark, notify, digest, flushReports, queueReports, withdrawReport } from './warren-sweep-notify.js';
import { handleAnswer, applyAnswer, amendmentRecorded, reconcileLedgerAnswer } from './warren-sweep-answer.js';

export { checkpointPark } from './warren-sweep-notify.js';

// Record the implied park when it differs from the current one, closing an
// unanswered superseded park. Stored records are redacted (spec AC8).
async function syncPark(ctx, workflowId, admission, lifecycle) {
  const park = currentPark(lifecycle), base = await impliedPark(ctx, workflowId, admission, lifecycle);
  const implied = base && { ...base, baseParkId: base.parkId, parkId: occurrenceId(lifecycle, base.parkId) };
  if (!implied || park?.parkId === implied.parkId) return { park, implied };
  if (park && !park.answer && !park.closed) closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'superseded', at: iso(ctx.now) });
  recordPark(ctx.ledger, workflowId, redactDeep(implied, ctx.redact), iso(ctx.now));
  return { park: currentPark(ctx.ledger.status(workflowId).lifecycle), implied };
}
// A park resolved outside the sweep (for example in T3) is closed, and its
// inbox question withdrawn as the controller.
async function closeResolved(ctx, workflowId, park) {
  const questionId = park.posts[questionKey(park)]?.warren?.questionId;
  if (questionId) queueReports(ctx, workflowId, park, withdrawReport(questionId, 'The park was resolved elsewhere.'));
  closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'resolved elsewhere', at: iso(ctx.now) });
  await flushReports(ctx, workflowId);
}
// Policy auto-extension instead of a question (spec AC6, R11). True when applied.
async function autoExtend(ctx, workflowId, admission, lifecycle, park) {
  if (park.record.cause !== 'allowance-exhausted' || park.answer || park.effect) return false;
  // A recorded extension (a dispatch that failed after it) is retried as is.
  const snapshot = policySnapshot(lifecycle);
  const total = park.extension ? park.extension.to : autoExtendedAllowance(snapshot, lifecycle.allowance);
  if (total === null) return false;
  if (!ctx.canCall(60000)) return true; // Eligible but out of time: deferred, never asked instead.
  const by = park.extension ? park.extension.to - park.extension.from : total - lifecycle.allowance;
  const effect = await ctx.deps.resume({ workflowId, admission, park, fragment: { kind: 'extend-allowance', by },
    answer: null, policyAuthority: policyAuthority(snapshot) });
  recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect: { ...effect, policy: snapshot.digest } });
  acknowledgeHandback(ctx.ledger, workflowId, park.parkId);
  closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'policy auto-extension', at: iso(ctx.now) });
  if (effect.coordinate) await ctx.deps.spawnCoordinator(workflowId);
  return true;
}
const latestPark = (ctx, workflowId) => currentPark(ctx.ledger.status(workflowId).lifecycle);

// One workflow visit. Every effect is in the ledger.
export async function visitWorkflow(ctx, workflowId) {
  const { admission, lifecycle } = ctx.ledger.status(workflowId);
  // A cancel answer makes the workflow terminal; its queued reports still go out (review codex/F1).
  if (terminalWorkflow(lifecycle)) { await flushReports(ctx, workflowId); return; }
  if (lifecycle.active && !await ctx.deps.controllerLive(workflowId)) { await ctx.deps.spawnCoordinator(workflowId); return; }
  await amendmentRecorded(ctx, workflowId, admission, lifecycle);
  await flushReports(ctx, workflowId);
  const { park, implied } = await syncPark(ctx, workflowId, admission, lifecycle);
  if (!park || park.closed) return;
  // A recorded extension without its effect is pending work, not a resolution.
  if (!implied && !park.answer && !park.extension) { await closeResolved(ctx, workflowId, park); return; }
  if (await autoExtend(ctx, workflowId, admission, lifecycle, park)) return;
  const open = !park.answer && !park.needsT3;
  if (open) await notify(ctx, workflowId, admission, park);
  if (open) await handleAnswer(ctx, workflowId, admission, latestPark(ctx, workflowId));
  reconcileLedgerAnswer(ctx, workflowId, latestPark(ctx, workflowId));
  await applyAnswer(ctx, workflowId, admission, latestPark(ctx, workflowId));
  await flushReports(ctx, workflowId);
}

// The sweep (spec AC2, R18): unvisited workflows first, a time budget, and
// `sweep-incomplete` (nonzero exit) when it runs out.
export async function sweepWarren({ ledger, deps, redact = value => value, now = () => Date.now(), budgetMs = 240000, answerRecord = answerRecorder(redact) }) {
  requireThat(typeof answerRecord === 'function', 'The sweep needs an answer recorder');
  const started = now(), deadline = started + budgetMs;
  // Network work starts only while its worst-case time still fits the budget (spec R18).
  // A visit that skips network work for lack of time is deferred to the front of the next sweep.
  const ctx = { ledger, deps, redact, now, answerRecord, deferred: new Set(), current: null };
  ctx.canCall = (need = 16000) => deadline - now() >= need || (ctx.current && ctx.deferred.add(ctx.current), false);
  const all = listWorkflows(ledger), prior = hostRecord(ledger, 'sweep-cursor')?.pending ?? [];
  const order = [...prior.filter(id => all.includes(id)), ...all.filter(id => !prior.includes(id))];
  const visited = [], failures = [];
  for (const workflowId of order) {
    if (deadline - now() < 16000) break;
    ctx.current = workflowId;
    try { await visitWorkflow(ctx, workflowId); }
    catch (error) { failures.push({ workflowId, error: redact(String(error.message)).slice(0, 300) }); }
    visited.push(workflowId);
  }
  const remaining = order.filter(id => !visited.includes(id) || ctx.deferred.has(id));
  setHostRecord(ledger, 'sweep-cursor', { pending: remaining, at: iso(now) });
  if (remaining.length) setHostRecord(ledger, 'sweep-incomplete', { at: iso(now), remaining: remaining.length });
  else if (deadline - now() >= 16000) { ctx.current = null; await digest(ctx); }
  return { visited: visited.length, remaining: remaining.length, incomplete: remaining.length > 0, failures };
}
