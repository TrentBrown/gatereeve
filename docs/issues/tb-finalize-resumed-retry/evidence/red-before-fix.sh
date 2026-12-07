#!/bin/bash
# Definition of Done red-before-fix receipt (R1): the new #260 suite fails on
# the merge base with main, where the Retry continuation is refused with the
# live error "Unapproved host finalization event: RESUMED", and passes on HEAD.
# The AC3 refusals pass on both trees (fail-closed behaviour is unchanged).
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=${TMPDIR:-/tmp}; scratch=$(cd "$scratch" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
cp "$root/cli/test/helpers/warren-host-final-fixture.js" "$root/cli/test/helpers/warren-host-park-fixture.js" "$tmp/base/cli/test/helpers/"
cp "$root/cli/test/warren-host-park-answers.test.js" "$root/cli/test/warren-host-followup-answers.test.js" "$tmp/base/cli/test/"
echo "base $base  head $head"
run() { (cd "$1" && node --test ${2:+--test-name-pattern="$2"} cli/test/warren-host-park-answers.test.js 2>&1); }
status=0
out=$(run "$tmp/base" "a Retry answered on a delivered PR"); red=$?
why=$(printf '%s\n' "$out" | grep -m1 -E "Unapproved host finalization event" | sed 's/^ *//' | cut -c1-120)
green_out=$(run "$root" "a Retry answered on a delivered PR"); green=$?
if [ $red -ne 0 ] && [ -n "$why" ] && [ $green -eq 0 ]; then echo "R1 Retry on a delivered PR: FAILS on base ($why); PASSES on HEAD: PASS"
else echo "R1 Retry on a delivered PR: base exit $red ($why), HEAD exit $green: FAIL"; status=1; fi
for tree in "$tmp/base" "$root"; do
  where=$([ "$tree" = "$root" ] && echo "HEAD" || echo "base (main)")
  out=$(run "$tree" "still refuses a RESUMED"); code=$?
  pass=$(printf '%s\n' "$out" | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
  [ $code -eq 0 ] && echo "R3 unauthorized RESUMED refused on $where ($pass): PASS" || { echo "R3 on $where ($pass): FAIL"; status=1; }
done
full=$(run "$root" ""); code=$?
echo "HEAD Retry suite: $(printf '%s\n' "$full" | grep -E "^ℹ (tests|pass|fail)" | tr '\n' ' ')"
[ $code -eq 0 ] || status=1
# The follow-up suite imports the new finalization step, so on the base it
# cannot load; on HEAD it passes.
base_fu=$(cd "$tmp/base" && node --test cli/test/warren-host-followup-answers.test.js 2>&1); bcode=$?
head_fu=$(cd "$root" && node --test cli/test/warren-host-followup-answers.test.js 2>&1); hcode=$?
why=$(printf '%s\n' "$base_fu" | grep -m1 -E "does not provide an export|SyntaxError" | sed "s#$tmp/base#<base>#g" | cut -c1-140)
if [ $bcode -ne 0 ] && [ $hcode -eq 0 ]; then echo "R2 follow-up suite: FAILS on base ($why); PASSES on HEAD ($(printf '%s\n' "$head_fu" | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')): PASS"
else echo "R2 follow-up suite: base exit $bcode, HEAD exit $hcode: FAIL"; status=1; fi
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
