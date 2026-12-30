// A reviewer mention is not a finding identity. Only a retained key can join two mentions.
function assessment(item) {
  if (item.state === 'Verified') return 'resolved';
  if (item.disposition === 'present-low' || item.disposition === 'present') return 'present';
  return item.disposition || 'present';
}
function agrees(a, b) {
  return a.blocking === b.blocking && a.classId === b.classId && assessment(a) === assessment(b);
}
export function measure(round) {
  const groups = new Map();
  let complete =
    round.lanes.length === 2 &&
    round.lanes.every(
      (l) =>
        ['PASS', 'FAIL'].includes(l.status) &&
        l.items &&
        (l.status !== 'FAIL' || l.items.some((x) => x.blocking)),
    );
  for (const lane of round.lanes)
    for (const issue of lane.items ?? []) {
      const id = issue.key || 'unidentified-' + groups.size;
      if ((!issue.key && issue.blocking) || issue.uncertain) complete = false;
      if (!groups.has(id)) groups.set(id, { ...issue, id, reports: [] });
      const entry = groups.get(id);
      if (!agrees(entry, issue)) {
        complete = false;
        entry.state = 'Disputed';
        entry.blocking = undefined;
        entry.uncertain = true;
        delete entry.disposition;
      }
      entry.reports.push({ name: lane.name, text: issue.text, disposition: assessment(issue) });
    }
  const findings = [...groups.values()];
  return {
    ...round,
    findings,
    count: complete && !round.incomplete && !round.pending ? findings.filter((x) => x.blocking).length : null,
  };
}
function findingStatus(finding, r, prior, index, key) {
  const adjacent = r.count !== null && prior?.number === r.number - 1;
  return !finding.blocking
    ? 'Advisory'
    : !key
      ? 'Unknown'
      : adjacent && prior.state === 'Verified'
        ? 'Reopened'
        : adjacent && prior.blocking
          ? 'Still open'
          : index
            ? 'Observed'
            : 'New';
}
export function analyze(records) {
  const seen = new Map();
  return records.map(measure).map((r, index) => {
    for (const finding of r.findings) {
      const key = finding.key && [r.scope, finding.key].join('/');
      const prior = key && seen.get(key);
      if (r.count === null && finding.state === 'Verified') finding.state = 'Unconfirmed';
      if (finding.uncertain && !finding.state) finding.state = 'Unknown';
      finding.state ||= findingStatus(finding, r, prior, index, key);
      if (key && r.count !== null) seen.set(key, { ...finding, number: r.number });
    }
    return r;
  });
}
const failed = (c) => c.status === 'FAIL';
function repeat(c, check) {
  const reasons = new Set([check.rule, ...(check.rules || [])].filter(Boolean));
  return (
    failed(c) &&
    !check.reused &&
    !c.reused &&
    !(c.proof && c.proof === check.proof) &&
    c.name === check.name &&
    c.repo === check.repo &&
    [c.rule, ...(c.rules || [])].some((rule) => reasons.has(rule))
  );
}
export function signals(rounds) {
  const [a, b] = adjacent(rounds);
  if (!b) return [];
  const labels = [];
  if (Number.isInteger(a.count) && Number.isInteger(b.count) && b.count > a.count)
    labels.push({ text: `Blockers rose from ${a.count} to ${b.count}` });
  for (const f of b.findings)
    if (Number.isInteger(a.count) && Number.isInteger(b.count) && f.state === 'Reopened')
      labels.push({ text: `Reopened · ${f.title}`, finding: f.id });
  const final = (r) => [
    ...new Map(r.checks.filter((c) => !c.historical).map((c) => [[c.name, c.repo].join('@'), c])).values(),
  ];
  for (const check of final(b).filter(failed))
    if (final(a).some((c) => repeat(c, check)))
      labels.push({
        text: `${check.name}${check.repo ? ' · ' + check.repo : ''} failed twice`,
        gate: check.name,
      });
  return labels.map((item) => ({ ...item, round: b.id }));
}
function adjacent(rounds) {
  const end = rounds.findLastIndex(
    (r) => !r.pending && r.lanes.length === 2 && r.lanes.every((l) => ['FAIL', 'PASS'].includes(l.status)),
  );
  if (end < 1) return [];
  const [a, b] = rounds.slice(end - 1, end + 1);
  if (rounds.at(-1).scope !== b.scope || a.pending) return [];
  if (!b || a.scope !== b.scope || a.number + 1 !== b.number) return [];
  return [a, b];
}
