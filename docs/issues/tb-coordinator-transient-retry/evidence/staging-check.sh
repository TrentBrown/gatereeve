#!/bin/bash
# R9 receipt: restaging the CLI and Desktop protocol copies from plugin-src
# changes nothing that is committed; the new module is in the inventory and
# bundled unchanged; USER-GUIDE.md describes the transient-read retry.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate: PASS"
module=github-read.js
grep -qF "\"current/$module\"" "$root/plugin-src/contracts/workflow-inventory.json" && cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
  && echo "$module: in the inventory and bundled unchanged: PASS" || { echo "$module: FAIL"; exit 1; }
git -C "$root" show HEAD:USER-GUIDE.md | grep -A12 -F '**Transient GitHub reads.**' | tee /dev/stderr | grep -qF 'After N transient retries:' \
  && echo "USER-GUIDE.md transient-read paragraph: PASS" || { echo "USER-GUIDE.md paragraph: FAIL"; exit 1; }
