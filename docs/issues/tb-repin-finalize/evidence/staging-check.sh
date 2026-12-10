#!/bin/bash
# R4 receipt: restaging the CLI and Desktop protocol copies from plugin-src
# changes nothing that is committed, and the changed modules are bundled
# unchanged in the Desktop app.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
for module in warren-repin-planning.js warren-finalize.js warren-checkpoint.js; do
  cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
    && echo "$module: bundled in Desktop unchanged: PASS" || { echo "$module: Desktop copy differs: FAIL"; exit 1; }
done
