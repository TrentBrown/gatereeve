#!/bin/bash
# Definition of Done item 2 receipt: the dispatch-tag behaviour this feature
# adds (#267 item 2, an assumption about Warren's POST /runs contract) is
# absent on the merge base and present on HEAD. The same probe runs against
# both trees' warren-api.js.
set -uo pipefail
export GIT_CONFIG_GLOBAL=/dev/null
root=$(git rev-parse --show-toplevel) base=$(git merge-base HEAD origin/main) head=$(git rev-parse HEAD)
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P)
tmp=$(mktemp -d "$scratch/red-before-fix.XXXXXX")
cleanup() { git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1; rm -rf "$tmp"; }
trap cleanup EXIT
git -C "$root" worktree add --detach "$tmp/base" "$base" >/dev/null 2>&1 || { echo "FAIL: cannot check out $base"; exit 1; }
echo "base $base  head $head"
probe() { node --input-type=module -e '
const { buildWorkloadRequest } = await import(process.argv[1] + "/plugin-src/shared/resources/protocol/current/warren-api.js");
const admission = { workflowId: "wf-" + "a".repeat(32), admissionId: "sha256:" + "b".repeat(64), coordinatorId: "crd_0123456789ab", model: "claude-opus-5-5",
  warren: { projectId: "prj_fixture" }, preparation: { source: { target: "main", head: "c".repeat(40) } } };
const lifecycle = { pending: { requestId: "dispatch-1" }, checkpoint: { checkpointId: "c" }, workloads: [], cancelled: false };
const request = buildWorkloadRequest({ admission, lifecycle, bootstrap: "Fixed", baseCommit: "c".repeat(40), branchName: "warren/fixture" });
const ok = request.workflowId === admission.workflowId && request.coordinatorId === admission.coordinatorId && request.modelOverride === admission.model;
console.log(JSON.stringify({ workflowId: request.workflowId ?? null, coordinatorId: request.coordinatorId ?? null, modelOverride: request.modelOverride ?? null }));
process.exit(ok ? 0 : 1);' "$1"; }
red_out=$(probe "$tmp/base"); red=$?
green_out=$(probe "$root"); green=$?
echo "base request tags: $red_out (exit $red)"
echo "HEAD request tags: $green_out (exit $green)"
if [ $red -ne 0 ] && [ $green -eq 0 ]; then echo "workflowId and coordinatorId tags absent on base, present on HEAD (model unchanged on both): PASS"; echo "red before fix, green after: PASS"
else echo "red-before-fix: FAIL"; exit 1; fi
