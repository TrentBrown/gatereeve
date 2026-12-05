# Plan - tb-park-reason-analysis

**Status:** draft
**Spec:** [spec.md](spec.md) · **Design:** [design.md](design.md)

## Approach

One docs-only slice, delivered as one FEATURE PR into `main`.

- **P1. Extract.** Read every run store read-only (SQLite `mode=ro`) and list
  goal runs with their `PARKED`, `RESUMED`, `DECISION_PENDING`, human
  `DECIDED`, `DIAL_SET` and `GOAL_READY` events and timestamps. Throwaway
  scripts in session scratch.
- **P2. Supplement.** Sweep the T3 goal-mode threads for returns that left no
  protocol event. Read the #213 Stage B record for Pilots A and B. Check the
  telemetry metrics store for park events.
- **P3. Classify.** Split stops into blockers, apply the interview Q7 verdict
  test (recording the deciding rule) and the #225 classes to each instance;
  compute waits and human touches; record each run's source coverage.
- **P4. Rank and map.** Rank causes (AC2), map each top cause to an issue,
  file new issues for uncovered ones (AC6).
- **P5. Baseline.** Compute the D2 rate (AC3).
- **P6. Write `report.md`.**
- **P7. Deliver.** Commit, push and open the PR into `main` as ready (not
  draft) before the boundary review, so its state can be evidenced. Then
  Verification (planning lint, docs-only diff check, #219 checklist-link
  check, PR-state receipt, hosted Plugin CI), paired boundary review,
  acceptance. Then, at the endpoint outside the rubric: publish the
  review summary, reach `ready-pr`, and post the #219 status comment with the
  headline numbers (overall and split park rate, top causes, new issues).

## Verification

- Planning lint of this folder (`lint_spec.py`).
- Docs-only check: `git diff --name-only <featureBase>...HEAD` lists only this
  folder.
- #219 checklist check: the issue body's line for this item links #229.
- PR-state receipt (open, ready, unmerged, candidate head, closes #229).
- Hosted Plugin CI on the final head.

## Risks

See design.md. No code paths change, so regression risk is limited to the
docs themselves.
