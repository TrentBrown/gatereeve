// Sweep answer handling (spec AC3, AC4, AC7, AC8): read the inbox answer or
// console withdrawal, validate, record, apply once, and queue every report
// (outcome, comment, withdrawal) durably so a failed send is retried.
import { findOption } from './warren-park.js';
import { recordAnswer, recordRejection, recordEffect, closePark, questionKey, MAX_REPLACEMENTS, acknowledgeHandback } from './warren-park-ledger.js';
import { policySnippet } from './warren-policy.js';
import { followUpComment, amendmentComment } from './warren-questions.js';
import { answerAuthority, answerRemedy, validateAnswer } from './warren-answer.js';
import { iso, queueReports, outcomeReport, commentReport, withdrawReport } from './warren-sweep-notify.js';

const tag = park => park.parkId.slice(7, 39);
const currentOf = (ctx, workflowId, parkId) => ctx.ledger.status(workflowId).lifecycle.parks.find(item => item.parkId === parkId);

// The current question's answer or console withdrawal, or null.
async function observeAnswer(ctx, park) {
  const post = park.posts[questionKey(park)]?.warren;
  if (park.answer || !post?.questionId || !ctx.canCall()) return null;
  let question;
  try { question = await ctx.deps.questions.get(post.questionId); } catch { return null; }
  if (question.state === 'withdrawn' && question.withdrawal?.by === 'console') return { kind: 'withdrawal', question };
  return question.state === 'answered' ? { kind: 'answer', question } : null;
}

async function withdrawal(ctx, workflowId, admission, park, question) {
  const w = question.withdrawal;
  const authority = { kind: 'human-confirmed', instruction: ctx.redact(w.note || 'withdrawn in Warren inbox'),
    context: `Withdrawal of Warren question ${question.id} for park ${park.parkId} at ${w.at} on Warren ${admission.warren.instanceId} by operator` };
  await ctx.deps.cancel({ workflowId, operationId: `park-withdraw-${tag(park)}`, human: authority });
  recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect: { kind: 'cancel', summary: 'Cancellation latched after the console withdrawal', authority } });
  closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'withdrawn', at: iso(ctx.now) });
}
// Record a rejection and queue its reason as a keyed outcome (spec R6).
function reject(ctx, { workflowId, park, key, questionId, answer, reason }) {
  const n = park.rejections.length + 1;
  const next = park.replacements < MAX_REPLACEMENTS ? ' A replacement question follows.' : ' The park now needs T3.';
  queueReports(ctx, workflowId, park, outcomeReport(questionId, `rejection-${n}`, `This answer could not be applied: ${reason}.${next}`));
  recordRejection(ctx.ledger, workflowId, { parkId: park.parkId, key, answer, reason, at: iso(ctx.now) });
}

// Observe the inbox, then record the answer, a rejection or the withdrawal.
export async function handleAnswer(ctx, workflowId, admission, park) {
  const observed = await observeAnswer(ctx, park);
  if (!observed) return;
  if (observed.kind === 'withdrawal') { await withdrawal(ctx, workflowId, admission, park, observed.question); return; }
  const key = questionKey(park), questionId = observed.question.id, a = observed.question.answer;
  const candidate = { source: 'warren', questionId, revision: String(a.revision), answeredAt: a.answeredAt, actor: 'operator',
    instance: admission.warren.instanceId, optionId: a.optionId, note: a.note ?? null, labels: a.labels ?? [] };
  const problem = validateAnswer(park, candidate);
  if (problem) reject(ctx, { workflowId, park, key, questionId, answer: { optionId: a.optionId, revision: String(a.revision) }, reason: problem });
  else recordAnswer(ctx.ledger, workflowId, { parkId: park.parkId, key, answer: ctx.answerRecord(park, candidate) });
}

// The effect of one answer: close for T3, cancel, or resume.
async function effectOf(ctx, { workflowId, admission, park, fragment, authority, carried }) {
  if (fragment.kind === 'handle-in-t3') return { kind: 'handle-in-t3', summary: 'Question closed; the workflow stays parked for T3' };
  if (fragment.kind === 'cancel') {
    await ctx.deps.cancel({ workflowId, operationId: `park-cancel-${tag(park)}`, human: authority });
    return { kind: 'cancel', summary: 'Cancellation latched through the existing cancel path' };
  }
  return ctx.deps.resume({ workflowId, admission, park, fragment, answer: carried });
}

// Apply a recorded answer once (spec AC3); the effect record makes it
// idempotent, and its reports are queued before anything is sent.
export async function applyAnswer(ctx, workflowId, admission, park) {
  if (!park?.answer || park.effect || !ctx.canCall(60000)) return;
  const answer = park.answer, option = findOption(park.record, answer.optionId), fragment = option.authorizes;
  const allowanceBefore = ctx.ledger.status(workflowId).lifecycle.allowance;
  const authority = answerAuthority(answer, option);
  const questionUrl = park.posts[answer.key]?.warren?.url ?? null;
  const carried = { parkId: park.parkId, questionId: answer.questionId ?? null, optionId: option.id, fragment, note: answer.note,
    authority, remedy: answerRemedy({ ...answer, questionUrl, parkId: park.parkId }, option) };
  let effect;
  try { effect = await effectOf(ctx, { workflowId, admission, park, fragment, authority, carried }); }
  catch (error) {
    // Only an answer the workflow cannot act on is rejected and re-asked (spec
    // R6); a transient failure keeps the answer for the next sweep.
    if (error?.code !== 'ANSWER_NOT_APPLICABLE') throw error;
    reject(ctx, { workflowId, park: currentOf(ctx, workflowId, park.parkId), key: answer.key, questionId: answer.questionId,
      answer: { optionId: answer.optionId, revision: answer.revision }, reason: ctx.redact(String(error.message)).slice(0, 300) });
    return;
  }
  const snippet = policySnippet(fragment, { repository: admission.preparation.repository, allowance: allowanceBefore });
  const body = followUpComment({ key: answer.key, effect, snippet,
    answer: { label: option.label, note: answer.note, labels: answer.labels, provenance: authority.context } });
  queueReports(ctx, workflowId, park, [...outcomeReport(answer.questionId, 'answer', body), ...commentReport(`${answer.key}:answer`, body)]);
  // A refused answer keeps what it carried, for the extension that resumes it.
  await settleEffect(ctx, workflowId, park, fragment, { ...effect, authority, ...(effect.refused ? { carried } : {}) });
}
// Record the effect, consume the handback it resolved, close the park when
// the answer ends it, and start the coordinator when work resumes.
async function settleEffect(ctx, workflowId, park, fragment, effect) {
  recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect });
  // A resumed or refused handback is consumed: the next park comes from the
  // ledger (a refused continuation's new blocker), never this stale handback.
  if (effect.coordinate || effect.refused) acknowledgeHandback(ctx.ledger, workflowId, park.parkId);
  const closing = effect.refused ? 'continuation refused' : ['handle-in-t3', 'cancel'].includes(fragment.kind) ? fragment.kind : null;
  if (closing) closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: closing, at: iso(ctx.now) });
  if (effect.coordinate) await ctx.deps.spawnCoordinator(workflowId);
}

// "Amendment recorded" (spec AC4): once the checkpoint holds an amend naming
// the question, queue the diff outcome and comment exactly once.
export async function amendmentRecorded(ctx, workflowId, admission, lifecycle) {
  for (const park of lifecycle.parks ?? []) {
    if (park.answer?.optionId !== 'amend' || !park.effect || park.reports?.some(item => item.key === `comment:${park.answer.key}:amendment`)) continue;
    const amend = await ctx.deps.amendmentFor(lifecycle, admission, park);
    if (!amend) continue;
    const body = amendmentComment({ key: park.answer.key, note: park.answer.note, diff: amend.diff, question: park.answer.questionId ?? park.parkId });
    queueReports(ctx, workflowId, park, [...outcomeReport(park.answer.questionId, 'amendment', body), ...commentReport(`${park.answer.key}:amendment`, body)]);
  }
}

// A CLI answer leaves open Warren questions behind: queue the
// answered-elsewhere outcome, then the controller withdrawal (spec AC7).
export function reconcileLedgerAnswer(ctx, workflowId, park) {
  if (park?.answer?.source !== 'cli') return;
  const reports = [];
  for (const [key, posts] of Object.entries(park.posts)) {
    const questionId = posts.warren?.questionId;
    if (!questionId) continue;
    reports.push(...outcomeReport(questionId, 'answered-elsewhere',
      `Answered on the host with \`gatereeve warren answer\`: ${park.answer.optionId}. ${park.answer.provenance ?? ''}`),
    ...withdrawReport(questionId, `Answered elsewhere (${key})`, `outcome:${questionId}:answered-elsewhere`));
  }
  if (reports.length) queueReports(ctx, workflowId, park, reports);
}
