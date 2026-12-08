#!/bin/bash
# R7 receipt (merge order): the PRs from tb-coordinator-transient-retry and
# tb-finalize-resumed-retry are merged and their merge commits are in HEAD.
set -uo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD) status=0
echo "HEAD $head"
for branch in tb-coordinator-transient-retry tb-finalize-resumed-retry; do
  row=$(gh pr list --repo "$repo" --head "$branch" --state merged --json number,mergedAt,mergeCommit --jq '.[0] | "\(.number) \(.mergedAt) \(.mergeCommit.oid)"')
  read -r number merged commit <<<"$row"
  if [ -n "$commit" ] && [ "$commit" != null ] && git merge-base --is-ancestor "$commit" "$head" 2>/dev/null; then echo "$branch: PR #$number merged $merged as $commit, contained in HEAD: PASS"
  else echo "$branch: no merged PR with a merge commit in HEAD ($row): FAIL"; status=1; fi
done
[ $status -eq 0 ] && echo "merge order: PASS"
exit $status
