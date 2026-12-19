// Structured park record (spec AC1, park handback channel #224). Every park,
// standalone or Warren-managed, carries one machine-readable question with
// options whose `authorizes` grant fragments say exactly what each answer does.
// Host parks are classified from the handback cause; agent parks keep the
// agent's proposed class. A human may later reclassify a park as a GateReeve
// false block (spec R20); that is never assigned here.
import { requireThat, text, identity, authority } from './contracts.js';

export const REASON_CLASSES = Object.freeze(['authority', 'judgment', 'clarification', 'external', 'false-block']);
export const AGENT_REASON_CLASSES = Object.freeze(['authority', 'judgment', 'clarification', 'external']);
export const AGENT_FRAGMENT_KINDS = Object.freeze(['remedy', 'retry', 'accept-risk', 'new-work']);
// Fragment kinds whose answer must carry a free-text note (spec fragment table).
export const NOTE_REQUIRED = Object.freeze(['direction', 'amend']);
export const FALSE_BLOCK_LABEL = Object.freeze({ id: 'false-block', label: 'This park was a GateReeve false block' });
const MAX_OWN_OPTIONS = 4;
const MAX_QUESTION = 500;
const FOLLOW_UP_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u;
const OPTION_ID = /^[a-z0-9][a-z0-9-]{0,47}$/u;

const exactKeys = (value, keys, label) => {
  requireThat(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
  const unknown = Object.keys(value).filter(key => !keys.includes(key));
  requireThat(!unknown.length, `${label} has unsupported field(s): ${unknown.join(', ')}`);
  return value;
};
const followUpIds = (value, label) => {
  requireThat(Array.isArray(value) && value.length >= 1 && value.length <= 64
    && value.every(id => typeof id === 'string' && FOLLOW_UP_ID.test(id)) && new Set(value).size === value.length,
  `${label} must list 1-64 distinct follow-up IDs`);
  return [...value];
};

// One validator per fragment kind (spec grant-fragment table), exact keys.
const FRAGMENTS = {
  'extend-allowance': value => {
    exactKeys(value, ['kind', 'by'], 'extend-allowance fragment');
    requireThat(Number.isSafeInteger(value.by) && value.by >= 1 && value.by <= 10, 'extend-allowance.by must be an integer 1-10');
    return { kind: value.kind, by: value.by };
  },
  remedy: value => {
    exactKeys(value, ['kind', 'text', 'ci'], 'remedy fragment');
    requireThat(typeof value.text === 'string' && value.text.trim().length > 0 && value.text.length <= 4000, 'remedy.text must be 1-4000 characters');
    if (value.ci === undefined) return { kind: value.kind, text: value.text };
    exactKeys(value.ci, ['failedJob', 'failedStep'], 'remedy.ci');
    return { kind: value.kind, text: value.text, ci: { failedJob: text(value.ci.failedJob, 'remedy.ci.failedJob'), failedStep: text(value.ci.failedStep, 'remedy.ci.failedStep') } };
  },
  'accept-risk': value => { exactKeys(value, ['kind', 'followUps'], 'accept-risk fragment'); return { kind: value.kind, followUps: followUpIds(value.followUps, 'accept-risk.followUps') }; },
  'new-work': value => { exactKeys(value, ['kind', 'followUps'], 'new-work fragment'); return { kind: value.kind, followUps: followUpIds(value.followUps, 'new-work.followUps') }; },
};
for (const kind of ['retry', 'direction', 'amend', 'handle-in-t3', 'cancel'])
  FRAGMENTS[kind] = value => { exactKeys(value, ['kind'], `${kind} fragment`); return { kind }; };
export const FRAGMENT_KINDS = Object.freeze(Object.keys(FRAGMENTS));

export function validateFragment(value, allowed = FRAGMENT_KINDS) {
  requireThat(value && typeof value === 'object' && typeof value.kind === 'string', 'Option authorizes must be a grant fragment with a kind');
  requireThat(allowed.includes(value.kind), `Grant fragment kind ${value.kind} is not allowed here (allowed: ${allowed.join(', ')})`);
  return FRAGMENTS[value.kind](value);
}
function validateOption(value, allowed) {
  exactKeys(value, ['id', 'label', 'consequences', 'authorizes'], 'Park option');
  requireThat(typeof value.id === 'string' && OPTION_ID.test(value.id), 'Park option id must be lowercase letters, digits and dashes (at most 48)');
  return { id: value.id, label: text(value.label, 'Park option label').slice(0, 200),
    consequences: text(value.consequences, 'Park option consequences').slice(0, 1000), authorizes: validateFragment(value.authorizes, allowed) };
}

export const STANDARD_OPTIONS = Object.freeze([
  { id: 'direction', label: 'Give direction', consequences: 'Continues the run with your note as guidance; the requirements stay unchanged.', authorizes: { kind: 'direction' } },
  { id: 'amend', label: 'Amend the requirements', consequences: 'Records your note word for word as a human amendment; the run restates it as a spec diff, or asks again if it is unclear.', authorizes: { kind: 'amend' } },
  { id: 'handle-in-t3', label: 'Handle in T3', consequences: 'Closes this question and leaves the workflow parked for you to pick up interactively.', authorizes: { kind: 'handle-in-t3' } },
  { id: 'cancel', label: 'Cancel the workflow', consequences: 'Latches cancellation through the existing cancel path; retained state is kept.', authorizes: { kind: 'cancel' } },
]);
// Own options (at most 4) plus the standard options not already present: at most 8.
export function withStandardOptions(own) {
  requireThat(own.length <= MAX_OWN_OPTIONS, `A park carries at most ${MAX_OWN_OPTIONS} options of its own`);
  const kinds = new Set(own.map(option => option.authorizes.kind));
  const ids = new Set(own.map(option => option.id));
  return [...own, ...STANDARD_OPTIONS.filter(option => !kinds.has(option.authorizes.kind) && !ids.has(option.id)).map(option => structuredClone(option))];
}

// goal.park input `question` (spec AC1): the agent's question, class, 1-4 own
// options with agent fragment kinds, and a recommendation naming one of them.
export function validateAgentQuestion(value) {
  exactKeys(value, ['question', 'reasonClass', 'options', 'recommended', 'context'], 'Park question');
  const question = text(value.question, 'Park question text');
  requireThat(question.length <= MAX_QUESTION, `Park question text must be at most ${MAX_QUESTION} characters`);
  requireThat(AGENT_REASON_CLASSES.includes(value.reasonClass), `Park question reasonClass must be one of ${AGENT_REASON_CLASSES.join(', ')}`);
  requireThat(Array.isArray(value.options) && value.options.length >= 1 && value.options.length <= MAX_OWN_OPTIONS,
    `Park question options must list 1-${MAX_OWN_OPTIONS} options`);
  const options = value.options.map(option => validateOption(option, AGENT_FRAGMENT_KINDS));
  requireThat(new Set(options.map(option => option.id)).size === options.length, 'Park question option ids must be distinct');
  const all = withStandardOptions(options);
  exactKeys(value.recommended, ['option', 'reason'], 'Park question recommended');
  requireThat(all.some(option => option.id === value.recommended.option), 'Park question recommended.option must name one of its options');
  const context = {};
  if (value.context !== undefined) {
    exactKeys(value.context, ['followsQuestion'], 'Park question context');
    if (value.context.followsQuestion !== undefined) context.followsQuestion = text(value.context.followsQuestion, 'context.followsQuestion').slice(0, 200);
  }
  return { question, reasonClass: value.reasonClass, options: all,
    recommended: { option: value.recommended.option, reason: text(value.recommended.reason, 'Park question recommended.reason').slice(0, 1000) }, context };
}

// A full record from a validated agent question (standalone PARKED, or the
// unresolved in-workload PARKED read back by the Warren host).
export function agentParkRecord({ question, scope, context }) {
  const record = { question: question.question, context: { ...context, ...question.context }, options: question.options,
    recommended: question.recommended, reasonClass: question.reasonClass, classifiedBy: 'agent' };
  return { parkId: identity({ scope, question: record.question, options: record.options, reasonClass: record.reasonClass }), ...record };
}

const option = (id, label, consequences, authorizes) => ({ id, label, consequences, authorizes });
const FOLLOW_UP_PREFIX = 'Required follow-up decisions remain unresolved: ';

// Host handback-cause table (spec AC1): one function per cause, tried in order.
const allowanceCause = ({ first, allowance }) => first !== 'continuation allowance exhausted' ? null : {
  reasonClass: 'authority', cause: 'allowance-exhausted',
  question: `The workflow used its whole continuation allowance${Number.isSafeInteger(allowance) ? ` (${allowance})` : ''}. Extend it so the run can continue from its checkpoint?`,
  options: [option('extend-2', 'Extend the allowance by 2', 'Records a human allowance extension of 2 and continues from the checkpoint.', { kind: 'extend-allowance', by: 2 })],
  recommended: { option: 'extend-2', reason: 'Two more continuations usually cover a remaining fix; the gates are unchanged.' } };
const failureCause = ({ first }) => !['non-remediable failure', 'repeated failure without retained progress'].includes(first) ? null : {
  reasonClass: 'judgment', cause: 'failure', question: `The workflow stopped: ${first}. How should it continue?`, options: [],
  recommended: { option: 'direction', reason: 'A human remedy is needed; the run cannot choose one without new information.' } };
function followUpCause({ blockers, followUps }) {
  const followUp = blockers.find(item => item.startsWith(FOLLOW_UP_PREFIX));
  if (!followUp) return null;
  const ids = (followUps ?? followUp.slice(FOLLOW_UP_PREFIX.length).split(',').map(item => item.trim()).filter(Boolean)).slice(0, 64);
  const options = ids.length ? [
    option('accept-risk', 'Accept the risk', 'Records a human accept-risk decision for the named follow-ups, then continues.', { kind: 'accept-risk', followUps: ids }),
    option('new-work', 'File as new work', 'Records a human new-work decision (issues are filed) for the named follow-ups, then continues.', { kind: 'new-work', followUps: ids })] : [];
  return { reasonClass: 'authority', cause: 'follow-ups', options,
    question: 'High-severity follow-ups have no default decision. Accept their risk, or file them as new work and continue?',
    recommended: { option: ids.length ? 'new-work' : 'handle-in-t3', reason: 'Filing the work keeps it visible without accepting an unreviewed high risk.' } };
}
const ciCause = ({ phase, ci }) => phase !== 'blocked-ci' || !ci?.failedJob || !ci?.failedStep ? null : {
  reasonClass: 'authority', cause: 'ci',
  question: `Hosted CI failed in ${ci.failedJob} / ${ci.failedStep} and no remedy policy covers it. Authorize a remedy continuation?`,
  options: [option('remedy-ci', `Fix ${ci.failedJob} / ${ci.failedStep}`, 'Continues with a bounded remedy for this exact failing job and step; review and CI gates still apply.',
    { kind: 'remedy', text: `Diagnose and fix the failing hosted CI job "${ci.failedJob}" step "${ci.failedStep}", then reverify and update the same PR.`, ci: { failedJob: ci.failedJob, failedStep: ci.failedStep } })],
  recommended: { option: 'remedy-ci', reason: 'A scoped remedy for the exact failure is the smallest authorization that can resolve it.' } };
// Delivery, target, finalization, observation and unmatched causes.
const externalCause = ({ first, phase }) => ({ reasonClass: 'external', cause: 'external',
  question: `The workflow stopped on an external condition: ${first || phase || 'unknown'}. Retry from the checkpoint?`,
  options: [option('retry', 'Retry', 'Continues from the checkpoint with no remedy beyond retrying after the recorded failure.', { kind: 'retry' })],
  recommended: { option: 'retry', reason: 'External failures are often transient; a retry changes no requirement.' } });
const CAUSES = [allowanceCause, failureCause, followUpCause, ciCause, externalCause];

// Returns the class, cause, question and own options for a host handback.
export function classifyHandback({ phase, blockers, ci = null, allowance = null, followUps = null }) {
  const input = { phase, blockers, ci, allowance, followUps, first: blockers[0] ?? '' };
  for (const cause of CAUSES) { const found = cause(input); if (found) return found; }
  return null;
}

// Host park record (spec AC1, R2): stable parkId over the workflow, checkpoint
// and cause, so rebuilding from the same handback yields the same identity.
export function hostParkRecord({ workflowId, runId, checkpointId, phase, blockers, issue = null, pr = null, ci = null, allowance = null, followUps = null, evidence = [] }) {
  requireThat(Array.isArray(blockers) && blockers.length > 0, 'A host park needs its handback blockers');
  const classified = classifyHandback({ phase, blockers, ci, allowance, followUps });
  const options = withStandardOptions(classified.options);
  const record = {
    question: classified.question.slice(0, MAX_QUESTION),
    context: { workflowId, runId, checkpointId, phase: phase ?? null, blockers: [...blockers], evidence: [...evidence], issue, pr },
    options, recommended: classified.recommended, reasonClass: classified.reasonClass, classifiedBy: 'host', cause: classified.cause,
  };
  for (const item of options) validateFragment(item.authorizes);
  return { parkId: identity({ workflowId, checkpointId, cause: classified.cause, blockers: record.context.blockers, options }), ...record };
}

export function findOption(record, id) {
  return record.options.find(item => item.id === id) ?? null;
}

// A park answer carried by a continuation (#224 AC3): human authority with
// question provenance, the chosen grant fragment and the redacted note.
export function parkAnswer(answer) {
  requireThat(answer && typeof answer === 'object' && /^sha256:[0-9a-f]{64}$/u.test(answer.parkId) && typeof answer.optionId === 'string' && answer.optionId.length > 0
    && typeof answer.fragment?.kind === 'string' && (answer.note === null || typeof answer.note === 'string'),
  'A continuation answer needs its park, option, fragment and note');
  authority(answer.authority);
  requireThat(answer.authority.kind === 'human-confirmed', 'A park answer carries human-confirmed authority');
  return answer;
}
