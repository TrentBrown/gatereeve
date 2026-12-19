# Decision Scratchpad - tb-pr-risk-assessment

**Feature start:** 2026-12-18

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## [1] Use pinned JSON policy and separate advisory reports

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Version the report and regenerate the section from preserved receipts. Earlier verdicts remain readable.

**Blast Radius:** Review protocol and GitHub publication

Read .gatereeve/risk.json from the base. Request one nullable JSON string in the structured verdict so provider schema constraints cannot make individual scenario fields mandatory for correctness. Validate separately. Keep original reports and derive the recommendation locally. Use the existing managed section with digest-linked comments and immutable receipts.

**Triggered by:** D3, D10 and D42 require independent evidence and safe degradation

**Alternatives considered:**
Expanding the strict correctness schema couples failures. An extra review pass repeats source acquisition.
