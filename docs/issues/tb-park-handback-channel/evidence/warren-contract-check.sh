#!/usr/bin/env bash
# R15 contract check (#224): GateReeve's questions client at this checkout's
# HEAD against a real local Warren (:memory:) built from the Warren sibling PR
# head (TrentBrown/warren#13). Stable arguments; the receipt prints both commits.
# Usage: warren-contract-check.sh [warren-worktree]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
gatereeve=$(git -C "$here" rev-parse --show-toplevel)
warren=${1:-/Users/trent.brown/.t3/worktrees/warren/tb-park-handback-channel}
echo "Warren PR head: $(git -C "$warren" rev-parse HEAD) ($(git -C "$warren" rev-parse --abbrev-ref HEAD))"
echo "GateReeve commit: $(git -C "$gatereeve" rev-parse HEAD)"
test -z "$(git -C "$gatereeve" status --porcelain -- plugin-src/shared/resources/protocol/current/warren-questions.js)" \
  || { echo "warren-questions.js has uncommitted changes; commit before the contract check" >&2; exit 1; }
port=$((18200 + RANDOM % 400 * 2))
cd "$warren" && exec "$warren/docs/issues/tb-park-handback-channel/evidence/run-contract-smoke.sh" "$gatereeve" HEAD "$port"
