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

## S5 — Round 1 boundary review dispositions

- **Answered by:** agent
- **Fixed:** codex/SH-01 (supersession requires a converged PASS pair);
  codex/SH-02 and claude-code/CI-PLAN-1 (the push-only "Retain complete
  source acceptance" job is no longer in the planned CI scope); codex/SH-03
  (planning-lint receipts no longer claim a CI job; the final `ci`
  Verification re-runs them as same-tree receipts); codex/SH-04 (plugin
  validate and build receipts added); codex/SH-05 and
  claude-code/TEST-R2-FINALIZE (the R2 test drives the production
  finalize recording and status projection); claude-code/TEST-R4-RERUN (a
  re-run passing check test); claude-code/EVID-SUITES (milestone, goal,
  delegation, light and follow-up suites added to local Verification).
- **Accepted low:** claude-code/HOSTED-SET-RACE. Two concurrent host writers
  of one workflow are outside the single-writer model; the ledger refuses a
  conflicting operation identity and the coordinator hands back visibly.
- **Process:** the PR is open early so a PR-state receipt check proves the
  mandate's ready-unmerged endpoint; the candidate targets the current main
  tip (release metadata only moved).
- **Reversibility:** Reversible.

## S6 — Round 2 boundary review dispositions

- **Answered by:** agent
- **Fixed:** codex/SH-06 (standalone finalize now records every completed
  hosted set, red ones too, before it returns, so explicit finalize calls
  alone keep A, B, A; pending observations are not recorded); the affected
  suite evidence findings (codex/EVID-GOAL-PARITY, EVID-TRIPWIRES,
  EVID-SELF-VALIDATION, EVID-SWEEP-RECORDS, EVID-WARREN-REVIEW,
  EVID-DELIVERY-TARGETS, EVID-STAGE-PROTOCOL, EVID-COMPOSE,
  EVID-DESKTOP-ADAPTER) by adding those suites to local Verification.
  `self-validation` skips its "no network call" case locally, which hangs on
  this Mac on unmodified main as well; hosted CI runs it.
- **Reversibility:** Reversible.
