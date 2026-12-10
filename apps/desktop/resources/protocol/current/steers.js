// Steer governance (issue #267). Warren records each steer's sender and
// declared kind but does not hold the mandate. The host reads a workload's
// steers when it connects the workload and passes them in the bootstrap
// scope; the bootstrap records them (STEERS_OBSERVED). The agent assesses each
// delivered steer against the mandate (STEER_ASSESSED);
// nothing is transcribed. Assessments join the agent decision entries both
// independent reviewers assess, and a scope change parks for the human.
import { createHash } from 'node:crypto';
import { requireThat, identity, text } from './contracts.js';
import { isGoal } from './delegation.js';

const STEER_ID = /^stc_[0-9a-hjkmnp-tv-z]{12}$/u;
const KINDS = ['answer', 'guidance', 'scope-change'];
const DISPOSITIONS = ['delivered', 'refused', 'failed'];
const MAX_BODY = 16 * 1024;
export const bodyDigest = body => `sha256:${createHash('sha256').update(String(body).replace(/\s+$/u, '')).digest('hex')}`;
const nullable = (value, label) => { requireThat(value === null || (typeof value === 'string' && value.length > 0 && value.length <= 200), `${label} must be null or 1-200 characters`); return value; };

function steerShape(value) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), 'A Warren steer record is an object');
  requireThat(STEER_ID.test(value.id) && typeof value.runId === 'string' && value.runId.length > 0 && value.runId.length <= 128, 'A Warren steer needs its stc_ ID and run ID');
  requireThat(KINDS.includes(value.kind) && ['declared', 'default'].includes(value.kindSource) && DISPOSITIONS.includes(value.disposition),
    'A Warren steer needs a known kind, kind source and disposition');
  requireThat(typeof value.body === 'string' && value.body.length > 0 && Buffer.byteLength(value.body) <= MAX_BODY && !value.body.includes('\u0000'),
    'A Warren steer body is 1 byte to 16 KiB without NUL');
  requireThat(value.sender && typeof value.sender === 'object' && !Array.isArray(value.sender), 'A Warren steer needs its asserted sender');
}
// One Warren steer record, reduced to what the mandate check needs.
export function observedSteer(value) {
  steerShape(value);
  return { id: value.id, runId: value.runId, sentAt: String(value.sentAt ?? ''), kind: value.kind, kindSource: value.kindSource,
    sender: structuredClone(value.sender), body: value.body, questionId: nullable(value.questionId ?? null, 'Steer question'),
    workflowId: nullable(value.workflowId ?? null, 'Steer workflow'), runWorkflowId: nullable(value.runWorkflowId ?? null, 'Steer run workflow'),
    disposition: value.disposition };
}
// A delivered steer reached the agent and needs an assessment. Warren
// delivers only answer and guidance; a delivered scope change fails closed too.
export const needsAssessment = steer => steer.disposition === 'delivered';
const senderText = sender => text(String(sender.kind ?? 'unknown') + (sender.coordinatorId ? ` ${sender.coordinatorId}` : '')
  + (sender.label ? ` "${sender.label}"` : '') + (sender.name ? ` ${sender.name}` : '') + ` (${sender.verification ?? 'asserted'})`, 'Steer sender');

// Operation steer.observe: only the bootstrap of a scoped managed workload
// records the host's steer records. A replay of known records is a no-op.
export async function observeSteers(core, input, operation) {
  requireThat(core.runtime?.warrenCheckpoint && core.runtime?.warrenReview, 'Steer records come only from the host of a scoped managed workload');
  requireThat(input && Object.keys(input).sort().join() === 'runId,steers' && typeof input.runId === 'string' && Array.isArray(input.steers) && input.steers.length <= 500,
    'steer.observe takes exactly runId and at most 500 steers');
  const steers = input.steers.map(observedSteer);
  requireThat(steers.every(steer => steer.runId === input.runId) && new Set(steers.map(steer => steer.id)).size === steers.length, 'Steer records must belong to the named run, once each');
  const { state } = await core.state();
  const known = new Map(state.observedSteers.map(steer => [steer.id, steer]));
  for (const steer of steers) if (known.has(steer.id)) {
    const { observed: _observed, ...recorded } = known.get(steer.id);
    requireThat(identity(recorded) === identity(steer), `Steer ${steer.id} differs from its earlier host record`);
  }
  const fresh = steers.filter(steer => !known.has(steer.id));
  if (!fresh.length) return { event: null, state, replayed: true };
  return core.append(state, 'STEERS_OBSERVED', { runId: input.runId, steers: fresh }, operation);
}

// Operation steer.assess: the agent's judgment of one observed steer.
export async function assessSteer(core, input, operation) {
  requireThat(input && Object.keys(input).sort().join() === 'assessment,reason,steerId', 'steer.assess takes exactly steerId, assessment and reason');
  requireThat(STEER_ID.test(input.steerId), 'A steer ID is stc_ plus 12 base32 characters');
  requireThat(['in-mandate', 'scope-change'].includes(input.assessment), 'A steer assessment is in-mandate or scope-change');
  const reason = text(input.reason, 'Steer assessment reason');
  const { state } = await core.state();
  requireThat(isGoal(state), `steer.assess applies only to a goal run; this run is ${state.dials.autonomy.value}`);
  const steer = state.observedSteers.find(item => item.id === input.steerId);
  requireThat(steer, `Steer ${input.steerId} was not observed by this run's host`);
  requireThat(needsAssessment(steer), `Steer ${input.steerId} was ${steer.disposition}, so it reached nobody; only a delivered steer is assessed`);
  const record = { steerId: steer.id, kind: steer.kind, kindSource: steer.kindSource, sender: steer.sender, body: steer.body,
    bodyDigest: bodyDigest(steer.body), assessment: input.assessment, reason };
  const earlier = state.steerAssessments.find(item => item.steerId === steer.id);
  if (earlier) {
    requireThat(earlier.assessment === record.assessment && earlier.reason === record.reason, `Steer ${steer.id} is already assessed differently`);
    return { event: null, state, replayed: true };
  }
  return core.append(state, 'STEER_ASSESSED', record, operation);
}

// The decision entries reviewers assess against the mandate.
export const steerDecisionEntries = state => (state?.steerAssessments ?? []).map(item => ({
  file: 'warren-steers', heading: `Steer ${item.steerId} (${item.kind}, assessed ${item.assessment})`, answeredBy: 'agent',
  body: [`Sender: ${senderText(item.sender)}`, `Declared kind: ${item.kind} (${item.kindSource})`, `Assessment: ${item.assessment}`,
    `Reason: ${item.reason}`, 'Verbatim steer body:', item.body].join('\n') }));

// What still stops acceptance: an unassessed delivered steer, or a scope
// change whose park the human has not yet cleared.
export function steerBlockers(state) {
  const assessed = new Set((state.steerAssessments ?? []).map(item => item.steerId));
  return [
    ...(state.observedSteers ?? []).filter(steer => needsAssessment(steer) && !assessed.has(steer.id))
      .map(steer => ({ steerId: steer.id, kind: 'assess', message: `steer: ${steer.id} (${steer.kind}) reached the workload and is not assessed against the mandate; record steer.assess` })),
    ...(state.steerAssessments ?? []).filter(item => !item.settled)
      .map(item => ({ steerId: item.steerId, kind: item.parked ? 'wait' : 'park', message: `steer: ${item.steerId} asks for a scope change; `
        + (item.parked ? 'the park waits for the human\'s answer and run.continue' : 'it must not be applied: record goal.park so the human can grant or decline it') })),
  ];
}
