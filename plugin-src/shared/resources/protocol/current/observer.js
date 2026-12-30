// Read model only. A displayed edge cannot authorize or dispatch an operation.
import { CONTRACT, GATES, PHASES } from './contracts.js';
import { countedMerge } from './outside-merge.js';
import { requiredGate } from './core.js';

const transitions = [
  ['design', 'DESIGNING', 'SPECIFYING', 'Approve design', 'approve-design'],
  ['spec', 'SPECIFYING', 'PLANNING', 'Validate specification', 'spec.validate'],
  ['approval', 'PLANNING', 'PLANNING', 'Approve specification', 'approve-spec'],
  ['implementation', 'PLANNING', 'IMPLEMENTING', 'Authorize implementation', 'implementation'],
  ['light', 'DESIGNING', 'IMPLEMENTING', 'Authorize brief', 'implementation'],
  ['repair', 'IMPLEMENTING', 'IMPLEMENTING', 'Repair and review', 'candidate.prepare'],
  ['acceptance', 'IMPLEMENTING', 'ACCEPTING', 'Qualify for acceptance', 'acceptance'],
  ['merge', 'ACCEPTING', 'INTEGRATED', 'Integrate approved revision', 'merge'],
  ['completion', 'INTEGRATED', 'COMPLETE', 'Record completion', 'completion'],
  ['slice', 'INTEGRATED', 'IMPLEMENTING', 'Next delivery slice', 'candidate.prepare'],
  ['rework', 'ACCEPTING', 'IMPLEMENTING', 'Replace candidate', 'candidate.prepare'],
  ['handoff', 'ACCEPTING', 'Ready PR', 'Hand off to operator', 'review.publish'],
  ['revoke', 'ACCEPTING', 'ACCEPTING', 'Revoke standing authority', 'revoke-standing'],
  ['recheck', 'SPECIFYING', 'SPECIFYING', 'Change design approval', 'approve-design'],
  ['replan', 'PLANNING', 'SPECIFYING', 'Revise the design', 'approve-design'],
  ['renew', 'IMPLEMENTING', 'IMPLEMENTING', 'Renew implementation authority', 'authorize-implementation'],
  ['next-merge', 'INTEGRATED', 'INTEGRATED', 'Integrate another repository', 'merge'],
  ['local', 'ACCEPTING', 'INTEGRATED', 'Record local slice', 'integration.local'],
];
const eventsToPhase = {
  SPEC_VALIDATED: 'PLANNING',
  INTEGRATED: 'INTEGRATED',
  LOCAL_SLICE_INTEGRATED: 'INTEGRATED',
  PAUSED: 'Paused',
  PARKED: 'Parked',
  GOAL_READY: 'Ready PR',
};

function decisionPhase(v) {
  if (v.kind === 'approve-design' || v.kind === 'amend') return 'SPECIFYING';
  if (v.kind === 'authorize-implementation' || v.actions?.includes('authorize-implementation'))
    return 'IMPLEMENTING';
}
function nextPhase(e, state, path) {
  const v = e.payload;
  let next = eventsToPhase[e.type];

  if (e.type === 'DECIDED') return decisionPhase(v);
  if (e.type === 'MILESTONE') next = { acceptance: 'ACCEPTING', completion: 'COMPLETE' }[v.name];
  if (e.type === 'CANDIDATE') next = 'IMPLEMENTING';
  if (
    e.type === 'DIAL_SET' &&
    v.dial === 'rigor' &&
    v.previous === 'light' &&
    ['IMPLEMENTING', 'ACCEPTING', 'INTEGRATED'].includes(path.at(-1))
  )
    next = 'DESIGNING';
  if (e.type === 'OUTSIDE_MERGE_RECORDED' && state.closure?.event === e.hash) next = 'COMPLETE';

  return next;
}
function pathFor(state, events) {
  const path = ['DESIGNING'];
  let beforePause;
  for (const e of events) {
    let next = nextPhase(e, state, path);
    if (e.type === 'PAUSED' || e.type === 'PARKED') beforePause = path.at(-1);
    if (e.type === 'RESUMED') next = beforePause;
    if (next && next !== path.at(-1)) path.push(next);
  }
  const current = state.park
    ? 'Parked'
    : state.paused
      ? 'Paused'
      : state.goalReady
        ? 'Ready PR'
        : state.phase;
  if (path.at(-1) !== current) path.push(current);
  return path;
}

const guidance = {
  'approve-design': 'Human or delegated approval of the exact design. Changes can reopen specification.',
  'approve-spec': 'The validator must cover the approved design and this specification.',
  'authorize-implementation': 'The approval must bind the current planning documents.',
  implementation: 'Current commitments, validation and authority must agree. Light runs use a bound brief.',
  'spec.validate': 'Check specification against the approved design and retain validator evidence.',
  amend: 'Bind changed commitments, invalidate validation and qualify new authority.',
  'candidate.prepare': 'Pin a clean revision and its requirements. Recheck carried evidence.',
  acceptance: 'Requires current verification, review and all enabled obligations.',
  merge: 'Requires acceptance and current merge authority for the exact target.',
  'integration.reconcile':
    'External delivery requires recorded merge evidence for every required repository.',
  completion: 'Requires recorded final integration and retained closure evidence.',
  'review.publish': 'Publish qualified independent review evidence for the current final PR.',
  'revoke-standing': 'Record a revocation against the applicable standing grant.',
  'run.pause': 'Pause on a recorded instruction. Retain the prior phase.',
  'run.continue': 'Resume only the recorded suspended phase.',
  'goal.park': 'Hold for a human decision with recorded blockers.',
  'run.set-dial': 'Raising rigor retires brief authority and requires full planning.',
  'integration.local': 'An authorized local slice leaves the final feature open.',
};

function edge(row, state, checks) {
  const [id, from, to, label, rule] = row;
  const check = checks.find((c) => c.name === rule);
  const current =
    from === state.phase &&
    (id !== 'light' || state.dials.rigor.value === 'light') &&
    !state.paused &&
    !state.park;
  const result = current ? check : null;
  const status = !result ? 'Unknown' : result.allowed ? 'Permitted' : 'Blocked';
  const conditions = result
    ? [
        ...(result.missing || []).map((s) => 'Required · ' + s),
        ...(result.allowed ? ['Core confirms the current milestone.'] : []),
        ...(result.outcomes || []).map(
          (x) =>
            (x.exception ? 'Exception' : x.satisfied ? 'Satisfied' : 'Missing') +
            ' · ' +
            x.id +
            ' · ' +
            x.outcome,
        ),
      ]
    : [current ? 'No read-only evaluation available.' : 'Outside the current phase.'];

  conditions.unshift(guidance[rule] || label);
  return { id, from, to, label, rule, status, conditions };
}
export function transitionView(state, events, checks = []) {
  if (state.contract !== CONTRACT) return { path: [], edges: [], version: 'Unsupported model' };
  const branches = PHASES.filter((p) => p !== 'COMPLETE').flatMap((p) => [
    ['pause-' + p, p, 'Paused', 'Pause', 'run.pause'],
    ['resume-' + p, 'Paused', p, 'Resume prior phase', 'run.continue'],
    ['park-' + p, p, 'Parked', 'Hand back blocked work', 'goal.park'],
    ['resume-park-' + p, 'Parked', p, 'Resume parked effort', 'run.continue'],
    ...(['IMPLEMENTING', 'ACCEPTING', 'INTEGRATED'].includes(p)
      ? [['full-' + p, p, 'DESIGNING', 'Raise rigor', 'run.set-dial']]
      : []),
    ['amend-' + p, p, 'SPECIFYING', 'Amend requirements · recheck authority', 'amend'],
    ['outside-' + p, p, 'COMPLETE', 'Confirmed outside delivery', 'integration.reconcile'],
  ]);
  return {
    version: CONTRACT,
    authority: state.decisions
      .filter((x) => ['amend', 'waive', 'authorize-standing', 'revoke-standing'].includes(x.kind))
      .map((x) => x.kind),
    path: pathFor(state, events),
    edges: transitions.concat(branches).map((row) => edge(row, state, checks)),
  };
}
export function catalogFor(state) {
  return GATES.map((g) => {
    const required = state && requiredGate(state, g);
    return {
      name: g.id,
      provider: 'Built in · ' + g.role,
      version: CONTRACT,
      purpose: g.label,
      status: !state ? 'Installed' : required ? 'Required' : g.supplemental ? 'Supplemental' : 'Inactive',
      reason: required
        ? 'Required at ' + g.at
        : g.supplemental
          ? 'Optional evidence'
          : state
            ? 'Outside this run’s selected obligations'
            : 'Select a project for applicability',
      requires: g.id === 'review' ? 'Verification evidence' : null,
      suggest: ['code-health', 'dependency-scan'].includes(g.id) ? 'Before independent review' : null,
    };
  });
}
export function finalMerge(state, candidate) {
  if (state.closure?.kind === 'outside-merge') return state.closure.event;
  if (!state.candidate || candidate?.scope !== 'FEATURE' || !candidate.repositories?.length) return null;
  const aliases = candidate.repositories.map((r) => r.alias);
  if (!aliases.every((a) => countedMerge(state, a))) return null;
  return state.candidate.hash;
}
