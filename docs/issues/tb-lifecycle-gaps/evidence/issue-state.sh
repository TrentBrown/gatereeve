#!/bin/bash
# R7 receipt: #243 and #244 are closed, each with a comment giving the fixed
# title concern, its test and the follow-up derivation root cause.
set -euo pipefail
repo=TrentBrown/gatereeve
for issue in 243 244; do
  state=$(gh issue view "$issue" --repo "$repo" --json state,stateReason --jq '.state+" "+(.stateReason // "")')
  body=$(gh api "repos/$repo/issues/$issue/comments" --paginate --jq '[.[] | select(.body | test("Root cause"))] | last | .body')
  echo "=== #$issue: $state"; printf '%s\n' "$body"
  [ "${state%% *}" = "CLOSED" ] || { echo "#$issue is not closed: FAIL"; exit 1; }
  for needle in "is fixed and tested" "current-delivery-guidance.test.js" "deriveReviewRecords" "af50e462"; do
    printf '%s' "$body" | grep -qF -- "$needle" || { echo "#$issue comment lacks '$needle': FAIL"; exit 1; }
  done
  echo "#$issue closed with the evidence comment: PASS"
done
