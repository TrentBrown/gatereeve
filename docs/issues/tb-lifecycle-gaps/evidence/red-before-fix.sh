#!/bin/bash
# Definition of Done item 2 receipt (R6, and the base side of R1/R2/R4): the
# new tests fail on the merge base with main and pass on HEAD. The #243/#244
# title-concern test passes on both (R7: already fixed on main).
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=${TMPDIR:-/tmp}; scratch=$(cd "$scratch" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
cp "$root/cli/test/helpers/outside-merge-fixture.js" "$tmp/base/cli/test/helpers/"
echo "base $base  head $head"
status=0
run() { (cd "$1" && node --test ${3:+--test-name-pattern="$3"} "cli/test/$2" 2>&1); }
for spec in "follow-up-identity.test.js|R6 #243/#244|" "outside-merge-record.test.js|R1 #199|" "outside-merge-close.test.js|R2 R3 #199|" "workflow-robustness.test.js|R4 R5 #198|ownerless"; do
  IFS='|' read -r file label pattern <<<"$spec"
  cp "$root/cli/test/$file" "$tmp/base/cli/test/$file"
  out=$(run "$tmp/base" "$file" "$pattern"); red=$?
  why=$(printf '%s\n' "$out" | grep -m1 -E "does not provide an export|Cannot find module|ERR_MODULE_NOT_FOUND|AssertionError|Error \[|Error:" | sed "s#$tmp/base#<base>#g" | cut -c1-160)
  fails=$(printf '%s\n' "$out" | grep -E "^ℹ fail" | head -1)
  green_out=$(run "$root" "$file" "$pattern"); green=$?
  pass=$(printf '%s\n' "$green_out" | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
  if [ $red -ne 0 ] && [ $green -eq 0 ]; then echo "$label $file: FAILS on base ($fails; $why); PASSES on HEAD ($pass): PASS"
  else echo "$label $file: base exit $red, HEAD exit $green ($pass): FAIL"; status=1; fi
done
# R7: the title concerns of #243 and #244 are covered by a test that passes on main itself.
for tree in "$tmp/base" "$root"; do
  out=$(run "$tree" current-delivery-guidance.test.js "hosted after acceptance"); code=$?
  where=$([ "$tree" = "$root" ] && echo "HEAD" || echo "base (main)")
  printf '%s\n' "$out" | grep -qE "^ℹ pass 1" && [ $code -eq 0 ] && echo "R7 title-concern test (merge method, adapter request, stale publication) on $where: PASS" \
    || { echo "R7 title-concern test on $where: FAIL"; status=1; }
done
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
