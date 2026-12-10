#!/bin/bash
# R8 receipt: #167 and #135 each carry a comment with the PR URL, posted no
# later than the first boundary review, and the PR is ready for review.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
repo=TrentBrown/gatereeve
pr=$(gh pr list --repo "$repo" --head tb-review-repair --state all --json number --jq '.[0].number')
pj=$(gh pr view "$pr" --repo "$repo" --json url,isDraft)
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
node "$root/cli/bin/workflow.js" read events --json 2>/dev/null | sed -n '/^{/,$p' > "$tmp"
c167=$(gh api "repos/$repo/issues/167/comments" --paginate)
c135=$(gh api "repos/$repo/issues/135/comments" --paginate)
node -e '
const fs=require("fs"),[pj,a,b,file]=process.argv.slice(1),p=JSON.parse(pj);
const all=[];(function walk(v){if(v&&typeof v==="object"){if(v.type&&v.sequence)all.push(v);for(const x of Object.values(v))walk(x)}})(JSON.parse(fs.readFileSync(file,"utf8")).data);
const first=all.filter(e=>e.type==="REVIEW_ROUND_STARTED"||e.type==="BOUNDARY_REVIEWED").map(e=>Date.parse(e.recordedAt)).sort((x,y)=>x-y)[0]??Infinity;
let ok=!p.isDraft;console.log("PR",p.url,"ready:",ok?"PASS":"FAIL");
for(const [n,text] of [[167,a],[135,b]]){
  const hit=JSON.parse(text).find(c=>c.body.includes(p.url));
  const pass=Boolean(hit)&&Date.parse(hit.created_at)<=first;
  console.log(`#${n} comment with the PR link${hit?` (${hit.created_at})`:""}:`,pass?"PASS":"FAIL");ok&&=pass;
}
console.log("first boundary review:",Number.isFinite(first)?new Date(first).toISOString():"none yet");
if(ok)console.log("issue links: PASS");process.exit(ok?0:1)' "$pj" "$c167" "$c135" "$tmp"
