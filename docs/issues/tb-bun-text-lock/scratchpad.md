# Scratchpad - tb-bun-text-lock

Design approved 2026-12-20 after adding private offline confirmation to the synthetic evidence plan. The first review identified that fixtures alone could leave target compatibility unproved. Specification validation passed.

Independent spec review passed after clarifying stable grammar, byte fidelity, binary mappings and lock discovery, absent inputs, platform restrictions, policy invalidation, forced scans and offline npm readback. Focused tests cover the synthetic before/after pair and explicit refusal paths. The private readback is summarized in interoperability.md. Full validation uses the candidate’s own Git pin and the installed workflow.

## [1] Reject conflicting declaration groups

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Extend support after proving a lossless encoding.

**Blast Radius:** Bun inputs only

Return UNAVAILABLE for overlap. npm consumers collapse those groups into one edge, so selecting a precedence could lose an authored type.

**Triggered by:** One name may appear in multiple groups on the same parent.

**Alternatives considered:**
Prefer one type, duplicate the installed package or decline the conversion.

## [2] Verify the private pair in the candidate runner

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The optional test helper can be removed with its coverage obligation after this feature.

**Blast Radius:** Offline verification only

Pass a private reference through named inheritance to an offline helper. Record aggregate readback counts. Rerun that same local check for CI qualification.

**Triggered by:** Review requires an execution receipt for both original projections.

**Alternatives considered:**
Keep a manual note alone, share inputs, or add an aggregate-only execution receipt.

## [3] Bound cross-format comparisons

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Add validators for other formats when supported by pinned evidence.

**Blast Radius:** Changes between Bun and a native lock in one directory

Accept migrations with a structurally validated npm v3 counterpart. Reject other cross-format transitions explicitly because this adapter cannot establish the other input structure. Native-only directories retain existing handling.

**Triggered by:** Incomplete migration inputs can contaminate the pinned comparison.

**Alternatives considered:**
Trust arbitrary native bytes, refuse every transition, or validate npm v3 and refuse unknown counterparts.

## [4] Preserve native precedence during a Bun migration

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The choice is confined to the migration check and its tests.

**Blast Radius:** Supersedes the single-native-lock restriction in decision 3

Apply the ordinary native preference first, then validate that selected npm v3 graph and its declared metadata. A side mixing Bun with another lock remains unavailable.

**Triggered by:** The native side can retain a lower-priority lock without ambiguity.

**Alternatives considered:**
Require one native file or apply the existing native precedence.
