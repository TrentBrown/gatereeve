#!/bin/bash
# R14 receipt: the feature PR is open, ready, unmerged, from
# tb-coordinator-integration into main, on HEAD, closes #264 and #267,
# references warren#7, and its title and body carry no absolute local path.
set -uo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD) status=0
pr=$(gh pr list --repo "$repo" --head tb-coordinator-integration --state all --json number --jq '.[0].number')
json=$(gh pr view "$pr" --repo "$repo" --json number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences,createdAt,title,body)
echo "HEAD $head"; echo "$json" | node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8"));delete p.body;console.log(JSON.stringify(p))'
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const text=p.title+"\n"+p.body;
const checks={open:p.state==="OPEN",ready:!p.isDraft,unmerged:!p.mergedAt,branch:p.headRefName==="tb-coordinator-integration",base:p.baseRefName==="main",
  head:p.headRefOid===head,closes264:p.closingIssuesReferences.some(i=>i.number===264),closes267:p.closingIssuesReferences.some(i=>i.number===267),
  referencesWarren7:/TrentBrown\/warren#7\b/.test(p.body),noAbsoluteLocalPath:!/(?:^|[\s(`"])(?:\/(?:Users|home|private|tmp|var|opt|etc)\/|~\/)/m.test(text)};
for(const [k,v] of Object.entries(checks))console.log(k+":",v?"PASS":"FAIL");
process.exit(Object.values(checks).every(Boolean)?0:1)' "$json" "$head" || status=1
[ $status -eq 0 ] && echo "PR state: PASS"
exit $status
