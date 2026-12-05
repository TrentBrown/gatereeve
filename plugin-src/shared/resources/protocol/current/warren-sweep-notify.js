// Sweep park detection and notification (spec AC1, AC2, AC8). Each channel is
// attempted at most once per posted question, with its own ledger record, so
// a failed channel retries alone and never changes workflow state.
import { CurrentStore } from './store.js';
import { project } from './core.js';
import { hostParkRecord } from './warren-park.js';
import { recordPost, channelDue, recordOutcome, recordComment, currentPark, questionKey, listWorkflows, terminalWorkflow,
  hostRecord, setHostRecord } from './warren-park-ledger.js';
import { warrenQuestionRequest, parkComment, slackLine, digestText, parkMarker, redactDeep } from './warren-questions.js';

const DAY = 24 * 3600 * 1000;
export const iso = now => new Date(now()).toISOString();
const issueOf = admission => ({ repository: admission.preparation.repository, number: Number(admission.preparation.issue.stable.number) });
const parkOf = (ledger, workflowId, parkId) => ledger.status(workflowId).lifecycle.parks.find(item => item.parkId === parkId);

// Handback blockers, or a parked lifecycle blocker without a handback.
function parkBlockers(lifecycle) {
  if (lifecycle.handback?.blockers) return lifecycle.handback.blockers;
  return lifecycle.phase === 'parked' && lifecycle.blocker ? [lifecycle.blocker] : null;
}
// The failing job and step of the latest unqualified hosted CI observation.
function failedCi(lifecycle) {
  const failed = (lifecycle.hostedCi ?? []).findLast(row => row.outcome === 'not-qualified');
  const job = failed?.observed?.jobs?.find(item => item.conclusion === 'failure');
  const step = job?.steps?.find(item => item.conclusion === 'failure');
  return job && step ? { failedJob: job.name, failedStep: step.name } : null;
}
function parkContext(workflowId, admission, lifecycle) {
  const pr = lifecycle.pullRequest?.number ? { repository: admission.preparation.repository, number: lifecycle.pullRequest.number } : null;
  return { workflowId, checkpointId: lifecycle.checkpoint.checkpointId, runId: lifecycle.handback?.runId ?? lifecycle.workloads.at(-1)?.runId ?? null,
    issue: issueOf(admission), pr };
}

// The park the ledger currently implies, or null. An unresolved in-workload
// PARKED question takes precedence over the host cause table.
export async function impliedPark(ctx, workflowId, admission, lifecycle) {
  const blockers = parkBlockers(lifecycle);
  if (!blockers || lifecycle.active || lifecycle.pending || !lifecycle.checkpoint) return null;
  const context = parkContext(workflowId, admission, lifecycle);
  const agent = await ctx.deps.checkpointPark(lifecycle, admission);
  if (agent?.record) return { ...agent.record, context: { ...agent.record.context, ...context } };
  return hostParkRecord({ ...context, phase: lifecycle.handback ? (lifecycle.phase ?? null) : 'parked', blockers,
    allowance: lifecycle.allowance, ci: failedCi(lifecycle), evidence: lifecycle.blockedDraft?.url ? [lifecycle.blockedDraft.url] : [] });
}
// Read the unresolved in-workload park from the retained checkpoint.
export async function checkpointPark(lifecycle, admission) {
  const store = new CurrentStore(lifecycle.checkpoint.directory, lifecycle.checkpoint.directory);
  const state = project(await store.events(admission.preparation.authority.runId));
  return state.park?.managed && state.park.record ? state.park : null;
}

function post(ctx, n, channel, status, detail = {}) {
  recordPost(ctx.ledger, n.workflowId, { parkId: n.park.parkId, key: n.key, channel, status, detail, at: iso(ctx.now) });
}
const failure = (ctx, error) => ({ reason: ctx.redact(String(error.message)).slice(0, 200) });

async function notifyWarren(ctx, n) {
  if (!channelDue(n.park, n.key, 'warren')) return;
  if (!await ctx.deps.questions.available()) { post(ctx, n, 'warren', 'unavailable'); return; }
  post(ctx, n, 'warren', 'pending');
  try {
    const question = await ctx.deps.questions.create(warrenQuestionRequest(n.record, { workflowId: n.workflowId, projectId: n.admission.warren.projectId,
      runId: n.record.context.runId, key: n.key, replaces: n.replaces,
      links: [{ label: 'Issue', url: `https://github.com/${n.record.context.issue.repository}/issues/${n.record.context.issue.number}` }] }));
    post(ctx, n, 'warren', 'sent', { questionId: question.id, url: ctx.deps.questions.pageUrl(question.id) });
  } catch (error) { post(ctx, n, 'warren', 'failed', failure(ctx, error)); }
}
async function notifyGithub(ctx, n) {
  if (!channelDue(n.park, n.key, 'github')) return;
  const warren = parkOf(ctx.ledger, n.workflowId, n.park.parkId).posts[n.key]?.warren;
  const questionUrl = warren?.status === 'sent' ? warren.url : null;
  const owner = n.admission.preparation.repository.split('/')[0];
  try {
    let url = await ctx.deps.github.find(n.target.repository, n.target.number, parkMarker(n.key));
    if (!url) {
      post(ctx, n, 'github', 'pending');
      url = await ctx.deps.github.post(n.target.repository, n.target.number,
        ctx.redact(parkComment(n.record, { key: n.key, workflowId: n.workflowId, owner, questionUrl, replaces: n.replaces })));
    }
    post(ctx, n, 'github', 'sent', { url });
  } catch (error) { post(ctx, n, 'github', 'failed', failure(ctx, error)); }
}
async function notifySlack(ctx, n) {
  const fresh = parkOf(ctx.ledger, n.workflowId, n.park.parkId);
  if (!channelDue(fresh, n.key, 'slack')) return;
  const posts = fresh.posts[n.key];
  const link = posts.warren?.status === 'sent' ? posts.warren.url : posts.github?.url ?? `https://github.com/${n.target.repository}/issues/${n.target.number}`;
  post(ctx, n, 'slack', 'pending');
  const receipt = await ctx.deps.slack(ctx.redact(slackLine(n.record, { workflowId: n.workflowId, link, replaces: n.replaces })));
  post(ctx, n, 'slack', receipt.status, receipt.reason ? { reason: receipt.reason } : {});
}
// Post the current question once per channel: inbox first, so the comment can link it.
export async function notify(ctx, workflowId, admission, park) {
  const record = redactDeep(park.record, ctx.redact);
  const replaces = park.replacements > 1 ? `${park.parkId}#${park.replacements - 1}` : park.replacements ? park.parkId : null;
  const n = { workflowId, admission, park, record, key: questionKey(park), replaces, target: record.context.pr ?? record.context.issue };
  await notifyWarren(ctx, n);
  await notifyGithub(ctx, n);
  await notifySlack(ctx, n);
}

// A keyed Warren outcome (spec AC5), recorded once per question and key.
export async function outcome(ctx, { workflowId, park, questionId, key, body }) {
  if (!questionId || park.outcomes[`${questionId}:${key}`]) return;
  try {
    await ctx.deps.questions.outcome(questionId, { key, body: ctx.redact(body), links: [] });
    recordOutcome(ctx.ledger, workflowId, { parkId: park.parkId, key: `${questionId}:${key}`, at: iso(ctx.now) });
  } catch { /* Retried on the next sweep under the same outcome key. */ }
}
// A marked GitHub comment, posted at most once.
export async function comment(ctx, { workflowId, park, key, body }) {
  if (park.comments[key]?.status === 'sent') return;
  const target = park.record.context.pr ?? park.record.context.issue;
  try {
    const url = await ctx.deps.github.find(target.repository, target.number, parkMarker(key))
      ?? await ctx.deps.github.post(target.repository, target.number, ctx.redact(body));
    recordComment(ctx.ledger, workflowId, { parkId: park.parkId, key, status: 'sent', url, at: iso(ctx.now) });
  } catch { recordComment(ctx.ledger, workflowId, { parkId: park.parkId, key, status: 'failed', at: iso(ctx.now) }); }
}

// Digest rows: open questions older than 24 hours and needs-T3 parks.
function digestRows(ctx, now) {
  const rows = [];
  for (const workflowId of listWorkflows(ctx.ledger)) {
    const lifecycle = ctx.ledger.status(workflowId).lifecycle, park = currentPark(lifecycle);
    if (!park || park.closed || park.answer || terminalWorkflow(lifecycle)) continue;
    if (!park.needsT3 && now - Date.parse(park.at) <= DAY) continue;
    const posts = park.posts[questionKey(park)] ?? {};
    rows.push({ workflowId, at: park.at, needsT3: park.needsT3, question: ctx.redact(park.record.question), link: posts.warren?.url ?? posts.github?.url });
  }
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
// One daily digest (spec AC8). Nothing to report: no DM, and the day stays open.
export async function digest(ctx) {
  const now = ctx.now(), day = new Date(now).toLocaleDateString('en-CA');
  if (hostRecord(ctx.ledger, 'digest')?.day === day) return;
  const rows = digestRows(ctx, now);
  if (!rows.length) return;
  const receipt = await ctx.deps.slack(ctx.redact(digestText(rows, now)));
  // One attempt per local day: a failed digest is reported, not retried.
  setHostRecord(ctx.ledger, 'digest', { day, sent: receipt.status === 'sent', status: receipt.status, count: rows.length, at: iso(ctx.now) });
}
