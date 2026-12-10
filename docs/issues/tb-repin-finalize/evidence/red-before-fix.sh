#!/bin/bash
# Definition of Done item 2 receipt (R2): a repinned workflow's host
# finalization (the AC1 setup, then the pre-Verification step and the
# Verification) fails on the merge base with main and passes on HEAD. HEAD's
# probe, fixtures and helpers are copied into detached worktrees of both.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
evidence="$root/docs/issues/tb-repin-finalize/evidence"
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; git -C "$root" worktree remove --force "$tmp/head" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
for tree in base head; do
  git -C "$root" worktree add --detach "$tmp/$tree" "$([ $tree = base ] && echo "$base" || echo "$head")" >/dev/null 2>&1 || { echo "FAIL: cannot check out $tree"; exit 1; }
  ln -s "$root/cli/node_modules" "$tmp/$tree/cli/node_modules"
  mkdir -p "$tmp/$tree/cli/test/fixtures"
  cp "$root/cli/test/helpers/"{warren-repin-finalize-fixture.js,warren-host-park-fixture.js,warren-host-final-fixture.js} "$tmp/$tree/cli/test/helpers/"
  cp "$root/cli/test/fixtures/rc42-planning-proofs.json" "$tmp/$tree/cli/test/fixtures/"
  cp "$evidence/red-probe.test.js" "$tmp/$tree/cli/test/zz-red-probe-277.test.js"
done
echo "base $base  head $head"
name='R2 repinned finalization passes its implementation check and Verification'
pattern='^R2 repinned finalization passes its implementation check and Verification$'
run() { (cd "$1" && node --test --test-name-pattern="$pattern" cli/test/zz-red-probe-277.test.js 2>&1); }
out=$(run "$tmp/base"); red=$?
printf '%s\n' "$out" | grep -E "pre-Verification step|implementation missing" | sed 's/^# *//' | sed 's/^/base: /'
fails=$(printf '%s\n' "$out" | grep -E "^ℹ fail" | head -1)
green_out=$(run "$tmp/head"); green=$?
printf '%s\n' "$green_out" | grep -E "pre-Verification step|implementation missing" | sed 's/^# *//' | sed 's/^/HEAD: /'
pass=$(printf '%s\n' "$green_out" | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
ran() { printf '%s\n' "$1" | grep -qF -- "$2 $name"; }
if [ $red -ne 0 ] && ran "$out" '✖' && [ $green -eq 0 ] && ran "$green_out" '✔'; then
  echo "repinned finalization: FAILS on base ($fails); PASSES on HEAD ($pass): PASS"; echo "red before fix, green after: PASS"
else echo "repinned finalization: base exit $red, HEAD exit $green ($pass): FAIL"; printf '%s\n' "$out" | tail -20; exit 1; fi
