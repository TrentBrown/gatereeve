#!/bin/bash
# R7 receipt: the feature PR is open, ready, unmerged, from
# tb-workflow-release-repin into main, on HEAD and closes #254; the PRs from
# tb-coordinator-transient-retry and tb-finalize-resumed-retry are merged and
# their merge commits are in HEAD.
set -uo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD) status=0
git fetch -q origin main
pr=$(gh pr list --repo "$repo" --head tb-workflow-release-repin --state all --json number --jq '.[0].number')
json=$(gh pr view "$pr" --repo "$repo" --json number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences)
echo "HEAD $head"; echo "$json"
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const checks={open:p.state==="OPEN",ready:!p.isDraft,unmerged:!p.mergedAt,branch:p.headRefName==="tb-workflow-release-repin",base:p.baseRefName==="main",
  head:p.headRefOid===head,closes254:p.closingIssuesReferences.some(i=>i.number===254)};
for(const [k,v] of Object.entries(checks))console.log(k+":",v?"PASS":"FAIL");
process.exit(Object.values(checks).every(Boolean)?0:1)' "$json" "$head" || status=1
for branch in tb-coordinator-transient-retry tb-finalize-resumed-retry; do
  row=$(gh pr list --repo "$repo" --head "$branch" --state merged --json number,mergedAt,mergeCommit --jq '.[0] | "\(.number) \(.mergedAt) \(.mergeCommit.oid)"')
  read -r number merged commit <<<"$row"
  if [ -n "$commit" ] && git merge-base --is-ancestor "$commit" "$head"; then echo "$branch: PR #$number merged $merged as $commit, contained in HEAD: PASS"
  else echo "$branch: ${row:-no merged PR}: not merged or not in HEAD: FAIL"; status=1; fi
done
[ $status -eq 0 ] && echo "PR state and merge order: PASS"
exit $status
