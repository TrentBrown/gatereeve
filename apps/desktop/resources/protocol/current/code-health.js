// Code-health requirement (feature tb-code-health-step, spec AC3-AC5). Runs
// started under this policy carry the optional `code-health` gate by default;
// only a human can opt a run out. The core builds the wrapper command itself,
// so an agent can neither narrow its scope nor supply its own approvals.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authority, identity, requireThat, waiverFor } from './contracts.js';
import { contentIdentity } from './evidence.js';

export const CODE_HEALTH = 'code-health';
export const CODE_HEALTH_POLICY = 'code-health/1';
export const CODE_HEALTH_WRAPPER = fileURLToPath(new URL('../../code-health/cli.js', import.meta.url));
const HASH = /^sha256:[a-f0-9]{64}$/u;

// run.start: `codeHealth` is optional. Omitted means required; an opt-out
// needs an observed human instruction.
export function startCodeHealth(input) {
  if (input === undefined) return { record: { policy: CODE_HEALTH_POLICY, optOut: null }, enabled: true };
  requireThat(input && typeof input === 'object' && !Array.isArray(input)
    && Object.keys(input).every(key => ['optOut', 'authority'].includes(key)) && input.optOut === true,
  'codeHealth at run.start accepts only {optOut: true, authority}');
  return { record: { policy: CODE_HEALTH_POLICY, optOut: { at: 'run.start', authority: authority(input.authority) } }, enabled: false };
}

export const codeHealthRequired = state => state.optionalGates.includes(CODE_HEALTH);
export const optOutSubject = state => identity({ policy: CODE_HEALTH_POLICY, runId: state.runId, optOut: true });

// What status and the published summary show (spec AC4).
export function codeHealthStatus(state) {
  if (!state.codeHealth) return { policy: null, required: false, reason: 'This run started before the code-health policy' };
  return {
    policy: state.codeHealth.policy,
    required: codeHealthRequired(state),
    optOut: state.codeHealth.optOut,
    optOutSubject: state.codeHealth.optOut ? null : optOutSubject(state),
    approvals: state.codeHealth.approvals,
  };
}

export function projectCodeHealth(state, decision, event) {
  if (!state.codeHealth) return;
  if (decision.kind === 'opt-out-code-health') {
    state.optionalGates = state.optionalGates.filter(id => id !== CODE_HEALTH);
    state.codeHealth.optOut = { at: 'decision', event, authority: decision.authority, reason: decision.reason };
  }
  if (decision.kind === 'approve-code-health-config') state.codeHealth.approvals = [...new Set([...state.codeHealth.approvals, decision.subject])];
}

// Bind the two code-health decision kinds. Both need an observed human
// instruction; contracts.decision already refuses delegated and autonomous
// authority for these kinds.
export function bindCodeHealthDecision(state, value) {
  requireThat(state.codeHealth, 'This run predates the code-health policy');
  requireThat(value.authority?.kind === 'human-confirmed', `${value.kind} requires an observed human instruction`);
  if (value.kind === 'opt-out-code-health') {
    requireThat(!state.codeHealth.optOut, 'This run is already opted out of the code-health check');
    requireThat(value.subject === optOutSubject(state), `Opt-out subject must be ${optOutSubject(state)} (shown in status codeHealth.optOutSubject)`);
  } else {
    requireThat(HASH.test(value.subject), 'Approve the governed-change subject the code-health check reported');
  }
  return value;
}

// The core-built command: the agent's declaration only selects the check.
export function codeHealthCheck(check, pin, state, executable = process.execPath) {
  // No ciCheck mapping: hosted CI does not run the wrapper, so coverage comes
  // from a re-run on the identical tree in the final Verification (spec AC5).
  const { ciCheck, ...declared } = check;
  return {
    ...declared,
    command: executable,
    args: [CODE_HEALTH_WRAPPER, 'run', '--base', pin.target ?? pin.base, '--json',
      ...(state.codeHealth?.approvals ?? []).flatMap(subject => ['--approved', subject])],
  };
}

export const wrapperAvailable = () => existsSync(CODE_HEALTH_WRAPPER);

// A scoped human waiver of `code-health` for this exact candidate (spec AC3).
export async function codeHealthWaiver(core, state, candidate, outcome) {
  if (!state.decisions.some(item => (item.kind === 'waive' || (item.actions ?? []).includes('waive')) && item.gates?.includes(CODE_HEALTH))) return null;
  try {
    return waiverFor(state, CODE_HEALTH, state.candidate?.hash, contentIdentity(candidate), await core.waiverRisk(state, candidate, CODE_HEALTH), { outcome });
  } catch {
    return null;
  }
}

export async function receiptVerdict(store, receipt) {
  let record = null;
  try { record = JSON.parse((await store.get(receipt.stdout)).toString('utf8')); } catch { /* unreadable or not JSON */ }
  const verdict = ['PASS', 'FAIL', 'UNAVAILABLE'].includes(record?.verdict) ? record.verdict : 'UNAVAILABLE';
  const outcome = receipt.outcome === 'PASS' && verdict === 'PASS' ? 'PASS' : verdict === 'FAIL' ? 'FAIL' : 'UNAVAILABLE';
  const reasons = (record?.reasons ?? []).map(reason => reason.message.split('\n')[0]);
  const groups = (record?.groups ?? []).map(group => `${group.file} ${group.smell} ${group.base}→${group.head}`);
  const summary = outcome === 'PASS' ? 'code-health PASS: no new enforced smells relative to the merge base'
    : `code-health ${outcome}: ${[...groups, ...reasons].slice(0, 5).join('; ') || receipt.termination?.reason || 'no readable result'}`;
  return { outcome, summary, record };
}

// The code-health outcome of the Verification(s) a review consumed, or of the
// Verification acceptance accepted.
export async function consumedCodeHealth(store, verifications) {
  let latest = null;
  for (const ref of verifications ?? []) {
    try {
      const report = await store.json(ref);
      if (report.gate !== 'verification' || !report.runner) continue;
      for (const receipt of (await store.json(report.runner)).receipts ?? []) {
        if (receipt.purpose !== CODE_HEALTH) continue;
        const verdict = await receiptVerdict(store, receipt);
        if (verdict.outcome === 'PASS') return { ...verdict, receipt };
        latest = { ...verdict, receipt };
      }
    } catch { /* unreadable proof contributes nothing */ }
  }
  return latest ?? { outcome: 'UNAVAILABLE', summary: 'code-health: the consumed Verification has no code-health receipt; add a check with purpose "code-health" (the core runs it)', record: null };
}
