#!/bin/bash
# Staging receipt: restaging the CLI and Desktop protocol and code-health copies
# from plugin-src changes nothing that is committed.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
for module in protocol/current/publication.js code-health/governed.js code-health/scope.js; do
  cmp -s "$root/plugin-src/shared/resources/$module" "$root/apps/desktop/resources/$module" \
    && echo "$module: bundled in Desktop unchanged: PASS" || { echo "$module: Desktop copy differs: FAIL"; exit 1; }
done
