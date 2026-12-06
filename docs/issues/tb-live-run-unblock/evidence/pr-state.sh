#!/bin/bash
# R10 receipt: PR #250 is open, ready, unmerged, on HEAD, targets main, closes
# #247 #241 #248 #249, and each of those issues and #219 has a comment linking it.
set -euo pipefail
repo=TrentBrown/gatereeve pr=250 head=$(git rev-parse HEAD)
json=$(gh pr view "$pr" --repo "$repo" --json state,isDraft,mergedAt,headRefOid,baseRefName,closingIssuesReferences,url)
echo "HEAD $head"; echo "$json"
node -e '
const p=JSON.parse(process.argv[1]),head=process.argv[2];
const closes=p.closingIssuesReferences.map(i=>i.number).sort();
const ok=p.state==="OPEN"&&!p.isDraft&&!p.mergedAt&&p.headRefOid===head&&p.baseRefName==="main"&&[241,247,248,249].every(n=>closes.includes(n));
console.log("open/ready/unmerged/head/base/closes:",ok?"PASS":"FAIL",JSON.stringify({closes}));process.exit(ok?0:1)' "$json" "$head"
for issue in 247 241 248 249 219; do
  link=$(gh api "repos/$repo/issues/$issue/comments" --paginate --jq '.[] | select(.body | test("#250|/pull/250")) | .html_url' | head -1)
  [ -n "$link" ] || { echo "issue #$issue: no comment linking #250 FAIL"; exit 1; }
  echo "issue #$issue: $link PASS"
done
