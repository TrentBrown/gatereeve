#!/bin/bash
# Mandate constraint receipt: the #249 dispatch change was made only after
# PR #246 merged and the branch was rebased onto main.
set -euo pipefail
repo=TrentBrown/gatereeve
merged=$(gh pr view 246 --repo "$repo" --json state,mergedAt,mergeCommit --jq '.state+" "+.mergedAt+" "+.mergeCommit.oid')
read -r state at commit <<<"$merged"
echo "PR #246: $state at $at, merge commit $commit"
[ "$state" = MERGED ] || { echo FAIL: not merged; exit 1; }
git merge-base --is-ancestor "$commit" HEAD && echo "#246 merge commit is an ancestor of HEAD: PASS"
base=$(git merge-base HEAD origin/main)
git merge-base --is-ancestor "$commit" "$base" && echo "#246 is inside the feature base $base: PASS"
# Every commit that touches dispatch (the mount preflight) descends from #246
# and was committed after it merged.
merged_epoch=$(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$at" +%s 2>/dev/null || date -u -d "$at" +%s)
for c in $(git log --format=%H "$base"..HEAD -- plugin-src/shared/resources/protocol/current/warren-mounts.js); do
  git merge-base --is-ancestor "$commit" "$c" || { echo "FAIL: $c does not descend from #246"; exit 1; }
  when=$(git show -s --format=%ct "$c"); [ "$when" -gt "$merged_epoch" ] || { echo "FAIL: $c committed before #246 merged"; exit 1; }
  echo "dispatch preflight commit $c ($(git show -s --format=%cI "$c")) descends from #246 and follows its merge: PASS"
done
git log --format=%H "$base"..HEAD -S 'mounts=requireWarrenSandboxMounts' -- plugin-src/shared/resources/protocol/current/warren-controller.js | while read -r c; do
  git merge-base --is-ancestor "$commit" "$c" && echo "dispatchWarrenWorkflow change $c descends from #246: PASS"
done
