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

## D5 • Distinguish a new waiver from acceptance of equivalent content
**Answered by:** agent
**Options:** Change gate policy, hide earlier waivers, or report both the original subject and actual application.
**Decision:** Keep the current policy and explicitly show when acceptance used a waiver for equivalent content on an earlier candidate. No new authorization is implied.
**Reversibility:** Re-render the retained decisions and outcome rows.

## D6 • Surface explicitly shared reviewer risks
**Answered by:** agent
**Options:** Show only reviewer totals or group attributable blocking findings in the visible list.
**Decision:** Supplement gate risks with shared reviewer findings in the same pair. Match the original ID, path, class and criterion. Keep both original reports. The earlier gate-only display missed shared risks outside automated checks.
**Reversibility:** Recompute the list from the same pair.
