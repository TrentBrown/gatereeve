#!/bin/bash
# R5 staging receipt: restaging the CLI and Desktop protocol copies from
# plugin-src changes nothing that is committed.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
(cd "$root/cli" && npm run stage:protocol --silent >/dev/null)
(cd "$root/apps/desktop" && node scripts/stage-protocol.mjs >/dev/null)
git -C "$root" diff --stat --exit-code -- apps/desktop/resources cli && echo "staged copies equal the committed candidate (tracked files): PASS"
untracked=$(git -C "$root" status --porcelain --untracked-files=all -- apps/desktop/resources cli)
[ -z "$untracked" ] && echo "no missing or unexpected generated file (untracked files): PASS" || { echo "$untracked"; echo "untracked generated files: FAIL"; exit 1; }
for module in warren-checkpoint.js warren-finalize.js warren-park-ledger.js warren-park-answers.js; do
  git -C "$root" ls-files --error-unmatch "apps/desktop/resources/protocol/current/$module" >/dev/null 2>&1 || { echo "$module: not committed in the Desktop copy: FAIL"; exit 1; }
  cmp -s "$root/plugin-src/shared/resources/protocol/current/$module" "$root/apps/desktop/resources/protocol/current/$module" \
    && echo "$module: bundled unchanged: PASS" || { echo "$module: FAIL"; exit 1; }
done
