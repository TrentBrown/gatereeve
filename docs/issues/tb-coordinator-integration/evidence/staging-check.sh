#!/bin/bash
# R13 support receipt: restaging the CLI and Desktop protocol copies from
# plugin-src changes nothing that is committed, and every new coordinator
# module is bundled unchanged in the Desktop app.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
for module in coordination-state.js report.js report-ops.js steers.js steer-step.js warren-steers.js warren-coordination.js; do
  cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
    && echo "$module: bundled in Desktop unchanged: PASS" || { echo "$module: Desktop copy differs: FAIL"; exit 1; }
  grep -q "\"current/$module\"" "$root/plugin-src/contracts/workflow-inventory.json" \
    && echo "$module: listed in the workflow inventory: PASS" || { echo "$module: missing from the workflow inventory: FAIL"; exit 1; }
  lines=$(wc -l < "$root/plugin-src/shared/resources/protocol/current/$module" | tr -d ' ')
  [ "$lines" -le 200 ] && echo "$module: $lines lines (at most 200): PASS" || { echo "$module: $lines lines: FAIL"; exit 1; }
done
