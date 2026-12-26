# Interview - tb-178-empty-review-progress

**Feature start:** 2026-12-26
**Status:** complete

## D1

**Question:** What establishes a review attempt when progress writes fail?
**Answer:** A complete start marker or a matching reviewer job in the run journal.
**Answered by:** agent
**Options:** Omit unsupported files immediately or wait for a timeout and show them as unavailable.
**Decision:** Omit a file with neither signal. An empty file alone cannot establish a running review. A later snapshot can pick up a completed header.
**Reversibility:** The change affects only the read path. Reverting it leaves stored files and journal records intact.

The brief interval before a planning header arrives can yield an empty snapshot. No open decisions remain.
