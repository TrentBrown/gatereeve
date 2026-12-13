# Decision Scratchpad - tb-telemetry-convergence

**Branch start:** 2026-12-13

## [1] Reject incomparable replay rows

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Recombine the unchanged input snapshots under a later rule.

**Blast Radius:** metrics combine only

Select a recorded row only if it preserves the other row and adds replay evidence. Reject disjoint or contradictory enrichments. Keep existing limits and observation schema. The design approval is pinned in the journal, so its original draft bytes remain intact.

**Triggered by:** Planning review asked how to handle disjoint enrichments at the same time.

**Alternatives considered:**
Merge fields into a synthetic observation or select one by input order.
