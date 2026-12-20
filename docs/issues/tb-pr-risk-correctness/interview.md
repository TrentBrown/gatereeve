# Interview - tb-pr-risk-correctness

**Feature start:** 2026-12-20
**Status:** complete

## D1
**Question:** How should the four follow-ups to #301 be delivered?
**Answer:** “Yes, please proceed with a fresh thread, full rigor and Goal autonomy.”
**Answered by:** human
**Decision:** One unmerged PR to main in a fresh worktree with assessment fixes #308 and #309 followed by disclosure fixes #310 and #311. Shared design, specification, plan, verification and local paired review. Preserve required hosted CI. No Desktop build, distribution, publication of a release or deployment.

## D2
**Question:** What evidence can support a safeguard in one repository?
**Answer:** Use matching local test receipts. A health result remains independently reportable.
**Answered by:** agent
**Options:** Trust aggregate status, count local receipts, or match expected checks to completed local evidence.
**Decision:** Match the local checks and retain global execution failures. A missing or failed test cannot gain credit through another command, a sibling or a health receipt.
**Reversibility:** This changes advisory calculations without changing retained records or delivery rules.

## D3
**Question:** When do hash and bytes name categories?
**Answer:** Only within the report's clearance map as validated explanations.
**Answered by:** agent
**Options:** Reserve two new policy names, relax the report parser globally, or scope the exception to this map.
**Decision:** Preserve valid category names, both perspectives and specialist requests. Keep rejecting nested references.
**Reversibility:** Parser-only change with the same policy and report formats.

## D4
**Question:** Which public values may coincide with private run names?
**Answer:** Values from recorded issue tracking, pinned Git paths and scan metadata.
**Answered by:** agent
**Options:** Relax substring matching, allow matching strings throughout the document, or render public fields by provenance.
**Decision:** Use provenance. Free text remains private even if it imitates an evidence field. Validate paths before escaping the label and encoding each URL segment. Honor configured exclusions.
**Reversibility:** Rendering can be changed and republished without revising stored evidence.
