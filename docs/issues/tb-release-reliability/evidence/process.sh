#!/bin/bash
# R7 receipt (mandate constraints 1 and 2): the branch started from
# origin/main, the PR was opened before boundary review round 1, and every
# Verification check identity (repository, command, complete arguments,
# compared exactly) of each earlier Verification appears in every later one.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
export TMPDIR=/private/tmp
pr=$(gh pr list --repo TrentBrown/gatereeve --head tb-release-reliability --state all --json number --jq '.[0].number')
created=$(gh pr view "$pr" --repo TrentBrown/gatereeve --json createdAt --jq .createdAt)
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
gatereeve read events --json 2>/dev/null | sed -n '/^{/,$p' > "$tmp"
node docs/issues/tb-release-reliability/evidence/process.cjs "$pr" "$created" "$tmp" "$(git rev-parse HEAD)"
