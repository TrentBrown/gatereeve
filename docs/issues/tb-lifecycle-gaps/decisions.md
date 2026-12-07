# Decisions - tb-lifecycle-gaps

**Feature start:** 2026-12-07

Permanent record of decisions promoted from `scratchpad.md`.

Promoted at the first review boundary (2026-12-07). Each decision's full
record (question, options, reversibility) is in `interview.md` or
`scratchpad.md`; all were answered by the agent under the goal grant.

- **DEC-1 — #243 and #244 are closed now, with evidence; the PR fixes their
  cause.** Their title concerns were fixed and tested in #220; the records
  mixed two findings because follow-up derivation keyed findings by reused
  IDs (interview 1, 12).
- **DEC-2 — A re-raised finding ID continues an earlier finding only with the
  reviewer's `present`/`present-low` disposition and matching class and
  path; dispositions target the finding in the supplied history** (interview
  16, 20, 24, 27). Accepted cost: re-raises without a disposition become
  separate follow-ups (scratchpad: 52 such cases in local run stores).
- **DEC-3 — Outside merges are a new operation and event
  (`integration.reconcile`, `OUTSIDE_MERGE_RECORDED`), marked
  `governed: false`, needing no authority** (interview 5, 7).
- **DEC-4 — Only `hostedChecks` show a governed merge; any other
  `INTEGRATED` of the current candidate is superseded and shown ungoverned**
  (interview 17, 26; scratchpad).
- **DEC-5 — Only current-delivery merges count, into the candidate's target;
  a final delivery closes the run as `COMPLETE` with an ungoverned
  `closure`, a slice moves on** (interview 8, 15, 18, 19, 22, 23, 25).
- **DEC-6 — Ownerless jobs need human-confirmed authority and 24 hours; owned
  jobs keep the process check** (interview 9).
- **DEC-7 — Goal terminals are unchanged; a goal run closed by an outside
  merge relies on the Stop hook's three-block admission** (scratchpad;
  follow-up).
