# Spec - tb-pr-risk-correctness

**Created:** 2026-12-20

## Summary

One PR fixes four advisory assessment and disclosure defects from #301. Preserve acceptance, CI, approval and merge behavior. No Desktop build, release or deployment.

## Definition of Done

The global Definition of Done in the software development workflow applies.

## Failure model

Handled conditions:
- Pinned repositories with current local verification, code health and completed sibling runs, including failed, unavailable or missing test receipts. Hosted validation and operational failures remain distinct. A missing receipt in an otherwise completed run is distinct from an interrupted runner without a trustworthy postflight.
- Independent version 1 judgments under valid base policies. Invalid optional evidence produces the existing invalid-evidence result for that perspective. It cannot grant clearance or invalidate its peer.
- GitHub Markdown generated from pinned Git paths, recorded issue references, UTC scan metadata and arbitrary reviewer or repository text. Preserve existing scope and size limits. Unsafe paths are withheld and private or unsupported text is filtered.

Outside the model, retain the existing refusal of stale candidate or publication identity and withhold credit on unverified executions. No inference from prose, repair of historical records or new automated action.

## Acceptance Criteria

- **AC1.** For #308, keep A's passing safeguard evidence, residual rating and separate activation decision stable across sibling pass, failure and missing receipt with independent health outcomes. Show health results separately. Withhold credit on failed, missing or stale A tests and global execution errors.
- **AC2.** For #309, accept valid string explanations for hash, bytes and navigation matching app.js. In either reviewer order retain both perspectives and a lone specialist request with the correct labels. Reject embedded references and malformed evidence.
- **AC3.** For #310, display and link app/home/page.tsx and app/start/page.tsx including grouped and bracketed route variants with escaped labels and encoded segments at the pinned head or base for deletions.
- **AC4.** For #311, preserve tracked #124 and #125, icons/24px.svg, scan and reuse times including 2026-12-20T11:24:00Z for run 24, and src/auth/login.js for run auth in the published summary and details wherever shown.
- **AC5.** For #310 and #311, continue withholding local paths, traversal, secrets and configured exclusions. Keep run masking and link filtering in arbitrary text, including imitations of public evidence.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 local assessment | Same credit, rating and activation for sibling variants, separate health status and no invalid local credit | Sibling changes A, health is lost or substitutes for a test, or unsupported credit survives | Node receipt, coverage and assessment regressions |
| R2 | AC2 policy and judgment | Both orders retain explanations and specialist labels for three names and reject invalid evidence | Valid report dropped, wrong labels or malformed payload accepted | Node policy, parser and label assertions |
| R3 | AC3 changed files | Labels and actual Markdown destinations match path and revision for both routes, groups and parameters | Missing, mangled or misdirected file | Node disclosure output assertions |
| R4 | AC4 public evidence | Exact issue references, paths, URLs and times survive the two colliding run names | Withheld or altered evidence | Node summary and detail output assertions |
| R5 | AC5 privacy | Private, unsafe and untrusted controls remain masked or withheld across the published surfaces | An unsafe path, private term, run name in prose or arbitrary link is exposed | Negative Markdown and redaction tests |
