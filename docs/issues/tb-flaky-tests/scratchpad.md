# Decision Scratchpad - tb-flaky-tests

**Feature start:** 2026-12-05

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are in [interview.md](interview.md) Q1–Q8.

## S1 — #196 load proof runs on a GitHub-hosted runner, not the local container

- **Answered by:** agent
- **Context:** Spec review round 1 (S-002) required the libuv positive control
  to actually abort. `docs/libuv-abort-repro.mjs` did not abort in 3 runs of
  60 s in the local Docker container (linuxkit kernel 6.12.54, Node 24.23.0,
  libuv 1.52.1). The original analysis reproduced it on kernel 7.0. This
  supersedes interview Q8 for #196 only.
- **Decision:** Run the #196 control, a trigger arm (background
  `lsof -nP -F0fDin`) and the mitigated loops on GitHub-hosted
  `ubuntu-24.04`, the image where #196 occurred. A temporary workflow goes
  on a separate, never-merged branch (`tb-flaky-tests-load-proof`; Plugin CI
  runs only on pull requests and pushes to `main`, so it is not triggered).
  The branch is deleted after the evidence is recorded. The full-suite loops
  (e) run there too.
- **Options:** (a) GitHub-hosted runner; (b) a linked Linux host (playpen,
  kernel 7.0), which is shared with other threads, so CPU stress there would
  slow their work; (c) accept a control that does not abort, which S-002
  rejects.
- **Reversibility:** Fully reversible. Evidence only, and the branch is
  deleted afterwards.

## S2 — Implementation authorized by autonomous judgment (spec review round 5)

- **Answered by:** agent
- **Context:** Five Codex spec reviews ran. Rounds 1 to 4 findings were fixed
  in the spec, the plan, the issues and two design Changes entries (each
  design change re-reviewed and re-approved). Round 5 (mandate PASS) raised
  one blocking finding (S-001, high): AC1 does not separately state the
  metrics record for a pre-spawn cancellation when an *enabled* store fails.
  A low non-blocking finding (S-002) noted that a child's own signal and a
  later post-exit signal could, in an unusual combination, both seem to
  apply. AC1's third bullet already says the child's own signal is kept.
- **Decision:** Authorize implementation with an evidence-backed judgment:
  S-001 is accepted residual risk. The returned result (`CANCELLED`, the
  signal, `code: null`, no launch) is required in every store state. When an
  enabled store fails, `observe()` runs the work unobserved, and a failed
  write marks capture incomplete with a warning. That existing collector-loss
  contract is unchanged by this feature. A test was added: "a termination
  signal before the child exists cancels the launch when the metrics store
  fails".
- **Options:** (a) judgment now; (b) revise the spec, which needs a round-6
  review, and round 6 hands back and refuses adjudication (a park for a
  wording issue, not a judgment call); (c) park.
- **Reversibility:** High. A later amendment can spell out the failing-store
  record. The behavior and its test do not depend on it.
