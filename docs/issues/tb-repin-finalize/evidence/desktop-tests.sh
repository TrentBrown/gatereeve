#!/bin/bash
# Focused Desktop receipts for the changed bundled protocol modules and
# projection: the staged-protocol contract, the protocol adapter, contracts
# and module providers, run against the committed Desktop resources.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root/apps/desktop"
export GIT_CONFIG_GLOBAL=/dev/null
if [ ! -d node_modules ]; then npm ci --ignore-scripts >/dev/null 2>&1 || { echo "npm ci: FAIL"; exit 1; }; fi
node scripts/build-renderer.mjs >/dev/null 2>&1 || { echo "build-renderer: FAIL"; exit 1; }
node --test test/stage-protocol.test.js test/protocol-adapter.test.js test/contracts.test.js test/module-providers.test.js 2>&1 | grep -E '^(✖|✔|ℹ (tests|pass|fail|cancelled|skipped))'
status=${PIPESTATUS[0]}
[ $status -eq 0 ] && echo "Desktop focused tests: PASS"
exit $status
