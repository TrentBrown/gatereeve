#!/bin/bash
# R6 receipt: restaging the CLI and Desktop protocol copies from plugin-src
# changes nothing committed, and every changed or new protocol module is
# bundled unchanged in the Desktop app.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
for module in review-repair.js gate-repair.js planning-attempt.js execution.js core.js delegation.js boundary-review.js round-policy.js warren-review-host.js warren-review-request.js; do
  cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
    && echo "$module: bundled in Desktop unchanged: PASS" || { echo "$module: Desktop copy differs: FAIL"; exit 1; }
done
for module in review-repair.js gate-repair.js planning-attempt.js; do
  grep -q "\"current/$module\"" "$root/plugin-src/contracts/workflow-inventory.json" && echo "$module: in workflow-inventory.json: PASS" || { echo "$module: missing from the inventory: FAIL"; exit 1; }
done
