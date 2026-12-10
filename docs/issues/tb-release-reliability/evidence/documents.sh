#!/bin/bash
# R6 receipt: prints RELEASING.md's two sections from HEAD and checks each
# AC6 statement is present.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
status=0
section() { git show "HEAD:$1" | awk -v start="$2" 'on && /^## / {exit} index($0,start)==1 {on=1; print; next} on {print}'; }
pack=$(section RELEASING.md '## Release versions and the CLI pack')
recovery=$(section RELEASING.md '## Failure and recovery')
echo "--- HEAD:RELEASING.md (blob $(git rev-parse HEAD:RELEASING.md))"; printf '%s\n\n%s\n' "$pack" "$recovery"
need() { # text, label, pattern
  if printf '%s\n' "$1" | tr '\n' ' ' | grep -qE -- "$3"; then echo "rule: $2: PASS"; else echo "rule: $2: FAIL"; status=1; fi
}
need "$recovery" "bounded signing retry" 'retries the +signing step in place\. It makes at most 3 attempts, waiting 30 s and then +90 s'
need "$recovery" "pre-submission restart through resume under the same tag" '`TRUST_PRESUBMISSION_FAILED`.*`resume` with the same tag +restarts the trust phase under that tag'
need "$recovery" "a transient outage does not burn the RC" 'A transient outage +does not burn the RC'
need "$recovery" "recovery unchanged once notarization may have started" "Any other trust failure keeps today's fail-closed handling: one where +notarization may have started"
need "$pack" "the conductor builds the tarball with pack:release" 'The conductor builds the stamped CLI tarball itself.*packs the +CLI with `pack:release`'
need "$pack" "its SHA-256 in the publication plan" 'seals the tarball into the +publication plan, which shows its SHA-256'
need "$pack" "published as a release asset" 'publishes it as a release asset'
need "$pack" "hosts download and check it" 'A Warren host downloads the asset and checks +it against the plan'"'"'s digest'
need "$recovery" "restart refused after a later attempt started notarization" 'any conductor run for the tag since that failure started +notarization, including a cancelled run'
need "$pack" "older pinned sources finalize without the tarball" 'predates the conductor-built tarball is +finalized without it'
need "$pack" "hand packing as a fallback" 'As a fallback.*pack it by hand.*with `pack:release`'
[ $status -eq 0 ] && echo "documents: PASS"
exit $status
