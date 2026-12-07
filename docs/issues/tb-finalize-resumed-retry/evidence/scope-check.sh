#!/bin/bash
# R5 scope receipt: the candidate changes none of the parallel #255 files and
# no evaluator instruction or contract version.
set -euo pipefail
base=$(git merge-base HEAD origin/main)
echo "base $base  head $(git rev-parse HEAD)"
changed=$(git diff --name-only "$base" HEAD)
printf '%s\n' "$changed" | sed 's/^/changed: /'
status=0
for name in github-issues.js validation-scope.js github-read.js execution.js; do
  if printf '%s\n' "$changed" | grep -qE "(^|/)$name$"; then echo "$name changed: FAIL"; status=1; else echo "$name unchanged: PASS"; fi
done
[ $status -eq 0 ] && echo "scope: PASS"
exit $status
