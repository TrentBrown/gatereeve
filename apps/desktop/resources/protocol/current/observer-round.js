import { autonomousValue, decisionHas, identity } from './contracts.js';
import { projectCodeHealth } from './code-health.js';
import { catalogFor } from './observer.js';

// Replay the gate policy in journal order. The last slice can already be
// closed when the operator opts out, changes reviewers or amends the plan.
export function policyTimeline(events) {
  const first = events[0];
  const snapshots = new Map();
  if (first?.type !== 'STARTED') return snapshots;
  const { codeHealth, optionalGates, introducedGates } = first.payload;
  const policy = {
    optionalGates,
    introducedGates,
    codeHealth: codeHealth ? { ...codeHealth, approvals: [] } : null,
  };
  for (const { type, payload, hash } of events) {
    if (type === 'DECIDED') projectCodeHealth(policy, payload, hash);
    if (type === 'REVIEWERS_SELECTED') policy.selection = hash;
    if (type === 'STARTED') policy.grant = grantFor(first.payload.dials?.autonomy, hash);
    if (type === 'DIAL_SET' && payload.dial === 'autonomy') policy.grant = grantFor(payload, hash);
    snapshots.set(hash, {
      grant: policy.grant,
      optionalGates: policy.optionalGates,
      introducedGates,
      selection: policy.selection,
    });
  }
  return snapshots;
}

function grantFor(dial, event) {
  return autonomousValue(dial?.value) && dial.mandate ? { event, mandate: identity(dial.mandate) } : null;
}
function waiverFacts(d) {
  return (d.gates || [])
    .filter((id) => d.observed?.[id]?.waived === true)
    .map((id) => ({
      id,
      required: true,
      exception: true,
      satisfied: true,
      outcome: d.observed[id].outcome,
      reason: d.observed[id].reason,
    }));
}

// A direct acceptance can consume a waiver without ever emitting MILESTONE.
// A standalone waiver alone is not evidence that the revision was accepted.
export function recordedAcceptance(events, hash) {
  if (!hash) return [];
  const waivers = new Map();
  let proof = [];
  for (const { type, payload: p } of events) {
    if (type === 'MILESTONE' && p.name === 'acceptance' && p.candidate?.hash === hash)
      proof = p.outcomes || [];
    if (type !== 'DECIDED') continue;
    if (p.kind === 'amend') {
      waivers.clear();
      proof = [];
      continue;
    }
    if (p.subject !== hash) continue;
    if (decisionHas(p, 'waive')) for (const q of waiverFacts(p)) waivers.set(q.id, q);
    if (decisionHas(p, 'accept')) proof = [...proof.filter((x) => !waivers.has(x.id)), ...waivers.values()];
  }
  return proof;
}

function liveOutcomes(check, hash) {
  if (check?.candidate?.hash !== hash) return { outcomes: [], qualified: false };
  return { outcomes: check.outcomes ?? [], qualified: check.allowed === true };
}
export function authorityChange({ type, payload }) {
  return (
    type === 'CANDIDATE' ||
    (type === 'DECIDED' && payload.kind === 'amend') ||
    (type === 'DIAL_SET' &&
      payload.dial === 'rigor' &&
      payload.previous === 'light' &&
      payload.value === 'full')
  );
}
// Gate selection belongs to the charge. Decisions may arrive after review,
// but only until the candidate, authority, round or scope changes.
function revisionWindow(events, entry, rev, hash) {
  const anchor = events.findIndex((e) => e.hash && e.hash === rev.event);
  if (anchor < 0) return [];
  let start = anchor;
  while (start > 0 && events[start].type !== 'CANDIDATE') start--;
  if (events[start].type === 'CANDIDATE' && events[start].payload.hash !== hash) return [];
  const next = entry.revisions[entry.revisions.indexOf(rev) + 1]?.event;
  let end = anchor + 1;
  while (end < events.length) {
    const event = events[end];
    if (authorityChange(event)) break;
    if (event.hash && (event.hash === entry.closed?.event || event.hash === next)) break;
    end++;
  }
  return events.slice(start, end);
}
function pairMatches(d, lanes) {
  const results = d.reviews?.map((r) => r?.hash);
  if (results?.length !== 2 || new Set(results).size !== 2 || !results.every(Boolean)) return false;
  if (
    lanes.length !== 2 ||
    !results.every((h) => lanes.some((l) => l.trace === h && ['PASS', 'FAIL'].includes(l.status)))
  )
    return false;
  return d.pair === identity({ selection: d.selection, results });
}
// A direct publication need not have an acceptance milestone. Reconstruct
// only the narrow review decision. Never expose its free text or grant.
function recordedJudgment(events, hash, lanes, policy) {
  const decision = events.findLast((e) => e.type === 'REVIEW_ADJUDICATED');
  const d = decision?.payload;
  if (!decision?.hash || d.candidate?.hash !== hash || !policy?.grant || !policy.selection) return null;
  if (
    d.selection !== policy.selection ||
    d.grant !== policy.grant.event ||
    d.mandate !== policy.grant.mandate
  )
    return null;
  if (!pairMatches(d, lanes)) return null;
  return {
    id: 'review',
    required: true,
    satisfied: true,
    outcome: 'FAIL',
    reviewPair: d.pair,
    adjudication: { event: decision.hash, pair: d.pair },
  };
}
function retainedOutcomes(window, hash, lanes, policies, fallback) {
  const outcomes = recordedAcceptance(window.length ? window : fallback, hash);
  const judgment = recordedJudgment(window, hash, lanes, policies.get(window.at(-1)?.hash));
  return judgment && !outcomes.some((q) => q.id === 'review') ? [...outcomes, judgment] : outcomes;
}
export function roundAuthority(ctx, entry, rev, ref, lanes = []) {
  const { state, events, policies, liveCheck } = ctx;
  const hash = ref?.hash;
  const closed = Boolean(entry.closed);
  const current = !closed && hash && hash === state.candidate?.hash && entry.revisions.at(-1) === rev;
  const policy = current ? null : (policies.get(rev.event) ?? policies.get(entry.closed?.event));
  if (current && liveCheck !== undefined) {
    return { closed, policy, ...liveOutcomes(liveCheck, hash) };
  }
  const window = revisionWindow(events, entry, rev, hash);
  const outcomes = retainedOutcomes(window, hash, lanes, policies, current ? events : []);
  return {
    closed,
    policy,
    evidenceEnd: current ? undefined : window.at(-1)?.sequence,
    outcomes,
  };
}
export function bindObligations(r, state, current) {
  const gates = catalogFor(r.policy || state).filter((g) => g.at === 'acceptance');
  const required = gates
    .filter((g) => !['context', 'packet', 'review'].includes(g.name) && g.status === 'Required')
    .map((g) => g.name);
  const confirmed = r.checks.filter((c) => c.obligation === 'Required').map((c) => c.name);
  const snapshot = Boolean(r.policy);
  delete r.policy;
  const fallback = !current && !snapshot;
  r.required = fallback && confirmed.length ? [...new Set(confirmed)] : required;
  for (const check of r.checks) {
    if (r.required.includes(check.name) && check.required !== false) check.obligation = 'Required';
  }
  if (fallback) return;
  for (const gate of gates.filter((g) => g.status !== 'Required')) {
    const items = r.checks.filter((c) => c.name === gate.name);
    if (!items.length && gate.status === 'Inactive')
      r.checks.push({ name: gate.name, status: 'Inactive', output: gate.reason, required: false });
    for (const item of items) {
      item.required = false;
      item.obligation = gate.status;
    }
  }
}
