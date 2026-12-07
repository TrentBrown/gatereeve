# Decision Scratchpad - tb-lifecycle-gaps

**Feature start:** 2026-12-07

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-27 (`interview.md`).

## 2026-12-07 — Spec review round 5 commitments

- **Question:** How are spec review round 5's findings settled without a
  sixth round, which hands back to the human?
- **Answer:** By the autonomous `authorize-implementation` judgment (findings
  F1 and F4 were the scheduled blockers; F2 and F3 were non-blocking
  mediums), with these implementation commitments:
  - F1: `integration.reconcile` identifies the PR head by repository and
    branch (`isCrossRepository` and the head repository against the
    repository's own GitHub remote) and refuses a fork PR with the same
    branch name; R1 has a fork test.
  - F2: source cleanup runs after every closing record, including a governed
    `INTEGRATED` that completes the closure; R2's two-repository test checks
    the `SOURCE_CLEANUP` record.
  - F3: rubric rows are binary; no change.
  - F4: the final Verification runs the #243/#244 title-concern test on the
    merge base (`main`) as well as on the candidate.
- **Answered by:** agent
- **Options:** (a) judgment with commitments; (b) a sixth spec round (hands
  back to the human and parks the goal run).
- **Reversibility:** reversible; the commitments only add checks.
- **Decision:** (a).
