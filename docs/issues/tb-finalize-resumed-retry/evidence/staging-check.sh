#!/bin/bash
# R5 staging receipt: restaging the CLI and Desktop protocol copies from
# plugin-src changes nothing that is committed.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
for module in warren-checkpoint.js warren-finalize.js warren-park-ledger.js; do
  cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
    && echo "$module: bundled unchanged: PASS" || { echo "$module: FAIL"; exit 1; }
done
