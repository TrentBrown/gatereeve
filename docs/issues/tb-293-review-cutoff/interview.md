# Interview - tb-293-review-cutoff

**Feature start:** 2026-12-15
**Status:** complete

## D1
**Question:** What limits apply to #293?
**Answer:** “File it with a hard ceiling of 12” and “I agree. Go ahead with your recommendations, with full rigor and goal autonomy.”
**Answered by:** human
**Decision:** Implement #293 on main with separate approvals for 11 and 12. No grant to override this run's review stops.

## D2
**Question:** What counts as the same work?
**Answer:** Use GateReeve's persistent repository and feature identity and its existing slice, feature-final and planning document scopes.
**Answered by:** agent
**Options:** Infer identity from patches, reset on amendments, or use the durable feature store.
**Decision:** Keep budgets across amendments and process, run ID or autonomy changes. Only an explicit human split or redesign, or the existing observed integration of a slice, starts a different scope. A new feature ID is for different work. Require a human scope decision before moving unfinished work. No global search for similar patches.
**Reversibility:** Future policy can use retained journal identities without migrating evidence.

## D3
**Question:** How can a failed provider recover without paying for reviews indefinitely?
**Answer:** Keep the substantive verdict charge. Also bound launches for each round number, including uncharged attempts.
**Answered by:** agent
**Options:** Charge failures, forbid recovery, or cap attempts separately.
**Decision:** Allow up to two full paired attempts worth of launches including retries and format repairs, or two planning requests including their built-in repairs. Reserve before launch. At the ceiling only allow bounded completion of an unfinished final review. Preserve results even when the attempt budget runs out.
**Reversibility:** The attempt limit can be revised independently of the round ceiling.

## D4
**Question:** What happens when review stops?
**Answer:** A clean authorized result can still qualify. A stop cannot supply missing proof.
**Answered by:** agent
**Options:** Change qualification, automatically discard the candidate, or retain the evidence and require a decision.
**Decision:** Recheck policy after one human-approved round. Preserve the non-goal round-six qualification handback. Expose recent progress and risks before further repair. Stop, split or redesign when spent.
**Reversibility:** Read-only guidance and future admission rules can evolve independently of existing results.
