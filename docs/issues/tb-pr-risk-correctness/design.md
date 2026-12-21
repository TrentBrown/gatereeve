# Design - tb-pr-risk-correctness

## Problem

The four follow-ups to #301 affect advisory PR assessments and their GitHub presentation. At 348446f2 a passing safeguard and a failing health check in A produce a verification pass for A when B passes and a failure when only B fails. Valid custom clearances can discard an entire reviewer report. Publication also masks public evidence as private text.

## Intent

Deliver one focused PR to main in two stages. Keep required CI, the existing acceptance and merge rules, and independent local paired review. No inherited exceptions, rollout, Desktop build or release.

## Chosen shape

1. **Assessment (#308, #309).** Share a repository-scoped test rule across risk-scope, evidence consumption and the local coverage calculation. Compare declared checks to their receipts with multiplicity, excluding health on both sides. Respect failed or missing local evidence, stale source, incomplete execution and environment failures. An attributable sibling failure or missing sibling result must leave a completed repository's evidence and activation unchanged. Preserve separate health reporting and aggregate delivery outcomes. Exercise the risk and activation calculation with sibling pass, fail and missing receipts, and invert the failing side. Keep the policy grammar. Permit hash and bytes only as immediate text explanations in the selected report's clearance dictionary with the same bounds as other explanations. Preserve reference and prototype defenses elsewhere. Test both reviewer orders against navigation, rejection cases, both judgments, specialist recommendations and managed labels.
2. **GitHub disclosure (#310, #311).** Separate rendering of known public fields from redaction of arbitrary text. Validate pinned relative paths, apply secret, private location and configured exclusions, then escape Markdown display and encode URL segments independently. Use base for removed paths and head for current files. Check home and control routes with groups and parameters. Carry provenance for tracked issue references, scoped scan and reuse timestamps and changed paths through publication and follow-up rendering. Exempt only these vetted fields from run masking. Verify final Markdown text and destinations with runs 24 and auth, alongside private paths, traversal, configured terms, arbitrary links and imitations in prose.

## Alternatives considered

Counting receipts lets unrelated checks fill a missing slot. Reserving new policy names breaks existing repositories. Exempting strings by shape or document-wide matching could disclose arbitrary reviewer content.

## Constraints and open risks

Use focused Node regressions with synthetic retained evidence, then verify the shared candidate with code health, dependency scan, paired assessment and required hosted CI. Preserve compatibility with existing receipts and conservative fallback for unverifiable input. Check for repeated filtering when composing the expanded review and for accidentally changing raw summary identity. Keep this feature advisory. Stop at an unmerged PR or a recorded blocker.
