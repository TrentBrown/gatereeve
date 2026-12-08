#!/bin/bash
# R6 receipt: prints the committed D13 corrections and the documented
# behaviours from HEAD (reviewers do not see docs/issues/ files directly).
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
status=0
show() { # path, start pattern, line count, required pattern
  local text; text=$(git show "HEAD:$1" | grep -n -A"$3" -- "$2")
  echo "--- HEAD:$1 (blob $(git rev-parse "HEAD:$1"))"; printf '%s\n' "$text"
  if printf '%s\n' "$text" | grep -q -- "$4"; then echo "check: PASS"; else echo "check: FAIL"; status=1; fi
}
show docs/issues/tb-live-run-unblock/interview.md '^\*\*Correction (2026-12-07, #254):\*\*' 7 'gatereeve warren repin'
show docs/issues/tb-live-run-unblock/design.md 'Correction (2026-12-07, #254)' 3 'warren repin'
show USER-GUIDE.md '^Two things do not count as a change' 15 'validate-spec'
show USER-GUIDE.md '^\*\*Moving a workflow to a newer package.\*\*' 18 'Nothing$'
show USER-GUIDE.md 'gatereeve warren repin wf-' 0 'repin'
show plugin-src/shared/resources/PROTOCOL.md '^A passed proof bound to an earlier validator build' 5 'spec.validate'
node cli/bin/workflow.js warren repin --help | sed -n '1,12p'
[ $status -eq 0 ] && echo "documents: PASS"
exit $status
