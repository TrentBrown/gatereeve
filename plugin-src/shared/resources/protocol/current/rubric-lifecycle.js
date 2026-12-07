// Issue #232: a boundary-reviewed rubric row whose Pass or Evidence names this
// run's post-acceptance state or a lifecycle phase after acceptance. Operation
// names on their own (review.publish, ready-pr, merge.execute) are not
// flagged, because features test them as behaviour; no field is exempt, so a
// row that also names tests is still flagged. The `After merge:` marker
// exempts a row only in its Criterion field. In Pass or Evidence, "after
// merge" is read in the field's source text, where only the marker written as
// a code span (`After merge:`) names the marker; every prose use is flagged.
const AFTER_MERGE_ROW = /^after merge:/iu;
const POST_ACCEPTANCE = Object.freeze([
  ['goal.terminal', /\bgoal\.terminal\b/iu], ['GOAL_READY', /\bGOAL_?READY\b/u], ['REVIEW_PUBLISHED', /\bREVIEW_?PUBLISHED\b/u],
  ['after acceptance', /\bafter acceptance\b/iu], ['post-acceptance', /\bpost-acceptance\b/iu], ['once acceptance', /\bonce acceptance\b/iu],
  ['post-merge', /\bpost-merge\b/iu], ['after the PR merges', /\bafter the (?:PR|pull request) (?:merges|is merged|has merged)\b/iu]]);
// A readback of the review publication, or the ready-pr state of this run,
// may be stated across both fields, so they are read together. ready-pr on
// its own is a state features test as behaviour; with a reference to this
// run's own status it is the run's endpoint.
const PUBLICATION = /\breview\.publish\b|\bpublish-review\b|\bpublication\b/iu;
const READBACK = /\bread ?-?back\b/iu;
const READY_PR = /\bready-pr\b/iu;
const AFTER_MERGE = /\bafter merge\b/iu;
const MARKER_SPAN = /(`+)\s*after merge:\s*\1/giu;
const CONTINUATION_END = /^\s*(?:[-+]\s*|\d+[.)]\s+)?(?:\*\*)?(?:\|\s*)?(?:AC|R)\d+\b|^\s*\|/u;
// The source text of a row's Pass and Evidence fields: a table row's columns,
// or a field list's fields with their wrapped lines (as planningFacts reads
// them), so a code-span marker can be told from prose.
function sourceFields(lines, row) {
  const line = lines[row.line - 1] ?? '';
  if (line.trim().startsWith('|')) {
    const columns = line.trim().replace(/^\||\|$/gu, '').split(/(?<!\\)\|/u);
    return { pass: columns[2] ?? '', evidence: columns[4] ?? '' };
  }
  const fields = { pass: '', fail: '', evidence: '' };
  let last = null;
  for (let j = row.line; j < lines.length; j++) {
    const value = lines[j].replace(/^\s*[-+]\s*/u, '');
    const field = value.replace(/[*_`]/gu, '').match(/^\s*(pass|fail|evidence)\s*:/iu);
    if (field) { fields[last = field[1].toLowerCase()] = value; continue; }
    if (!value.trim()) { last = null; continue; }
    if (!last || /^\s*#/u.test(value) || CONTINUATION_END.test(value)) break;
    fields[last] += `\n${value}`;
  }
  return fields;
}
const SELF = /\bthis run\b|\bthe run(?:'s)? (?:reaches|reports|ends|shows|status)\b|\brun status\b|\bstatus (?:reports|shows)\b|\bthis (?:PR|pull request)\b/iu;
// What one row's Pass and Evidence name that exists only after acceptance.
function rowProblems(row, source) {
  const named = [];
  for (const field of ['pass', 'evidence']) {
    const found = POST_ACCEPTANCE.filter(([, pattern]) => pattern.test(String(row[field] ?? ''))).map(([label]) => label);
    // Emphasis and line wraps never split the phrase; only the code-span marker is removed.
    if (AFTER_MERGE.test(String(source[field] ?? '').replace(MARKER_SPAN, ' ').replace(/[*_]/gu, '').replace(/\s+/gu, ' '))) found.push('after merge');
    if (found.length) named.push(`${field === 'pass' ? 'Pass' : 'Evidence'} names ${found.join(', ')}`);
  }
  const both = `${row.pass ?? ''}\n${row.evidence ?? ''}`;
  if (PUBLICATION.test(both) && READBACK.test(both)) named.push('Pass or Evidence names a readback of the review publication');
  if (READY_PR.test(both) && SELF.test(both)) named.push('Pass or Evidence names this run\'s ready-pr state');
  return named;
}
export function postAcceptanceRows(facts, lines = []) {
  const rows = [];
  for (const row of facts.criteria.filter(item => !AFTER_MERGE_ROW.test(String(item.criterion ?? '').trim()))) {
    const named = rowProblems(row, lines.length ? sourceFields(lines, row) : { pass: row.pass, evidence: row.evidence });
    if (named.length) rows.push(`${row.id} at line ${row.line} (${named.join('; ')})`);
  }
  return rows;
}
