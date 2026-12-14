# Decision Scratchpad - tb-289-gate-findings

**Feature start:** 2026-12-14

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## D4 • Require raw target confirmation for dependency fixes
**Answered by:** agent
**Options:** Compare only blocking lists or verify the current target as well.
**Decision:** Check the retained head target. A severity downgrade can remove a finding from the blocking list while the same vulnerability persists. Never count reuse as a fresh repair.
**Reversibility:** Recompute the summary from the same scan records.
