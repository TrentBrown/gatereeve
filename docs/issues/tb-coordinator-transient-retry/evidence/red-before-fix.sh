#!/bin/bash
# R8 receipt (Definition of Done item 2): the new tests fail on the merge base
# with main and pass on HEAD. Two red modes on the base:
#  1. main plus only the new test files and helpers: both files fail to load
#     (the new module does not exist on main);
#  2. main plus the new github-read.js module as well (transports, finalization
#     adapter and coordinator still as on main): each test of changed
#     behaviour (both live failures, the persistent-502 park, the extended
#     deadline, the finalization adapter's and blocked-draft editor's read
#     retries, the window closing on return) still fails for its
#     behavioural reason, so the wiring, not only the new module, is what makes
#     them pass; each test of preserved behaviour (a 404 and an identity
#     change park at once; no write is reissued) passes on main as on HEAD.
# Mode 2 skips the two tests that pass a fake transport to fetchValidationRun:
# main's fetchValidationRun ignores it and would call the real gh.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=${TMPDIR:-/tmp}; scratch=$(cd "$scratch" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
for file in helpers/warren-delivered-fixture.js helpers/fake-gh.js warren-transient-retry.test.js warren-transient-coordinator.test.js warren-transient-writes.test.js; do
  cp "$root/cli/test/$file" "$tmp/base/cli/test/$file"
done
echo "base $base  head $head"
status=0 files="cli/test/warren-transient-retry.test.js cli/test/warren-transient-coordinator.test.js cli/test/warren-transient-writes.test.js"
summary() { printf '%s\n' "$1" | grep -E "^ℹ (tests|pass|fail)" | tr '\n' ' '; }
for file in $files; do
  out=$(cd "$tmp/base" && node --test "$file" 2>&1); red=$?
  why=$(printf '%s\n' "$out" | grep -m1 -oE "Cannot find module '[^']*'|does not provide an export named '[^']*'" | sed "s#$tmp/base/##g")
  if [ $red -ne 0 ]; then echo "mode 1 (main + new tests) $file: fails on main ($why): PASS"
  else echo "mode 1 $file: passes on main: FAIL"; status=1; fi
done
cp "$root/plugin-src/shared/resources/protocol/current/github-read.js" "$tmp/base/plugin-src/shared/resources/protocol/current/"
out=$(cd "$tmp/base" && node --test --test-skip-pattern="finalization reads inside the coordinator|core Verification run reads" $files 2>&1)
for name in "live failure 1: a 502 on the topic-PR read" "live failure 2: an empty check-runs body" "a persistent 502 parks after five retries" \
  "after a served workload extends the deadline" "the finalization adapter reissues each read branch" \
  "when the coordinator returns, a sibling read still pausing" "the blocked-draft PR read is reissued"; do
  if printf '%s\n' "$out" | grep -qF "✖ $name"; then echo "mode 2 (main + github-read.js): changed behaviour \"$name…\" fails on main: PASS"
  else echo "mode 2: changed behaviour \"$name…\" does not fail on main: FAIL"; status=1; fi
done
for name in "a 404 and a delivery identity change still park at once" "a failed Warren dispatch inside the coordinator is posted once" \
  "the blocked-draft PR body PATCH" "a failed follow-up \`gh issue create\`" "inside the coordinator a failed blocked-draft write"; do
  if printf '%s\n' "$out" | grep -qF "✔ $name"; then echo "mode 2 (main + github-read.js): preserved behaviour \"$name…\" passes on main: PASS"
  else echo "mode 2: preserved behaviour \"$name…\" does not pass on main: FAIL"; status=1; fi
done
echo "mode 2 base result for live failure 1 (the #255 park):"
printf '%s\n' "$out" | grep -m1 -E "^ +actual: \{ ready: false, phase: 'blocked-ci-unavailable'" | cut -c1-260
for file in $files; do
  green=$(cd "$root" && node --test "$file" 2>&1); code=$?
  echo "HEAD $file: exit $code; $(summary "$green")"
  [ $code -eq 0 ] || { echo "HEAD: FAIL"; status=1; }
done
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
