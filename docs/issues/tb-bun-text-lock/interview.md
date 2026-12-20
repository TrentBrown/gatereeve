# Interview - tb-bun-text-lock

## D1
**Question:** What is the compatibility boundary?
**Answer:** The approved workstream covers existing Bun text locks in GateReeve’s dependency check. Changing a consuming project or installing tooling would exceed the grant.
**Answered by:** agent
**Options:** Native scanner changes, Yarn export or an offline npm v3 projection.
**Decision:** Keep bun.lock authoritative. Emit an ephemeral location-indexed input per pinned side for the existing npm consumer. Leave merge, release and downstream work on hold.
**Reversibility:** Remove the adapter and bump the scan policy.

## D2
**Question:** Which data can be transferred exactly?
**Answer:** Nested resolutions can disagree even at equal ranges. A root development declaration can become runtime with the same locked version.
**Answered by:** agent
**Options:** Flatten by selector or retain the full location and edge graph.
**Decision:** Cover single-root v1 default registry tuples with exact stable versions and SHA-512 integrity. Verify declarations, ranges, peers, optional peers, platforms and reachability per side. Preserve a root latest tag only when the lock agrees and supplies the exact resolution. Do not resolve the tag.
**Reversibility:** Extend the grammar only with independent examples and new conversion identity.

## D3
**Question:** How should uncertainty affect results?
**Answer:** An incomplete graph or a second lock alongside Bun makes intent unclear.
**Answered by:** agent
**Options:** Select by precedence, compare with an empty base or return UNAVAILABLE.
**Decision:** Refuse ambiguous Bun inputs on either scanned side, including binary locks and stale roots. Preserve established skip and empty-base rules for genuine absence. Bind proof to source blobs and converter version before reuse.
**Reversibility:** Future policy can recognize additional formats.

## D4
**Question:** What proves interoperability without a live query?
**Answer:** Synthetic pinned Git histories and an independent offline npm reader can exercise both the adapter and scanner request.
**Answered by:** agent
**Options:** Compare strings alone, query a service or check the resulting graph offline.
**Decision:** Run deterministic fixture checks, including consumer readback, with a simulated scanner and no live project operations. Use the discovered Codex Sol high configuration for independent planning and both required providers at the boundary.
**Reversibility:** Add consumer cases or change reviewer selection at a future boundary.

## Summary

The scanner contract, version and edge fidelity, and fail-closed behavior are settled. Distribution tags are historical declarations. Offline proof cannot establish present registry state or live service behavior.

## D5
**Question:** What if public fixtures pass but the motivating lock does not?
**Answer:** Synthetic checks alone cannot establish coverage of the original pair.
**Answered by:** agent
**Options:** Rely on fixtures, disclose private data or check original inputs privately with aggregate results.
**Decision:** Require offline readback of both authorized pinned revisions using the actual converter and an independent reader. Report only anonymous totals and pass/failure, and park if compatibility cannot be demonstrated.
**Reversibility:** Repeat the check for a revised converter without retaining the source inputs.
