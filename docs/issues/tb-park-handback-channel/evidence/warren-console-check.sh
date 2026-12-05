#!/usr/bin/env bash
# R19 console check (#224): runs the Warren sibling PR's console browser run
# (390 px and 1440 px, light and dark, answer/withdraw, empty/loading/error)
# against local :memory: Warrens built from the Warren PR head, then confirms
# that head's hosted ui-visual and ci checks passed on TrentBrown/warren#13.
# Stable arguments; the receipt names the Warren commit.
# Usage: warren-console-check.sh [warren-worktree]
set -euo pipefail
warren=${1:-/Users/trent.brown/.t3/worktrees/warren/tb-park-handback-channel}
head=$(git -C "$warren" rev-parse HEAD)
echo "Warren PR head: $head"
pr_head=$(gh pr view 13 --repo TrentBrown/warren --json headRefOid -q .headRefOid)
test "$pr_head" = "$head" || { echo "Warren worktree $head is not PR #13 head $pr_head" >&2; exit 1; }
checks=$(gh pr checks 13 --repo TrentBrown/warren --json name,state)
for name in ui-visual ci ci-postgres; do
  state=$(node -e 'const c=JSON.parse(process.argv[1]).find(r=>r.name===process.argv[2]);console.log(c?c.state:"MISSING")' "$checks" "$name")
  echo "hosted $name: $state"
  test "$state" = "SUCCESS" || { echo "hosted $name is $state on $head" >&2; exit 1; }
done
test -d "$warren/src/ui/dist" || (cd "$warren" && bun run build:ui >/dev/null)
out=$(mktemp -d)
cd "$warren" && docs/issues/tb-park-handback-channel/evidence/run-console.sh "$out" | tail -40
