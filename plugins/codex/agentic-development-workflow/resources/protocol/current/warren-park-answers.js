// Answered park continuations Warren host finalization records in the run
// (#224 R5, #260), derived from the host lifecycle ledger alone. Finalization
// writes exactly these operations; the host final checkpoint accepts a
// RESUMED or human follow-up decision only when it matches them.
const parkTag = parkId => parkId.slice(7, 23);
// The latest answered park whose option decides follow-ups, with authority.
export function parkFollowUpAnswer(lifecycle) {
  const park = (lifecycle.parks ?? []).findLast(item => item.answer && ['accept-risk', 'new-work'].includes(item.effect?.kind));
  if (!park) return null;
  const option = park.record.options.find(item => item.id === park.answer.optionId);
  return { parkId: park.parkId, questionId: park.answer.questionId ?? null, fragment: option.authorizes, authority: park.effect.authority };
}
// Delivered-PR Retry answers: no workload starts, so finalization records them.
export function parkRetryContinuations(lifecycle) {
  return (lifecycle.parks ?? []).filter(item => item.answer && item.effect?.deliveredRetry && item.effect.authority)
    .map(item => ({ operationId: `park-retry-continue-${parkTag(item.parkId)}`, authority: item.effect.authority }));
}
export const parkFollowUpContinuation = answered => ({ operationId: `park-followup-continue-${parkTag(answered.parkId)}`, authority: answered.authority });
export function hostParkContinuations(lifecycle) {
  const answered = parkFollowUpAnswer(lifecycle);
  return [...parkRetryContinuations(lifecycle), ...(answered?.authority ? [parkFollowUpContinuation(answered)] : [])];
}
