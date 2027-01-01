import { ProtocolError } from '../errors.js';
import { requireThat, identity, latestImplementation } from './contracts.js';
import { scopeEpoch } from './round-policy.js';
import { checkCandidate } from './evidence.js';
import { codeHealthRequired, codeHealthWaiver, consumedCodeHealth } from './code-health.js';

// The order a missing verification names (issue #140). Assessments consume an
// actual passing verification of the candidate; a run without one is refused
// before any reviewer starts, never recorded as a reviewer outage.
export const VERIFICATION_ORDER = 'candidate.prepare -> gate.execute ["verification"] -> review.execute';
export class VerificationRequiredError extends ProtocolError {
  constructor(message) { super('VERIFICATION_REQUIRED', message); this.name = 'VerificationRequiredError'; }
}
// The first applicable result wins even when it failed. The same rule
// protects explicit proof from reaching behind a newer failure.
async function latestVerification(core, state, candidate, memo) {
  for (const ref of [...state.results].reverse()) {
    try {
      if ((await core.store.json(ref)).gate !== 'verification') continue;
      const report = await core.currentResult(ref, candidate, state, new Set(), memo);
      return { ref, outcome: report.outcome };
    } catch { /* Earlier proof may apply to the selected unchanged content. */ }
  }
  return null;
}

async function checkConsumed(core, context) {
  const { consumed, candidate, state, memo, input, assessed } = context;
  for (const ref of consumed) {
    let proof;
    try { proof = await core.currentResult(ref, candidate, state, new Set(), memo); }
    catch (error) {
      // Verification from another candidate or inputs is the same
      // precondition as none: name it, with the order to follow.
      let report = null; try { report = await core.store.json(ref); } catch { /* unreadable: keep the original error */ }
      if (assessed && report?.gate === 'verification') throw new VerificationRequiredError(
        `This assessment requires actual applicable verification evidence: the supplied verification ${ref.hash} does not apply to this candidate (${error.message}). Run ${VERIFICATION_ORDER}`);
      throw error;
    }
    if (input.gates[0] === 'packet' || proof.outcome === 'PASS') continue;
    // A failed or unavailable verification is the same precondition as none.
    if (assessed && proof.gate === 'verification') throw new VerificationRequiredError(
      `This assessment requires actual applicable verification evidence: the current verification result is ${proof.outcome}, not passing. Fix it, then run ${VERIFICATION_ORDER}`);
    requireThat(false, 'Consumed proof is not passing/current');
  }
}

// Shared by approval, paired preflight and each reviewer's execution.
export async function consumedProof(core, state, candidate, input, memo = new Map()) {
  requireThat(input.consumed === undefined || Array.isArray(input.consumed), 'Consumed proof must be an array');
  const assessed = input.gates.some(id => ['review', 'spec', 'judge'].includes(id));
  const latest = assessed && await latestVerification(core, state, candidate, memo);
  const consumed = [...(input.consumed ?? (latest ? [latest.ref] : []))];
  await checkConsumed(core, { consumed, candidate, state, memo, input, assessed });
  if (input.consumed !== undefined && latest && latest.outcome !== 'PASS') throw new VerificationRequiredError(
    `This assessment requires actual applicable verification evidence: the latest current verification result is ${latest.outcome}, not passing, so earlier passing proof cannot be consumed. Fix it, then run ${VERIFICATION_ORDER}`);
  if (assessed) {
    const proof = await Promise.all(consumed.map(ref => core.store.json(ref)));
    if (!proof.some(item => item.gate === 'verification' && item.outcome === 'PASS')) throw new VerificationRequiredError(
      `This assessment requires actual applicable verification evidence: no current passing verification result for this candidate. Run ${VERIFICATION_ORDER}`);
    if (input.gates.includes('review')) {
      const scopes = await Promise.all(proof.filter(item => item.gate === 'verification').map(async item => (await core.store.json(item.runner)).validation));
      requireThat(scopes.some(scope => ['ci', 'alternative'].includes(scope?.kind)), 'Acceptance needs observed CI scope or an explicit local alternative for independent assessment');
    }
  }
  return consumed;
}

// Spec AC9: the Verification a round consumes needs at least one runner receipt
// executed on the candidate tree. Consumed proof is already qualified as current
// for this candidate's content, so its receipts ran on this tree.
export async function consumedReceipts(core, inputs) {
  let count = 0;
  for (const ref of inputs.consumed ?? []) {
    try {
      const report = await core.store.json(ref);
      if (report.gate !== 'verification' || !report.runner) continue;
      count += ((await core.store.json(report.runner)).receipts ?? []).filter(item => item.outcome === 'PASS').length;
    } catch { /* Unreadable proof contributes no receipt. */ }
  }
  return count;
}

// Spec AC3: under code-health/1 a round qualifies only with a PASS code-health
// receipt in its consumed Verification, or a scoped waiver. Returns the reason
// the round does not qualify, or null.
export async function codeHealthQualification(core, state, candidate, inputs) {
  if (!codeHealthRequired(state)) return null;
  const health = await consumedCodeHealth(core.store, inputs.consumed, candidate.repositories.map(repo => repo.alias));
  return health.outcome !== 'PASS' && !await codeHealthWaiver(core, state, candidate, health.outcome) ? health.summary : null;
}

// A planning start is outside state.jobs. Only the latest start per open
// epoch can still publish. An initial failed attempt may be under repair.
function checkPlanning(state, events) {
  for (const [scope, hash] of Object.entries(state.planningStarts ?? {})) {
    const start = events.findLast(row => row.hash === hash);
    if (start?.payload.slot.epoch < scopeEpoch(state, scope)) continue;
    requireThat(state.planningReviews.some(row => row.start === hash) || state.planningFailures?.some(row => row.start === hash),
      scope + ' has an unsettled planning review. Wait for publication or resolve that planning scope before approving a pair.');
  }
}

// A bounded pair cannot retry. Check the same proof used by dispatch and
// qualification before offering the operator a one-use decision.
export async function pairVerification(core, state, events) {
  checkPlanning(state, events);
  requireThat(!Object.values(state.jobs).some(job => !job.finished && !job.abandoned),
    'Finish outstanding jobs before approving or starting a pair.');
  const candidate = await checkCandidate(core.store, core.context, state.candidate);
  const authority = await core.check('implementation', state);
  requireThat(authority.allowed, 'Restore current implementation evidence before approval. ' + authority.missing.join(', '));
  requireThat(candidate.authorization.subject === authority.subject && candidate.authorization.event === latestImplementation(state)?.event,
    'Candidate implementation authorization was superseded. Prepare and verify the current candidate.');
  const consumed = await consumedProof(core, state, candidate, { gates: ['review'] });
  requireThat(await consumedReceipts(core, { consumed }), 'Verification needs passing receipts on this candidate.');
  const reason = await codeHealthQualification(core, state, candidate, { consumed });
  requireThat(!reason, reason);
  return { candidate, verification: consumed[0] };
}

export const REFRESH_POLICY = 'equivalent-local-verification/2';

// Only numeric duration fields of explicitly declared Node TAP stdout.
// Preserve unmatched bytes (including CRLF), stderr and all raw refs.
// This projection applies only to refresh of a newly disclosed grant.
export function tapTiming(text) {
  if (!text.startsWith('TAP version 13\n') || !/^# tests \d+$/mu.test(text)) return [text];
  // Only the reserved test diagnostic (immediately after the YAML
  // delimiter) and the final summary are timing. Keep segments separate
  // so a literal placeholder can never masquerade as a numeric field.
  const fields = /^(# duration_ms (?=\d+(?:\.\d+)?\n?(?![\s\S]))|( +)---\n\2duration_ms: )\d+(?:\.\d+)?$/gmu;
  const parts = [];
  let start = 0;
  for (const match of text.matchAll(fields)) {
    parts.push(text.slice(start, match.index + match[1].length));
    start = match.index + match[0].length;
  }
  return [...parts, text.slice(start)];
}

async function refreshReceipt(core, runner, input) {
  const receipts = [];
  for (const [index, receipt] of runner.receipts.entries()) {
    const { startedAt: _start, completedAt: _end, ...row } = receipt;
    if (input.configuration.checks[index].timing === 'node-tap/1') {
      const raw = await core.store.get(row.stdout);
      row.stdout = { tap: identity(tapTiming(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw))) };
    }
    receipts.push(row);
  }
  return identity({ receipts, retainedCodeHealth: runner.retainedCodeHealth ?? null });
}

// Verify the complete suffix, including intermediate failures. A newer PASS
// alone says nothing about what happened between the two executions.
async function equivalentPasses(core, state, candidate, refs) {
  const memo = new Map();
  let expected;
  for (const ref of refs) {
    const report = await core.currentResult(ref, candidate, state, new Set(), memo);
    if (report.gate !== 'verification' || report.outcome !== 'PASS') return false;
    const input = await core.store.json(report.input);
    if (input.candidate.hash !== state.candidate.hash || input.configuration.validation?.kind !== 'alternative') return false;
    const fingerprint = identity({ input: report.input.hash, receipts: await refreshReceipt(core, await core.store.json(report.runner), input) });
    expected ??= fingerprint;
    if (fingerprint !== expected) return false;
  }
  return true;
}

function afterDecision(events, grant) {
  const index = events.findIndex(event => event.hash === grant.event);
  requireThat(index >= 0, 'Missing pair decision.');
  const later = events.slice(index + 1);
  requireThat(!later.some(event => event.type === 'REVIEW_ROUND_STARTED' || event.type === 'JOB_STARTED' && event.payload.gates.includes('review')),
    'A review started after approval. Stop, split or redesign.');
  return later;
}

// These assessments live outside state.results. A new validation is
// evidence even when its input documents are byte-for-byte unchanged.
const assessments = new Set(['PLANNING_REVIEW_FAILED', 'PLANNING_REVIEW_STARTED', 'PLANNING_REVIEWED', 'SPEC_VALIDATED',
  'VALIDATION_FAILED', 'REVIEW_ADJUDICATED', 'TRIPWIRES_EVALUATED']);
export const planningChange = event => assessments.has(event.type)
  || event.type === 'WARREN_REVIEW_INTENT' && event.payload.kind === 'planning-review';
export const planningTip = events => events.findLast(planningChange)?.hash ?? null;

// Positive list for automatic carry. The results of every completed job
// are checked below. A new kind of evidence defaults to fresh consent.
function verificationStep({ type, payload }) {
  // Clearing the same park adds no authority. A new PARKED event changes
  // the pin and launch independently requires an active, unpaused goal.
  if (type === 'RESUMED') return payload.authority?.kind === 'human-confirmed';
  if (type === 'JOB_STARTED') return payload.gates.length === 1 && payload.gates[0] === 'verification';
  return ['JOB_OUTCOME_READY', 'JOB_FINISHED', 'ACTION_CLAIMED', 'ACTION_RELEASED', 'REPORTED', 'TRANSITION_RECORDED'].includes(type);
}

function refreshEligible(pins, added, verification, later) {
  return pins.refreshPolicy === REFRESH_POLICY && pins.verification && verification.hash === added.at(-1).hash
    && later.every(verificationStep);
}

// Legacy v2 grants pin only the result list. They may be replaced with
// observed consent but cannot acquire a new interpretation retroactively.
export async function pairEvidence(core, { state, events }, grant) {
  const { candidate, verification } = await pairVerification(core, state, events);
  const pins = grant.pair;
  const evidence = identity(state.results);
  if (pins.evidence === evidence) {
    requireThat(!pins.verification || pins.planning === planningTip(events) && pins.verification.hash === verification.hash,
      'The approved verification is no longer current. Run verification again.');
    return { verification };
  }
  const later = afterDecision(events, grant);
  const added = later.filter(event => event.type === 'JOB_FINISHED').flatMap(event => event.payload.results);
  requireThat(added.length && identity(state.results.slice(0, -added.length)) === pins.evidence
    && added.some(ref => ref.hash === verification.hash), 'Review evidence changed. Run fresh verification before replacing the unused approval.');
  const replace = { verification, replaces: grant.event };
  if (!refreshEligible(pins, added, verification, later)) return replace;
  const original = state.results.slice(0, -added.length).find(ref => ref.hash === pins.verification.hash);
  try {
    if (original && await equivalentPasses(core, state, candidate, [original, ...added]))
      return { verification, refresh: { policy: REFRESH_POLICY, previous: pins.verification, verification, evidence } };
  } catch { /* Lost or inapplicable prior proof cannot authorize an automatic refresh. */ }
  return replace;
}
