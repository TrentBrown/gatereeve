// Delivery guidance chosen by the run's recorded state (issue #220).
//
// `status` and `next` name the delivery procedure for the pinned candidate and
// the command for its next step. The mode is never inferred by the agent:
// it comes from the recorded slice delivery policy, the candidate scope and
// the recorded Warren admission. Progress comes from recorded events and the
// local Git refs only; this module and its step modules make no network call.
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { contentIdentity } from './evidence.js';
import { boundaryScope } from './round-policy.js';
import { decisionHas, identity } from './contracts.js';
import { step, prepareRun, requirementStep, localSliceNext, managedNext, ciVerification } from './delivery-steps.js';
import { quote } from './delivery-render.js';
import { repairRun } from './delivery-prepare.js';
import { hostedNext } from './delivery-hosted.js';
import { countedMerge, closureText } from './outside-merge.js';
import { reportStatus, reportStep } from './report.js';
import { steerStep } from './steer-step.js';

export const DELIVERY_MODES = Object.freeze(['local-slice', 'hosted', 'warren-managed', 'unsupported']);
export const PROCEDURES = Object.freeze({
  'local-slice': 'delivery-local-slice.md',
  hosted: 'delivery-hosted.md',
  'warren-managed': 'delivery-warren-managed.md',
});
export const REQUIREMENTS = 'pr-boundary.md';
// The bootstrap's own Goal grant carries this operation prefix (warren-bootstrap.js).
export const BOOTSTRAP_GRANT_PREFIX = 'warren-goal-';
// Exact package-local files; an installation may omit commands/ (Desktop).
const RESOURCE_URLS = Object.freeze({
  'pr-boundary.md': new URL('../../commands/pr-boundary.md', import.meta.url),
  'delivery-local-slice.md': new URL('../../commands/delivery-local-slice.md', import.meta.url),
  'delivery-hosted.md': new URL('../../commands/delivery-hosted.md', import.meta.url),
  'delivery-warren-managed.md': new URL('../../commands/delivery-warren-managed.md', import.meta.url),
});
// Acceptance items that belong to hosted delivery rather than the boundary
// requirements (core.js checkObserved, hosted CI requirement).
const HOSTED_CI = [/^verification: this repository has hosted CI/u, /^verification: CI ran on /u];

async function resource(name) {
  const path = fileURLToPath(RESOURCE_URLS[name]);
  let absolutePath = null;
  try { await access(path); absolutePath = path; } catch { /* Not shipped here (the Desktop projection omits commands/). */ }
  return { id: name.replace(/\.md$/u, ''), path: `resources/commands/${name}`, absolutePath };
}

// The Warren admission recorded on the run: the binding written by
// `warren bootstrap` (WARREN_ADMITTED), or, for runs admitted before the
// binding existed, the bootstrap's own Goal grant.
export function recordedWarren(state, events = []) {
  if (state.warren) return { managedBy: 'binding', admissionId: state.warren.admissionId, workflowId: state.warren.workflowId };
  const grant = events.find(event => event.type === 'DIAL_SET' && event.payload?.dial === 'autonomy'
    && event.payload.value === 'goal' && String(event.operation?.id ?? '').startsWith(BOOTSTRAP_GRANT_PREFIX));
  return grant ? { managedBy: 'bootstrap-grant', admissionId: null, workflowId: null, grant: grant.hash } : null;
}
// The same derivation Warren admission uses (warren-lifecycle.js workflowAdmission).
export function workflowIdFor(issue) {
  const stable = issue?.stable;
  if (!stable?.tracker || stable.repositoryId === undefined || stable.issueId === undefined) return null;
  return `wf-${identity({ tracker: stable.tracker, repositoryId: stable.repositoryId, issueId: stable.issueId }).slice(7, 39)}`;
}

// The delivery mode for a candidate scope. Pure: recorded policy and admission only.
export function selectMode({ scope = null, sliceDelivery, managed, repositories = 1 }) {
  if (!scope) return { mode: null, reason: 'No candidate is pinned yet; delivery.procedures names the procedure for each scope.' };
  if (scope === 'SLICE' && sliceDelivery === 'local') return { mode: 'local-slice', reason: null };
  if (managed && scope === 'SLICE') return { mode: 'unsupported',
    reason: 'This Warren-managed run records hosted slice delivery. A managed workload cannot push or open slice PRs; prepare the whole FEATURE candidate and hand it off.' };
  if (managed && repositories !== 1) return { mode: 'unsupported',
    reason: 'Warren-managed delivery hands off the whole single-repository FEATURE; this candidate spans several repositories.' };
  return { mode: managed ? 'warren-managed' : 'hosted', reason: null };
}

function deliveryBasis(core, data, warren) {
  return { sliceDelivery: data.sliceDelivery === 'local' ? 'local' : 'hosted', managed: Boolean(warren), managedBy: warren?.managedBy ?? null,
    executable: Boolean(core.runtime.warrenCheckpoint && core.runtime.warrenReview), ...(warren ? { workflowId: warren.workflowId } : {}) };
}
function scopeProcedures(basis) {
  const named = scope => selectMode({ scope, sliceDelivery: basis.sliceDelivery, managed: basis.managed }).mode;
  return Object.fromEntries(['SLICE', 'FEATURE'].map(scope => [scope, PROCEDURES[named(scope)] ?? null]));
}
async function pinnedCandidate(core, data) {
  if (!data.candidate) return null;
  try { return await core.store.json(data.candidate); } catch { return null; }
}
async function procedureFor(mode, managed) {
  if (mode && mode !== 'unsupported') return resource(PROCEDURES[mode]);
  return mode === 'unsupported' && managed ? resource(PROCEDURES['warren-managed']) : null;
}
// A recorded local checkpoint, handoff or integration of every candidate
// repository is past the requirements (the live source check then no longer
// applies, for example after the merged branch is checked out or deleted).
function pastRequirements(mode, data, candidate) {
  const hash = data.candidate.hash;
  if (mode === 'local-slice') return (data.localSlices ?? []).some(item => item.candidate?.hash === hash);
  if (mode === 'warren-managed') return data.warrenHandoff?.candidate?.hash === hash;
  return candidate.repositories.every(repo => countedMerge(data, repo.alias));
}
function reviewStop(row) {
  return step('review-handback', row.handBack ?? row.prompt.question, null, { prompt: row.prompt, recent: row.recent });
}
function heldReview(row, candidate) {
  if (row?.recovery && row.recovery === contentIdentity(candidate)) return false;
  return row && (row.exhausted || row.handBack || row.prompt && !row.pending);
}
async function reviewOrCiStop(ctx, mode, missing) {
  const budget = ctx.state.rounds?.scopes.find(row => row.scope === boundaryScope(ctx.candidate));
  if (heldReview(budget, ctx.candidate) && missing.some(item => item.startsWith('review:')) && !pastRequirements(mode, ctx.state, ctx.candidate)) return reviewStop(budget);
  // A delivery whose repositories are all merged is past CI: a historical
  // failure no longer applies (review F4).
  if (mode === 'hosted' && !pastRequirements(mode, ctx.state, ctx.candidate)) {
    ctx.ci = await ciVerification(ctx.core, ctx.acceptance, ctx.candidate);
    if (ctx.ci.failed && budget?.exhausted) return reviewStop(budget);
    if (ctx.ci.failed) return step('ci-failed', 'Hosted CI failed on this candidate: fix locally as a new candidate, run one paired delta round on the fix, then push and rerun CI. For a failure attributed to a flaky job, record a rerun of hosted CI as a new ci Verification on the same head.',
      await repairRun(ctx));
  }
  return null;
}
async function nextStep(ctx, mode) {
  if (mode === 'unsupported') return step('unsupported', ctx.reason);
  const missing = (ctx.acceptance.missing ?? []).filter(item => !HOSTED_CI.some(pattern => pattern.test(item)));
  const stop = await reviewOrCiStop(ctx, mode, missing);
  if (stop) return stop;
  const outsideWorkload = mode === 'warren-managed' && !ctx.executable;
  // A repository merged outside (#199) is done, but the live candidate check
  // still reads its checkout: keep it at the pinned head while the others deliver.
  const moved = ctx.candidate.repositories.filter(repo => countedMerge(ctx.state, repo.alias) && missing.some(item => item.endsWith(`Source changed: ${repo.alias}`)));
  if (moved.length && !pastRequirements(mode, ctx.state, ctx.candidate)) return step('restore', `Repository ${moved.map(repo => repo.alias).join(', ')} was merged outside GateReeve and its checkout moved; check out the candidate head there so the remaining repositories can continue. If that head can no longer qualify (for example it was rebased before its exact-head CI), record the remaining merges with reconcile-merge too, or prepare a candidate of the remaining repositories.`,
    null, { commands: moved.map(repo => `git -C ${quote(ctx.core.context.repositories.find(item => item.alias === repo.alias).path)} checkout --detach ${repo.head}`) });
  if (missing.length && !pastRequirements(mode, ctx.state, ctx.candidate) && !outsideWorkload) return requirementStep(ctx, missing);
  if (mode === 'local-slice') return localSliceNext(ctx);
  return mode === 'warren-managed' ? managedNext(ctx) : hostedNext(ctx);
}

function recordedAdmission(data, events, issue) {
  const warren = recordedWarren(data, events);
  if (warren && !warren.workflowId) warren.workflowId = workflowIdFor(issue);
  return warren;
}
const acceptanceOf = data => (data.milestones ?? []).find(item => item.name === 'acceptance') ?? { allowed: false, missing: [] };

// delivery for the snapshot; null with no current run. Steer governance
// (#267) and report steps (#264) are layered over the delivery step.
export async function deliveryStatus(core, data, options = {}) {
  if (!data) return null;
  const result = await deliveryCore(core, data, options);
  const { events = [], entry, cwd } = options;
  const report = await reportStatus(core, data, { events, next: result.next, candidate: await pinnedCandidate(core, data), goal: data.goal });
  const next = (data.park || data.closure ? null : steerStep(data, { entry, cwd })) ?? result.next;
  return { ...result, report, next: reportStep(report, next, { entry, cwd }) };
}
function planningBlocked(row) {
  if (!row) return false;
  if (row.handBack && !row.exhausted) return true;
  if (row.exhausted) return row.planningOutcome !== 'PASS' || row.attempts.next >= row.attempts.limit;
  // A final reservation offers recovery of one revision, never preparation.
  if (row.recovery && row.pending && row.prompt) return true;
  return row.prompt && !row.pending && (row.planningOutcome !== 'PASS' || row.continuation?.outcome === 'hand-back');
}
function planningActivity({ type, payload }) {
  if (type === 'PLANNING_REVIEWED' || type === 'WARREN_REVIEW_INTENT' && payload.kind === 'planning-review') return `planning:${payload.artifact}`;
  if (type === 'OBSERVATION') return 'planning:' + /^Planning review (?:repair )?attempt \((design|brief|spec)\)/u.exec(payload.reason)?.[1];
  return payload.slot?.scope ?? payload.reviewScope ?? payload.roundPolicy?.scope;
}
// A later design review can reopen planning after approval, even while the
// phase still says SPECIFYING or PLANNING. Compare each document's activity
// with the decision that discharged it.
function planningOutstanding(row, events) {
  if (!row.scope.startsWith('planning:') || !planningBlocked(row)) return false;
  const approval = events.findLastIndex(event => event.type === 'DECIDED' &&
    (decisionHas(event.payload, 'authorize-implementation') ||
      row.scope === 'planning:design' && decisionHas(event.payload, 'approve-design')));
  return approval < 0 || events.slice(approval + 1).some(event => planningActivity(event) === row.scope);
}
function pendingPlanningStop(data, events) {
  if (!['DESIGNING', 'SPECIFYING', 'PLANNING', 'IMPLEMENTING', 'ACCEPTING'].includes(data.phase)) return null;
  const light = data.dials?.rigor?.value === 'light';
  return data.rounds?.scopes.find(row => (row.scope === 'planning:brief') === light && planningOutstanding(row, events));
}
async function deliveryCore(core, data, { events = [], entry, cwd, issue = null } = {}) {
  const warren = recordedAdmission(data, events, issue);
  const basis = deliveryBasis(core, data, warren);
  const candidate = await pinnedCandidate(core, data);
  const selected = selectMode({ scope: candidate?.scope, sliceDelivery: basis.sliceDelivery, managed: basis.managed, repositories: candidate?.repositories.length });
  const result = { mode: selected.mode, scope: candidate?.scope ?? null, basis, procedure: await procedureFor(selected.mode, basis.managed),
    requirements: await resource(REQUIREMENTS), procedures: scopeProcedures(basis), reason: selected.reason };
  const ctx = { core, state: data, candidate, entry, cwd, warren, executable: basis.executable, reason: selected.reason, followUps: data.followUps,
    acceptance: acceptanceOf(data), ci: { covered: new Set(), failed: false } };
  // Only scopes this run can deliver are offered (a managed hosted SLICE is not).
  const scopes = ['SLICE', 'FEATURE'].filter(scope => selectMode({ scope, sliceDelivery: basis.sliceDelivery, managed: basis.managed,
    repositories: core.context.repositories.length }).mode !== 'unsupported');
  // A recorded park, with or without a candidate, waits for the human's run.continue.
  // A run closed by an outside merge (issue #199) has nothing left to deliver.
  if (data.closure) return { ...result, next: step('closed', closureText(data.closure)) };
  if (data.park) return { ...result, next: step('parked', 'The run is parked: wait for the human\'s answer and run.continue (in a Warren-managed workload the host asks it); do not record another park.') };
  const planningStop = pendingPlanningStop(data, events);
  if (planningStop) return { ...result, next: reviewStop(planningStop) };
  if (!data.candidate) return { ...result, next: step('prepare', 'Prepare a pinned candidate from clean source: choose an offered variant (a SLICE may narrow the criteria to the rows it covers).', await prepareRun(ctx, scopes)) };
  if (!candidate) return { ...result, next: step('requirements', 'The pinned candidate record is unavailable; inspect status.') };
  return { ...result, next: await nextStep(ctx, selected.mode) };
}
