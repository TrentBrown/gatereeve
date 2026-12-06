#!/usr/bin/env bash
# R7 scope check (tb-ci-plan-contracts): every file this branch changes against
# its merge base with origin/main is on the spec's AC7 list, and none is in a
# coordinating thread's area. Prints the changed files as evidence.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
cd "$root"
base=$(git merge-base HEAD origin/main)
echo "HEAD: $(git rev-parse HEAD)  merge base: $base"
allowed='^(plugin-src/shared/resources/protocol/current/(ci-qualification|execution|validation-scope)\.js|plugin-src/shared/resources/PROTOCOL\.md|plugin-src/shared/resources/commands/delivery-warren-managed\.md|apps/desktop/resources/protocol/current/(ci-qualification|execution|validation-scope)\.js|apps/desktop/resources/desktop-projection\.json|cli/test/(ci-plan-coverage|severity-calibration)\.test\.js|docs/issues/tb-ci-plan-contracts/.*)$'
status=0
while IFS= read -r path; do
  if [[ "$path" =~ $allowed ]]; then echo "ok       $path"; else echo "UNLISTED $path"; status=1; fi
done < <(git diff --name-only "$base" HEAD)
test "$status" -eq 0 && echo "scope check: PASS" || echo "scope check: FAIL"
exit "$status"
