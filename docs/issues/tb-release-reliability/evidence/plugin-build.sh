#!/bin/bash
# Plugin build (native package composition) into a scratch directory, so the
# check's arguments stay identical across rounds.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P); out=$(mktemp -d "$scratch/plugin-build.XXXXXX"); trap 'rm -rf "$out"' EXIT
node "$root/cli/bin/workflow.js" plugin build --source-commit portable-acceptance --dist-root "$out/dist" --json | tail -c 1500
echo; echo "plugin build: PASS"
