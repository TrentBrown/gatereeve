# Spec - tb-telemetry-convergence

**Feature:** `tb-telemetry-convergence`
**Created:** 2026-12-13

## Summary

GateReeve #201. Make dated convergence reports and combined replay snapshots reflect the recorded review evidence.

## Definition of Done

The global Definition of Done in the software development workflow applies (`resources/protocol/DEFINITION-OF-DONE.md`).

## Failure model

Handle valid reporting rows, older projections, repeated counted scopes, retries, reused references, missing status, date windows through a round and overlapping fixed snapshots. Use only the recorded project, source, workflow, scope, counters, pair identifiers and result references. A missing link cannot reconstruct absent history. Keep unlinked observations on their own dates. Reject invalid dates and conflicting same-time snapshots with a clear error. A fixed snapshot that already lacks observations cannot supply them.

## Acceptance Criteria

- **AC1.** Within the selected project, include a boundary round when its first recorded event falls between the inclusive bounds. Keep its counter, pair attempts, reviewer rows, adjudication and linked result, finding and rule rows together. A reused result contributes once per report if a selected round needs it. Unrelated observations retain their own date filter. Preserve the unfiltered rows.
- **AC2.** Separate sources, workflows and counted scope restarts. A review waiver affects only its latest eligible reviewed instance at the decision time, respecting recorded scope and round when present. For a window require both the decision time and target round to qualify. Excluding its target cannot redirect a waiver.
- **AC3.** Preserve same-pair PASS semantics and the existing incomplete coverage with null met for rounds and second opinion when a selected review result lacks reviewer status. Preserve recorded findings in the second opinion calculation.
- **AC4.** Combining overlapping snapshots in either order keeps 1 richer compatible replay per observation at equal time, including replay-enriched pair summaries. Reject conflicting same-time observations. Preserve the newer row for different times and leave input datasets unchanged.
- **AC5.** Document the inclusive start rule, shared boundary double counting, waiver selection, unavailable history and replay constraints. Retain the existing output format and invalid date rejection.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 date cohort | Both cutoff directions select whole rounds by earliest event and preserve linked rows, deduplicating reused results | A round splits, unrelated rows leak or unfiltered observations change | Focused dated and unfiltered fixtures |
| R2 | AC2 identity and waiver | Restarted scopes stay separate and only the eligible target can be waived inside the window | Another workflow, source or scope inherits the waiver or a later decision leaks in | Multi-instance and date fixtures |
| R3 | AC3 qualification | Separate partial pairs stay unpassed, mixed coverage is incomplete with null met and linked findings count | Synthetic pass, false completeness or lost findings | Convergence regressions |
| R4 | AC4 replay | Both orders preserve compatible enrichment once, reject contradictions and preserve newer rows and inputs | Order changes the evidence, conflict disappears or input changes | Snapshot integration tests |
| R5 | AC5 contract | Documentation covers limits, format is stable and invalid filters fail | Missing guidance, incompatible format or invalid dates accepted | Documentation inspection and CLI or report tests |
