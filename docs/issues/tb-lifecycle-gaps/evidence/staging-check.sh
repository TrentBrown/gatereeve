#!/bin/bash
# R8 receipt: restaging the CLI and Desktop protocol copies from plugin-src
# changes nothing that is committed (the bundled copies and projection match).
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
for module in job-abandon.js outside-merge.js; do
  grep -qF "\"current/$module\"" "$root/plugin-src/contracts/workflow-inventory.json" && cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
    && echo "$module: in the inventory and bundled unchanged: PASS" || { echo "$module: FAIL"; exit 1; }
done
