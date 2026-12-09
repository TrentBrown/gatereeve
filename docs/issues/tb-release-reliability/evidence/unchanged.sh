#!/bin/bash
# R1/R3 receipt: notarization and the conductor state schema (with its CLI
# shim and Desktop copy) are byte-identical to the run's feature base.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
base=$(node -p 'require("./.agentic-workflow.json").repositories.repository.featureBaseSha') || { echo "no feature base: FAIL"; exit 1; }
echo "feature base $base  HEAD $(git rev-parse HEAD)"
status=0
for path in apps/desktop/scripts/notarize-macos.mjs apps/desktop/scripts/notarization-attempt.mjs \
  plugin-src/shared/resources/release/release-conductor-state.js \
  apps/desktop/resources/release/release-conductor-state.js cli/src/plugin/release-conductor-state.js; do
  if git diff --quiet "$base" HEAD -- "$path" && git diff --quiet HEAD -- "$path"; then
    echo "$path (blob $(git rev-parse "HEAD:$path")): unchanged: PASS"
  else echo "$path: changed: FAIL"; status=1; fi
done
[ $status -eq 0 ] && echo "notarization and state schema unchanged: PASS"
exit $status
