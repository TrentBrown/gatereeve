# Decision Scratchpad - tb-review-proof-recovery

**Feature start:** 2027-01-01

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## [1] Permit an explicit fresh verification

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Optional request flag. Removing it later would leave the stored receipts valid.

**Blast Radius:** Runner gate and evaluate CLI

Add forceVerification and --force-verification for the verification gate only. A new operation runs the checks, while replay of the same operation reconnects. This supports an auditable clean refresh with unchanged inputs.

**Triggered by:** An identical request reuses its prior PASS even when the operator needs new receipts.

**Alternatives considered:**
Keep cache-only behavior or change the configuration merely to force execution, which defeats equivalence.
