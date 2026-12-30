export { verdictFor } from '../../../plugin-src/shared/resources/protocol/current/observer-verdict.js';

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

export function loopLabel(r, verdict) {
  if (r.invalidated) return 'Superseded proof';
  if (verdict === 'Exception') return 'Accepted review exception';
  if (verdict === 'Adjudicated') return 'Adjudicated dissent';
  if (verdict === 'Blocked') return 'Repair and recheck';
  return verdict === 'PASS' ? 'Review cleared' : 'Evidence incomplete';
}
