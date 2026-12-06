# Decision Scratchpad - tb-park-rate-reducers

**Feature start:** 2026-12-06

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Planning decisions are in `interview.md`.

## S1 — Local Verification scope for the slice rounds

- **Question:** Should each local review round's Verification run the whole
  CLI suite, or the focused and affected suites?
- **Answer:** The focused suites of #230, #232 and #236 plus every CLI and
  desktop suite that imports a changed protocol module (round policy,
  planning, evidence, boundary review, delegation, execution, core), plugin
  lint/validate, the feature-record lints, the documentation/scope check and
  code health. Hosted Plugin CI runs the whole suite on the exact head and is
  consumed in the feature-final round. Two of the CLI suites need host
  workarounds on this Mac: `self-validation` skips its "no network call" case
  (it hangs here and runs in CI), and the idle-inhibitor suite is left to CI.
- **Options:** the whole local suite every round (about an hour of
  contended host time per round, with load-only flakes); focused and affected
  suites plus hosted CI at the end (chosen).
- **Answered by:** agent
- **Reversibility:** high; a later round can add any suite.
- **Decision:** Focused and affected suites locally; the full suite through
  the exact-head hosted CI Verification before the converging feature-final
  round.
