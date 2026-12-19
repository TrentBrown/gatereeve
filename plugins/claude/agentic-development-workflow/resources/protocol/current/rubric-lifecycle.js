// Issue #232: a boundary-reviewed rubric row whose Pass or Evidence names this
// run's post-acceptance state or a lifecycle phase after acceptance. Operation
// names on their own (review.publish, ready-pr, merge.execute) are not
// flagged, because features test them as behaviour; no field is exempt, so a
// row that also names tests is still flagged. The `After merge:` marker
// exempts a row only in its Criterion field. In Pass or Evidence only the
// marker written as a code span (`After merge:`) names the marker; every prose
// use of the phrase is flagged.
const AFTER_MERGE_ROW = /^after merge:/iu;
// Matched against normalized field text: single spaces, no emphasis, no code.
const POST_ACCEPTANCE = Object.freeze([
  ['goal.terminal', /\bgoal\.terminal\b/iu], ['GOAL_READY', /\bGOAL_?READY\b/u], ['REVIEW_PUBLISHED', /\bREVIEW_?PUBLISHED\b/u],
  ['after acceptance', /\bafter acceptance\b/iu], ['post-acceptance', /\bpost-acceptance\b/iu], ['once acceptance', /\bonce acceptance\b/iu],
  ['after merge', /\bafter merge\b/iu], ['post-merge', /\bpost-merge\b/iu], ['after the PR merges', /\bafter the (?:PR|pull request) (?:merges|is merged|has merged)\b/iu]]);
// A readback of the review publication, or the ready-pr state of this run,
// may be stated across both fields, so they are read together. ready-pr on
// its own is a state features test as behaviour; with a reference to this
// run's own status it is the run's endpoint.
const PUBLICATION = /\breview\.publish\b|\bpublish-review\b|\bpublication\b/iu;
const READBACK = /\bread ?-?back\b/iu;
const READY_PR = /\bready-pr\b/iu;
const SELF = /\bthis run\b|\bthe run(?:'s)? (?:reaches|reports|ends|shows|status)\b|\brun status\b|\bstatus (?:reports|shows)\b|\bthis (?:PR|pull request)\b/iu;
// The marker named as a code span, in any spacing.
const MARKER = /^\s*after\s+merge:\s*$/iu;
// Code spans as CommonMark reads them: a backtick run opens a span that the
// next run of the same length closes; a run with no closer is literal text.
// A span holding only the marker is removed, and every other span keeps its
// content, so prose between two separate spans is never mistaken for the
// marker.
function withoutMarkerSpans(text) {
  const runs = /`+/gu;
  let out = '', at = 0;
  for (let open = runs.exec(text); open; open = runs.exec(text)) {
    const from = open.index + open[0].length;
    const close = new RegExp(`(?<!\`)${open[0]}(?!\`)`, 'u').exec(text.slice(from));
    if (!close) continue;
    const content = text.slice(from, from + close.index);
    out += text.slice(at, open.index) + (MARKER.test(content) ? ' ' : content);
    at = runs.lastIndex = from + close.index + open[0].length;
  }
  return out + text.slice(at);
}
// A field's source text (planningFacts keeps it, code spans intact) with the
// code-span marker removed, then emphasis and code delimiters dropped and
// whitespace collapsed, so wraps, tabs, double spaces and inline code never
// split a phrase.
const normalized = text => withoutMarkerSpans(String(text ?? '')).replace(/[*_`]/gu, '').replace(/\s+/gu, ' ').trim();
// What one row's Pass and Evidence name that exists only after acceptance.
function rowProblems(row) {
  const fields = { pass: normalized(row.source?.pass ?? row.pass), evidence: normalized(row.source?.evidence ?? row.evidence) };
  const named = [];
  for (const field of ['pass', 'evidence']) {
    const found = POST_ACCEPTANCE.filter(([, pattern]) => pattern.test(fields[field])).map(([label]) => label);
    if (found.length) named.push(`${field === 'pass' ? 'Pass' : 'Evidence'} names ${found.join(', ')}`);
  }
  const both = `${fields.pass} ${fields.evidence}`;
  if (PUBLICATION.test(both) && READBACK.test(both)) named.push('Pass or Evidence names a readback of the review publication');
  if (READY_PR.test(both) && SELF.test(both)) named.push('Pass or Evidence names this run\'s ready-pr state');
  return named;
}
export function postAcceptanceRows(facts) {
  const rows = [];
  for (const row of facts.criteria.filter(item => !AFTER_MERGE_ROW.test(String(item.criterion ?? '').trim()))) {
    const named = rowProblems(row);
    if (named.length) rows.push(`${row.id} at line ${row.line} (${named.join('; ')})`);
  }
  return rows;
}
