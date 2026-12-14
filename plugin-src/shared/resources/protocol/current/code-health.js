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
  // from a re-run on the identical tree in ordinary final Verification (spec AC5).
  // Warren post-reap finalization can reference its exact qualified original
  // receipt; no project sensor command may run on the credentialed host.
  const { ciCheck: _ciCheck, ...declared } = check;
  return {
    ...declared,
    command: executable,
    args: [CODE_HEALTH_WRAPPER, 'run', '--base', pin.target ?? pin.base, '--json',
      ...(state.codeHealth?.approvals ?? []).flatMap(subject => ['--approved', subject])],
  };
}

export const wrapperAvailable = () => existsSync(CODE_HEALTH_WRAPPER);

// A code-health receipt is recognized by the shape of the core-built command,
// not by this installation's absolute wrapper path, so the CLI, the plugin
// and the desktop app accept each other's receipts (S3-3). Execution always
// replaces a declared code-health check with that command, so no agent-built
// command can carry this purpose.
export const isWrapperReceipt = receipt => receipt?.purpose === CODE_HEALTH && Array.isArray(receipt.args)
  && /(?:^|[\\/])code-health[\\/]cli\.js$/u.test(receipt.args[0] ?? '') && receipt.args[1] === 'run';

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

const missingReceipt = alias => ({ outcome: 'UNAVAILABLE', record: null,
  summary: `code-health: the consumed Verification has no code-health receipt for repository ${alias}; add a check with purpose "code-health" for it (the core runs it)` });

// The code-health outcome of the Verification(s) a review consumed, or of the
// Verification acceptance accepted, for every candidate repository: one
// repository's PASS never hides another's failure or missing receipt (design
// §2, AC3; S3-1).
export async function consumedCodeHealth(store, verifications, aliases = []) {
  const byRepository = await codeHealthByRepository(store, verifications);
  const wanted = aliases.length ? aliases : [...byRepository.keys()];
  if (!wanted.length) return { outcome: 'UNAVAILABLE', summary: 'code-health: the consumed Verification has no code-health receipt; add a check with purpose "code-health" (the core runs it)', record: null, repositories: [] };
  const rows = wanted.map(alias => ({ alias, ...(byRepository.get(alias) ?? missingReceipt(alias)) }));
  const failing = rows.filter(row => row.outcome !== 'PASS');
  const label = row => (wanted.length > 1 ? `${row.alias}: ${row.summary}` : row.summary);
  const repositories = rows.map(({ alias, outcome }) => ({ alias, outcome }));
  if (!failing.length) {
    return { outcome: 'PASS', summary: wanted.length > 1 ? `code-health PASS in every repository (${wanted.join(', ')})` : rows[0].summary,
      record: rows[0].record, receipt: rows[0].receipt, repositories };
  }
  return { outcome: failing.some(row => row.outcome === 'FAIL') ? 'FAIL' : 'UNAVAILABLE', summary: failing.map(label).join('; '),
    record: failing[0].record, receipt: failing[0].receipt, repositories };
}

// Each repository's code-health verdict across the consumed Verifications; a
// PASS for a repository is kept once seen.
export async function codeHealthByRepository(store, verifications) {
  const byRepository = new Map();
  for (const ref of verifications ?? []) {
    for (const receipt of await verificationReceipts(store, ref)) {
      if (receipt.purpose !== CODE_HEALTH) continue;
      const verdict = { ...await receiptVerdict(store, receipt), receipt, ref };
      if (byRepository.get(receipt.repository)?.outcome !== 'PASS') byRepository.set(receipt.repository, verdict);
    }
  }
  return byRepository;
}

// A Verification's receipts; unreadable proof contributes nothing.
async function verificationReceipts(store, ref) {
  try {
    const report = await store.json(ref);
    if (report.gate !== 'verification' || !report.runner) return [];
    return (await store.json(report.runner)).receipts ?? [];
  } catch {
    return [];
  }
}

// Whether every code-health receipt of a Verification passed. A Verification
// whose code-health receipt did not is never reused, so installing a missing
// tool or retrying a crashed wrapper re-runs the check (CH-S3R1-03).
export async function codeHealthSettled(store, result) {
  if (result.gate !== 'verification' || !result.runner) return true;
  for (const receipt of (await store.json(result.runner)).receipts ?? []) {
    if (receipt.purpose === CODE_HEALTH && (await receiptVerdict(store, receipt)).outcome !== 'PASS') return false;
  }
  return true;
}
