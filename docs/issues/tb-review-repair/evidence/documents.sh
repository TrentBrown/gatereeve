#!/bin/bash
# R6 receipt: PROTOCOL.md states each AC6 statement. Prints the gate.execute
# row and the Format repair and Round charging paragraphs from HEAD, then
# checks each required statement.
set -uo pipefail
root=$(git rev-parse --show-toplevel); doc="$root/plugin-src/shared/resources/PROTOCOL.md"
echo "--- gate.execute row"; grep -m1 '^| `gate.execute`' "$doc"
echo "--- Format repair and Round charging"; sed -n '/^\*\*Format repair (#167, #135)\.\*\*/,/^Reuse the pair/p' "$doc"
echo "--- Round counting"; grep -A6 '^A round is counted (`ROUND_COUNTED`)' "$doc"
status=0
check() { if tr '\n' ' ' < "$doc" | tr -s ' ' | grep -qF -- "$2"; then echo "$1: PASS"; else echo "$1: FAIL (missing: $2)"; status=1; fi; }
check 'gate.execute outcome is read from results' 'Read the outcome from `results`: each requested gate'"'"'s latest result, in request order.'
check 'gate.execute repair and the original event' 'the value then also carries `repairs` and `repairOf`, while `event` stays the original execution'"'"'s `JOB_FINISHED`'
check 'three entry points, at most once' 'Every reviewer entry point repairs a contract-invalid or malformed answer at most once'
check 'review.execute entry point' '`review.execute`: one repair turn per reviewer per round'
check 'gate.execute entry point' '`gate.execute` of reviewer gates (role `independent` or `assessment`, with or without `reviewerSelection`) without an explicit `repair`: one repair execution per invalid verdict'
check 'planning.review entry point' '`planning.review`: when the output fails the planning contract or cannot be parsed, one repair attempt'
check 'Warren planning repair intent' 'the repair retains its own `WARREN_REVIEW_INTENT` (`attempt: "repair"`'
check 'mandate assessment rule' 'The mandate assessment may be supplied when the original omitted it, and a stated one may reword its `evidence`, but a valid stated `outcome` is kept and a stated assessment is never removed.'
check 'verdict outcome kept' 'A repair keeps the verdict outcome GateReeve records for the original'"'"'s own content.'
check 'round charging by substantive result' 'A review round is charged only for a substantive result: a contract-valid reviewer verdict, whatever its outcome'
check 'failures charge nothing' 'Provider failures, timeouts and verdicts still invalid after the repair charge nothing, and a repair or retry of the same revision never adds a round.'
check 'replay marker' 'A `BOUNDARY_REVIEWED` recorded with `roundCharge: "substantive"` counts only when an outcome row is `completed` or `could-not-assess`; earlier events, including `ROUND_COUNTED` recorded at launch, replay as before.'
check 'round counting paragraph' 'A round is counted (`ROUND_COUNTED`) when the first review of a new revision returns a substantive result'
check 'round policy section (round 3, codex/F2)' 'in which a reviewer returned a substantive result: a contract-valid verdict, whatever its outcome, including a reviewer-reported UNAVAILABLE (see Round charging). A round in which no reviewer returned one (every outcome `refused`, `provider-failed` or `verdict-rejected` after the repair turn) is not counted'
check 'paired outcome rows (round 3, codex/F2)' 'a round recorded with `roundCharge: "substantive"` is counted only when some row is `completed` or `could-not-assess`'
if tr '\n' ' ' < "$doc" | tr -s ' ' | grep -qF 'including rounds where a reviewer ran and was UNAVAILABLE'; then echo "stale round rule removed: FAIL"; status=1; else echo "stale round rule removed: PASS"; fi
[ $status -eq 0 ] && echo "PROTOCOL.md statements: PASS"
exit $status
