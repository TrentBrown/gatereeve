// Park answers (spec AC3, AC4, AC7, R6, R13, R20). One translation for the
// Warren inbox and the `gatereeve warren answer` fallback: validation, the
// stored (redacted, digest-bound) answer, its human authority and the
// continuation remedy text that carries the verbatim note.
import { userInfo } from 'node:os';
import { requireThat, digest } from './contracts.js';
import { findOption, NOTE_REQUIRED, FALSE_BLOCK_LABEL } from './warren-park.js';
import { recordAnswer, currentPark, questionKey } from './warren-park-ledger.js';
import { secretPatternClass } from './warren-questions.js';

// Returns a rejection reason, or null when the answer can be applied.
export function validateAnswer(park, answer) {
  const option = findOption(park.record, answer.optionId);
  if (!option) return `unknown option ${String(answer.optionId).slice(0, 60)}`;
  if (NOTE_REQUIRED.includes(option.authorizes.kind) && !(typeof answer.note === 'string' && answer.note.trim()))
    return `option ${option.id} requires a note`;
  if (answer.note && secretPatternClass(answer.note)) return `the note matches a secret pattern (${secretPatternClass(answer.note)})`;
  if ((answer.labels ?? []).some(label => label !== FALSE_BLOCK_LABEL.id)) return 'unknown label';
  if (park.closed) return 'the park is already closed';
  return null;
}

// The stored answer: note redacted, digest of the unredacted note, and a
// provenance line that both the authority context and comments reuse.
export function answerRecorder(redact) {
  return (park, answer) => {
    const note = answer.note === null || answer.note === undefined ? null : String(answer.note);
    const provenance = answer.source === 'cli'
      ? `CLI answer ${answer.revision} to park ${park.parkId} at ${answer.answeredAt} by host user ${answer.hostUser} (actor host-operator, source cli)`
      : `Warren question ${answer.questionId} answer revision ${answer.revision} at ${answer.answeredAt} on Warren ${answer.instance} by operator`;
    return { ...answer, parkId: park.parkId, note: note === null ? null : redact(note), noteDigest: note === null ? null : digest(Buffer.from(note, 'utf8')), provenance: redact(provenance) };
  };
}

// AC3 Authority: the option label plus the redacted note, verbatim.
export function answerAuthority(answer, option) {
  return { kind: 'human-confirmed', instruction: answer.note ? `${option.label}: ${answer.note}` : option.label,
    context: `${answer.provenance}; park ${answer.parkId ?? ''}`.trim() };
}

// The continuation remedy text (AC3, AC4): the chosen effect, the verbatim
// note and the question identity. An amendment adds the clarity-first rule.
export function answerRemedy(answer, option) {
  const fragment = option.authorizes, note = answer.note ? ` Human note (verbatim): """${answer.note}"""` : '';
  // The park ID lets a CLI amendment be matched to its park (review CR8-2).
  const ids = ` Question ${answer.questionId ?? 'cli'}${answer.questionUrl ? ` (${answer.questionUrl})` : ''} answer revision ${answer.revision}${answer.parkId ? `, park ${answer.parkId}` : ''}.`;
  switch (fragment.kind) {
    case 'amend': return `The human answered with a requirements amendment.${note}${ids} First check the amendment is clear enough to restate as an exact spec change. `
      + 'If it is not, record goal.park with a clarification question (reasonClass clarification, context.followsQuestion set to this question) and end. '
      + 'Otherwise restate it as a spec diff in the spec ## Changes section and record human.decide amend with human-confirmed authority whose instruction is the note alone and whose context starts with "Warren question <id>" (or "CLI answer <revision> for park <park id>"), the question URL when there is one, and the answer revision.';
    case 'direction': return `The human gave direction; requirements are unchanged.${note}${ids}`;
    case 'remedy': return `${fragment.text}${note}${ids}`;
    case 'retry': return `Retry from the checkpoint after the recorded external failure.${note}${ids}`;
    case 'extend-allowance': return `The human extended the continuation allowance by ${fragment.by}; continue from the checkpoint.${note}${ids}`;
    case 'accept-risk': case 'new-work': return `The human decided the named follow-ups (${fragment.kind}: ${fragment.followUps.join(', ')}); continue from the checkpoint.${note}${ids}`;
    default: return `${option.label}.${note}${ids}`;
  }
}

// `gatereeve warren answer` (spec AC7, R13): the same validation and record
// as an inbox answer. With the inbox holding the open question, answer it
// there (Warren provenance); otherwise record a ledger answer (source cli).
// CLI entry validation: the same rules the inbox enforces (spec AC5, AC7).
function cliAnswerOption(park, { workflowId, optionId, note, labels }) {
  requireThat(park && !park.closed, `Workflow ${workflowId} has no open park`);
  requireThat(!park.answer, `Park ${park.parkId} already has an answer`);
  const option = findOption(park.record, optionId);
  requireThat(option, `Unknown option ${optionId}; choose one of ${park.record.options.map(item => item.id).join(', ')}`);
  requireThat(!NOTE_REQUIRED.includes(option.authorizes.kind) || (typeof note === 'string' && note.trim()), `Option ${optionId} requires --note`);
  requireThat(!note || !secretPatternClass(note), `The note matches a secret pattern (${secretPatternClass(note ?? '')}); remove it`);
  requireThat(labels.every(label => label === FALSE_BLOCK_LABEL.id), `Unknown label; the only label is ${FALSE_BLOCK_LABEL.id}`);
  return option;
}
// Answer an open inbox question for this park, or return null.
async function answerInInbox(questions, questionId, { optionId, note, labels }) {
  if (!questions || !questionId || !await questions.available()) return null;
  const state = (await questions.get(questionId)).state;
  // The inbox already holds an answer or withdrawal: never record a second one (spec R13).
  requireThat(state === 'open', `Warren question ${questionId} is already ${state}; the next sweep applies it`);
  const answered = await questions.answer(questionId, { optionId, ...(note ? { note } : {}), ...(labels.length ? { labels } : {}) });
  return { via: 'warren', questionId, state: answered.state };
}
export async function answerFromCli({ ledger, workflowId, optionId, note = null, labels = [], questions = null, redact, now = () => Date.now() }) {
  const park = currentPark(ledger.status(workflowId).lifecycle);
  cliAnswerOption(park, { workflowId, optionId, note, labels });
  const key = questionKey(park);
  const viaInbox = await answerInInbox(questions, park.posts[key]?.warren?.questionId, { optionId, note, labels });
  if (viaInbox) return viaInbox;
  const at = new Date(now()).toISOString();
  const answer = answerRecorder(redact)(park, { source: 'cli', revision: `cli-${digest(Buffer.from(`${park.parkId}|${at}`)).slice(7, 23)}`, answeredAt: at,
    hostUser: userInfo().username, actor: 'host-operator', optionId, note, labels, questionId: null });
  recordAnswer(ledger, workflowId, { parkId: park.parkId, key, answer });
  return { via: 'ledger', parkId: park.parkId };
}
