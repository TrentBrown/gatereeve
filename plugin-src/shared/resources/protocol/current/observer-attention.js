import { autonomousValue } from './contracts.js';
import { deliveryBranches } from './authorization.js';
import { goalStatus, agentDecisions } from './goal.js';
import { followUpRecords, followUpSummary } from './follow-ups.js';
import { roundStatus } from './round-status.js';
// Internal projections contain retained text. Apply output policy at the transport boundary.
const text = (value) => (typeof value === 'string' ? value : '');
function current(s, x) {
  const d = x.decision;
  const target = {
    'approve-spec': s.specValidation?.spec?.hash,
    accept: s.candidate?.hash,
    waive: s.candidate?.hash,
    'authorize-merge': s.candidate?.hash,
  }[d.kind];
  if (target && target !== d.subject) return false;
  if (s.decisions.some((y) => covers(y, d))) return false;
  return !s.closure && s.phase !== 'COMPLETE';
}
function covers(y, d) {
  if (y.subject !== d.subject || !(y.kind === d.kind || y.actions?.includes(d.kind))) return false;
  return d.kind !== 'waive' || Boolean(d.gates?.length && d.gates.every((g) => y.gates?.includes(g)));
}
function pullLink({ ownerRepo, number }) {
  return /^[\w.-]+\/[\w.-]+$/.test(ownerRepo) && Number.isInteger(number) && number > 0
    ? `https://github.com/${ownerRepo}/pull/${number}`
    : null;
}
function withdrawn(events, x) {
  const match = events.findLast(
    ({ type, payload: p }) =>
      ['MERGE_BLOCKED', 'PUBLICATION_INVALIDATED', 'REVIEW_PUBLISHED'].includes(type) &&
      p.repository === x.repository &&
      (p.candidate?.hash || p.candidate) === x.candidate?.hash &&
      (p.number === x.number || type === 'REVIEW_PUBLISHED'),
  );
  return (
    match?.type === 'PUBLICATION_INVALIDATED' ||
    (match?.type === 'REVIEW_PUBLISHED' && match.payload.number !== x.number)
  );
}
function externalRequest(s, merged, events) {
  const x = s.externalBlocker;
  if (!x || merged || s.closure || s.phase === 'COMPLETE' || x.candidate?.hash !== s.candidate?.hash)
    return [];
  if (withdrawn(events, x)) return [];
  const reason = x.blocker === 'required-review' ? 'Required review' : 'Branch policy';
  return [{ text: reason + ' · PR #' + x.number, blocking: true, url: pullLink(x) }];
}
function reviews(s) {
  const latest = new Map();
  for (const pub of s.publications || [])
    if (pub.candidate === s.candidate?.hash) latest.set(pub.repository || pub.ownerRepo, pub);
  return [...latest.values()].map((pub) => ({
    text: 'Review PR #' + pub.number,
    blocking: false,
    url: pullLink(pub),
  }));
}
function active(s, ready, merged) {
  return !ready && !merged && !s.closure && !s.park && s.phase !== 'COMPLETE';
}
function agentAction(row) {
  if (row.pending && !row.exhausted) return true;
  if (row.repairResume && !row.prompt?.nextRound && !row.exhausted) return true;
  if (row.repairPause && !row.handBack && !row.prompt?.nextRound && row.recent?.at(-1)?.blocking === 0)
    return true;
  return false;
}
function roundRequests(s, budget) {
  const scopes = (budget ?? roundStatus(s, { goal: s.dials?.autonomy?.value === 'goal' })).scopes;
  return scopes.flatMap((row) => {
    if (agentAction(row)) return [];
    const waiting = row.continuation?.outcome === 'hand-back' && row.continuation.round > row.round;
    const message =
      row.prompt?.question ||
      row.repairPause ||
      row.handBack ||
      (row.exhausted || waiting ? 'Review decision required' : null);
    return message
      ? [{ blocking: true, text: text(row.scope + ' · Round ' + row.round + ' · ' + message) }]
      : [];
  });
}
export function attentionFor(s, { merged = false, ready = false, budget, events = [] } = {}) {
  const requests = externalRequest(s, merged, events);
  interruptions(s, requests);
  followUpRequests(s, requests, merged);
  if (active(s, ready, merged)) requests.push(...roundRequests(s, budget));
  pendingRequests(s, requests);
  if (!merged && !s.closure && s.goalReady)
    for (const req of reviews(s).filter((r) => !r.url || !requests.some((item) => item.url === r.url)))
      requests.push(
        ready
          ? req
          : { ...req, text: 'Last recorded · ' + req.text + ' · qualification unavailable', uncertain: true },
      );
  const gaps = [];
  if (s.followUps?.unavailable?.length) gaps.push('Follow-up records unavailable');
  if (budget === null) gaps.push('Review budget unavailable');
  requests.sort((a, b) => Number(b.blocking) - Number(a.blocking));
  return { requests, incomplete: gaps.join(' · ') };
}
export async function withFollowUps(core, s, events, candidate) {
  const records = await followUpRecords(core, events).catch(() => ({
    records: [],
    unavailable: ['Read failed'],
  }));
  const followUps = followUpSummary(records);
  const release =
    candidate?.scope === 'FEATURE' ||
    candidate?.repositories?.some(
      (repo) => !deliveryBranches(core.context.repositories.find((r) => r.alias === repo.alias)).distinct,
    );
  return { ...s, followUps, releaseTarget: release };
}
function completionRequests(s, requests) {
  const decisions = new Set(s.followUps?.openHigh);
  if (!autonomousValue(s.dials?.autonomy?.value))
    for (const id of s.followUps?.undecided || []) decisions.add(id);
  for (const id of decisions)
    requests.push({
      text: 'Follow-up · ' + text(id) + ' · Human decision required before completion',
      blocking: true,
    });
}
function followUpRequests(s, requests, merged) {
  if (s.closure || s.phase === 'COMPLETE') return;
  if (s.phase === 'INTEGRATED' && (merged || s.releaseTarget)) {
    completionRequests(s, requests);
    return;
  }
  if (merged) return;
  for (const id of s.followUps?.openHigh || []) {
    requests.push({
      text: 'High follow-up · ' + text(id) + ' · Human decision required before release',
      blocking: Boolean(s.releaseTarget || s.phase === 'INTEGRATED'),
    });
  }
}
export async function isReady(core, s, live) {
  if (!live || !s.goalReady || s.followUps?.unavailable?.length) return false;
  try {
    const acceptance = await core.check('acceptance', s);
    const decisions = await agentDecisions(core.context.featureHome, s, true);
    return goalStatus(s, [acceptance], decisions, s.followUps)?.terminal === 'ready-pr';
  } catch {
    return false;
  }
}
function pendingRequests(s, requests) {
  const pending = new Map(
    s.pendingDecisions.map((x) => [
      JSON.stringify([x.decision.kind, x.decision.gates, x.decision.subject]),
      x,
    ]),
  );
  for (const x of pending.values())
    if (current(s, x))
      requests.push({
        blocking: true,
        text:
          'Decision · ' +
          text([x.decision.kind, ...(x.decision.gates || [])].join(' · ')) +
          ' · ' +
          (text(x.decision.reason) || 'Interrupted decision'),
      });
}

function interruptions(s, requests) {
  if (s.park)
    requests.push({
      blocking: true,
      text: [
        text(s.park.record?.question) || 'Resolve parked workflow',
        ...(s.park.blockers || []).map((x) => text(x)),
      ].join(' · '),
    });
  if (s.handBack)
    requests.push({ blocking: true, text: text(s.handBack.reason) || 'Workflow handed back to operator' });
}
