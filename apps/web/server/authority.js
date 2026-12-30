import {
  qualifyingDecisions,
  deliveryBranches,
} from '../../../plugin-src/shared/resources/protocol/current/authorization.js';
import { goalStatus, agentDecisions } from '../../../plugin-src/shared/resources/protocol/current/goal.js';
import {
  followUpRecords,
  followUpSummary,
} from '../../../plugin-src/shared/resources/protocol/current/follow-ups.js';
import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import { roundStatus } from '../../../plugin-src/shared/resources/protocol/current/round-status.js';
import { safe } from './evidence.js';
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
      ? [{ blocking: true, text: safe(row.scope + ' · Round ' + row.round + ' · ' + message) }]
      : [];
  });
}
export function requestsFor(s, merged = false, ready = false, budget, events = []) {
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
  return requests;
}
export async function withFollowUps(core, s, events, candidate) {
  const followUps = followUpSummary(await followUpRecords(core, events));
  const release =
    candidate?.scope === 'FEATURE' ||
    candidate?.repositories?.some(
      (repo) => !deliveryBranches(core.context.repositories.find((r) => r.alias === repo.alias)).distinct,
    );
  return { ...s, followUps, releaseTarget: release };
}
function followUpRequests(s, requests, merged) {
  if (merged || s.closure || s.phase === 'COMPLETE') return;
  for (const id of s.followUps?.openHigh || []) {
    requests.push({
      text: 'High follow-up · ' + safe(id) + ' · Human decision required before release',
      blocking: Boolean(s.releaseTarget || s.phase === 'INTEGRATED'),
    });
  }
}
export async function isReady(core, s, live) {
  if (!live || !s.goalReady) return false;
  try {
    const acceptance = await core.check('acceptance', s);
    const decisions = await agentDecisions(core.context.featureHome, s, true);
    return goalStatus(s, [acceptance], decisions, s.followUps)?.terminal === 'ready-pr';
  } catch {
    return false;
  }
}
function releases(s, candidate, results) {
  const report = [...results.values()].findLast(
    (row) => row.gate === 'release' && row.candidate === s.candidate?.hash,
  );
  return (candidate?.repositories || []).map(({ alias }) => {
    const row = s.integrations[alias];
    const evidence = report?.observations?.find((o) => o.repository === alias);
    const policy = row?.releasePolicy || evidence?.policy;
    return [
      safe(alias),
      safe(policy?.mode) || 'Release policy unknown',
      safe(evidence?.outcome) || 'No retained release outcome',
    ].join(' · ');
  });
}
export async function handoffFor(core, s, candidate, { merge, ready, live, results }) {
  const grants =
    live && candidate
      ? await qualifyingDecisions(core, s, 'authorize-merge', s.candidate.hash, candidate).catch(() => [])
      : [];
  const obligations = catalogFor(s)
    .filter((g) => ['finalization', 'release', 'retention'].includes(g.name))
    .map((g) => g.name + ' · ' + g.status);
  return [
    ready ? 'Independent review published and qualified' : 'Readiness unconfirmed',
    grants.length ? 'Merge authority recorded' : 'No confirmed current merge authority',
    merge
      ? s.closure
        ? 'Merged outside GateReeve'
        : 'Final integration observed'
      : 'Final merge unconfirmed',
    ...obligations,
    ...releases(s, candidate, results),
    s.phase === 'COMPLETE' ? 'Recorded closure' : 'Closure pending',
  ];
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
          safe([x.decision.kind, ...(x.decision.gates || [])].join(' · ')) +
          ' · ' +
          (safe(x.decision.reason) || 'Interrupted decision'),
      });
}

function interruptions(s, requests) {
  if (s.park)
    requests.push({
      blocking: true,
      text: [
        safe(s.park.record?.question) || 'Resolve parked workflow',
        ...(s.park.blockers || []).map((x) => safe(x)),
      ].join(' · '),
    });
  if (s.handBack)
    requests.push({ blocking: true, text: safe(s.handBack.reason) || 'Workflow handed back to operator' });
}
