// This module is shared by the observer and browser and has no I/O dependencies.
const bad = (status) => ['FAIL', 'Blocked', 'Blocking', 'Reopened'].includes(status);
function passingPair(r) {
  return r.count === 0 && r.lanes.length === 2 && r.lanes.every((l) => l.status === 'PASS');
}
function qualifiedChecks(r, latest) {
  return (
    latest.length > 0 &&
    (r.required || []).every((name) => latest.some((c) => c.name === name)) &&
    latest.every((c) =>
      ['PASS', 'Reused', 'Accepted exception', 'Adjudicated', 'Inactive'].includes(c.status),
    )
  );
}

export function verdictFor(r) {
  const required = r.checks.filter((c) => !c.historical && c.required !== false);
  const latest = [...new Map(required.map((c) => [c.name + '@' + (c.repo || ''), c])).values()];
  const failed = latest.find((c) => bad(c.status));
  const current = r.qualified !== false && !r.pending && !r.invalidated;
  const review = current && latest.find((c) => c.name === 'review');
  const decision = review && ['Accepted exception', 'Adjudicated'].includes(review.status);

  const blocked = Boolean(failed || (!decision && (r.count > 0 || r.lanes.some((l) => bad(l.status)))));
  const cleared = current && (decision || passingPair(r)) && qualifiedChecks(r, latest);
  const verdict = blocked
    ? 'Blocked'
    : !cleared
      ? 'Unknown'
      : decision
        ? review.status === 'Adjudicated'
          ? 'Adjudicated'
          : 'Exception'
        : 'PASS';
  return { failed, blocked, cleared, verdict };
}
