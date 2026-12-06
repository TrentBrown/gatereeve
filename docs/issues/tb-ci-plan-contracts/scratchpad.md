# Decision Scratchpad - tb-ci-plan-contracts

**Feature start:** 2026-12-06

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Planning decisions are in [`interview.md`](interview.md) (Q1–Q8).

## 2026-12-06 — Coordination overlap in `execution.js`

- **Decision:** `execution.js` changes only the hosted CI instruction sentence
  (both copies), `REVIEW_CONTRACT_VERSION` and one `plannedCiCoverage` call
  after `validationScope`. If `tb-park-rate-reducers` also bumps the review
  contract version, the later merge keeps the newer version name and both
  instruction edits.
- **Answered by:** agent
- **Options:** avoid `execution.js` (the instruction could not change); minimal
  edit with the overlap recorded.
- **Reversibility:** reversible; a one-line merge conflict at most.

## 2026-12-06 — Rigor objection settled by recorded judgment

- **Decision:** the planning reviewers' repeated objection that raising rigor
  exceeds the light-rigor mandate is settled with `autonomous-judgment` at
  design approval and implementation authorization, citing PROTOCOL.md (raising
  rigor keeps the mandate) and Trent's quoted grant (autonomous interview,
  design plan and documents). The original FAIL reviews stay recorded.
- **Answered by:** agent
- **Options:** park for Trent; stay light without the instruction change (fails
  the goal per brief review 3); settle by judgment.
- **Reversibility:** reversible before merge; Trent can revert the contract
  part on the PR.

