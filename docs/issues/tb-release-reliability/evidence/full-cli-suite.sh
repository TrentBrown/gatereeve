#!/bin/bash
# Full CLI suite: every cli/test/*.test.js except local-agent-idle-inhibitor
# (hangs on macOS); the self-validation 'no network call' case is skipped for
# the same reason. Hosted CI runs both. Files are listed at run time, so the
# check's arguments stay identical across rounds.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
export GIT_CONFIG_GLOBAL=/dev/null PYTHONDONTWRITEBYTECODE=1
files=$(ls cli/test/*.test.js | grep -v 'local-agent-idle-inhibitor.test.js')
echo "suites: $(printf '%s\n' "$files" | wc -l | tr -d ' ')"
node --test --test-concurrency=4 --test-skip-pattern='no network call' $files 2>&1 | grep -E '^(✖|ℹ (tests|pass|fail|cancelled|skipped|duration_ms))' 
exit ${PIPESTATUS[0]}
