# Design - tb-178-empty-review-progress

**Status:** Submitted for independent design review. The protocol records approval.

## Problem

A planning review can create a progress file and fail to write its start line. Further writes stop. Planning has no reviewer job in the journal, yet the filename currently produces a running row that keeps review watch --follow waiting indefinitely (#178).

## Intent

Let the watch finish when no real attempts are pending while preserving attempts backed by the journal and live planning headers.

## Chosen shape

In shared review-activity.js, first reconcile parsed progress with reviewer jobs as today. Before building rows and selecting a job or newest launch, retain entries with a parsed start header or a matched review job. With only an orphan the snapshot is empty and final. Explicit lookup returns the usual unknown-attempt error. Keep the desktop projection in sync and clarify the progress contract. Test with isolated files and a bounded watch using the real snapshot.

## Alternatives considered

A timeout adds clock dependence and still leaves users waiting. Skipping empty files at read time risks losing journal-specific display behavior. Removing scratch files during observation would make a read destructive.

## Constraints

Preserve journal start and model fallback, final and live states, selection order, read-only observation, retention and CLI output format. No changes to writers, review authority or evidence.

## Open risks

A poll between creation and completion of the first line may omit a new planning attempt and finish. A subsequent invocation sees it once the header is complete. This follows the existing incomplete-line rule. Header-bearing attempts that later lose their trailer are outside this fix.

## Changes

Initial design for #178.
