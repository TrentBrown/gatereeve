// Goal round continuation rule (issue #230, Trent 2026-12-06: "Auto-continue
// to a cap"). Pure functions: in a goal run, rounds 6 to GOAL_ROUND_CAP of a
// review scope continue without the human while the open blocking findings
// go down.
export const GOAL_ROUND_CAP = 10;
export const GOAL_CONTINUATION_POLICY = 'goal-round-continuation/1';
export const GOAL_CONTINUATION_RULE = `In a goal run, round r (6 <= r <= ${GOAL_ROUND_CAP}) of a review scope continues without the human when round r-1 is complete (every reporting provider's latest report in it is PASS or FAIL, with two providers for a boundary round) and its open blocking count is 0 or lower than the latest complete round before it; otherwise, and past round ${GOAL_ROUND_CAP}, the scope hands back. A report's open blocking count is its non-low findings flagged blocking plus its present dispositions of earlier non-low blocking findings.`;

const openFinding = finding => Boolean(finding?.blocking) && finding.severity !== 'low';
// The open blocking count of one review report: its non-low findings flagged
// blocking, plus its present dispositions of earlier non-low blocking findings
// (`known`: finding ID -> finding). Each ID counts once.
// A present disposition of a finding whose definition is not known (for
// example its raising result is unreadable) makes the count unknown: null,
// never a lower number.
export function openBlocking(report, known = new Map()) {
  const open = new Set((report?.findings ?? []).filter(openFinding).map(finding => finding.id ?? finding));
  for (const row of (report?.dispositions ?? []).filter(item => item?.status === 'present')) {
    if (!known.has(row.id)) return null;
    if (openFinding(known.get(row.id))) open.add(row.id);
  }
  return open.size;
}
const completeReport = report => Boolean(report) && ['PASS', 'FAIL'].includes(report.outcome) && !report.unvalidatedVerdict && !report.invalidVerdictContract;
export function completedProviders(rows) {
  return new Set(rows.filter(row => completeReport(row.report)).map(row => row.provider)).size >= 2;
}
// One round's evidence from each provider's latest report in it (its
// perspective, whatever the outcome). `reports`: [{provider, report, blocking?}]
// in run order; `report` null when unreadable; `blocking`, when given, is the
// report's count against the findings known when it was made. Complete when
// at least `providers` providers report and each one's latest report is a
// validated PASS or FAIL whose count is known.
export function roundEvidence(round, revision, reports, known, providers) {
  const latest = [...new Map(reports.map(row => [row.provider, row])).values()]
    .map(row => ({ ...row, count: row.blocking !== undefined ? row.blocking : openBlocking(row.report, known) }));
  const complete = latest.length >= providers && latest.every(row => completeReport(row.report) && row.count !== null);
  return { round, revision, complete, blocking: complete ? latest.reduce((sum, row) => sum + row.count, 0) : null };
}
const row = item => ({ round: item.round, revision: item.revision ?? null, complete: item.complete, blocking: item.blocking });
const handBack = (kind, reason, compared) => ({ outcome: 'hand-back', kind, reason, compared });
// The goal continuation rule for round `round` of a scope. `rounds`: the
// scope's per-round evidence rows of its current epoch.
export function continuationOutcome(rounds, round) {
  const byRound = [...rounds].sort((a, b) => a.round - b.round);
  const previous = byRound.find(item => item.round === round - 1) ?? null;
  const last = previous ? [row(previous)] : [];
  if (round > GOAL_ROUND_CAP) return handBack('cap', `round ${round} is past the goal continuation cap (round ${GOAL_ROUND_CAP})`, last);
  if (!previous?.complete) return handBack('incomplete', `round ${round - 1} has no complete review, so convergence cannot be shown`, last);
  if (previous.blocking === 0) return { outcome: 'continue', kind: 'clear', reason: `round ${round - 1} has no open blocking findings`, compared: last };
  const earlier = byRound.filter(item => item.round < round - 1 && item.complete).at(-1) ?? null;
  if (!earlier) return handBack('no-baseline', `round ${round - 1} has ${previous.blocking} open blocking findings and no earlier complete round to compare`, last);
  const compared = [row(earlier), row(previous)];
  if (previous.blocking < earlier.blocking)
    return { outcome: 'continue', kind: 'converging', reason: `open blocking findings went down from ${earlier.blocking} (round ${earlier.round}) to ${previous.blocking} (round ${previous.round})`, compared };
  return handBack('not-converging', `findings stopped going down: ${earlier.blocking} open blocking findings in round ${earlier.round}, ${previous.blocking} in round ${previous.round}`, compared);
}

// Unused goal grants must name the current pair contract. Historical
// qualification survives a client upgrade or a later autonomy change.
export const PAIR_VERSION = 2;
export function needsBoundedGrant(state, scope) {
  return state.dials?.autonomy?.value === 'goal' && !scope.startsWith('planning:');
}

export function historicalGrant(state, scope, row) {
  return row.historicalOnly || (needsBoundedGrant(state, scope) && row.pair?.version !== PAIR_VERSION);
}

const invalidatesResume = new Set(['DIAL_SET', 'ROUND_COUNTED', 'PLANNING_REVIEW_STARTED', 'REVIEW_ROUND_STARTED']);

// A retry can publish another assessment without another charge. Only
// starts settled for this same round before the park belong to its history.
function settledStarts(events, entry) {
  const revision = entry.revisions.at(-1).revision;
  const starts = new Set();
  for (const { type, payload } of events) {
    if (type !== 'BOUNDARY_REVIEWED') continue;
    const slot = payload.roundPolicy;
    if (slot?.scope === entry.scope && slot.round === entry.round && slot.revision === revision)
      starts.add(payload.round);
  }
  return starts;
}

// A human resumption changes guidance only. Never turn a bare RESUMED,
// a park from an earlier round, or an old grant into permission to review.
function repairResume(events, entry) {
  const assessment = entry.revisions.at(-1)?.event;
  if (!assessment) return null;
  const start = events.findLastIndex(event => event.hash === assessment);
  const park = events.findLastIndex(event => event.type === 'PARKED');
  if (start < 0 || park <= start) return null;
  const settled = settledStarts(events.slice(start + 1, park), entry);
  const later = events.slice(start + 1);
  if (later.some(event => invalidatesResume.has(event.type) &&
    !(event.type === 'REVIEW_ROUND_STARTED' && settled.has(event.hash)))) return null;
  if (events.slice(park + 1).some(event => ['PLANNING_REVIEWED', 'BOUNDARY_REVIEWED'].includes(event.type))) return null;
  const resume = events.slice(park + 1).find(event => event.type === 'RESUMED');
  return resume?.payload.authority?.kind === 'human-confirmed' ? resume.hash : null;
}

function repairAdvice(row, next, events, entry) {
  const resumed = repairResume(events, entry);
  if (resumed) {
    row.repairResume = resumed;
    const action = row.scope.startsWith('planning:') ? 'planning.review' : 'review.execute';
    return `Follow the human resumption instructions for ${row.scope}. If repairs were authorized, verify the changed revision and submit its proposal with ${action}. A separate decision is required before review.`;
  }
  if (row.recent.at(-1)?.blocking === 0)
    return `If changes are needed after round ${row.round}, park for a human repair decision before editing. A separate review decision is required.`;
  row.handBack = `Stop before repairs. ${next.reason}. Park for a human decision.`;
  return `Review scope ${row.scope} paused after round ${row.round}. Authorize repairs only by resuming the parked run, or stop, split or redesign. Reassess review permission on the revised work.`;
}

// A held assessment, a pause before edits, and a proposed next revision
// need different answers. Recompute the policy after same-round recovery.
export function projectRepairPause(row, rounds, events, entry) {
  if (row.pending || row.exhausted) return;
  const next = continuationOutcome(rounds, row.round + 1);
  const prior = row.continuation;
  if (prior?.outcome === 'hand-back' && prior.round === row.round + 1) {
    if (next.outcome === 'continue') delete row.continuation;
    else row.continuation = { ...prior, kind: next.kind, reason: next.reason };
    return;
  }
  const latest = rounds.at(-1);
  if (row.handBack || !latest?.complete || next.outcome !== 'hand-back') return;
  const cappedBoundary = next.kind === 'cap' && !row.scope.startsWith('planning:');
  if (latest.blocking > 0 || cappedBoundary) row.repairPause = repairAdvice(row, next, events, entry);
}
