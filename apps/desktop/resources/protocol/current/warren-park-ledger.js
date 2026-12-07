// Park handback records in the host lifecycle ledger (spec AC2, AC3, AC6,
// AC8). Every write goes through the ledger's idempotent change(), so a
// repeated or killed sweep replays the same operation identity. Records are
// kept indefinitely; nothing here deletes them.
import { identity, requireThat } from './contracts.js';
import { validatePolicy } from './warren-policy.js';

export const CHANNELS = Object.freeze(['warren', 'github', 'slack']);
export const SLACK_MAX_ATTEMPTS = 3;
export const MAX_REPLACEMENTS = 3;
const opId = (prefix, value) => `${prefix}-${identity(value).slice(7, 47)}`;
const clone = value => structuredClone(value);

export function ensureHostTables(ledger) {
  ledger.db.exec('CREATE TABLE IF NOT EXISTS host_records(key TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;');
}
export function hostRecord(ledger, key) {
  ensureHostTables(ledger);
  const row = ledger.db.prepare('SELECT body FROM host_records WHERE key=?').get(key);
  return row ? JSON.parse(row.body) : null;
}
export function setHostRecord(ledger, key, body) {
  ensureHostTables(ledger);
  ledger.db.prepare('INSERT INTO host_records VALUES (?,?) ON CONFLICT(key) DO UPDATE SET body=excluded.body').run(key, JSON.stringify(body));
}

// Workflows in admission order; the sweep chooses which are non-terminal.
export function listWorkflows(ledger) {
  return ledger.db.prepare('SELECT id FROM workflows ORDER BY rowid').all().map(row => row.id);
}
export const terminalWorkflow = lifecycle => Boolean(lifecycle.cancelled && !lifecycle.active && !lifecycle.pending);

// Dispatch-time snapshot (spec AC6): outside admissionId, recorded once.
// A later dispatch of the same workflow with a different file is refused, so
// a dispatched workflow never sees a live edit.
export function recordPolicySnapshot(ledger, workflowId, snapshot) {
  validatePolicy(snapshot.policy, 'snapshot');
  return ledger.change(workflowId, opId('policy', { digest: snapshot.digest }), { kind: 'policy-snapshot', snapshot }, state => {
    requireThat(!state.policy || state.policy.digest === snapshot.digest,
      'This workflow already holds a different policy snapshot; a dispatched workflow never re-reads the live policy file');
    state.policy = clone(snapshot);
  });
}
export const policySnapshot = lifecycle => lifecycle.policy ?? null;

export const currentPark = lifecycle => (lifecycle.parks ?? []).at(-1) ?? null;
export const parkById = (lifecycle, parkId) => (lifecycle.parks ?? []).find(item => item.parkId === parkId) ?? null;
export const questionKey = park => park.replacements ? `${park.parkId}#${park.replacements}` : park.parkId;

// Each mutation binds the ledger revision it saw, so two intentional writes
// with equal content (a retry at the same instant) are distinct operations.
function mutatePark(ledger, workflowId, prefix, input, mutate) {
  const revision = ledger.status(workflowId).lifecycle.revision;
  return ledger.change(workflowId, opId(prefix, { ...input, revision }), { kind: prefix, revision, ...input }, state => {
    const park = (state.parks ?? []).find(item => item.parkId === input.parkId);
    requireThat(park, `Unknown park ${input.parkId}`);
    mutate(park, state);
  });
}

// A new park record (spec AC1). Replays of the same parkId are no-ops.
export function recordPark(ledger, workflowId, record, at) {
  const existing = parkById(ledger.status(workflowId).lifecycle, record.parkId);
  if (existing) return { state: ledger.status(workflowId).lifecycle, replayed: true };
  return ledger.change(workflowId, opId('park', { parkId: record.parkId }), { kind: 'park-recorded', record, at }, state => {
    state.parks = [...(state.parks ?? []), { parkId: record.parkId, baseParkId: record.baseParkId ?? record.parkId, record: clone(record), at,
      replacements: 0, posts: {}, answer: null, rejections: [], effect: null, reports: [], needsT3: false, reclassifiedAs: null, closed: null }];
  });
}

// One channel's result for one posted question (spec AC2, S9). `status` is
// pending, sending (Slack only: recorded just before the request, #241), sent,
// failed, uncertain, not-configured or unavailable.
export function recordPost(ledger, workflowId, { parkId, key, channel, status, detail = {}, at }) {
  requireThat(CHANNELS.includes(channel), `Unknown channel ${channel}`);
  return mutatePark(ledger, workflowId, 'notify', { parkId, key, channel, status, detail, at }, park => {
    const posts = park.posts[key] ??= {};
    const prior = posts[channel] ?? { attempts: 0 };
    requireThat(prior.status !== 'sent' || status === 'sent', `Channel ${channel} already sent for ${key}`);
    const attempts = prior.attempts + (status === 'pending' ? 1 : 0);
    posts[channel] = { ...prior, ...clone(detail), status, attempts, at };
  });
}
// Whether a channel should be attempted now for this posted question.
export function channelDue(park, key, channel) {
  const post = park.posts[key]?.[channel];
  if (!post) return true;
  if (['sent', 'uncertain', 'not-configured'].includes(post.status)) return false;
  // Sweeps never overlap, so a two-step Slack `pending` seen here was left by
  // a killed sweep before it sent anything: retry it. `sending`, and an
  // unmarked `pending` from an earlier version, may have been delivered and
  // are never retried (#241).
  if (channel === 'slack') return (post.status === 'failed' || post.status === 'pending' && post.twoStep === true) && post.attempts < SLACK_MAX_ATTEMPTS;
  // A pending Warren post retries under the same idempotency key; a pending
  // GitHub comment is retried only after its marker search finds nothing.
  return ['failed', 'unavailable', 'pending'].includes(post.status);
}

// The accepted answer (spec AC3, AC7, R13). One per park; a second is refused.
export function recordAnswer(ledger, workflowId, { parkId, key, answer }) {
  return mutatePark(ledger, workflowId, 'answer', { parkId, key, answer }, park => {
    requireThat(!park.answer, `Park ${parkId} already has an answer`);
    requireThat(key === questionKey(park), 'The answer names a replaced question');
    park.answer = clone({ ...answer, key });
    if (answer.labels?.includes('false-block')) park.reclassifiedAs = 'false-block';
  });
}
// A rejected answer (spec R6): retained with its reason; the park gets a
// replacement question unless 3 already exist, then it is flagged needs-T3.
export function recordRejection(ledger, workflowId, { parkId, key, answer, reason, at }) {
  return mutatePark(ledger, workflowId, 'reject', { parkId, key, reason, answer, at }, park => {
    requireThat(key === questionKey(park), 'The rejection names a replaced question');
    park.rejections.push(clone({ key, reason, answer, at }));
    park.answer = null;
    if (park.replacements < MAX_REPLACEMENTS) park.replacements += 1;
    else park.needsT3 = true;
  });
}
export function recordEffect(ledger, workflowId, { parkId, effect }) {
  return mutatePark(ledger, workflowId, 'effect', { parkId, effect }, park => {
    requireThat(!park.effect, `Park ${parkId} effect already recorded`);
    park.effect = clone(effect);
  });
}
// The answered handback is consumed once its effect resumes the workflow, so
// a later identical handback becomes a new park occurrence (spec R6, R14).
export function acknowledgeHandback(ledger, workflowId, parkId) {
  const { handback } = ledger.status(workflowId).lifecycle;
  if (!handback) return null;
  return ledger.change(workflowId, opId('handback-ack', { parkId, handback }), { kind: 'park-handback-acknowledged', parkId, handback }, state => {
    if (identity(state.handback ?? null) === identity(handback)) state.handback = null;
  });
}
// The identity of the park a handback implies now: the open park for that
// base, or a new occurrence once earlier ones were answered or closed.
export function occurrenceId(lifecycle, baseId) {
  const same = (lifecycle.parks ?? []).filter(item => (item.baseParkId ?? item.parkId) === baseId);
  const open = same.find(item => !item.effect && !item.closed);
  if (open) return open.parkId;
  // A park left for T3 (or cancelled) stays answered while its handback persists.
  const held = same.findLast(item => ['handle-in-t3', 'withdrawn', 'cancel'].includes(item.closed?.reason));
  if (held && held === same.at(-1)) return held.parkId;
  return same.length ? identity({ base: baseId, occurrence: same.length }) : baseId;
}
export function closePark(ledger, workflowId, { parkId, reason, at }) {
  return mutatePark(ledger, workflowId, 'close', { parkId, reason, at }, park => { park.closed ??= { reason, at }; });
}

// Durable report queue (spec AC3, AC4, AC7): every outcome, comment and
// controller withdrawal is enqueued with its redacted body before any send,
// so a failed or interrupted send is retried by a later sweep. Reports keep
// insertion order; a key is enqueued at most once.
export function enqueueReports(ledger, workflowId, parkId, reports) {
  const park = parkById(ledger.status(workflowId).lifecycle, parkId);
  const fresh = reports.filter(report => !park.reports?.some(item => item.key === report.key));
  if (!fresh.length) return null;
  return mutatePark(ledger, workflowId, 'report', { parkId, reports: fresh }, target => {
    target.reports = [...(target.reports ?? []), ...fresh.map(report => ({ ...clone(report), status: 'pending' }))];
  });
}
export function markReport(ledger, workflowId, { parkId, key, status, detail = {}, at }) {
  return mutatePark(ledger, workflowId, 'report-mark', { parkId, key, status, detail, at }, park => {
    const report = park.reports.find(item => item.key === key);
    requireThat(report && report.status !== 'sent', `Report ${key} is unknown or already sent`);
    Object.assign(report, clone(detail), { status, at });
  });
}
export const pendingReports = park => (park.reports ?? []).filter(item => item.status !== 'sent');

// The allowance extension one park authorized, recorded once so a failed
// dispatch after it can be retried without extending twice (spec R5).
export function recordExtension(ledger, workflowId, parkId, extension) {
  return mutatePark(ledger, workflowId, 'extension', { parkId, extension }, park => {
    requireThat(!park.extension, `Park ${parkId} already extended the allowance`);
    park.extension = clone(extension);
  });
}

// The latest answer the ledger refused (for lack of allowance) that no later
// extension has carried on yet (decision S29).
export function refusedAnswer(lifecycle) {
  const park = (lifecycle.parks ?? []).findLast(item => item.effect?.refused && item.effect.carried && !item.carriedBy);
  return park ? park.effect.carried : null;
}
export function markCarried(ledger, workflowId, parkId, by) {
  return mutatePark(ledger, workflowId, 'carried', { parkId, by }, park => { park.carriedBy ??= by; });
}

// Answered parks whose run.continue host finalization records in the run's
// checkpoint, derived from this ledger alone (#224 R5, #260). The host final
// checkpoint accepts a RESUMED only for one of these exact operations.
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
