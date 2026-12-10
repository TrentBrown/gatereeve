#!/bin/bash
# R4 receipt: prints the USER-GUIDE.md paragraph on the planning proof after
# a re-pin from HEAD and checks each required statement, and the inventory
# entry for the new module.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
status=0
guide=$(git show HEAD:USER-GUIDE.md | awk 'on && /^$/ {exit} /^\*\*Planning proof after a re-pin\.\*\*/ {on=1} on {print}')
echo "--- HEAD:USER-GUIDE.md (blob $(git rev-parse HEAD:USER-GUIDE.md))"; printf '%s\n' "$guide"
need() { # label, pattern
  if printf '%s\n' "$guide" | tr '\n' ' ' | grep -qE -- "$2"; then echo "rule: $1: PASS"; else echo "rule: $1: FAIL"; status=1; fi
}
need "host finalization of a re-pinned workflow refreshes the proof" 'host finalization of a re-pinned workflow refreshes that +proof'
need "applies to unchanged documents" 'on the +unchanged documents'
need "recorded under the latest re-pin" 'recorded in the run under the latest re-pin'
need "a changed spec or design still refuses" 'A changed spec +or design is never refreshed and still refuses'
if git show HEAD:plugin-src/contracts/workflow-inventory.json | grep -q '"current/warren-repin-planning.js"'; then echo "inventory lists current/warren-repin-planning.js: PASS"
else echo "inventory lists current/warren-repin-planning.js: FAIL"; status=1; fi
[ $status -eq 0 ] && echo "documents: PASS"
exit $status
