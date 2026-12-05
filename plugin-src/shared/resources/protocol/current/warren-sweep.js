// One-shot park sweep (spec AC2, AC3, AC4, AC8; design §2). Run every few
// minutes by Dagu. For each non-terminal workflow it records the park,
// notifies each channel at most once per posted question, turns an answer into
// recorded human authority and resumes, latches cancel on a console
// withdrawal, restarts a dead controller, and sends one daily digest. Its
// state is the lifecycle ledger, so a missed, killed or repeated sweep is
// harmless. It never reads the live policy file (only dispatch snapshots).
import { requireThat } from './contracts.js';
import { CurrentStore } from './store.js';
import { project } from './core.js';
import { hostParkRecord, findOption } from './warren-park.js';
import { listWorkflows, terminalWorkflow, recordPark, recordPost, channelDue, recordAnswer, recordRejection, recordEffect,
  recordOutcome, recordComment, closePark, currentPark, questionKey, hostRecord, setHostRecord, policySnapshot, MAX_REPLACEMENTS }
  from './warren-park-ledger.js';
import { autoExtendedAllowance, policyAuthority, policySnippet } from './warren-policy.js';
import { warrenQuestionRequest, parkComment, slackLine, followUpComment, amendmentComment, digestText, parkMarker, redactDeep } from './warren-questions.js';
import { answerAuthority, answerRemedy, validateAnswer, answerRecorder } from './warren-answer.js';

const DAY = 24 * 3600 * 1000;
const iso = now => new Date(now()).toISOString();
const issueOf = admission => ({ repository: admission.preparation.repository, number: Number(admission.preparation.issue.stable.number) });

// The park the ledger currently implies, or null. The host table classifies
// the handback; an unresolved in-workload PARKED question takes precedence.
async function impliedPark(ctx, workflowId, admission, lifecycle) {
  const blockers = lifecycle.handback?.blockers ?? (lifecycle.phase === 'parked' && lifecycle.blocker ? [lifecycle.blocker] : null);
  if (!blockers || lifecycle.active || lifecycle.pending || !lifecycle.checkpoint) return null;
  const runId = lifecycle.handback?.runId ?? lifecycle.workloads.at(-1)?.runId ?? null;
  const checkpointId = lifecycle.checkpoint.checkpointId;
  const pr = lifecycle.pullRequest?.number ? { repository: admission.preparation.repository, number: lifecycle.pullRequest.number } : null;
  const agent = await ctx.deps.checkpointPark(lifecycle, admission);
  if (agent?.record) {
    const base = agent.record;
    return { ...base, context: { ...base.context, workflowId, checkpointId, runId, issue: issueOf(admission), pr } };
  }
  const failed = (lifecycle.hostedCi ?? []).findLast(row => row.outcome === 'not-qualified');
  const job = failed?.observed?.jobs?.find(item => item.conclusion === 'failure');
  const step = job?.steps?.find(item => item.conclusion === 'failure');
  return hostParkRecord({ workflowId, runId, checkpointId, phase: lifecycle.handback ? (lifecycle.phase ?? null) : 'parked', blockers,
    issue: issueOf(admission), pr, allowance: lifecycle.allowance, ci: job && step ? { failedJob: job.name, failedStep: step.name } : null,
    evidence: lifecycle.blockedDraft?.url ? [lifecycle.blockedDraft.url] : [] });
}
// Read the unresolved in-workload park from the retained checkpoint.
export async function checkpointPark(lifecycle, admission) {
  const store = new CurrentStore(lifecycle.checkpoint.directory, lifecycle.checkpoint.directory);
  const state = project(await store.events(admission.preparation.authority.runId));
  return state.park?.managed && state.park.record ? state.park : null;
}

async function notify(ctx, workflowId, admission, park) {
  const { deps, redact, now } = ctx, key = questionKey(park), record = redactDeep(park.record, redact);
  const replaces = park.replacements ? (park.replacements > 1 ? `${park.parkId}#${park.replacements - 1}` : park.parkId) : null;
  const owner = admission.preparation.repository.split('/')[0];
  const target = record.context.pr ?? record.context.issue;
  if (channelDue(park, key, 'warren')) {
    if (!await deps.questions.available()) recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'warren', status: 'unavailable', at: iso(now) });
    else {
      recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'warren', status: 'pending', at: iso(now) });
      try {
        const question = await deps.questions.create(warrenQuestionRequest(record, { workflowId, projectId: admission.warren.projectId,
          runId: record.context.runId, key, replaces, links: [{ label: 'Issue', url: `https://github.com/${target.repository}/issues/${record.context.issue.number}` }] }));
        recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'warren', status: 'sent', detail: { questionId: question.id, url: deps.questions.pageUrl(question.id) }, at: iso(now) });
      } catch (error) { recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'warren', status: 'failed', detail: { reason: redact(error.message).slice(0, 200) }, at: iso(now) }); }
    }
  }
  const latest = () => ctx.ledger.status(workflowId).lifecycle.parks.find(item => item.parkId === park.parkId).posts[key] ?? {};
  if (channelDue(park, key, 'github')) {
    const questionUrl = latest().warren?.status === 'sent' ? latest().warren.url : null;
    try {
      let url = await deps.github.find(target.repository, target.number, parkMarker(key));
      if (!url) {
        recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'github', status: 'pending', at: iso(now) });
        url = await deps.github.post(target.repository, target.number, redact(parkComment(record, { key, workflowId, owner, questionUrl, replaces })));
      }
      recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'github', status: 'sent', detail: { url }, at: iso(now) });
    } catch (error) { recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'github', status: 'failed', detail: { reason: redact(error.message).slice(0, 200) }, at: iso(now) }); }
  }
  const fresh = ctx.ledger.status(workflowId).lifecycle.parks.find(item => item.parkId === park.parkId);
  if (channelDue(fresh, key, 'slack')) {
    const posts = fresh.posts[key];
    const link = posts.warren?.status === 'sent' ? posts.warren.url : posts.github?.url ?? `https://github.com/${target.repository}/issues/${target.number}`;
    recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'slack', status: 'pending', at: iso(now) });
    const receipt = await deps.slack(redact(slackLine(record, { workflowId, link, replaces })));
    recordPost(ctx.ledger, workflowId, { parkId: park.parkId, key, channel: 'slack', status: receipt.status, detail: receipt.reason ? { reason: receipt.reason } : {}, at: iso(now) });
  }
}

// The answer for the current question: a ledger (CLI) answer, or the Warren
// question's answer or console withdrawal.
async function observeAnswer(ctx, workflowId, park) {
  const key = questionKey(park), post = park.posts[key]?.warren;
  if (park.answer || !post?.questionId) return null;
  let question;
  try { question = await ctx.deps.questions.get(post.questionId); } catch { return null; }
  if (question.state === 'withdrawn' && question.withdrawal?.by === 'console') return { kind: 'withdrawal', question };
  if (question.state !== 'answered') return null;
  return { kind: 'answer', question };
}

async function outcome(ctx, workflowId, park, questionId, key, body) {
  if (!questionId || park.outcomes[`${questionId}:${key}`]) return;
  try {
    await ctx.deps.questions.outcome(questionId, { key, body: ctx.redact(body), links: [] });
    recordOutcome(ctx.ledger, workflowId, { parkId: park.parkId, key: `${questionId}:${key}`, at: iso(ctx.now) });
  } catch { /* Retried on the next sweep under the same outcome key. */ }
}
async function comment(ctx, workflowId, park, key, body) {
  if (park.comments[key]?.status === 'sent') return;
  const target = park.record.context.pr ?? park.record.context.issue;
  try {
    let url = await ctx.deps.github.find(target.repository, target.number, parkMarker(key));
    if (!url) url = await ctx.deps.github.post(target.repository, target.number, ctx.redact(body));
    recordComment(ctx.ledger, workflowId, { parkId: park.parkId, key, status: 'sent', url, at: iso(ctx.now) });
  } catch { recordComment(ctx.ledger, workflowId, { parkId: park.parkId, key, status: 'failed', at: iso(ctx.now) }); }
}

async function handleAnswer(ctx, workflowId, admission, park) {
  const observed = await observeAnswer(ctx, workflowId, park);
  const key = questionKey(park), questionId = park.posts[key]?.warren?.questionId ?? null;
  if (observed?.kind === 'withdrawal') {
    const w = observed.question.withdrawal;
    const authority = { kind: 'human-confirmed', instruction: ctx.redact(w.note || 'withdrawn in Warren inbox'),
      context: `Withdrawal of Warren question ${questionId} for park ${park.parkId} at ${w.at} on Warren ${admission.warren.instanceId} by operator` };
    await ctx.deps.cancel({ workflowId, operationId: `park-withdraw-${park.parkId.slice(7, 39)}`, human: authority });
    recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect: { kind: 'cancel', summary: 'Cancellation latched after the console withdrawal', authority } });
    closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'withdrawn', at: iso(ctx.now) });
    return;
  }
  if (observed?.kind === 'answer') {
    const a = observed.question.answer;
    const candidate = { source: 'warren', questionId, revision: String(a.revision), answeredAt: a.answeredAt, actor: 'operator',
      instance: admission.warren.instanceId, optionId: a.optionId, note: a.note ?? null, labels: a.labels ?? [] };
    const problem = validateAnswer(park, candidate, { workflowId, checkpointId: ctx.ledger.status(workflowId).lifecycle.checkpoint?.checkpointId });
    if (problem) {
      recordRejection(ctx.ledger, workflowId, { parkId: park.parkId, key, answer: { optionId: a.optionId, revision: String(a.revision) }, reason: problem, at: iso(ctx.now) });
      await outcome(ctx, workflowId, park, questionId, `rejection-${park.rejections.length + 1}`,
        `This answer could not be applied: ${problem}.${park.replacements < MAX_REPLACEMENTS ? ' A replacement question follows.' : ' The park now needs T3.'}`);
      return;
    }
    recordAnswer(ctx.ledger, workflowId, { parkId: park.parkId, key, answer: ctx.answerRecord(park, candidate) });
  }
}

// Apply a recorded answer once (spec AC3). The effect record makes it idempotent.
async function applyAnswer(ctx, workflowId, admission, park) {
  if (!park.answer || park.effect) return;
  const answer = park.answer, option = findOption(park.record, answer.optionId), fragment = option.authorizes;
  const allowanceBefore = ctx.ledger.status(workflowId).lifecycle.allowance;
  const authority = answerAuthority(answer, option);
  const questionUrl = park.posts[answer.key]?.warren?.url ?? null;
  const carried = { parkId: park.parkId, questionId: answer.questionId ?? null, optionId: option.id, fragment, note: answer.note,
    authority, remedy: answerRemedy({ ...answer, questionUrl }, option) };
  let effect;
  if (fragment.kind === 'handle-in-t3') effect = { kind: 'handle-in-t3', summary: 'Question closed; the workflow stays parked for T3' };
  else if (fragment.kind === 'cancel') {
    await ctx.deps.cancel({ workflowId, operationId: `park-cancel-${park.parkId.slice(7, 39)}`, human: authority });
    effect = { kind: 'cancel', summary: 'Cancellation latched through the existing cancel path' };
  } else {
    try { effect = await ctx.deps.resume({ workflowId, admission, park, fragment, answer: carried }); }
    catch (error) {
      // An answer the workflow cannot act on is rejected with its reason and
      // re-asked (spec R6); it never leaves the park silently stuck.
      const reason = ctx.redact(String(error.message)).slice(0, 300);
      recordRejection(ctx.ledger, workflowId, { parkId: park.parkId, key: answer.key, answer: { optionId: answer.optionId, revision: answer.revision }, reason, at: iso(ctx.now) });
      await outcome(ctx, workflowId, park, answer.questionId, `rejection-${park.rejections.length + 1}`, `This answer could not be applied: ${reason}.`);
      return;
    }
  }
  recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect: { ...effect, authority } });
  const latest = currentPark(ctx.ledger.status(workflowId).lifecycle);
  const snippet = policySnippet(fragment, { repository: admission.preparation.repository, allowance: allowanceBefore });
  const label = { label: option.label, note: answer.note, labels: answer.labels, provenance: authority.context };
  const body = followUpComment({ key: questionKey(latest), answer: label, effect, snippet });
  await outcome(ctx, workflowId, latest, answer.questionId, 'answer', body);
  await comment(ctx, workflowId, latest, `${answer.key}:answer`, body);
  if (['handle-in-t3', 'cancel'].includes(fragment.kind)) closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: fragment.kind, at: iso(ctx.now) });
  if (effect.coordinate) await ctx.deps.spawnCoordinator(workflowId);
}

// "Amendment recorded" (spec AC4): once the checkpoint holds an amend whose
// context names the question, post the diff exactly once.
async function amendmentRecorded(ctx, workflowId, admission, lifecycle) {
  for (const park of lifecycle.parks ?? []) {
    if (park.answer?.optionId !== 'amend' || !park.effect || park.comments[`${park.answer.key}:amendment`]?.status === 'sent') continue;
    const amend = await ctx.deps.amendmentFor(lifecycle, admission, park);
    if (!amend) continue;
    const body = amendmentComment({ key: park.answer.key, note: park.answer.note, diff: amend.diff, question: park.answer.questionId ?? park.parkId });
    await outcome(ctx, workflowId, park, park.answer.questionId, 'amendment', body);
    await comment(ctx, workflowId, park, `${park.answer.key}:amendment`, body);
  }
}

// One workflow visit. Returns nothing; every effect is in the ledger.
export async function visitWorkflow(ctx, workflowId) {
  const { admission, lifecycle } = ctx.ledger.status(workflowId);
  if (terminalWorkflow(lifecycle)) return;
  if (lifecycle.active && !await ctx.deps.controllerLive(workflowId)) { await ctx.deps.spawnCoordinator(workflowId); return; }
  await amendmentRecorded(ctx, workflowId, admission, lifecycle);
  let park = currentPark(lifecycle);
  const implied = await impliedPark(ctx, workflowId, admission, lifecycle);
  if (implied && (!park || park.parkId !== implied.parkId)) {
    if (park && !park.answer && !park.closed) closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'superseded', at: iso(ctx.now) });
    // Stored records are redacted too (spec AC8); the parkId was computed first.
    recordPark(ctx.ledger, workflowId, redactDeep(implied, ctx.redact), iso(ctx.now));
    park = currentPark(ctx.ledger.status(workflowId).lifecycle);
  }
  if (!park || park.closed) return;
  if (!implied && !park.answer) {
    closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'resolved elsewhere', at: iso(ctx.now) });
    const questionId = park.posts[questionKey(park)]?.warren?.questionId;
    if (questionId) try { await ctx.deps.questions.withdraw(questionId, { by: 'controller', note: 'The park was resolved elsewhere.' }); } catch { /* best effort */ }
    return;
  }
  // Policy auto-extension instead of a question (spec AC6, R11).
  if (park.record.cause === 'allowance-exhausted' && !park.answer && !park.effect) {
    const snapshot = policySnapshot(lifecycle), total = autoExtendedAllowance(snapshot, lifecycle.allowance);
    if (total !== null) {
      const effect = await ctx.deps.resume({ workflowId, admission, park, fragment: { kind: 'extend-allowance', by: total - lifecycle.allowance },
        answer: null, policyAuthority: policyAuthority(snapshot) });
      recordEffect(ctx.ledger, workflowId, { parkId: park.parkId, effect: { ...effect, policy: snapshot.digest } });
      closePark(ctx.ledger, workflowId, { parkId: park.parkId, reason: 'policy auto-extension', at: iso(ctx.now) });
      if (effect.coordinate) await ctx.deps.spawnCoordinator(workflowId);
      return;
    }
  }
  if (!park.answer && !park.needsT3) await notify(ctx, workflowId, admission, park);
  const refreshed = currentPark(ctx.ledger.status(workflowId).lifecycle);
  if (!refreshed.answer && !refreshed.needsT3) await handleAnswer(ctx, workflowId, admission, refreshed);
  await reconcileLedgerAnswer(ctx, workflowId, currentPark(ctx.ledger.status(workflowId).lifecycle));
  await applyAnswer(ctx, workflowId, admission, currentPark(ctx.ledger.status(workflowId).lifecycle));
}

// A CLI answer leaves an open Warren question behind: append the
// answered-elsewhere outcome and withdraw it as the controller (spec AC7).
async function reconcileLedgerAnswer(ctx, workflowId, park) {
  if (!park?.answer || park.answer.source !== 'cli') return;
  for (const [key, posts] of Object.entries(park.posts)) {
    const questionId = posts.warren?.questionId;
    if (!questionId || park.outcomes[`${questionId}:answered-elsewhere`]) continue;
    try {
      const question = await ctx.deps.questions.get(questionId);
      if (question.state !== 'open') continue;
      await outcome(ctx, workflowId, park, questionId, 'answered-elsewhere', `Answered on the host with \`gatereeve warren answer\`: ${park.answer.optionId}. ${park.answer.provenance ?? ''}`);
      await ctx.deps.questions.withdraw(questionId, { by: 'controller', note: `Answered elsewhere (${key})` });
    } catch { /* Retried next sweep. */ }
  }
}

async function digest(ctx) {
  const now = ctx.now(), day = new Date(now).toLocaleDateString('en-CA');
  if (hostRecord(ctx.ledger, 'digest')?.day === day) return;
  const rows = [];
  for (const workflowId of listWorkflows(ctx.ledger)) {
    const lifecycle = ctx.ledger.status(workflowId).lifecycle, park = currentPark(lifecycle);
    if (!park || park.closed || park.answer || terminalWorkflow(lifecycle)) continue;
    if (park.needsT3 || now - Date.parse(park.at) > DAY)
      rows.push({ workflowId, at: park.at, needsT3: park.needsT3, question: ctx.redact(park.record.question), link: park.posts[questionKey(park)]?.warren?.url ?? park.posts[questionKey(park)]?.github?.url });
  }
  rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // Nothing to report: no DM, and the day stays open for a later sweep.
  if (!rows.length) return;
  const receipt = await ctx.deps.slack(ctx.redact(digestText(rows, now)));
  // One attempt per local day: a failed digest is reported, not retried.
  setHostRecord(ctx.ledger, 'digest', { day, sent: receipt.status === 'sent', status: receipt.status, count: rows.length, at: iso(ctx.now) });
}

// The sweep (spec AC2, R18): unvisited workflows first, a time budget, and
// `sweep-incomplete` (nonzero exit) when it runs out.
export async function sweepWarren({ ledger, deps, redact = value => value, now = () => Date.now(), budgetMs = 240000, answerRecord = answerRecorder(redact) }) {
  requireThat(typeof answerRecord === 'function', 'The sweep needs an answer recorder');
  const ctx = { ledger, deps, redact, now, answerRecord }, started = now();
  const all = listWorkflows(ledger), prior = hostRecord(ledger, 'sweep-cursor')?.pending ?? [];
  const order = [...prior.filter(id => all.includes(id)), ...all.filter(id => !prior.includes(id))];
  const visited = [], failures = [];
  for (const workflowId of order) {
    if (now() - started >= budgetMs) break;
    try { await visitWorkflow(ctx, workflowId); }
    catch (error) { failures.push({ workflowId, error: redact(String(error.message)).slice(0, 300) }); }
    visited.push(workflowId);
  }
  const remaining = order.filter(id => !visited.includes(id));
  setHostRecord(ledger, 'sweep-cursor', { pending: remaining, at: iso(now) });
  if (remaining.length) setHostRecord(ledger, 'sweep-incomplete', { at: iso(now), remaining: remaining.length });
  else if (now() - started < budgetMs) await digest(ctx);
  return { visited: visited.length, remaining: remaining.length, incomplete: remaining.length > 0, failures };
}
