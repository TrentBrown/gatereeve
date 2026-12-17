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

// A convergence pause can precede the first proposal. Resuming for
// repairs grants no review or reviewer slot.
export function pausedForRepair(state, row, nextRevision) {
  return state.dials?.autonomy?.value === 'goal' && Boolean(row.handBack) && !row.exhausted && !nextRevision;
}
