// Sweep answer handling (spec AC3, AC4, AC7, AC8): read the inbox answer or
// console withdrawal, validate, record, apply once, report, and reconcile.
import { findOption } from './warren-park.js';
import { recordAnswer, recordRejection, recordEffect, closePark, currentPark, questionKey, MAX_REPLACEMENTS } from './warren-park-ledger.js';
import { policySnippet } from './warren-policy.js';
import { followUpComment, amendmentComment } from './warren-questions.js';
import { answerAuthority, answerRemedy, validateAnswer } from './warren-answer.js';
import { iso, outcome, comment } from './warren-sweep-notify.js';

const tag = park => park.parkId.slice(7, 39);

// The current question's answer or console withdrawal, or null.
async function observeAnswer(ctx, park) {
  const post = park.posts[questionKey(park)]?.warren;
  if (park.answer || !post?.questionId) return null;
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
// Record a rejection with its reason as a keyed outcome (spec R6).
async function reject(ctx, { workflowId, park, key, questionId, answer, reason }) {
  recordRejection(ctx.ledger, workflowId, { parkId: park.parkId, key, answer, reason, at: iso(ctx.now) });
  const next = park.replacements < MAX_REPLACEMENTS ? ' A replacement question follows.' : ' The park now needs T3.';
  await outcome(ctx, { workflowId, park, questionId, key: `rejection-${park.rejections.length + 1}`, body: `This answer could not be applied: ${reason}.${next}` });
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
  if (problem) await reject(ctx, { workflowId, park, key, questionId, answer: { optionId: a.optionId, revision: String(a.revision) }, reason: problem });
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

// Apply a recorded answer once (spec AC3); the effect record makes it idempotent.
export async function applyAnswer(ctx, workflowId, admission, park) {
  if (!park.answer || park.effect) return;
  const answer = park.answer, option = findOption(park.record, answer.optionId), fragment = option.authorizes;
  const allowanceBefore = ctx.ledger.status(workflowId).lifecycle.allowance;
  const authority = answerAuthority(answer, option);
  const questionUrl = park.posts[answer.key]?.warren?.url ?? null;
  const carried = { parkId: park.parkId, questionId: answer.questionId ?? null, optionId: option.id, fragment, note: answer.note,
    authority, remedy: answerRemedy({ ...answer, questionUrl }, option) };
  let effect;
  try { effect = await effectOf(ctx, { workflowId, admission, park, fragment, authority, carried }); }
  catch (error) {
    // An answer the workflow cannot act on is rejected and re-asked (spec R6).
    await reject(ctx, { workflowId, park, key: answer.key, questionId: answer.questionId, answer: { optionId: answer.optionId, revision: answer.revision },
      reason: ctx.redact(String(error.message)).slice(0, 300) });
    return;
  }
  recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect: { ...effect, authority } });
  const latest = currentPark(ctx.ledger.status(workflowId).lifecycle);
  const snippet = policySnippet(fragment, { repository: admission.preparation.repository, allowance: allowanceBefore });
  const body = followUpComment({ key: questionKey(latest), effect, snippet,
    answer: { label: option.label, note: answer.note, labels: answer.labels, provenance: authority.context } });
  await outcome(ctx, { workflowId, park: latest, questionId: answer.questionId, key: 'answer', body });
  await comment(ctx, { workflowId, park: latest, key: `${answer.key}:answer`, body });
  if (['handle-in-t3', 'cancel'].includes(fragment.kind)) closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: fragment.kind, at: iso(ctx.now) });
  if (effect.coordinate) await ctx.deps.spawnCoordinator(workflowId);
}

// "Amendment recorded" (spec AC4): once the checkpoint holds an amend naming
// the question, post the diff exactly once.
export async function amendmentRecorded(ctx, workflowId, admission, lifecycle) {
  for (const park of lifecycle.parks ?? []) {
    if (park.answer?.optionId !== 'amend' || !park.effect || park.comments[`${park.answer.key}:amendment`]?.status === 'sent') continue;
    const amend = await ctx.deps.amendmentFor(lifecycle, admission, park);
    if (!amend) continue;
    const body = amendmentComment({ key: park.answer.key, note: park.answer.note, diff: amend.diff, question: park.answer.questionId ?? park.parkId });
    await outcome(ctx, { workflowId, park, questionId: park.answer.questionId, key: 'amendment', body });
    await comment(ctx, { workflowId, park, key: `${park.answer.key}:amendment`, body });
  }
}

// A CLI answer leaves an open Warren question behind: append the
// answered-elsewhere outcome and withdraw it as the controller (spec AC7).
export async function reconcileLedgerAnswer(ctx, workflowId, park) {
  if (park?.answer?.source !== 'cli') return;
  for (const [key, posts] of Object.entries(park.posts)) {
    const questionId = posts.warren?.questionId;
    if (!questionId || park.outcomes[`${questionId}:answered-elsewhere`]) continue;
    try {
      if ((await ctx.deps.questions.get(questionId)).state !== 'open') continue;
      await outcome(ctx, { workflowId, park, questionId, key: 'answered-elsewhere',
        body: `Answered on the host with \`gatereeve warren answer\`: ${park.answer.optionId}. ${park.answer.provenance ?? ''}` });
      await ctx.deps.questions.withdraw(questionId, { by: 'controller', note: `Answered elsewhere (${key})` });
    } catch { /* Retried next sweep. */ }
  }
}
