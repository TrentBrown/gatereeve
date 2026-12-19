import { identity } from './contracts.js';
import { ACTIVITY_CONTRACT, streamLines } from './review-activity.js';
import { planningScope } from './round-policy.js';

// Reconstruct the exact committed request. Historical failure records omitted
// effort, so only try the original default and the supported explicit levels.
function matchesRequest(start, report) {
  const { slot, request } = start.payload;
  const { artifact, provider, model } = report;
  if (slot.scope !== planningScope(artifact) || slot.revision !== report.subject) return false;
  const efforts = Object.hasOwn(report, 'reasoningEffort') ? [report.reasoningEffort] : [null, 'high', 'xhigh', 'max', 'ultra'];
  return efforts.some(reasoningEffort => {
    const input = { artifact, configuration: { provider, model, ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(Object.hasOwn(report, 'timeoutSeconds') ? { timeoutSeconds: report.timeoutSeconds } : {}) } };
    const operation = { id: request, hash: identity({ operation: 'planning.review', input }) };
    return start.operation.hash === identity({ slot, operation });
  });
}

function metadataWarning(event, model) {
  return event?.type === 'item.completed' && event.item?.type === 'error'
    && event.item.message?.startsWith('Model metadata for `' + model + '` not found.');
}

function providerRejection({ type, status, error }, model) {
  if (type !== 'error') return null;
  if (status === 400 && error?.type === 'invalid_request_error' && error.code === 'model_not_found'
      && error.subreason === 'model_not_in_accessible_catalog' && error.message.includes("'" + model + "'")) return 'unsupported-model';
  if (status === 401 && error?.code === 'invalid_api_key') return 'authentication';
  return null;
}

// Only an explicit rejection before inference qualifies. A message in stderr,
// a tool result, an interrupted stream or even one extra event is insufficient.
function rejection(stream, model) {
  const { events, unparsed } = streamLines(stream);
  if (unparsed.length || events.shift()?.type !== 'thread.started') return null;
  if (metadataWarning(events[0], model)) events.shift();
  const [turn, error, failed] = events;
  if (events.length !== 3 || turn?.type !== 'turn.started' || error?.type !== 'error'
      || failed?.type !== 'turn.failed' || failed.error?.message !== error.message) return null;
  return providerRejection(JSON.parse(error.message), model);
}

function matchesObservation(report, start, event) {
  if (report.start) return report.start === start.hash && event.operation.id === 'activity_' + start.hash.slice(7);
  return event.operation.id === ('activity_' + start.payload.request).slice(0, 128);
}

function failedInitial(report, start, event, featureId) {
  return report.reserved === true && report.failedAttempt === true && report.provider === 'codex'
    && !report.attempt && !report.repairOf && !report.receipt && !report.output
    && report.outcome === 'UNAVAILABLE' && report.runId === start.runId && event.runId === start.runId
    && report.featureId === featureId && event.operation.hash === identity(event.payload)
    && matchesObservation(report, start, event);
}

function matchingActivity(activity, start, report) {
  return activity.contract === ACTIVITY_CONTRACT && activity.kind === 'review-activity' && activity.stage === 'planning-review'
    && activity.jobId === start.payload.request && activity.runId === start.runId && activity.featureId === report.featureId
    && activity.provider === report.provider && activity.model === report.model && activity.receipt === null && activity.output === null
    && activity.events.format === 'jsonl' && activity.eventBytes === activity.events.bytes && activity.eventBytes <= 65536;
}

// A terminal error line can precede a hang or interrupted shutdown. Check
// the separate process outcome too. Older records have only the exact
// launcher diagnostic, which cannot by itself establish a rejection.
function confirmedExit(report, category) {
  if (!category) return false;
  if (!report.start && !Object.hasOwn(report, 'failure'))
    return report.summary === `Evaluator unavailable: ${category}; check the provider configuration before retrying.`;
  const failure = report.failure;
  return failure?.code === 'AGENT_PROVIDER_CONFIGURATION' && failure.category === category
    && Number.isInteger(failure.exitCode) && failure.exitCode > 0 && failure.signal === null;
}

export async function planningRejection(store, start, event, { report, activity }, featureId) {
  try {
    if (!failedInitial(report, start, event, featureId) || !matchingActivity(activity, start, report)
        || !matchesRequest(start, report)) return null;
    const category = rejection(await store.get(activity.events), report.model);
    return confirmedExit(report, category) ? category : null;
  } catch { return null; } // Lost or malformed proof leaves the reservation charged.
}
