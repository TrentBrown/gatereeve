// Issue #232: a boundary-reviewed rubric row whose Pass or Evidence names this
// run's post-acceptance state or a lifecycle phase after acceptance. Operation
// names on their own (review.publish, ready-pr, merge.execute) are not
// flagged, because features test them as behaviour; no field is exempt, so a
// row that also names tests is still flagged. The `After merge:` marker
// exempts a row only in its Criterion field; in Pass or Evidence the phrase is
// flagged unless the text names the marker itself: "After merge:" followed by
// the word marker, by closing punctuation right after the colon, or by nothing
// ("the After merge: marker", "mark it After merge:)"). Any evidence after the
// colon, words, numbers or an opening bracket, is flagged.
const AFTER_MERGE_ROW = /^after merge:/iu;
const POST_ACCEPTANCE = Object.freeze([
  ['goal.terminal', /\bgoal\.terminal\b/iu], ['GOAL_READY', /\bGOAL_?READY\b/u], ['REVIEW_PUBLISHED', /\bREVIEW_?PUBLISHED\b/u],
  ['after acceptance', /\bafter acceptance\b/iu], ['post-acceptance', /\bpost-acceptance\b/iu], ['once acceptance', /\bonce acceptance\b/iu],
  ['after merge', /\bafter merge\b(?!:\s*marker\b|:[)\]"'`,.;]|:\s*$)/iu], ['post-merge', /\bpost-merge\b/iu], ['after the PR merges', /\bafter the (?:PR|pull request) (?:merges|is merged|has merged)\b/iu]]);
// A readback of the review publication, or the ready-pr state of this run,
// may be stated across both fields, so they are read together. ready-pr on
// its own is a state features test as behaviour; with a reference to this
// run's own status it is the run's endpoint.
const PUBLICATION = /\breview\.publish\b|\bpublish-review\b|\bpublication\b/iu;
const READBACK = /\bread ?-?back\b/iu;
const READY_PR = /\bready-pr\b/iu;
const SELF = /\bthis run\b|\bthe run(?:'s)? (?:reaches|reports|ends|shows|status)\b|\brun status\b|\bstatus (?:reports|shows)\b|\bthis (?:PR|pull request)\b/iu;
export function postAcceptanceRows(facts) {
  const rows = [];
  for (const row of facts.criteria) {
    if (AFTER_MERGE_ROW.test(String(row.criterion ?? '').trim())) continue;
    const named = [];
    for (const field of ['pass', 'evidence']) {
      const found = POST_ACCEPTANCE.filter(([, pattern]) => pattern.test(String(row[field] ?? ''))).map(([label]) => label);
      if (found.length) named.push(`${field === 'pass' ? 'Pass' : 'Evidence'} names ${found.join(', ')}`);
    }
    const both = `${row.pass ?? ''}\n${row.evidence ?? ''}`;
    if (PUBLICATION.test(both) && READBACK.test(both)) named.push('Pass or Evidence names a readback of the review publication');
    if (READY_PR.test(both) && SELF.test(both)) named.push('Pass or Evidence names this run\'s ready-pr state');
    if (named.length) rows.push(`${row.id} at line ${row.line} (${named.join('; ')})`);
  }
  return rows;
}
