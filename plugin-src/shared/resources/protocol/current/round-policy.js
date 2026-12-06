import { requireThat, identity } from './contracts.js';

// Round policy (spec AC6, interview D7, D14, D23). One review scope is a slice
// PR candidate scope, the feature-final review or one planning document. One
// round is one paired (or planning) review of one candidate revision, counted
// even when a reviewer was UNAVAILABLE. Only a human-approved amendment resets
// the counter; observing the slice's integration closes its scope.
//
// Rounds recorded before this policy carry no `roundPolicy` marker and are not
// counted, so a resumed earlier-contract run starts at round 1 (spec AC11).
export const ROUND_POLICY = 'round-policy/1';
export const NARROW_FROM = 4;
export const HANDBACK_AT = 6;
export const ROUND_CHOICES = Object.freeze(['continue', 'split']);
// Goal round continuation (issue #230, Trent 2026-12-06: "Auto-continue to a
// cap"). In a goal run, round 6 to GOAL_ROUND_CAP of a scope continue without
// the human while the open blocking findings go down.
export const GOAL_ROUND_CAP = 10;
export const GOAL_CONTINUATION_POLICY = 'goal-round-continuation/1';
export const GOAL_CONTINUATION_RULE = `In a goal run, round r (${HANDBACK_AT} <= r <= ${GOAL_ROUND_CAP}) of a review scope continues without the human when round r-1 is complete (every reporting provider's latest report in it is PASS or FAIL, with two providers for a boundary round) and its open blocking count is 0 or lower than the latest complete round before it; otherwise, and past round ${GOAL_ROUND_CAP}, the scope hands back. A report's open blocking count is its non-low findings flagged blocking plus its present dispositions of earlier non-low blocking findings.`;

export const boundaryScope = candidate => candidate.scope === 'FEATURE' ? 'feature-final' : 'slice';
export const planningScope = artifact => `planning:${artifact}`;
// Findings from earlier contracts have no severity and block exactly as before.
export const severityOf = finding => ['high', 'medium', 'low'].includes(finding?.severity) ? finding.severity : 'unrated';

// Projection hooks, called from core.js project() in event order.
// Only consecutive reviews of one revision share a round; returning to an
// earlier revision is a new round, so the counter never moves backwards.
export function countRound(state, scope, revision, details) {
  const entry = state.reviewScopes[scope] ??= { scope, round: 0, revisions: [], decisions: [], continuations: [] };
  if (entry.revisions.at(-1)?.revision !== revision) entry.revisions.push({ round: ++entry.round, revision, ...details });
}
export function resetRounds(state, event) {
  for (const entry of Object.values(state.reviewScopes)) state.reviewScopeHistory.push({ ...entry, closed: { reason: 'amendment', event } });
  state.reviewScopes = {};
}
export function closeScope(state, scope, reason, event) {
  const entry = state.reviewScopes[scope];
  if (!entry) return;
  state.reviewScopeHistory.push({ ...entry, closed: { reason, event } });
  delete state.reviewScopes[scope];
}
export function recordRoundDecision(state, value, event) {
  const entry = state.reviewScopes[value.reviewScope];
  if (!entry) return;
  // A human answer to a goal hand-back before round 6 started names the
  // handed-back round, so it covers that round onward (issue #230).
  entry.decisions.push({ choice: value.choice, round: Math.max(entry.round, Number.isSafeInteger(value.round) ? value.round : 0), event });
  // A split ends this scope: each part starts its own count at round 1.
  if (value.choice === 'split') closeScope(state, value.reviewScope, 'split', event);
}

// A goal continuation evaluation of one round (ROUND_CONTINUATION). Records
// from an earlier epoch of the scope never apply.
export function recordContinuation(state, value, event) {
  const entry = state.reviewScopes[value.reviewScope];
  if (!entry || value.epoch !== scopeEpoch(state, value.reviewScope)) return;
  (entry.continuations ??= []).push({ ...value, event });
}
export const latestContinuation = (state, scope, round) => state.reviewScopes?.[scope]?.continuations?.findLast(row => row.round === round) ?? null;

// Round of one revision in its scope (its latest review), or null when the
// revision was reviewed before this policy (legacy: original blocking
// applies, no hand-back).
export function roundOf(state, scope, revision) {
  return state.reviewScopes?.[scope]?.revisions.findLast(row => row.revision === revision)?.round ?? null;
}
// Times this scope has closed (integration, split, amendment): a review's
// `roundPolicy.epoch`, so records and round groups of a closed scope never
// match a later scope with the same name and revision (issue #144).
export const scopeEpoch = (state, scope) => (state.reviewScopeHistory ?? []).filter(entry => entry.scope === scope).length;
// Whether a revision is the scope's current round (a re-review of it is not a new round).
export const currentRevision = (state, scope, revision) => state.reviewScopes?.[scope]?.revisions.at(-1)?.revision === revision;
// The round a review of this revision belongs to: its counted round, or the
// next round when the revision is new to an open scope (a review not yet
// counted, such as an individual gate.execute review, never reads as legacy).
// Null only when no round of the scope ran under this policy (spec AC11).
export function scheduledRound(state, scope, revision) {
  const scoped = state.reviewScopes?.[scope];
  if (!scoped) return null;
  return currentRevision(state, scope, revision) ? scoped.round : scoped.round + 1;
}
// Count the round before any review of a new revision starts, on every entry
// path (review.execute, an individual selection-tagged gate.execute, a planning
// review), so provider failures and individual reviews advance the counter.
// Idempotent: concurrent peers of one round record it once.
export async function countReviewRound(core, scope, revision, candidate = null, documents = null) {
  while (true) {
    const { state } = await core.state();
    if (currentRevision(state, scope, revision)) return state;
    const after = state.reviewScopes?.[scope]?.round ?? 0;
    // A planning round keeps its documents, so a provider failure still leaves
    // the next round's regression baseline.
    const payload = { roundPolicy: { policy: ROUND_POLICY, scope, revision }, candidate, after, ...(documents ? { documents } : {}) };
    try { return (await core.append(state, 'ROUND_COUNTED', payload, { id: `round_count_${identity({ scope, revision, after }).slice(7, 71)}`, hash: identity(payload) })).state; }
    catch (error) { if (!/^Concurrent update;/u.test(error.message)) throw error; }
  }
}
// A new revision past round 6 is not reviewed until the human decides (AC6).
// In a goal run, a new revision is not reviewed at round 6 or later without a
// decision for that round: a human decision, or the goal continuation policy's
// `continue` for exactly that round (issue #230), so a hand-back uses no round.
export function assertRoundOpen(state, scope, revision, goal = false) {
  const scoped = state.reviewScopes?.[scope];
  if (!scoped || currentRevision(state, scope, revision)) return;
  if (goal) {
    const next = scoped.round + 1;
    requireThat(next < HANDBACK_AT || roundDecision(state, scope, next), goalRefusal(state, scope, next));
    return;
  }
  requireThat(scoped.round < HANDBACK_AT || roundDecision(state, scope),
    roundHandBack(state, scope, scoped.round, goal) ?? 'Review round hand-back');
}
export function previousRevision(state, scope, round) {
  return state.reviewScopes?.[scope]?.revisions.find(row => row.round === round - 1) ?? null;
}
// The human's review-rounds decision covers every later round of its scope in
// every autonomy.
export function humanRoundDecision(state, scope) {
  return state.reviewScopes?.[scope]?.decisions.findLast(row => row.round >= HANDBACK_AT) ?? null;
}
// The decision covering `round` (default: the scope's current round): the
// human's, or else the goal policy's latest `continue` for exactly that round,
// valid only while the run is at goal under the autonomy grant that recorded
// it. Any autonomy change voids it.
export function roundDecision(state, scope, round = state.reviewScopes?.[scope]?.round ?? null) {
  const human = humanRoundDecision(state, scope);
  if (human) return human;
  if (round === null || round < HANDBACK_AT || state.dials?.autonomy?.value !== 'goal') return null;
  const latest = latestContinuation(state, scope, round);
  return latest?.outcome === 'continue' && latest.autonomy === state.dials.autonomy.event
    ? { choice: 'continue', round, policy: latest.policy?.id ?? GOAL_CONTINUATION_POLICY, event: latest.event } : null;
}
// Why a goal run may not start round `next`: a recoverable incomplete round
// names its recovery; the cap and findings that stopped going down park.
function goalRefusal(state, scope, next) {
  const latest = latestContinuation(state, scope, next);
  if (latest?.outcome === 'hand-back' && latest.kind === 'incomplete')
    return `Review scope ${scope} cannot start round ${next}: ${latest.reason}. Re-review the round ${next - 1} revision (prepare that same candidate content again if the source moved) to complete it, then retry; park only if its reviews stay incomplete`;
  return `Review scope ${scope} cannot start round ${next}: ${latest?.reason ?? `no goal continuation was recorded for round ${next}`}. A goal run records goal.park with the PR and round evidence; a human review-rounds decision, an amendment or a waiver resumes it`;
}
export function band(round) {
  if (round === null || round === undefined) return 'legacy';
  return round < NARROW_FROM ? 'all-non-low' : round < HANDBACK_AT ? 'high-and-medium-regressions' : 'hand-back';
}

// Whether a finding blocks under the schedule. The reviewer's `blocking` flag
// stays the in-scope, failure-scenario judgment; low never blocks (B1 also
// forces it false). Rounds 4-5, and later rounds after a human continue or
// split, keep only high findings and medium regressions of the previous fix.
export function scheduledBlocking(finding, { round = null, regression = false } = {}) {
  if (!finding?.blocking) return false;
  const severity = severityOf(finding);
  if (severity === 'low') return false;
  if (round === null || round < NARROW_FROM || severity === 'unrated') return true;
  return severity === 'high' || (severity === 'medium' && regression);
}

// The hand-back at round 6 and later: not qualifying until the human records
// continue, amend (which resets the counter), waive or split. In a goal run
// the continuation policy's `continue` for the round also qualifies it;
// otherwise a goal run parks.
export function roundHandBack(state, scope, round, goal) {
  if (round === null || round < HANDBACK_AT || roundDecision(state, scope, round)) return null;
  const latest = goal ? latestContinuation(state, scope, round) : null;
  return goal
    ? `Review scope ${scope} reached round ${round}${latest ? ` (${latest.reason})` : ''}: a goal run records goal.park with the PR and round evidence; adjudication past round ${HANDBACK_AT - 1} is refused`
    : `Review scope ${scope} reached round ${round}: the review is not qualifying until the human records continue or split (human.decide kind review-rounds), an amendment, or a waiver`;
}
export function refuseLateAdjudication(round) {
  requireThat(round === null || round === undefined || round < HANDBACK_AT,
    `Adjudication at round ${round} is refused: from round ${HANDBACK_AT} the review hands back to the human (goal runs record goal.park)`);
}

// Status projection: every open scope with its round, band and next step.
export function roundStatus(state, { light = false, goal = false } = {}) {
  const scopes = Object.values(state.reviewScopes ?? {}).map(entry => {
    const latest = entry.continuations?.at(-1);
    return { scope: entry.scope, round: entry.round, band: band(entry.round),
      decision: roundDecision(state, entry.scope, entry.round), handBack: roundHandBack(state, entry.scope, entry.round, goal),
      ...(latest ? { continuation: { round: latest.round, outcome: latest.outcome, kind: latest.kind, reason: latest.reason, cap: latest.policy?.cap ?? GOAL_ROUND_CAP, event: latest.event } } : {}) };
  });
  const advice = [];
  if (light) for (const entry of scopes) if (entry.round >= NARROW_FROM) advice.push(`Light run review scope ${entry.scope} is at round ${entry.round}: consider raising rigor (run.set-dial rigor full); this is advice only`);
  for (const entry of scopes) if (entry.handBack) advice.push(entry.handBack);
  for (const entry of scopes) if (goal && entry.continuation?.outcome === 'hand-back' && entry.continuation.round > entry.round)
    advice.push(`Goal continuation of ${entry.scope} round ${entry.continuation.round}: ${entry.continuation.reason}`);
  return { policy: ROUND_POLICY, scopes, advice };
}

// The open blocking count of one review report (issue #230): its non-low
// findings flagged blocking, plus its present dispositions of earlier non-low
// blocking findings (`known`: finding ID -> finding). Each ID counts once.
export function openBlocking(report, known = new Map()) {
  const open = new Set();
  for (const finding of report?.findings ?? []) if (finding?.blocking && severityOf(finding) !== 'low') open.add(finding.id ?? finding);
  for (const row of report?.dispositions ?? []) {
    const earlier = known.get(row?.id);
    if (row?.status === 'present' && earlier?.blocking && severityOf(earlier) !== 'low') open.add(row.id);
  }
  return open.size;
}
// One round's evidence from each provider's latest report in it (its
// perspective, whatever the outcome). `reports`: [{provider, report}] in run
// order; `report` null when unreadable. Complete when at least `providers`
// providers report and each one's latest report is a validated PASS or FAIL.
export function roundEvidence(round, revision, reports, known, providers) {
  const latest = new Map();
  for (const row of reports) latest.set(row.provider, row.report);
  const values = [...latest.values()];
  const complete = latest.size >= providers && values.every(report => report && ['PASS', 'FAIL'].includes(report.outcome) && !report.unvalidatedVerdict && !report.invalidVerdictContract);
  return { round, revision, complete, blocking: complete ? values.reduce((sum, report) => sum + openBlocking(report, known), 0) : null };
}
// The goal continuation rule for round `round` of a scope (issue #230).
// `rounds`: the scope's per-round evidence rows of its current epoch.
export function continuationOutcome(rounds, round) {
  const byRound = [...rounds].sort((a, b) => a.round - b.round);
  const previous = byRound.find(row => row.round === round - 1) ?? null;
  const row = item => ({ round: item.round, revision: item.revision ?? null, complete: item.complete, blocking: item.blocking });
  if (round > GOAL_ROUND_CAP)
    return { outcome: 'hand-back', kind: 'cap', reason: `round ${round} is past the goal continuation cap (round ${GOAL_ROUND_CAP})`, compared: previous ? [row(previous)] : [] };
  if (!previous?.complete)
    return { outcome: 'hand-back', kind: 'incomplete', reason: `round ${round - 1} has no complete review, so convergence cannot be shown`, compared: previous ? [row(previous)] : [] };
  if (previous.blocking === 0)
    return { outcome: 'continue', kind: 'clear', reason: `round ${round - 1} has no open blocking findings`, compared: [row(previous)] };
  const earlier = byRound.filter(item => item.round < round - 1 && item.complete).at(-1) ?? null;
  if (!earlier)
    return { outcome: 'hand-back', kind: 'no-baseline', reason: `round ${round - 1} has ${previous.blocking} open blocking findings and no earlier complete round to compare`, compared: [row(previous)] };
  const compared = [row(earlier), row(previous)];
  return previous.blocking < earlier.blocking
    ? { outcome: 'continue', kind: 'converging', reason: `open blocking findings went down from ${earlier.blocking} (round ${earlier.round}) to ${previous.blocking} (round ${previous.round})`, compared }
    : { outcome: 'hand-back', kind: 'not-converging', reason: `findings stopped going down: ${earlier.blocking} open blocking findings in round ${earlier.round}, ${previous.blocking} in round ${previous.round}`, compared };
}
