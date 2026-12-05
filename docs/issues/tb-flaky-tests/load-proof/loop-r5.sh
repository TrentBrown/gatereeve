#!/bin/bash
# usage: loop-r5.sh <iterations> <variant: current|strict> <stress workers>
iterations=$1 variant=$2 stress=$3
bash /lab/prepare.sh
cd ~/repo
if [ "$variant" = strict ]; then
  # The pre-#213 check (6b53433): any sidecar link count other than 1 is unsafe.
  python3 - <<'PY'
p='plugin-src/shared/resources/protocol/current/workflow-database.js'
s=open(p).read()
s=s.replace("(info.nlink===0||info.nlink===1),'Unsafe workflow database sidecar');","info.nlink===1,'Unsafe workflow database sidecar');")
open(p,'w').write(s)
PY
  grep -c "info.nlink===1,'Unsafe" plugin-src/shared/resources/protocol/current/workflow-database.js
fi
[ "$stress" -gt 0 ] && stress-ng --cpu "$stress" --timeout 0 -q &
pass=0 fail=0
for i in $(seq 1 "$iterations"); do
  if timeout 300 node cli/scripts/isolated-test.js --test-name-pattern "R5: 2 linked worktrees" cli/test/run-store-lifecycle.test.js > /tmp/r5.out 2>&1; then pass=$((pass+1)); else fail=$((fail+1)); echo "--- failure $i"; grep -E "Unsafe|exited|Error|not ok" /tmp/r5.out | head -5; fi
done
pkill stress-ng || true
echo "RESULT variant=$variant stress=$stress iterations=$iterations pass=$pass fail=$fail"
