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

## 2026-12-07 — Boundary round 1 fixes

### Paginated reads are checked against `total_count`

- **Question:** An empty body from `gh api --paginate --jq '.jobs[]'` reads
  as "no jobs" (codex/F1). How does a paginated read recognize an empty or
  truncated response?
- **Answer:** `paginatedItems` now asks `gh` for one
  `{total_count, items}` object per page and requires at least one page,
  every page to carry its list, and the items to add up to `total_count`.
  Anything else is marked transient. It still avoids `--slurp`, so Ubuntu's
  `gh` 2.46 keeps working; `small-fixes.test.js` (#146) is updated to the new
  output shape.
- **Answered by:** agent
- **Options:** (a) check against `total_count`; (b) treat an empty list as
  transient (a run with no jobs would then never qualify).
- **Reversibility:** reversible.
- **Decision:** (a).

### Runner-adapter reads validate JSON and carry a timeout

- **Question:** The finalization adapter and the blocked-draft editor read
  through `(root, args) => stdout` runners that return raw text and, by
  default, have no process timeout (codex/F2, codex/F4, codex/F5,
  claude-code/RV1-F1). How are their reads made retryable and bounded?
- **Answer:** `retriedRunnerRead` issues those reads: output requested as
  JSON (every `gh api` and `--json` read without `--jq`/`--template`) must
  parse, or the read is marked transient. Their default runner is
  `boundedGh` with a 30-second process timeout, so a reissued read is killed
  before it can outlive the deadline. A reissue is also re-admitted on the
  clock after its pause. The blocked-draft editor's PR read now goes through
  the same path; its edits do not.
- **Answered by:** agent
- **Options:** (a) one runner-read helper used by both adapters; (b) parse in
  each caller.
- **Reversibility:** reversible.
- **Decision:** (a).

### The window closes when the coordinator returns

- **Question:** A read whose `Promise.all` sibling already failed could keep
  pausing and reissuing after the coordinator returned (claude-code/RV1-F3).
- **Answer:** `coordinateWarrenOperator` closes its window on return (a
  `closed` flag and an aborted pause). A read checks it before every reissue.
- **Answered by:** agent
- **Options:** (a) close the window; (b) leave the stray retries.
- **Reversibility:** reversible.
- **Decision:** (a).

### Wider local receipts

- **Question:** Which suites cover the changed modules locally
  (codex/F6, claude-code/RV1-F2)?
- **Answer:** The Verification adds the Desktop protocol suites
  (`protocol-adapter`, `renderer-protocol`, `stage-protocol`, run with a
  real-path `TMPDIR`) and the remaining suites that import the changed
  modules (`small-fixes`, `fleet-report`, `grant-setup`,
  `current-code-health`, `current-light`). Earlier checks keep their
  arguments.
- **Answered by:** agent
- **Options:** (a) add them as new checks; (b) widen the existing checks,
  which would change their identities.
- **Reversibility:** reversible.
- **Decision:** (a).
