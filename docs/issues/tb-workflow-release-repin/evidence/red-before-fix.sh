#!/bin/bash
# Definition of Done item 2 receipt (R3, R4, R5): one new test per change fails
# on the merge base with main and passes on HEAD. HEAD's test files are copied
# into a detached worktree of the merge base and run there, then on HEAD.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=${TMPDIR:-/tmp}; scratch=$(cd "$scratch" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
cp "$root/cli/test/helpers/repin-fixture.js" "$tmp/base/cli/test/helpers/"
echo "base $base  head $head"
status=0
run() { (cd "$1" && node --test ${3:+--test-name-pattern="$3"} "cli/test/$2" 2>&1); }
for spec in "warren-repin-effective.test.js|R3 effective package after a recorded re-pin|" \
  "warren-repin.test.js|R3 re-pin (effective package)|runtime pin, bootstrap scope" \
  "warren-admission.test.js|R4 issue snapshot updatedAt|host qualifies approved preparation" \
  "github-prepare-cli.test.js|R4 github prepare resume after updatedAt moved|github prepare creates" \
  "current-planning.test.js|R5 stale planning-proof binding|stale planning-proof binding refreshes"; do
  IFS='|' read -r file label pattern <<<"$spec"
  cp "$root/cli/test/$file" "$tmp/base/cli/test/$file"
  out=$(run "$tmp/base" "$file" "$pattern"); red=$?
  why=$(printf '%s\n' "$out" | grep -m1 -E "does not provide an export|Cannot find module|ERR_MODULE_NOT_FOUND|Issue changed|Planning validation is stale|AssertionError|Error:" | sed "s#$tmp/base#<base>#g" | sed 's/^ *//' | cut -c1-160)
  fails=$(printf '%s\n' "$out" | grep -E "^ℹ fail" | head -1)
  green_out=$(run "$root" "$file" "$pattern"); green=$?
  pass=$(printf '%s\n' "$green_out" | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
  if [ $red -ne 0 ] && [ $green -eq 0 ]; then echo "$label ($file): FAILS on base ($fails; $why); PASSES on HEAD ($pass): PASS"
  else echo "$label ($file): base exit $red, HEAD exit $green ($pass): FAIL"; status=1; fi
done
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
