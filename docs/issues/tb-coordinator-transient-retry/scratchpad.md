# Decision Scratchpad - tb-coordinator-transient-retry

**Feature start:** 2026-12-07

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries Q1-Q9 (`interview.md`).

## 2026-12-07 — Spec review round 5 lows

- **Question:** Spec review round 5 passed with two low, non-blocking
  findings on `plan.md`. Are they acted on?
- **Answer:** Yes, in the implementation, without reopening the plan:
  - F1 (P6 says "both" test files): the red-before-fix receipt covers all
    three new test files, as AC8 and R8 require.
  - F2 (baseline if `main` moves): the receipt uses the branch's merge base
    with `origin/main`. If `main` is merged into the branch, the receipt's
    baseline moves with it and the PR records the change; a target re-pin
    keeps `91cecdcf`.
- **Answered by:** agent
- **Options:** (a) act on them in the receipt and record it here; (b) amend
  the plan, which needs another spec review round.
- **Reversibility:** reversible.
- **Decision:** (a).

## 2026-12-07 — Implementation decisions

### `fetchValidationRun` takes an optional transport

- **Question:** How do tests drive `fetchValidationRun`'s two reads through a
  fake `gh` without calling the real one?
- **Answer:** It takes an optional fourth parameter, the `execFile`-style
  transport, defaulting to the real one. Every existing caller passes three
  arguments, so behaviour is unchanged.
- **Answered by:** agent
- **Options:** (a) an optional transport parameter; (b) module-level
  injection; (c) test only through the tracker.
- **Reversibility:** reversible.
- **Decision:** (a).

### The event's `read` label

- **Question:** What names the read in a `transient-retry` event?
- **Answer:** `readLabel(args)`: the `repos/…` API path without its query,
  else `gh <command> <subcommand>` (`gh pr view`, `gh issue list`). It never
  carries a query string or a request body, so no PR text or token-like value
  reaches the log.
- **Answered by:** agent
- **Options:** (a) path only; (b) the full argument list.
- **Reversibility:** reversible.
- **Decision:** (a).

### Shared test helpers

- **Question:** Where do the delivered-PR fixture and the `gh` fakes live?
- **Answer:** `cli/test/helpers/warren-delivered-fixture.js` (moved verbatim
  from `warren-lifecycle.test.js`, with an optional options argument on
  `run`) and `cli/test/helpers/fake-gh.js`. Three new test files share them,
  each within 200 lines.
- **Answered by:** agent
- **Options:** (a) shared helpers; (b) one large test file.
- **Reversibility:** reversible.
- **Decision:** (a).
