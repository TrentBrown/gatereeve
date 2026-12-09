#!/bin/bash
# Definition of Done item 2 receipt (R3): the pre-stamping move test (the
# rc.42 case) fails on the merge base with main and passes on HEAD. HEAD's
# test file and fixture are copied into a detached worktree of the base.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
cp "$root/cli/test/helpers/repin-fixture.js" "$tmp/base/cli/test/helpers/"
cp "$root/cli/test/warren-repin-ordering.test.js" "$tmp/base/cli/test/"
echo "base $base  head $head"
name='R3 pre-stamping 0.1.0 pin (the rc.42 case) moves to stamped 0.1.0-rc.46'
pattern='^R3 pre-stamping 0\.1\.0 pin \(the rc\.42 case\) moves to stamped 0\.1\.0-rc\.46$'
run() { (cd "$1" && node --test --test-name-pattern="$pattern" cli/test/warren-repin-ordering.test.js 2>&1); }
out=$(run "$tmp/base"); red=$?
why=$(printf '%s\n' "$out" | grep -m1 -E "Re-pin moves only|AssertionError|Error:" | sed "s#$tmp/base#<base>#g; s/^ *//" | cut -c1-160)
fails=$(printf '%s\n' "$out" | grep -E "^ℹ fail" | head -1)
green_out=$(run "$root"); green=$?
pass=$(printf '%s\n' "$green_out" | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
ran() { printf '%s\n' "$1" | grep -qF -- "$2 $name"; }
if [ $red -ne 0 ] && ran "$out" '✖' && [ $green -eq 0 ] && ran "$green_out" '✔'; then echo "R3 pre-stamping move: FAILS on base ($fails; $why); PASSES on HEAD ($pass): PASS"; echo "red before fix, green after: PASS"
else echo "R3 pre-stamping move: base exit $red, HEAD exit $green ($pass): FAIL"; exit 1; fi
