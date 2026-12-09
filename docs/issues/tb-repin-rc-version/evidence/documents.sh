#!/bin/bash
# R4 receipt: prints the RELEASING.md section and the USER-GUIDE.md repin
# paragraphs from HEAD and checks each required rule is stated there.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
status=0
section() { git show "HEAD:$1" | awk -v start="$2" -v stop="$3" 'on && index($0,stop)==1 {exit} index($0,start)==1 {on=1; print; next} on {print}'; }
releasing=$(section RELEASING.md '## Release versions and the CLI pack' '## ')
guide=$(section USER-GUIDE.md '**Moving a workflow to a newer package.**' 'Ordinary verified protected target drift')
echo "--- HEAD:RELEASING.md (blob $(git rev-parse HEAD:RELEASING.md))"; printf '%s\n' "$releasing"
echo "--- HEAD:USER-GUIDE.md (blob $(git rev-parse HEAD:USER-GUIDE.md))"; printf '%s\n' "$guide"
need() { # text, label, pattern
  if printf '%s\n' "$1" | tr '\n' ' ' | grep -qE -- "$3"; then echo "rule: $2: PASS"; else echo "rule: $2: FAIL"; status=1; fi
}
need "$releasing" "RELEASING: one base version in source" 'Source carries one base version'
need "$releasing" "RELEASING: every release artifact carries the tag's full version" "Every artifact built for a release carries the tag's full version"
need "$releasing" "RELEASING: plugins, Desktop and the CLI pack" 'plugin packages.*Desktop DMG.*CLI npm package'
need "$releasing" "RELEASING: pack:release is the hosts' CLI pack step" 'packs it from a checkout of the release tag with `pack:release`'
need "$releasing" "RELEASING: never remove or rename the marker" 'Do not remove or rename +`cli/scripts/pack-release.js`'
need "$guide" "GUIDE: pack:release" 'npm run pack:release --prefix cli'
need "$guide" "GUIDE: the release record" 'release record +`resources/package-release.json`'
need "$guide" "GUIDE: strictly newer SemVer between stamped packages" 'Between stamped packages, the new version must be strictly +newer by +Semantic +Versioning'
need "$guide" "GUIDE: unstamped new package refused" 'An unstamped package +is refused, whatever its version'
need "$guide" "GUIDE: unstamped stamping-era current package refused" 'unstamped build of stamping-era source.*is refused'
need "$guide" "GUIDE: one-time move from a pre-stamping pin" 'One-time move from a pre-stamping pin'
need "$guide" "GUIDE: exception bounds (exactly 0.1.0, X.Y.Z 0.1.0 or higher)" '`X.Y.Z` is `0.1.0` or higher.*current version is exactly `0.1.0`'
node cli/bin/workflow.js warren repin --help | sed -n '1,6p'
[ $status -eq 0 ] && echo "documents: PASS"
exit $status
