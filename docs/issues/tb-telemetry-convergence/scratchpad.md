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

## [2] Attribute superseded attempts using recorded round coordinates

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Regenerate reports. No dataset or source migration is needed.

**Blast Radius:** Dated convergence reports

Use recorded provider, workflow, source, project, scope, round and order for superseded failures. Exclude final references, fresh initial results and refused-only retries. Document the limit when old records lack attempt labels.

**Triggered by:** The pair references the final result while rejected attempts have their own diagnostics.

**Alternatives considered:**
Change the projection and require a replay, or drop the rejected attempts.
