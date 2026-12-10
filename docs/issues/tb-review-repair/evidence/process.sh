#!/bin/bash
# R7 receipt (process part): PR before boundary round 1, main brought in
# (featureBaseSha and each Verification candidate's target), and stable
# agent-specified check identities across Verifications.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
git fetch -q origin main 2>/dev/null || { echo "FAIL: cannot fetch origin/main"; exit 1; }
pr=$(gh pr list --repo TrentBrown/gatereeve --head tb-review-repair --state all --json number --jq '.[0].number')
created=$(gh pr view "$pr" --repo TrentBrown/gatereeve --json createdAt --jq .createdAt)
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
node "$root/cli/bin/workflow.js" read events --json 2>/dev/null | sed -n '/^{/,$p' > "$tmp"
node docs/issues/tb-review-repair/evidence/process.cjs "$pr" "$created" "$tmp" "$(git rev-parse HEAD)"
