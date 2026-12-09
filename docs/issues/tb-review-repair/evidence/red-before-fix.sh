#!/bin/bash
# Red-before-fix receipt (R1, R2, R5): each named test fails on the merge
# base with main and passes on HEAD. HEAD's test files are copied into a
# detached worktree of the base; they import only modules the base has.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
cp "$root/cli/test/gate-execute-repair.test.js" "$root/cli/test/round-policy.test.js" "$tmp/base/cli/test/"
echo "base $base  head $head"
status=0
red() {
  local label=$1 file=$2 name=$3
  local pattern="^$(printf '%s' "$name" | sed 's/[][\.*^$()+?{}|/]/\\&/g')\$"
  local out green_out; out=$(cd "$tmp/base" && node --test --test-name-pattern="$pattern" "cli/test/$file" 2>&1); local r=$?
  green_out=$(cd "$root" && node --test --test-name-pattern="$pattern" "cli/test/$file" 2>&1); local g=$?
  local why; why=$(printf '%s\n' "$out" | grep -m1 -E "AssertionError|Error:|expected|actual" | sed "s#$tmp/base#<base>#g; s/^ *//" | cut -c1-160)
  if [ $r -ne 0 ] && printf '%s\n' "$out" | grep -qF -- "✖ $name" && [ $g -eq 0 ] && printf '%s\n' "$green_out" | grep -qF -- "✔ $name"; then
    echo "$label: FAILS on base ($why); PASSES on HEAD: PASS"
  else echo "$label: base exit $r, HEAD exit $g: FAIL"; status=1; fi
}
red R1 gate-execute-repair.test.js 'R1: a goal-run reviewer that omitted the mandate assessment is repaired to a qualifying PASS'
red R2 gate-execute-repair.test.js 'R2: a selection-tagged gate.execute review gets exactly one automatic repair and returns the repaired result'
red R5 round-policy.test.js 'a planning review that fails at the provider charges no round (#135)'
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
