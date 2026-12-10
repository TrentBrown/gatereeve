#!/bin/bash
# R5 receipt (mandate constraints): the branch started from origin/main (or
# a later merge base after a main merge), the PR was opened before boundary
# review round 1, and Verification check identities are stable (spec AC5).
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
export TMPDIR=/private/tmp
git fetch -q origin main || { echo "cannot fetch origin/main: FAIL"; exit 1; }
pr=$(gh pr list --repo TrentBrown/gatereeve --head tb-repin-finalize --state all --json number --jq '.[0].number')
created=$(gh pr view "$pr" --repo TrentBrown/gatereeve --json createdAt --jq .createdAt)
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
gatereeve read events --json 2>/dev/null | sed -n '/^{/,$p' > "$tmp"
node docs/issues/tb-repin-finalize/evidence/process.cjs "$pr" "$created" "$tmp" "$(git rev-parse HEAD)"
