// Format repair rules shared by every reviewer entry point: the paired
// boundary review, gate.execute and planning.review (issues #167, #135).
// A repair corrects a reported contract error. Like #141's rule for
// findings and dispositions, it keeps every valid stated conclusion and may
// supply what the original omitted or stated invalidly.
import { requireThat } from './contracts.js';

const OUTCOMES = Object.freeze(['PASS', 'FAIL', 'UNAVAILABLE']);
const SEVERITIES = Object.freeze(['high', 'medium', 'low']);
const present = value => value !== undefined && value !== null;
const isObject = value => present(value) && typeof value === 'object' && !Array.isArray(value);
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;

// The mandate assessment (#167): an omitted assessment (absent or null) may be
// supplied; a stated one keeps a valid stated outcome, may reword its
// evidence and may not be removed. The verdict outcome is checked separately,
// so a supplied assessment never changes it.
export function mandateAssessmentRepaired(before, after) {
  if (!present(before)) return;
  const message = 'Format repair must preserve mandate assessment';
  requireThat(isObject(after), `${message}: the stated mandateAssessment was removed`);
  if (isObject(before) && OUTCOMES.includes(before.outcome)) {
    requireThat(after.outcome === before.outcome,
      `${message}: mandateAssessment.outcome changed from ${before.outcome} to ${String(after.outcome)}`);
  }
}

// Whether a planning finding field holds a valid value, which a repair keeps.
function validField(key, value, paths) {
  if (key === 'document') return paths.includes(value);
  if (key === 'severity') return SEVERITIES.includes(value);
  if (key === 'blocking') return typeof value === 'boolean';
  return nonEmpty(value);
}
const FINDING_FIELDS = Object.freeze(['id', 'document', 'evidence', 'blocking', 'severity', 'failureScenario', 'classId', 'classStatement']);

// The planning substance check (spec AC3). `original` is the first output as
// returned (before validateReview normalized it), or null when it could not
// be parsed: then there is nothing to preserve and the repair is judged as a
// fresh review. Findings are matched by position. A planning PASS that
// reports a blocking finding has no repaired outcome: the outcome is kept.
export function validatePlanningRepair(original, corrected, paths) {
  if (!isObject(original)) return;
  const substance = 'Planning format repair must preserve the assessment';
  if (OUTCOMES.includes(original.outcome)) {
    requireThat(corrected?.outcome === original.outcome,
      `${substance}: outcome changed from ${original.outcome} to ${String(corrected?.outcome)}`);
  }
  if (Array.isArray(original.findings)) {
    const after = Array.isArray(corrected?.findings) ? corrected.findings : [];
    requireThat(after.length === original.findings.length,
      `${substance}: findings has ${after.length} entries; the original had ${original.findings.length}`);
    for (const [index, before] of original.findings.entries()) {
      if (!isObject(before)) continue;
      const changed = FINDING_FIELDS.filter(key => validField(key, before[key], paths) && after[index]?.[key] !== before[key]);
      requireThat(!changed.length, `${substance}: findings[${index}] changed ${changed.join(', ')}`);
    }
  }
  mandateAssessmentRepaired(original.mandateAssessment, corrected?.mandateAssessment);
}

// The repair rule sent in the planning packet (packet.repair.rule). It
// travels with the input, so the planning instructions, output schema and
// planningReviewContract stay unchanged (spec AC6).
export const PLANNING_REPAIR_RULE = 'This is a format repair turn. Your earlier answer to this review, input.repair.original (null when it could not be read as the output object), broke the output contract with the error in input.repair.diagnostic. Correct only that error and return the complete output object. Keep the outcome and, for every finding in its original order, its id, document, evidence, blocking flag, severity, failureScenario, classId and classStatement wherever the original value was valid; supply only values that were missing or invalid. Keep a stated mandate assessment outcome; its evidence may be reworded. When input.repair.original is null, perform the review afresh. Do not repeat an unrelated full review.';

// The repair packet for a planning review: the first packet plus the repair.
export const planningRepairPacket = (packet, original, diagnostic) =>
  ({ ...packet, repair: { original: original ?? null, diagnostic: String(diagnostic ?? ''), rule: PLANNING_REPAIR_RULE } });

// Whether a planning attempt's failure is one a repair turn can correct: a
// contract error from validateReview, or output the provider could not parse.
export const planningRepairable = error => error?.planningContract === true || error?.providerFailure?.category === 'malformed-output';
