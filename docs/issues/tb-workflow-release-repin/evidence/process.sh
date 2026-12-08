#!/bin/bash
# Mandate receipt (constraint 2): PR #263 was opened before boundary review
# round 1, and Verification check identities stayed stable across rounds:
# every check identity (repository, command, args) of each earlier retained
# Verification appears unchanged in every later one; checks were only added.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
export TMPDIR=/private/tmp
created=$(gh pr view 263 --repo TrentBrown/gatereeve --json createdAt --jq .createdAt)
events=$(gatereeve read events --json 2>/dev/null)
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT; printf '%s' "$events" > "$tmp"
node docs/issues/tb-workflow-release-repin/evidence/process.cjs "$created" "$tmp"
