#!/usr/bin/env bash
# usage: loop-files.sh <label> <iterations> <lsof:0|1> files...
# Runs the given isolated test files repeatedly under stress-ng and counts
# file-level signal deaths (TAP "  signal: 'SIG…'") and other failures.
set -uo pipefail
label=$1 iterations=$2 lsof=$3; shift 3
export GIT_CONFIG_GLOBAL="$(mktemp)"; git config --global user.name Lab; git config --global user.email lab@example.invalid
export GATEREEVE_RUN_STORE_ROOT="$(mktemp -d)/run-stores"
stress-ng --cpu "$(nproc)" --timeout 0 -q & stress=$!
readers=()
if [ "$lsof" = 1 ]; then for r in 1 2; do (while true; do lsof -nP -F0fDin >/dev/null 2>&1; done) & readers+=($!); done; fi
deaths=0 failed=0 passed=0
for i in $(seq 1 "$iterations"); do
  log="$RUNNER_TEMP/$label-$i.log"
  if timeout 3600 node cli/scripts/isolated-test.js --test-concurrency=2 "$@" > "$log" 2>&1; then passed=$((passed+1)); else failed=$((failed+1)); fi
  d=$(grep -c "^  signal: 'SIG" "$log" || true); deaths=$((deaths+d))
  echo "iteration $i: exit=$([ "$(tail -1 "$log")" ] && echo done) signalDeaths=$d"; grep -E "died by|^  signal: 'SIG|^✖ " "$log" | sort -u | head -10
done
kill "$stress" "${readers[@]}" 2>/dev/null
echo "RESULT label=$label iterations=$iterations lsof=$lsof files=$# passed=$passed failed=$failed signalDeaths=$deaths node=$(node --version) libuv=$(node -p process.versions.uv) kernel=$(uname -r) cpus=$(nproc)" | tee -a "$GITHUB_STEP_SUMMARY"
