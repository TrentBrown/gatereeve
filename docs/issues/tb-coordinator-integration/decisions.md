# Decisions - tb-coordinator-integration

**Feature start:** 2026-12-08

Permanent record of decisions promoted from `scratchpad.md`. Each promoted
decision keeps its provenance and alternatives in its source entry; this log
lists them so the record stays single.

- Design-phase decisions: `interview.md` entries 1-24 (all answered by the
  agent under the goal grant). Entry 1: warren#7's GateReeve side was
  delivered by #246 and needs no code. Entries 10, 22 and 24: the coordinator
  is a pre-dispatch grant policy that Warren must acknowledge, and a
  `warren:` report only confirms whether Warren holds the state. Entries 11,
  17 and 18: host-observed steers, agent assessment, independent review and
  the host cross-check before delivery.
- `scratchpad.md` S1: every delivered steer needs an assessment.
- `scratchpad.md` S2, S3 and S5: NEEDS text per state, state lifetimes, the
  PR line, and scrubbing of supplied text.
- `scratchpad.md` S4: what a report may not carry; review freshness after a
  steer assessment.
- `scratchpad.md` S6: dispatch checks before any reservation.
- `scratchpad.md` S7: steer assessments reach reviewers through the
  agent-decision helper; the PR summary is unchanged.
- `scratchpad.md` S8: the Stop-hook backstop blocks only a report the agent
  can send.
