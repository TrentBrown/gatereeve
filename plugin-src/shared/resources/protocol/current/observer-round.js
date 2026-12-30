import { decisionHas } from './contracts.js';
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
    snapshots.set(hash, {
      optionalGates: policy.optionalGates,
      introducedGates,
      selection: policy.selection,
    });
  }
  return snapshots;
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
export function roundAuthority(ctx, entry, rev, ref) {
  const { state, events, policies, liveCheck } = ctx;
  const hash = ref?.hash;
  const closed = Boolean(entry.closed);
  const current = !closed && hash && hash === state.candidate?.hash && entry.revisions.at(-1) === rev;
  const policy = current ? null : (policies.get(rev.event) ?? policies.get(entry.closed?.event));
  if (current && liveCheck !== undefined) {
    return { closed, policy, ...liveOutcomes(liveCheck, hash) };
  }
  const window = revisionWindow(events, entry, rev, hash);
  return {
    closed,
    policy,
    evidenceEnd: current ? undefined : window.at(-1)?.sequence,
    outcomes: recordedAcceptance(current && !window.length ? events : window, hash),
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
  if (!current && !snapshot) {
    r.required = confirmed.length ? [...new Set(confirmed)] : required;
    return;
  }
  r.required = required;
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
