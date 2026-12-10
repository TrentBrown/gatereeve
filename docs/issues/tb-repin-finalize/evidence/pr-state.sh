#!/bin/bash
# R5 receipt (PR part): the feature PR is open, ready, unmerged, from
# tb-repin-finalize into main, on HEAD and closes #277.
set -uo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD) status=0
pr=$(gh pr list --repo "$repo" --head tb-repin-finalize --state all --json number --jq '.[0].number')
[ -n "$pr" ] || { echo "no PR from tb-repin-finalize: FAIL"; exit 1; }
json=$(gh pr view "$pr" --repo "$repo" --json number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences,createdAt)
echo "HEAD $head"; echo "$json"
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const checks={open:p.state==="OPEN",ready:!p.isDraft,unmerged:!p.mergedAt,branch:p.headRefName==="tb-repin-finalize",base:p.baseRefName==="main",
  head:p.headRefOid===head,closes277:p.closingIssuesReferences.some(i=>i.number===277)};
for(const [k,v] of Object.entries(checks))console.log(k+":",v?"PASS":"FAIL");
process.exit(Object.values(checks).every(Boolean)?0:1)' "$json" "$head" || status=1
[ $status -eq 0 ] && echo "PR state: PASS"
exit $status
