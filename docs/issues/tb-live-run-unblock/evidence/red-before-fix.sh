#!/bin/bash
# Definition of Done item 2 receipt: each new suite fails on the pre-fix base
# (the feature base, origin/main after #246) and passes on HEAD.
set -uo pipefail
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/red-before-fix.XXXXXX")
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
echo "base $base  head $head"
status=0
for spec in "warren-handoff.test.js #247" "warren-lease-files.test.js #247" "warren-lease-retry.test.js #247" "warren-sweep-links.test.js #241/#248" "warren-mounts.test.js #249"; do
  read -r file issue <<<"$spec"
  cp "$root/cli/test/$file" "$tmp/base/cli/test/$file"
  out=$(cd "$tmp/base" && node --test "cli/test/$file" 2>&1); red=$?
  why=$(printf '%s\n' "$out" | grep -m1 -E "SyntaxError|does not provide an export|Cannot find module|ERR_MODULE_NOT_FOUND|AssertionError|Error:" | sed "s#$tmp/base#<base>#g" | cut -c1-200)
  green_out=$(cd "$root" && node --test "cli/test/$file" 2>&1); green=$?
  pass=$(printf '%s\n' "$green_out" | grep -E "^ℹ pass" | head -1)
  if [ $red -ne 0 ] && [ $green -eq 0 ]; then echo "$issue $file: FAILS on base ($why); PASSES on HEAD ($pass): PASS"
  else echo "$issue $file: base exit $red, HEAD exit $green: FAIL"; status=1; fi
done
probe="$root/docs/issues/tb-live-run-unblock/evidence/behaviour-probe.mjs"
echo "--- behaviour on the pre-fix base"; base_out=$(node "$probe" "$tmp/base" 2>&1); echo "$base_out"
echo "--- behaviour on HEAD"; head_out=$(node "$probe" "$root" 2>&1); echo "$head_out"
expect() { printf '%s\n' "$1" | grep -qF -- "$2" || { echo "FAIL: expected '$2'"; status=1; }; }
expect "$base_out" "#241 leftover two-step Slack pending is retried: false"; expect "$head_out" "#241 leftover two-step Slack pending is retried: true"
expect "$base_out" "#248 loopback baseUrl page link: http://127.0.0.1:8090/questions/qst_1"; expect "$head_out" "#248 loopback baseUrl page link: null"
expect "$base_out" "and always closes (removes) the leases: true"; expect "$head_out" "and always closes (removes) the leases: false"
expect "$base_out" "reaches reserve: true"; expect "$head_out" "reaches reserve: false | refused with: Warren sandbox cannot see the lease directory"
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
