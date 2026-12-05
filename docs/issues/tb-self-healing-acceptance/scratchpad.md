# Decision Scratchpad - tb-self-healing-acceptance

**Feature start:** 2026-12-04

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are in [interview.md](interview.md) Q1–Q12.

## S2 — Findings-scoped review waivers need a complete pair (incidental fix)

- **Answered by:** agent
- **Context:** A regression test for #214 part 1 showed that a pair FAILs
  when one member FAILs beside an UNAVAILABLE peer. Matching the waiver
  against the FAIL member's findings then let a findings-scoped waiver cover
  the unavailable perspective. Before this change the same gap existed
  whenever the FAIL member raised new blocking findings.
- **Decision:** `pairWaiverReport` reports any pair with a member lacking a
  completed (PASS or FAIL) assessment as UNAVAILABLE, so only a whole-gate
  waiver can cover it, as PROTOCOL.md already requires ("A finding-specific
  exception cannot silently cover a missing peer").
- **Options:** keep the old matching (gap remains); refuse incomplete pairs.
- **Reversibility:** Reversible; stricter only.

## S3 — #216 retained grants

- **Answered by:** agent
- **Decision:** A replay of an extension that carried `codeHealthOptOut`
  before this change is now refused like a new one (validation runs before the
  operation replay). The retained ledger grant keeps its bytes and is never
  applied. Fail safe: the opt-out must be recorded before dispatch.
- **Options:** let exact replays through; refuse.
- **Reversibility:** Reversible.

S2 and S3 were promoted to decisions.md on 2026-12-04 (with S4).
