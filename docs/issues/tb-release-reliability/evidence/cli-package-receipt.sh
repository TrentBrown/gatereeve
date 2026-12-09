#!/bin/bash
# R4/R5 receipt: the finalize pack step's commands (HEAD check, local tag at
# the pinned commit, pack:release) on the real CLI in a throwaway clone of
# HEAD; the finalization package check on the archive; and the installed
# package's `gatereeve --version`. The tag is never pushed.
set -uo pipefail
root=$(git rev-parse --show-toplevel) head=$(git rev-parse HEAD) tag=v0.1.0-rc.999999
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P); tmp=$(mktemp -d "$scratch/cli-package-receipt.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
git clone -q --no-local "$root" "$tmp/src" && git -C "$tmp/src" checkout -q --detach "$head" || { echo "clone: FAIL"; exit 1; }
echo "HEAD $head; temporary tag $tag in a throwaway clone"
out=$(cd "$tmp/src" && export RELEASE_TAG="$tag" SOURCE_COMMIT="$head" RUNNER_TEMP="$tmp" && set -e && \
  test "$(git rev-parse HEAD)" = "$SOURCE_COMMIT" && git tag "$RELEASE_TAG" "$SOURCE_COMMIT" && \
  INIT_CWD="$tmp" npm run --silent pack:release --prefix cli -- "$RELEASE_TAG" "$RUNNER_TEMP/cli-package" 2>&1) || { echo "$out"; echo "finalize pack step: FAIL"; exit 1; }
echo "$out"
archives=("$tmp"/cli-package/*.tgz)
[ "${#archives[@]}" -eq 1 ] && [ -f "${archives[0]}" ] || { echo "exactly one archive: FAIL"; exit 1; }
status=0
check() { if eval "$2"; then echo "$1: PASS"; else echo "$1: FAIL"; status=1; fi; }
identity=$(node --input-type=module -e '
  const { inspectCliReleasePackage } = await import(process.argv[1]);
  console.log(JSON.stringify(await inspectCliReleasePackage(process.argv[2], { sourceTag: process.argv[3], sourceCommit: process.argv[4] })));
' "$root/cli/src/plugin/cli-release-package.js" "${archives[0]}" "$tag" "$head" 2>&1)
echo "finalization package check: $identity"
check "finalization package check accepts the archive" '[ "$(node -p "JSON.parse(process.argv[1]).version" "$identity" 2>/dev/null)" = "${tag#v}" ]'
check "the identity digest is the archive sha256" '[ "$(node -p "JSON.parse(process.argv[1]).sha256" "$identity")" = "$(shasum -a 256 "${archives[0]}" | cut -d" " -f1)" ]'
check "the tag exists only in the throwaway clone" '! git -C "$root" rev-parse -q --verify "refs/tags/$tag" >/dev/null && [ -z "$(git -C "$root" ls-remote --tags origin "$tag")" ]'
mkdir -p "$tmp/install" && (cd "$tmp/install" && npm init -y >/dev/null && npm install --silent --prefer-offline --no-audit --no-fund "${archives[0]}" >/dev/null 2>&1) || { echo "install: FAIL"; exit 1; }
version=$("$tmp/install/node_modules/.bin/gatereeve" --version)
echo "installed gatereeve --version: $version"
check "installed package reports the stamped version" '[ "$version" = "${tag#v}" ]'
[ $status -eq 0 ] && echo "conductor CLI package and version: PASS"
exit $status
