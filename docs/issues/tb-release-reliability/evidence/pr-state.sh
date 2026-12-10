#!/bin/bash
# R5 receipt (PR part): the feature PR is open, ready, unmerged, from
# tb-release-reliability into main, on HEAD and closes #265, #271 and #272.
set -uo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD) status=0
pr=$(gh pr list --repo "$repo" --head tb-release-reliability --state all --json number --jq '.[0].number')
json=$(gh pr view "$pr" --repo "$repo" --json number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences,createdAt)
echo "HEAD $head"; echo "$json"
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const checks={open:p.state==="OPEN",ready:!p.isDraft,unmerged:!p.mergedAt,branch:p.headRefName==="tb-release-reliability",base:p.baseRefName==="main",
  head:p.headRefOid===head,closes:[265,271,272].every(n=>p.closingIssuesReferences.some(i=>i.number===n))};
for(const [k,v] of Object.entries(checks))console.log(k+":",v?"PASS":"FAIL");
process.exit(Object.values(checks).every(Boolean)?0:1)' "$json" "$head" || status=1
[ $status -eq 0 ] && echo "PR state: PASS"
exit $status
