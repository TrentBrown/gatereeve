# Interview - tb-review-proof-recovery

**Feature start:** 2027-01-01
**Status:** complete

## D1
**Question:** Which constraints should change?
**Answer:** “We want to look for other things that are overly constrained. Try to find a list of these and give me recommendations, and let's consider relaxing these as well in this effort.”
**Answered by:** human
**Decision:** Examine verification, handback and launch together. Keep full rigor, goal autonomy, independent reviewers and an unmerged PR.

## D2
**Question:** How much PATH drift is harmless?
**Answer:** Remove recognizable transient Codex arg0 directories from the default child PATH before fingerprinting and launch. Keep explicit inheritance and public pins exact.
**Answered by:** agent
**Options:** A fixed system PATH drops user toolchains. Matching only the first executable misses scripts, helpers and subprocesses. Ignoring differences only in the digest misrepresents execution.
**Decision:** Preserve ordinary order and path changes, including project tools. Recommend explicit public PATH for other shell differences. Keep the declared-context assurance limit.
**Reversibility:** Operators may opt into literal or inherited PATH and reverify.

## D3
**Question:** When does an unused decision survive another verification?
**Answer:** Allow equivalent local repetitions under a new prompt that discloses this rule. Verify current proof before granting and spending. Replace older or materially changed evidence with one explicit withdrawal and fresh grant in a single decision.
**Answered by:** agent
**Options:** Reapprove every time, trust every PASS on one commit, or compare the existing substantive receipt identity, including output.
**Decision:** Only a clean verification-only suffix for the same candidate and unchanged pins qualifies automatically. Preserve prior records. A later PASS cannot erase an intervening failure for this purpose. No retroactive expansion of historic consent.
**Reversibility:** Automatic equivalence can be disabled for future approvals without changing historical outcomes.

## D4
**Question:** Can an interrupted dispatch refund a pair?
**Answer:** No. Keep the durable reservation as the spend point.
**Answered by:** agent
**Options:** Infer non-launch from missing jobs, permit a new request after timeout, or reconnect only to saved receipts.
**Decision:** Reject replacement after reservation even before the first job. Keep separate bounded provider recovery and the scope ceiling.
**Reversibility:** A future provider with durable launch acknowledgements could justify a separate protocol.
