# Specification - tb-289-gate-findings

GateReeve #289. The global Definition of Done applies.

## Failure model

Handled conditions include current and older retained receipts, equivalent trees on different heads, reused scans, partial or missing coverage, distinct repository aliases, unsupported Python manifests and human exceptions. Inputs include hostile scanner diagnostics and paths, model text containing markup, local paths and recognizable secrets. Author prose remains author controlled. Unknown evidence must be identified or withheld without inferring success. The renderer cannot authenticate a separate audit from free text or detect arbitrary secrets embedded in plausible names.

Outside this model, retain explicit refusals for corrupt store integrity, unbalanced markers, oversized descriptions, mismatched PR heads, missing qualifying reviews and mismatched readback. Concurrent edits after the last GitHub read are outside atomicity guarantees. No archive, scanner policy or merge authorization changes.

## Acceptance Criteria

- **AC1.** New verification and dependency results pin versioned risk descriptions. Local evidence identifies the run, candidate, repository and head, gate, coverage, applicability, findings and source references separately from dispositions. Reuse preserves provenance.
- **AC2.** A compact reviewer verdict precedes one expandable record inside the markers. Routine passes and inapplicable checks add no visible gate section. Required disclosures, pre-existing findings and advisories remain accessible in details or the explainer.
- **AC3.** One visible Gate findings section groups material risks, severity, action and safe evidence links where available. Group shared blocking reviewer findings only by original finding ID, repository path, class and criterion within the same pair. A shared finding appears once, preserving differing ratings. Above the fold show at most three new regression groups per automated gate, one example of a confirmed fix per gate, and three additional shared reviewer findings per repository. Count further findings or fixes explicitly and identify each individually in the expandable record. Choose examples in retained order. Suppress a reviewer example only for an individually displayed new finding in the same candidate and repository with the same repository-qualified file path and explicit original reviewer ID. That ID must equal the dependency gate’s full manifest/vulnerability/package finding ID or, for Habit Hooks, the receipt hash followed by a slash and the category/index finding ID. Use only the currently selected source result. Mere text similarity, a generic rule or category/index alone cannot match. AC4 exception disclosures are outside these limits. A confirmed fix needs a matching finding and a fresh comparable rerun. For dependencies require the same manifest and package/vulnerability identity, comparable policy, adapter, scanner and dependency scope, and absence in the retained raw head target. A severity downgrade, waiver, missing target or reuse cannot prove a fix. For Habit Hooks require the same file, rule, baseline and tooling with no remaining regression in that group.
- **AC4.** Required failures, waivers, opt-outs, unsupported, unavailable, missing and stale evidence for the two gates are visible. The report never transfers an earlier waiver to a new head. If unchanged acceptance rules apply a prior waiver to equivalent content, show its original subject, current application and absence of a new grant. Changed content without a qualifying waiver remains unwaived. The original verdict remains available.
- **AC5.** Within the failure model, generated gate text excludes logs, prompts, local paths and recognizable secrets. Repetition gives identical bytes. Refresh replaces stale managed text, preserves author prose and retains readback and merge integrity.
- **AC6.** Offline fixtures and before/after examples exercise #288-scale verbosity, missed findings, false clean results and an unsupported Python waiver with separate audit evidence.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 provenance | Both descriptions pinned and scoped observations trace to retained sources including reused scans | Identity depends on prose or observations are overwritten | Registry, result and multi-repository tests |
| R2 | AC2 presentation | Compact verdict, one fold, quiet routine gates and accessible inventory and disclosures | Boilerplate visible or disclosure lost | Publication tests |
| R3 | AC3 materiality | Visible examples appear once with safe links when possible, overflow has counts plus individual details, and fixes require fresh matched proof including raw dependency target absence | Missing example within AC3 limits, uncounted or unlisted overflow, duplicate visible finding or inferred fix | Synthetic findings and rerun tests |
| R4 | AC4 incomplete evidence | Changed heads, old receipts, missing proof, unsupported scans and exceptions disclose limits and preserve outcomes | False clean, hidden application or claim of a new grant without a decision | Candidate and waiver fixtures |
| R5 | AC5 safety and integrity | Redaction, repeat, refresh, author text and tamper checks hold with unchanged gate policy | Leak, drift, prose loss or weaker checks | Offline PR adapter and renderer tests |
| R6 | AC6 examples | Evidence-based assertions check omissions, a quiet synthetic 24,291-character review with under 400 characters from the opening marker up to but excluding the details tag, including Markdown and excluding author prose, and separate audit attribution | No comparison or invented coverage | Documentation and offline fixtures |
