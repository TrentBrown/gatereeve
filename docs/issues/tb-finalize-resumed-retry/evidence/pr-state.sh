#!/bin/bash
# R6 receipt: the feature PR is open, ready, unmerged, from
# tb-finalize-resumed-retry into main, on HEAD, and closes #260.
set -euo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD)
pr=$(gh pr list --repo "$repo" --head tb-finalize-resumed-retry --state all --json number --jq '.[0].number')
[ -n "$pr" ] || { echo "no PR from tb-finalize-resumed-retry: FAIL"; exit 1; }
json=$(gh pr view "$pr" --repo "$repo" --json number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences)
echo "HEAD $head"; echo "$json"
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const closes=p.closingIssuesReferences.map(i=>i.number);
const checks={open:p.state==="OPEN",ready:!p.isDraft,unmerged:!p.mergedAt,branch:p.headRefName==="tb-finalize-resumed-retry",base:p.baseRefName==="main",head:p.headRefOid===head,closes260:closes.includes(260)};
for(const [k,v] of Object.entries(checks))console.log(k+":",v?"PASS":"FAIL");
const ok=Object.values(checks).every(Boolean);console.log("PR state:",ok?"PASS":"FAIL");process.exit(ok?0:1)' "$json" "$head"
