#!/bin/bash
# AC6 (a) and (b) on the Mac under 42 `yes` CPU hogs (3 per core on 14 cores).
# usage: mac-loops.sh <log-dir>   (run from the repository root)
L=$1; hogs=()
for i in $(seq 1 42); do (yes > /dev/null) & hogs+=($!); done
trap 'kill ${hogs[@]} 2>/dev/null' EXIT
echo "commit $(git rev-parse HEAD) node $(node --version) $(uname -srm) cpus $(sysctl -n hw.ncpu)"
# (a) the #184 scenario, 800 repetitions, 16 in parallel
node docs/issues/tb-flaky-tests/load-proof/wrapper-race.mjs "$PWD" 800 16 | tail -1 | sed 's/^/RACE /'
# (b) the final performance.test.js, 50 runs
pass=0 fail=0
for i in $(seq 1 50); do
  if GIT_CONFIG_GLOBAL=/dev/null TMPDIR=/private/tmp timeout 600 node cli/scripts/isolated-test.js cli/test/performance.test.js > "$L/mac-perf-$i.log" 2>&1; then pass=$((pass+1)); else fail=$((fail+1)); echo "failure $i"; grep -E "^✖|Error" "$L/mac-perf-$i.log" | head -5; fi
done
echo "RESULT performance.test.js runs=50 passed=$pass failed=$fail"
