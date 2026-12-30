import { bad } from './ui.js';

export function laneCount(lane) {
  const items = lane.items;
  if (
    !items ||
    !['PASS', 'FAIL'].includes(lane.status) ||
    items.some((x) => x.uncertain || typeof x.blocking !== 'boolean')
  )
    return 'unknown blockers';
  const count = items.filter((x) => x.blocking).length;
  if (!count && lane.status === 'FAIL') return 'unknown blockers';
  return count + (count === 1 ? ' blocker' : ' blockers');
}

function passingPair(r) {
  return r.count === 0 && r.lanes.length === 2 && r.lanes.every((l) => l.status === 'PASS');
}
function qualifiedChecks(r, latest) {
  return (
    latest.length > 0 &&
    (r.required || []).every((name) => latest.some((c) => c.name === name)) &&
    latest.every((c) => ['PASS', 'Reused', 'Accepted exception', 'Inactive'].includes(c.status))
  );
}

export function verdictFor(r) {
  const required = r.checks.filter((c) => !c.historical && c.required !== false);
  const latest = [...new Map(required.map((c) => [c.name + '@' + (c.repo || ''), c])).values()];
  const failed = latest.find((c) => bad(c.status));
  const current = r.qualified !== false && !r.pending && !r.invalidated;
  const exception = current && latest.some((c) => c.name === 'review' && c.status === 'Accepted exception');
  const blocked = Boolean(failed || (!exception && (r.count > 0 || r.lanes.some((l) => bad(l.status)))));
  const cleared = current && (exception || passingPair(r)) && qualifiedChecks(r, latest);
  const verdict = blocked ? 'Blocked' : !cleared ? 'Unknown' : exception ? 'Exception' : 'PASS';
  return { failed, blocked, cleared, verdict };
}

export function loopLabel(r, verdict) {
  if (r.invalidated) return 'Superseded proof';
  if (verdict === 'Exception') return 'Accepted review exception';
  if (verdict === 'Blocked') return 'Repair and recheck';
  return verdict === 'PASS' ? 'Review cleared' : 'Evidence incomplete';
}
