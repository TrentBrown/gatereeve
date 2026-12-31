import { project, readinessEvents } from './core.js';
// An event can retire the ready summary without withdrawing the publication.
// Separate phase changes from events that simply reveal the underlying phase.
const changes = {
  CANDIDATE: ['IMPLEMENTING', 'Replace candidate', 'candidate.prepare'],
  INTEGRATED: ['INTEGRATED', 'Verify integration', 'integration.observe'],
  OUTSIDE_MERGE_RECORDED: ['COMPLETE', 'Confirmed outside delivery', 'integration.reconcile'],
};
const returns = {
  DECIDED: ['Record another decision', 'DECIDED'],
  FOLLOW_UP_RECORDED: ['Record follow-up', 'FOLLOW_UP_RECORDED'],
  FOLLOW_UP_DECIDED: ['Decide follow-up', 'followup.decide'],
  SPEC_VALIDATED: ['Validate specification', 'spec.validate'],
  REVIEWERS_SELECTED: ['Change reviewer selection', 'review.select'],
  REVIEW_ROUND_STARTED: ['Start another review', 'review.execute'],
  BOUNDARY_REVIEWED: ['Record paired review', 'BOUNDARY_REVIEWED'],
  REVIEW_ADJUDICATED: ['Adjudicate review', 'review.adjudicate'],
  JOB_FINISHED: ['Record new gate evidence', 'JOB_FINISHED'],
  DIAL_SET: ['Change a dial without raising rigor', 'run.set-dial'],
  STEERS_OBSERVED: ['Observe steering', 'steer.observe'],
  STEER_ASSESSED: ['Assess steering', 'steer.assess'],
};
const decisions = [
  ['Accept revision', 'accept'],
  ['Authorize merge', 'authorize-merge'],
  ['Record exception', 'waive'],
  ['Grant standing authority', 'authorize-standing'],
  ['Revoke standing authority', 'revoke-standing'],
];
function returnRows(phase) {
  const rows = readinessEvents
    .filter((type) => !changes[type])
    .map((type) => returns[type] || ['Updated evidence', type]);
  rows.push(['Record partial outside delivery', 'integration.reconcile']);
  return [...rows, ...decisions].map(([label, rule]) => [
    'ready-' + phase + '-' + rule,
    'Ready PR',
    phase,
    label,
    rule,
  ]);
}
export function readinessRows(state) {
  const origins = state.goalReady ? [state.phase] : ['IMPLEMENTING', 'ACCEPTING'];
  return origins.flatMap(returnRows);
}
export const transitions = [
  ['ready-rigor', 'Ready PR', 'DESIGNING', 'Raise rigor and replan', 'run.set-dial'],
  ['ready-renew', 'Ready PR', 'IMPLEMENTING', 'Renew implementation authority', 'authorize-implementation'],
  ['ready-merge', 'Ready PR', 'INTEGRATED', 'Integrate approved revision', 'merge'],
  ...Object.entries(changes).map(([type, details]) => ['ready-' + type, 'Ready PR', ...details]),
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
  // Present the standard merge first. Only the last merge following
  // an external delivery can also be a completion transition.
  ...['Ready PR', 'IMPLEMENTING', 'ACCEPTING', 'INTEGRATED'].map((phase) => [
    'mixed-delivery-' + phase,
    phase,
    'COMPLETE',
    'Merge the last release after an outside merge',
    'merge',
  ]),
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
      const keepCause =
        from === 'Ready PR' ||
        from === 'Parked' ||
        event.type === 'OUTSIDE_MERGE_RECORDED' ||
        (event.type === 'INTEGRATED' && phase === 'COMPLETE');
      if (!keepCause && seen.has(pair)) return;
      seen.add(pair);
      observed.push({
        id: 'observed-' + index,
        from,
        to: phase,
        label: keepCause ? 'Recorded exit · ' + recordedCause(event) : 'Recorded transition',
        rule: keepCause ? recordedCause(event) : event.type,
        status: 'Unknown',
        conditions: ['Observed at event ' + (event.sequence ?? index + 1) + ' · no current evaluation'],
      });
    });
  return { path, observed };
}

function recordedCause({ type, payload }) {
  if (type !== 'DECIDED') return type;
  const kinds = [
    ...decisions.map(([, kind]) => kind),
    'authorize-implementation',
    'amend',
    'approve-design',
    'opt-out-code-health',
    'review-rounds',
  ];
  return kinds.includes(payload.kind) ? 'DECIDED · ' + payload.kind : 'DECIDED';
}

export function describeEdge([id, from, to, label, rule], conditions, guidance) {
  conditions.unshift(from === 'Parked' && rule === 'run.set-dial' ? label : guidance[rule] || label);
  if (id.startsWith('mixed-delivery-'))
    conditions[0] =
      label +
      '. All repositories must have merged into their release branches. This closes the run as outside delivery.';
  if (id.startsWith('ready-' + to + '-'))
    conditions[0] = label + '. Clears readiness and returns to the underlying ' + to + ' phase.';
  if (from === 'Ready PR' && ['accept', 'authorize-merge'].includes(rule))
    conditions.push('The published review is retained.');
}
