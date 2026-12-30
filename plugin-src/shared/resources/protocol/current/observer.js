// Read model only. A displayed edge cannot authorize or dispatch an operation.
import { CONTRACT, GATES, PHASES } from './contracts.js';
import { outsideMerges } from './outside-merge.js';
import { requiredGate, project, specificationPhase, decisionDestination } from './core.js';

const transitions = [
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
function pathFor(state, events) {
  const path = ['DESIGNING'];
  if (events.length)
    project(events, undefined, (phase) => {
      if (phase !== path.at(-1)) path.push(phase);
    });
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
  'authorize-standing': 'Requires current implementation authority in an active run.',
  'revoke-standing': 'Record a revocation against the applicable standing grant.',
  'run.pause': 'Pause on a recorded instruction. Retain the prior phase.',
  'run.continue': 'Resume only the recorded suspended phase.',
  'goal.park': 'Hold for a human decision with recorded blockers.',
  'run.set-dial': 'Raising rigor retires brief authority and requires full planning.',
  'slice.integrate': 'An authorized local slice leaves the final feature open.',
};

function activeEdge(id, from, state) {
  if (state.paused || state.park) return false;
  if (id === 'light' && state.dials.rigor.value !== 'light') return false;
  return from === state.phase || (state.goalReady && from === 'Ready PR');
}
function edge(row, state, checks) {
  const [id, from, to, label, rule] = row;
  const check = checks.find((c) => c.name === rule);
  const current = activeEdge(id, from, state);
  const result = rule === 'run.continue' ? resumeEdge(row, state) : current ? check : null;
  const status = !result ? 'Unknown' : result.allowed ? 'Permitted' : 'Blocked';
  const conditions = result
    ? [
        ...(result.missing || []).map((s) => 'Required · ' + s),
        ...(result.allowed ? ['Core confirms the evaluated conditions.'] : []),
        ...(result.outcomes || []).map((x) =>
          [x.exception ? 'Exception' : x.satisfied ? 'Satisfied' : 'Missing', x.id, x.outcome].join(' · '),
        ),
      ]
    : [current ? 'No read-only evaluation available.' : 'Outside the current phase.'];

  conditions.unshift(guidance[rule] || label);
  return { id, from, to, label, rule, status, conditions };
}
function conditional(p) {
  if (p === 'DESIGNING') return [];
  const rows = [
    [
      p === 'SPECIFYING' ? 'spec' : 'spec-' + p,
      p,
      specificationPhase(p),
      'Validate specification',
      'spec.validate',
    ],
  ];
  for (const resume of [false, true]) {
    const to = decisionDestination(p, { kind: 'amend', actions: resume ? ['authorize-implementation'] : [] });
    rows.push([
      (resume ? 'renew-amend-' : 'amend-') + p,
      p,
      to,
      resume ? 'Amend and authorize implementation' : 'Amend requirements',
      'amend',
    ]);
  }
  return rows;
}
function resumeEdge(row, state) {
  const [, from, to] = row;
  const destination = state.goalReady ? 'Ready PR' : state.phase;
  const here = state.park ? 'Parked' : state.paused ? 'Paused' : state.phase;
  if (from !== here) return null;
  return {
    allowed: to === destination,
    missing: to === destination ? [] : ['Resume returns to ' + destination],
  };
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
    ...conditional(p),
    ['outside-' + p, p, 'COMPLETE', 'Confirmed outside delivery', 'integration.reconcile'],
    ['revoke-' + p, p, p, 'Revoke standing authority', 'revoke-standing'],
    ['standing-' + p, p, p, 'Grant standing authority', 'authorize-standing'],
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
  const selected = state?.reviewerSelection?.selection?.reviewers || [];
  return GATES.map((g) => {
    const required = state && requiredGate(state, g);
    return {
      name: g.id,
      at: g.at,
      provider: 'Built in · ' + (g.role || 'supplemental'),
      config:
        g.id === 'review'
          ? selected
              .map((r) => [r.provider, r.model, r.reasoningEffort].filter(Boolean).join(' · '))
              .join(' / ') || 'No reviewer selection observed'
          : undefined,
      version: CONTRACT,
      purpose: g.label,
      status: !state ? 'Built in' : required ? 'Required' : g.supplemental ? 'Supplemental' : 'Inactive',
      reason: required
        ? 'Required at ' + g.at
        : g.supplemental
          ? 'Optional evidence'
          : state
            ? 'Outside this run’s selected obligations'
            : 'Select a project for applicability',
      requires: ['spec', 'judge', 'review'].includes(g.id) ? 'Verification evidence' : null,
      suggest: ['code-health', 'dependency-scan'].includes(g.id) ? 'Before independent review' : null,
    };
  });
}
export function finalMerge(state, candidate) {
  const external = outsideMerges(state);
  if (!state.candidate && state.closure?.kind === 'outside-merge') return state.closure.event;
  if (external.some((x) => !['equal', 'contains'].includes(x.candidateHead))) return null;
  if (!state.candidate || candidate?.scope !== 'FEATURE' || !candidate.repositories?.length) return null;
  const aliases = candidate.repositories.map((r) => r.alias);
  if (
    !aliases.every((a) => {
      const row = state.integrations[a];
      return (
        external.some((x) => x.repository === a) ||
        (row?.candidate?.hash === state.candidate.hash && row.hostedChecks)
      );
    })
  )
    return null;
  return state.candidate.hash;
}
