# Design - tb-telemetry-convergence

**Status:** draft

## Problem

GateReeve #201 concerns evaluation quality. A provider can report a finding before a date cutoff and finish the pair just after it. Filtering observations by timestamp alone can keep the reviewer and lose the finding. Combining snapshots from before and after a projection replay can also reject valid evidence. The other reported cases already have partial regression coverage on main.

## Intent

Give the developer a reproducible convergence report over the recorded reviews. A round spanning a cutoff contributes all its linked evidence or none. An evaluation cannot count a passing pair assembled from separate attempts or silently treat legacy evidence as complete.

## Chosen shape

Keep the existing read-only report and fixed dataset interfaces. Select the project first. Within a source, project and workflow, distinguish review scope instances by counted restarts. Group the counter, paired event, reviewer outcomes, adjudication and associated review results, findings and result diagnostics by round. Use exact references to attach results that arrived before the pair. Each round belongs to its earliest recorded event, with inclusive bounds. Leave unrelated or unlinked observations on their own timestamps. Preserve the current behavior for unfiltered reports.

Resolve review waivers against the latest reviewed instance at decision time, respecting any recorded scope and round. Prevent a window from reassigning a waiver when its target is excluded. Preserve independent pair outcomes and the current incomplete coverage and null assessment for mixed legacy evidence. Exercise these cases with focused fixtures.

For overlapping snapshots, accept identical observations or a compatible richer replay of the same observation at the same time. Use the existing replay field policy. Keep richer evidence in either order, including pair summaries enriched by replay. Reject contradictory data. Preserve newer observations and existing size and import checks.

## Alternatives considered

Completion time would make a late retry change a round's cohort. Filtering each row separately breaks joins. Last-writer wins would make dataset order affect evaluation. Reprocessing source ledgers would require access beyond the reporting inputs.

## Constraints

Keep the public format, privacy boundaries and release controls. No new telemetry fields, live data changes, collection changes or deployments. Verify existing protections before changing working paths. Deliver one unmerged PR under goal autonomy.

## Open risks

Legacy rows may lack enough identity to recover an association. Only use recorded links. A fixed snapshot can lack evidence that was never captured. Document the limits of date filtering and preserve incomplete coverage for older results.
