import { qualifyingDecisions } from '../../../plugin-src/shared/resources/protocol/current/authorization.js';
import { goalStatus, agentDecisions } from '../../../plugin-src/shared/resources/protocol/current/goal.js';
import {
  followUpRecords,
  followUpSummary,
} from '../../../plugin-src/shared/resources/protocol/current/follow-ups.js';
import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import { safe } from './evidence.js';
function current(s, x) {
  const d = x.decision;
  const target = {
    'approve-spec': s.specValidation?.spec?.hash,
    accept: s.candidate?.hash,
    'authorize-merge': s.candidate?.hash,
  }[d.kind];
  if (target && target !== d.subject) return false;
  if (s.decisions.some((y) => (y.kind === d.kind || y.actions?.includes(d.kind)) && y.subject === d.subject))
    return false;
  return !s.closure && s.phase !== 'COMPLETE';
}
function reviews(s) {
  return (s.publications || [])
    .filter((p) => p.candidate === s.candidate?.hash)
    .map((pub) => ({
      text: 'Review PR #' + pub.number,
      blocking: false,
      url:
        /^[\w.-]+\/[\w.-]+$/.test(pub.ownerRepo) && Number.isInteger(pub.number)
          ? `https://github.com/${pub.ownerRepo}/pull/${pub.number}`
          : null,
    }));
}
export function requestsFor(s, merged = false, ready = false) {
  const requests = [];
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
  const pending = new Map(s.pendingDecisions.map((x) => [x.decision.kind, x]));
  for (const x of pending.values())
    if (current(s, x))
      requests.push({
        blocking: true,
        text:
          'Decision · ' + safe(x.decision.kind) + ' · ' + (safe(x.decision.reason) || 'Interrupted decision'),
      });
  if (ready && !merged && !s.closure) requests.push(...reviews(s));
  return requests;
}
export async function isReady(core, s, live) {
  if (!live || !s.goalReady) return false;
  try {
    const acceptance = await core.check('acceptance', s);
    const decisions = await agentDecisions(core.context.featureHome, s);
    return (
      goalStatus(s, [acceptance], decisions, followUpSummary(await followUpRecords(core)))?.terminal ===
      'ready-pr'
    );
  } catch {
    return false;
  }
}
export async function handoffFor(core, s, candidate, { merge, ready, live }) {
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
    s.phase === 'COMPLETE' ? 'Recorded closure' : 'Closure pending',
  ];
}
