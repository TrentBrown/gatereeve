import { identity, requireThat } from './contracts.js';
import { checkCandidate } from './evidence.js';
import { boundaryScope } from './round-policy.js';
import { checkRecovery, recoveryAuthority } from './pair-recovery.js';
import { consumedProof, executeGates } from './execution.js';

export async function recoverReview(core, input, operation) {
  const approval = recoveryAuthority(input);
  const view = await core.state(), { state, events } = view;
  requireThat(state.candidate, 'Recovery requires the original candidate.');
  const candidate = await checkCandidate(core.store, core.context, state.candidate, { live: true });
  const { start, grant, pair, option } = await checkRecovery(core, view, boundaryScope(candidate), approval);
  const index = events.findIndex(event => event.hash === start.event);
  const retained = await core.store.json(start.baseline);
  const original = approval.preauthorized ? retained.originalInput : input.originalInput ?? {};
  const request = { id: start.request, hash: identity({ operation: 'review.execute', input: original }) };
  requireThat(events[index].operation.hash === identity({ operation: request }), 'Supply the unchanged original review input.');
  const failed = pair.outcomes.find(row => row.provider === option.provider).results[0];
  const result = await core.recordedResult(failed, state);
  const previous = await core.store.json(result.result.input);
  requireThat(result.result.gate === 'review' && result.result.outcome === 'UNAVAILABLE'
    && previous.configuration.provider === option.provider && previous.reviewRound === start.event
    && state.jobs[result.receipt.jobId]?.pairGrant === grant.event, 'Only a retained unavailable provider can be recovered.');
  await consumedProof(core, state, candidate, { gates: ['review'], consumed: previous.consumed });
  if (approval.preauthorized) requireThat(result.result.spawnFailure && result.result.reviewerLaunched === false,
    'Missing native process creation failure.');
  requireThat(retained.kind === 'boundary-review-baseline' && retained.state.runId === state.runId,
    'Invalid original boundary baseline.');
  const configuration = { ...previous.configuration, timeoutSeconds: option.timeoutSeconds };
  const { prior, ...shared } = original;
  const body = { ...shared, configuration, gates: ['review'], ...(prior?.[option.provider] ? { prior: prior[option.provider] } : {}) };
  const recovery = { ...approval, publication: pair.event, failed, expectedInput: identity({ ...previous, configuration }) };
  return executeGates(core, body, operation, { state: retained.state, events: events.slice(0, index),
    round: start.event, onePair: true, attempt: 'recovery', recovery });
}
