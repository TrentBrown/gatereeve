#!/bin/bash
# Definition of Done item 2 receipt (R3, R5): behaviour tests fail on the
# run's feature base and pass on HEAD. HEAD's test files and fixtures are
# copied into a detached worktree of the base; the base keeps its own
# workflows, scripts and sources.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) head=$(git rev-parse HEAD)
base=$(cd "$root" && node -p 'require("./.agentic-workflow.json").repositories.repository.featureBaseSha') || exit 1
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX"); export TMPDIR="$tmp"
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
ln -s "$root/cli/node_modules" "$tmp/base/cli/node_modules"
mkdir -p "$tmp/base/cli/test/fixtures"
cp -R "$root/cli/test/fixtures/trust-jobs" "$tmp/base/cli/test/fixtures/"
cp "$root/cli/test/release-conductor-trust-restart.test.js" "$root/cli/test/cli-version.test.js" "$tmp/base/cli/test/"
cp "$root/cli/test/helpers/workflow-step.js" "$tmp/base/cli/test/helpers/"
echo "feature base $base  head $head"
status=0
red_green() { # file, exact test name
  local pattern; pattern="^$(printf '%s' "$2" | sed 's/[][\.*^$()+?{}|]/\\&/g')\$"
  local out green_out red green
  out=$(cd "$tmp/base" && node --test --test-name-pattern="$pattern" "$1" 2>&1); red=$?
  green_out=$(cd "$root" && node --test --test-name-pattern="$pattern" "$1" 2>&1); green=$?
  local why; why=$(printf '%s\n' "$out" | grep -m1 -E "AssertionError|Error:|expected|actual:" | sed "s#$tmp/base#<base>#g; s/^ *//" | cut -c1-160)
  if [ $red -ne 0 ] && printf '%s\n' "$out" | grep -qF -- "✖ $2" && [ $green -eq 0 ] && printf '%s\n' "$green_out" | grep -qF -- "✔ $2"; then
    echo "$2: FAILS on base ($why); PASSES on HEAD: PASS"
  else echo "$2: base exit $red, HEAD exit $green: FAIL"; status=1; fi
}
red_green cli/test/release-conductor-trust-restart.test.js 'R3 record-failure step: the rc.43 listing records a pre-submission restart with preparation evidence'
red_green cli/test/release-conductor-trust-restart.test.js 'R3 resume routing: a restart-eligible pre-submission failure runs prepare-trust, never recover-trust'
red_green cli/test/cli-version.test.js 'R5 gatereeve --version reports the CLI package.json version, not a constant'
[ $status -eq 0 ] && echo "red before fix, green after: PASS"
exit $status
