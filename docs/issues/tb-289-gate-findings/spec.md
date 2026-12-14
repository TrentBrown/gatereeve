# Specification - tb-289-gate-findings

GateReeve #289. The global Definition of Done applies.

## Failure model

Handled conditions include current and older retained receipts, equivalent trees on different heads, reused scans, partial or missing coverage, distinct repository aliases, unsupported Python manifests and human exceptions. Inputs include hostile scanner diagnostics and paths, model text containing markup, local paths and recognizable secrets. Author prose remains author controlled. Unknown evidence must be identified or withheld without inferring success. The renderer cannot authenticate a separate audit from free text or detect arbitrary secrets embedded in plausible names.

Outside this model, retain explicit refusals for corrupt store integrity, unbalanced markers, oversized descriptions, mismatched PR heads, missing qualifying reviews and mismatched readback. Concurrent edits after the last GitHub read are outside atomicity guarantees. No archive, scanner policy or merge authorization changes.

## Acceptance Criteria

- **AC1.** New verification and dependency results pin versioned risk descriptions. Local evidence identifies the run, candidate, repository and head, gate, coverage, applicability, findings and source references separately from dispositions. Reuse preserves provenance.
- **AC2.** A compact reviewer verdict precedes one expandable record inside the markers. Routine passes and inapplicable checks add no visible gate section. Required disclosures, pre-existing findings and advisories remain accessible in details or the explainer.
- **AC3.** One visible Gate findings section groups material risks, severity, action and safe evidence links where available. A shared reviewer finding appears once in the visible view. A confirmed fix needs a matching finding and a fresh comparable rerun.
- **AC4.** Required failures, waivers, opt-outs, unsupported, unavailable, missing and stale evidence for the two gates are visible. Earlier-head waivers do not transfer. The original verdict remains available.
- **AC5.** Generated gate text excludes logs, prompts, local paths and secrets. Repetition gives identical bytes. Refresh replaces stale managed text, preserves author prose and retains readback and merge integrity.
- **AC6.** Offline fixtures and before/after examples exercise #288-scale verbosity, missed findings, false clean results and an unsupported Python waiver with separate audit evidence.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 provenance | Both descriptions pinned and scoped observations trace to retained sources including reused scans | Identity depends on prose or observations are overwritten | Registry, result and multi-repository tests |
| R2 | AC2 presentation | Compact verdict, one fold, quiet routine gates and accessible inventory and disclosures | Boilerplate visible or disclosure lost | Publication tests |
| R3 | AC3 materiality | Attributable actionable risks appear once above fold with safe link when possible and fixes require comparable proof | Omitted risk, duplicate visible finding or inferred fix | Synthetic findings and rerun tests |
| R4 | AC4 incomplete evidence | Changed heads, old receipts, missing proof, unsupported scans and exceptions disclose limits and preserve outcomes | False clean or waiver transfer | Candidate and waiver fixtures |
| R5 | AC5 safety and integrity | Redaction, repeat, refresh, author text and tamper checks hold with unchanged gate policy | Leak, drift, prose loss or weaker checks | Offline PR adapter and renderer tests |
| R6 | AC6 examples | Examples and evidence-based assertions demonstrate omissions, verbosity bounds and separate audit attribution | No comparison or invented coverage | Documentation and offline fixtures |
