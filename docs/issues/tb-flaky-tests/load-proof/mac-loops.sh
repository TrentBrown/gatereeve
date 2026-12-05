#!/bin/bash
# (a) #184 race scenario x800 and (b) performance.test.js x50 on the Mac under 42 CPU hogs.
cd /Users/trent.brown/.t3/worktrees/gatereeve/tb-flaky-tests-fe85a350a82edb1e
S=$1; hogs=()
for i in $(seq 1 42); do (yes > /dev/null) & hogs+=($!); done
trap 'kill ${hogs[@]} 2>/dev/null' EXIT
echo "commit $(git rev-parse HEAD) node $(node --version) $(uname -srm) cpus $(sysctl -n hw.ncpu)"
# race already recorded (800/0 at 52a06ef8; run.js unchanged since)
pass=0 fail=0
for i in $(seq 1 50); do
  if GIT_CONFIG_GLOBAL=/dev/null TMPDIR=/private/tmp timeout 600 node cli/scripts/isolated-test.js cli/test/performance.test.js > $S/mac-perf-$i.log 2>&1; then pass=$((pass+1)); else fail=$((fail+1)); echo "failure $i"; grep -E "^✖|Error" $S/mac-perf-$i.log | head -5; fi
done
echo "RESULT performance.test.js runs=50 passed=$pass failed=$fail"
