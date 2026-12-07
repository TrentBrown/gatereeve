#!/bin/bash
# R9 receipt: the feature PR is open, ready, unmerged, from tb-lifecycle-gaps
# into main, on HEAD, closes #199 and #198, and its body references #243 and #244.
set -euo pipefail
repo=TrentBrown/gatereeve head=$(git rev-parse HEAD)
pr=$(gh pr list --repo "$repo" --head tb-lifecycle-gaps --state all --json number --jq '.[0].number')
json=$(gh pr view "$pr" --repo "$repo" --json number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences,body)
echo "HEAD $head"; echo "$json" | node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8"));delete p.body;console.log(JSON.stringify(p))'
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const closes=p.closingIssuesReferences.map(i=>i.number);
const checks={open:p.state==="OPEN",ready:!p.isDraft,unmerged:!p.mergedAt,branch:p.headRefName==="tb-lifecycle-gaps",base:p.baseRefName==="main",head:p.headRefOid===head,
  closes199:closes.includes(199),closes198:closes.includes(198),refs243:/#243\b/.test(p.body),refs244:/#244\b/.test(p.body)};
for(const [k,v] of Object.entries(checks))console.log(k+":",v?"PASS":"FAIL");
const ok=Object.values(checks).every(Boolean);console.log("PR state:",ok?"PASS":"FAIL");process.exit(ok?0:1)' "$json" "$head"
