// A planning review's provider attempts (#135, spec AC3, AC4): the first
// attempt and, when its output broke the contract or could not be parsed,
// exactly one repair turn with the same provider, model, effort and
// documents. Every failed attempt keeps its retained activity.
import { CONTRACT, identity, requireThat } from './contracts.js';
import { ContractError } from '../errors.js';
import { ReviewCapture, PLANNING_ATTEMPT_KIND } from './review-activity.js';
import { HIGH_CAPABILITY_PROFILE, AGENT_WORKFLOW_PROTOCOL_VERSION, sha256Digest, validateAgentWorkflowStageResult } from '../agent-workflow.js';
import { planningRepairPacket, planningRepairable, validatePlanningRepair } from './review-repair.js';

// The attempt identity the workload and a Warren host both derive.
export const planningAttemptId = (operationId, subject, documents, attempt = null) =>
  identity({ operation: operationId, subject, documents, ...(attempt ? { attempt } : {}) });
const repairJob = operation => `planning_repair_${identity(operation.id).slice(7, 39)}`;

// The exact provider request for one attempt; a Warren host rebuilds the same.
function attemptRequest(core, ctx, kind, packet) {
  const { state, operation, configuration, subject, documents } = ctx;
  return { protocolVersion: AGENT_WORKFLOW_PROTOCOL_VERSION, runId: state.runId, featureId: core.context.featureId,
    attemptId: planningAttemptId(operation.id, subject, documents, kind === 'repair' ? 'repair' : null),
    module: { id: 'gatereeve/planning-review', version: '1.0.0', digest: identity(ctx.outputSchema) },
    stage: { id: 'planning-review', role: 'independent evaluator' }, capabilityProfile: HIGH_CAPABILITY_PROFILE,
    policy: { repositoryAccess: 'read-only', networkAccess: 'deny', scratch: 'isolated' },
    repositoryPath: ctx.viewRoot, snapshotDigest: identity(documents), instructions: ctx.instructions, input: packet, outputSchema: ctx.outputSchema,
    timeoutSeconds: configuration.timeoutSeconds ?? 900 };
}

// The receipt must prove an independent fresh-context run of exactly this request.
function checkReceipt(ctx, request, result) {
  const receipt = result.receipt, { descriptor } = ctx;
  requireThat([receipt.status === 'completed', receipt.runId === ctx.state.runId, receipt.attemptId === request.attemptId,
    receipt.isolation.freshContext === true, receipt.isolation.inheritedTurns === 0,
    identity(receipt.capabilityProfile) === identity(HIGH_CAPABILITY_PROFILE), receipt.provider.reasoningEffort === ctx.reasoningEffort,
    receipt.provider.id === descriptor.provider, receipt.provider.model === descriptor.model,
    receipt.digests.input === sha256Digest(request.input), receipt.digests.instructions === sha256Digest(ctx.instructions),
    receipt.digests.output === sha256Digest(result.output), receipt.digests.snapshot === request.snapshotDigest].every(Boolean),
  'Planning review receipt does not match the requested independent proof');
  requireThat(!ctx.state.implementers.includes(receipt.provider.contextId), 'Planning reviewer inherited an implementing context');
}

// Validate the output; only a contract error in the output itself is repairable.
function checkOutput(ctx, kind, output, original) {
  // The output as returned, before validateReview normalizes it.
  const raw = structuredClone(output);
  try {
    if (kind === 'repair') validatePlanningRepair(original, raw, Object.keys(ctx.documents).map(name => `requirements/${name}`));
    return ctx.validate(output, ctx.documents, ctx.packet.mandate);
  } catch (error) {
    if (error instanceof ContractError) Object.assign(error, { planningContract: true, rawOutput: raw });
    throw error;
  }
}

async function attempt(core, ctx, kind, packet, original) {
  const { state, operation, artifact, configuration, subject, documents, adapter } = ctx;
  const request = attemptRequest(core, ctx, kind, packet);
  const run = { kind, capture: null, launched: false, retained: [] };
  try {
    // Progress and activity capture (issue #147); the job is this operation.
    run.capture = new ReviewCapture(core.store, { runId: state.runId, featureId: state.featureId, jobId: kind === 'repair' ? repairJob(operation) : operation.id,
      provider: configuration.provider, model: configuration.model, stage: 'planning-review' });
    run.capture.setRequest({ instructions: ctx.instructions, input: packet, outputSchema: ctx.outputSchema });
    await run.capture.start();
    run.launched = adapter.reportsSpawn !== true;
    const intent = { state, operation, artifact, configuration, subject, documents, request,
      ...(packet.repair ? { attempt: 'repair', repair: { original: packet.repair.original, diagnostic: packet.repair.diagnostic } } : {}) };
    const warrenIntent = core.runtime.warrenReview ? await core.runtime.warrenReview.retainPlanning(core, intent) : null;
    let result;
    try {
      result = await adapter.runStage(request, { ...(adapter.reportsSpawn === true ? { onSpawn: () => { run.launched = true; } } : {}),
        ...(adapter.reportsActivity === true ? run.capture.hooks() : {}), ...(warrenIntent ? { warrenIntent } : {}) });
    } finally { run.capture.exited(); }
    run.retained = [await core.store.putJson(result.receipt), await core.store.putJson(result.output)];
    validateAgentWorkflowStageResult(result);
    checkReceipt(ctx, request, result);
    return { ...run, result, normalized: checkOutput(ctx, kind, result.output, original) };
  } catch (error) { error.planningRun = run; throw error; }
}

// Retain a failed attempt's activity (issue #147), or end its progress file
// when it was refused before launch. The failure itself is unchanged.
async function settleFailed(core, ctx, run, error) {
  if (!run?.capture) return;
  error.artifacts = [...new Set([...(error.artifacts ?? []), ...run.retained])];
  if (run.launched) await retainFailedPlanningAttempt(core, ctx, run, error)
    .catch(async cause => { error.activityRetention = cause.message; await run.capture.finish({ outcome: 'UNAVAILABLE' }).catch(() => {}); });
  else await run.capture.finish({ outcome: 'UNAVAILABLE' }).catch(() => {});
}

function processFailure(error) {
  const details = error?.providerFailure;
  return { code: error?.code ?? null, category: details?.category ?? null,
    exitCode: details?.exitCode ?? null, signal: details?.signal ?? null };
}

// A launched attempt that ended without a PLANNING_REVIEWED event keeps its
// activity in a planning-review record marked failedAttempt, linked from the
// journal by an artifact observation (issue #147).
export async function retainFailedPlanningAttempt(core, ctx, run, error) {
  const { state, artifact, subject, configuration, start } = ctx;
  const activity = await run.capture.retain({ receipt: run.retained[0] ?? null, output: run.retained[1] ?? null });
  const record = await core.store.putJson({ contract: CONTRACT, kind: PLANNING_ATTEMPT_KIND, failedAttempt: true, reserved: true, runId: state.runId, featureId: state.featureId,
    artifact, subject, start, provider: configuration.provider, model: configuration.model, reasoningEffort: configuration.reasoningEffort ?? null,
    ...(configuration.timeoutSeconds !== undefined ? { timeoutSeconds: configuration.timeoutSeconds } : {}), outcome: 'UNAVAILABLE',
    failure: processFailure(error),
    summary: String(error?.message ?? error).slice(0, 2000), activity, ...(run.kind === 'repair' ? { attempt: 'repair' } : {}) });
  const note = { kind: 'artifact', reason: `Planning review ${run.kind === 'repair' ? 'repair ' : ''}attempt (${artifact}) ended without a review record; its retained review activity is linked`,
    outcome: 'UNAVAILABLE', links: [record.hash],
    ...(run.kind === 'repair' || !planningRepairable(error) ? { terminalRepair: { start, outcome: 'UNAVAILABLE', activity: record } } : {}) };
  await core.append((await core.state()).state, 'OBSERVATION', note,
    { id: `activity_${run.kind === 'repair' ? 'repair_' : ''}${start.slice(7)}`, hash: identity(note) });
  await run.capture.finish({ outcome: 'UNAVAILABLE' });
  error.retainedActivity = record;
}

// Run the first attempt and, for a repairable failure, one repair turn. A
// successful repair names the failed first attempt's record in `repairOf`.
export async function runPlanningAttempts(core, ctx) {
  try { return await attempt(core, ctx, 'initial', ctx.packet, null); }
  catch (error) {
    await settleFailed(core, ctx, error.planningRun, error);
    if (!planningRepairable(error) || !error.planningRun?.launched) throw error;
    const original = error.rawOutput ?? null;
    try {
      const repaired = await attempt(core, ctx, 'repair', planningRepairPacket(ctx.packet, original, error.message), original);
      return { ...repaired, repairOf: error.retainedActivity ?? null };
    } catch (repairError) {
      await settleFailed(core, ctx, repairError.planningRun, repairError);
      repairError.artifacts = [...new Set([...(error.artifacts ?? []), ...(repairError.artifacts ?? [])])];
      throw repairError;
    }
  }
}

// Only the outer catch knows no publication can follow the last repair.
export async function finishFailedPlanning(core, start, error) {
  const live = (await core.state()).state;
  const hash = start.event.hash;
  if (!live.planningReviews.some(row => row.start === hash) && !live.planningFailures?.some(row => row.start === hash)) {
    const failed = { start: hash, slot: start.event.payload.slot, outcome: 'UNAVAILABLE',
      activity: error.retainedActivity ?? null };
    await core.append(live, 'PLANNING_REVIEW_FAILED', failed,
      { id: 'planning_failure_' + hash.slice(7), hash: identity(failed) });
  }
}
