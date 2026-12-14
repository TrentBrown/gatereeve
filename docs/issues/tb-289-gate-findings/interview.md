# Interview - tb-289-gate-findings

**Feature start:** 2026-12-14
**Status:** complete

## D1 • Show the decision and fold the evidence
**Question:** What belongs above the fold?
**Answer:** #289 asks to reproduce #288's compact presentation through the publisher.
**Answered by:** agent
**Options:** Wrap the existing markers by hand, or generate the fold inside them.
**Decision:** Keep the reviewer verdict, material risks, confirmed fixes and exceptions visible. Put the detailed record inside the managed section. Preserve author text.
**Reversibility:** Republish with a different renderer.

## D2 • Use attributable evidence
**Question:** Which evidence should support a claim?
**Answer:** Use the local run store and the gates' qualification logic. Thresher #11 and #12 need source and disposition identity.
**Answered by:** agent
**Options:** Parse prose, create another database, or project retained evidence.
**Decision:** Tie observations to a result or receipt and exact candidate and repository. Deduplicate only with explicit identity. Require matching evidence on both sides for a fix. Do not infer a separate audit from a waiver.
**Reversibility:** The underlying evidence remains available for replay.

## D3 • Limit scanner coverage
**Question:** Should an unsupported Python project get a new scanner here?
**Answer:** No. The issue asks for a disclosure and example.
**Answered by:** agent
**Options:** Change gate policy or explain missing coverage.
**Decision:** Explain what npm cannot assess. Show separately evidenced pip-audit in the example as an author-supplied observation. No Python execution or policy changes.
**Reversibility:** Later work can add a scanner independently.

## D7 • Clarify equivalent-content waiver reporting
**Question:** How should publication handle an earlier subject accepted by policy?
**Answer:** An integration test showed that existing acceptance may apply an earlier waiver on an identical hosted tree. Issue #289 requires unchanged acceptance and merge rules.
**Answered by:** agent
**Options:** Alter gate policy, conceal the applied exception, or distinguish the original approval and later application.
**Decision:** Preserve both original scope and current application. A waiver never becomes a new decision or transfers in the report. When the existing core applies an earlier waiver to equivalent content, disclose the earlier subject and lack of fresh approval. Changed content without a qualified exception remains unwaived.
**Reversibility:** Re-render the same evidence without changing policy.
