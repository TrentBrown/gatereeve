#!/bin/bash
# R13 receipt: the documents from HEAD describe every new input, operation,
# event and command.
set -uo pipefail
root=$(git rev-parse --show-toplevel); status=0
need() { local file=$1; shift; local text; text=$(git -C "$root" show "HEAD:$file") || { echo "$file: missing: FAIL"; status=1; return; }
  for term in "$@"; do printf '%s' "$text" | grep -qF -- "$term" && echo "$file names $term: PASS" || { echo "$file lacks $term: FAIL"; status=1; }; done; }
need plugin-src/shared/resources/PROTOCOL.md 'report: {target, title?}' '`report.target`' '`report.record`' '`steer.observe`' '`steer.assess`' \
  REPORT_TARGET_SET REPORTED STEERS_OBSERVED STEER_ASSESSED 'capabilities.coordinators' '`workflowId`' 'coordinatorId' '## Coordinator reports and steer governance'
need plugin-src/shared/resources/commands/delivery-warren-managed.md '**Steers.**' 'steer assess' 'scope-change' '**Dispatch tags and reports.**' 'warren runs --parent'
need cli/README.md '--report-target' 'gatereeve report target' 'gatereeve report record --key' 'gatereeve steer assess'
git -C "$root" show HEAD:plugin-src/shared/resources/PROTOCOL.md | sed -n '/^## Coordinator reports and steer governance/,$p'
[ $status -eq 0 ] && echo "documents: PASS"
exit $status
