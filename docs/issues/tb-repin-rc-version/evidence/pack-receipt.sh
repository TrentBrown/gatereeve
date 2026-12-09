#!/bin/bash
# R1 receipt: pack:release on the real CLI. A temporary clone of HEAD gets a
# throwaway canonical tag (never pushed); the stamped package is compared
# with a plain npm pack of the same tree.
set -uo pipefail
root=$(git rev-parse --show-toplevel) head=$(git rev-parse HEAD) tag=v0.1.0-rc.999999
scratch=$(cd "${TMPDIR:-/tmp}" && pwd -P); tmp=$(mktemp -d "$scratch/pack-receipt.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
git clone -q --no-local "$root" "$tmp/src" && git -C "$tmp/src" checkout -q --detach "$head" && git -C "$tmp/src" tag "$tag" || { echo "clone: FAIL"; exit 1; }
echo "HEAD $head; temporary tag $tag in a throwaway clone"
out=$(cd "$tmp/src/cli" && INIT_CWD="$tmp" node scripts/pack-release.js "$tag" "$tmp/out" 2>&1) || { echo "$out"; echo "pack:release: FAIL"; exit 1; }
echo "$out"
archive=$(printf '%s\n' "$out" | sed -n 's/^archive //p') digest=$(printf '%s\n' "$out" | sed -n 's/^digest //p')
mkdir -p "$tmp/plain" "$tmp/s" "$tmp/p"
(cd "$tmp/src/cli" && npm pack --silent --pack-destination "$tmp/plain" >/dev/null) || { echo "plain npm pack: FAIL"; exit 1; }
tar -xzf "$archive" -C "$tmp/s" && tar -xzf "$tmp/plain"/*.tgz -C "$tmp/p"
status=0
check() { if eval "$2"; then echo "$1: PASS"; else echo "$1: FAIL"; status=1; fi; }
(cd "$tmp/s/package" && find . -type f | sort) > "$tmp/s.list"; (cd "$tmp/p/package" && find . -type f | sort) > "$tmp/p.list"
echo "plain files $(wc -l < "$tmp/p.list" | tr -d ' '), stamped files $(wc -l < "$tmp/s.list" | tr -d ' '); only in stamped: $(comm -13 "$tmp/p.list" "$tmp/s.list" | tr '\n' ' ')"
check "file list is the plain list plus the release record" '[ "$(comm -13 "$tmp/p.list" "$tmp/s.list")" = "./resources/package-release.json" ] && [ -z "$(comm -23 "$tmp/p.list" "$tmp/s.list")" ]'
check "every other file is byte-identical" 'diff -rq -x package.json -x package-release.json "$tmp/p/package" "$tmp/s/package" >/dev/null'
echo "release record: $(cat "$tmp/s/package/resources/package-release.json" | tr -d '\n ')"
check "record names the tag, its version and HEAD" 'node -e "const r=require(process.argv[1]);process.exit(r.schemaVersion===1&&r.tag===\"$tag\"&&r.version===\"${tag#v}\"&&r.sourceCommit===\"$head\"&&Object.keys(r).length===4?0:1)" "$tmp/s/package/resources/package-release.json"'
check "package.json differs only in version" 'node -e "const [a,b]=process.argv.slice(1).map(p=>require(p));process.exit(b.version===\"${tag#v}\"&&JSON.stringify({...a,version:b.version})===JSON.stringify(b)?0:1)" "$tmp/p/package/package.json" "$tmp/s/package/package.json"'
check "printed digest is the archive's sha256" '[ "$digest" = "sha256:$(shasum -a 256 "$archive" | cut -d" " -f1)" ]'
check "archive is in the destination" '[ "$(dirname "$archive")" = "$(cd "$tmp/out" && pwd -P)" ]'
[ $status -eq 0 ] && echo "pack:release on the real CLI: PASS"
exit $status
