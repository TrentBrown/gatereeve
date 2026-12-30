import { project } from './core.js';
export const transitions = [
  ['published-exit', 'Ready PR', 'COMPLETE', 'Confirmed outside delivery', 'integration.reconcile'],
  ['withdraw', 'Ready PR', 'IMPLEMENTING', 'Publication withdrawn', 'publication.invalidated'],
  ['withdraw-accepted', 'Ready PR', 'ACCEPTING', 'Return to acceptance', 'publication.invalidated'],
  ['ready-pause', 'Ready PR', 'Paused', 'Pause published work', 'run.pause'],
  ['ready-park', 'Ready PR', 'Parked', 'Park published work', 'goal.park'],
  ['ready-resume', 'Paused', 'Ready PR', 'Return to published work', 'run.continue'],
  ['ready-resume-park', 'Parked', 'Ready PR', 'Resume published work', 'run.continue'],
  ['design', 'DESIGNING', 'SPECIFYING', 'Approve design', 'approve-design'],
  ['observe-pinned', 'IMPLEMENTING', 'INTEGRATED', 'Verify pinned integration', 'integration.observe'],
  ['observe-more', 'INTEGRATED', 'INTEGRATED', 'Verify next integration', 'integration.observe'],
  ['renew-after-handback', 'ACCEPTING', 'IMPLEMENTING', 'Renew after handback', 'authorize-implementation'],
  ['approval', 'PLANNING', 'PLANNING', 'Approve specification', 'approve-spec'],
  ['implementation', 'PLANNING', 'IMPLEMENTING', 'Authorize implementation', 'implementation'],
  ['light', 'DESIGNING', 'IMPLEMENTING', 'Authorize brief', 'implementation'],
  ['repair', 'IMPLEMENTING', 'IMPLEMENTING', 'Repair and review', 'candidate.prepare'],
  ['acceptance', 'IMPLEMENTING', 'ACCEPTING', 'Qualify for acceptance', 'acceptance'],
  ['requalify', 'ACCEPTING', 'ACCEPTING', 'Requalify acceptance', 'acceptance'],
  ['direct-merge', 'IMPLEMENTING', 'INTEGRATED', 'Integrate qualified revision', 'merge'],
  ['direct-local', 'IMPLEMENTING', 'INTEGRATED', 'Checkpoint qualified local slice', 'slice.integrate'],
  ['merge', 'ACCEPTING', 'INTEGRATED', 'Integrate approved revision', 'merge'],
  ['completion', 'INTEGRATED', 'COMPLETE', 'Record completion', 'completion'],
  ['slice', 'INTEGRATED', 'IMPLEMENTING', 'Next delivery slice', 'candidate.prepare'],
  ['rework', 'ACCEPTING', 'IMPLEMENTING', 'Replace candidate', 'candidate.prepare'],
  ['direct-handoff', 'IMPLEMENTING', 'Ready PR', 'Publish qualified review', 'review.publish'],
  ['handoff', 'ACCEPTING', 'Ready PR', 'Hand off to operator', 'review.publish'],

  ['recheck', 'SPECIFYING', 'SPECIFYING', 'Change design approval', 'approve-design'],
  ['replan', 'PLANNING', 'SPECIFYING', 'Revise the design', 'approve-design'],
  ['renew', 'IMPLEMENTING', 'IMPLEMENTING', 'Renew implementation authority', 'authorize-implementation'],
  ['next-merge', 'INTEGRATED', 'INTEGRATED', 'Integrate another repository', 'merge'],
  ['observe', 'ACCEPTING', 'INTEGRATED', 'Verify integrated content', 'integration.observe'],
  ['local', 'ACCEPTING', 'INTEGRATED', 'Record local slice', 'slice.integrate'],
];

// Journal changes which lack a prospective rule are still inspectable.
// A historical observation can never be used to claim present authority.
export function observedPath(events, rows) {
  const path = ['DESIGNING'];
  const seen = new Set(rows.map(([, from, to]) => from + '>' + to));
  const observed = [];
  let index = 0;
  if (events.length)
    project(events, undefined, (phase) => {
      const event = events[++index];
      const from = path.at(-1);
      if (from === phase) return;
      path.push(phase);
      const pair = from + '>' + phase;
      if (seen.has(pair)) return;
      seen.add(pair);
      observed.push({
        id: 'observed-' + index,
        from,
        to: phase,
        label: 'Recorded transition',
        rule: event.type,
        status: 'Unknown',
        conditions: ['Observed at event ' + (event.sequence ?? index + 1) + ' · no current evaluation'],
      });
    });
  return { path, observed };
}
