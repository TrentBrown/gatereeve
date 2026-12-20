# Interview - tb-review-prompt-budget

## D1 — Scope

**Question** — Should the prompt repair share the feature that exposed it?

**Answer** — Separate PR, full rigor and Goal autonomy (recommended)

**Answered by:** human

**Decision** — Ship Stage 1 separately. Leave PR #301 parked. The original request was to try for a real release. Keep the standard release gates and obtain separate merge approval. Follow up after deployment with #305 and #306.

## D2 — Fidelity

**Question** — Which data may we discard?

**Answer** — None. Preserve the full review obligations and authoritative inputs.

**Answered by:** agent

**Options:** Increase the cap, generate summaries, or use reversible presentation changes.

**Reversibility:** Restore the previous presentation without rewriting retained data.

**Decision** — Compact repeated locations in repair records, avoid repeating current claims and provide the complete originals in the sealed review directory when compacting. Keep historical reports accessible through the existing history index.

## D3 — Admission

**Question** — When should an oversized prompt fail?

**Answer** — Check both initial requests before committing a pair reservation. Size a recovery before its new job consumes authority.

**Answered by:** agent

**Options:** Check at provider launch, estimate from input bytes, or measure the actual formatted prompt with the adapter limit.

**Reversibility:** Remove the preflight without a store migration. Keep the final adapter check.

**Decision** — Use the exact character measurement. Refuse an impossible fit with a useful diagnostic. Preserve reused results, reconnection, live admission checks and the existing recovery rules.

## D4 — Release scope

**Question** — Should this change revise what reviewers must investigate or grant more attempts?

**Answer** — No. Changing review policy requires separate work.

**Answered by:** agent

**Options:** Combine policy changes with the bug fix or keep this release focused on transport and admission.

**Reversibility:** A later reviewed change can adopt a different context policy.

**Decision** — Use the existing version base with the next available RC tag through the normal conductor after merge. Leave the local unused-approval patch in its separate checkout. No permission to retry #301.

## Summary

The quality bar stays fixed. The tradeoff is extra local preparation and file reads. Validate complete retrieval and fail safely when essential content alone exceeds the limit.
