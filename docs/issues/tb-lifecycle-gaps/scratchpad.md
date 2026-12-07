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

## 2026-12-07 — Implementation decisions

### Derived follow-up records list the reports that raised them

- **Question:** The metrics projection labels every report's finding rows with
  the follow-up status by finding ID alone. With reused IDs that mislabels
  another finding. How does it find the right rows?
- **Answer:** Each derived review record now carries `reports` (the retained
  report hashes that raised it, origin first), and the projection keys status
  by report and ID. This adds one field to derived records; interview entry 21
  said the record keeps its shape. The addition is derived on read, never
  stored, and existing consumers ignore it.
- **Answered by:** agent
- **Options:** (a) an additive `reports` field; (b) key the projection by the
  origin report only (later carried reports lose their label); (c) leave the
  projection keyed by ID (mislabels reused IDs).
- **Reversibility:** reversible; derived on read.
- **Decision:** (a).

### The outside record carries its delivery snapshot

- **Question:** The reducer judges closure but cannot load the candidate to
  learn its scope and repositories. Where does that come from?
- **Answer:** `OUTSIDE_MERGE_RECORDED` carries `delivery {scope, repositories:
  [{alias, releaseBranch}]}` taken when it is recorded. Closure needs at least
  one outside record of the current delivery, so the latest one always
  supplies it, including when a later governed `INTEGRATED` completes it.
- **Answered by:** agent
- **Options:** (a) a delivery snapshot in the record; (b) evaluate closure
  outside the reducer after each append (misses replays).
- **Reversibility:** reversible before release.
- **Decision:** (a).

### Hosted `next` skips merged repositories before acceptance too

- **Question:** Before acceptance, hosted `next` listed every repository under
  push or ci, including one already merged outside. Design review round 5's
  medium finding asked for the per-repository skip.
- **Answer:** `beforeAcceptance` now acts only on repositories that are not
  merged (governed or outside); merged ones report `done`.
- **Answered by:** agent
- **Options:** (a) skip merged repositories at every step; (b) only after
  acceptance.
- **Reversibility:** reversible.
- **Decision:** (a).

### Duplicate follow-ups from re-raises without a disposition

- **Question:** AC6 makes a re-raise without a `present` disposition a
  separate follow-up. How often does that happen?
- **Answer:** In this machine's retained run stores, 52 re-raises with the
  same ID, class and path carried no disposition, against 62 that carried
  `present` or `present-low` and 85 ID reuses for a different class (the
  #243/#244 defect). Implemented as specified; the PR states the trade-off.
- **Answered by:** agent
- **Options:** (a) implement AC6 as approved and report the measurement;
  (b) amend AC6 (a sixth spec round hands back to the human).
- **Reversibility:** reversible in a later feature.
- **Decision:** (a).

### A test clock for the 24-hour rule

- **Question:** How do tests reach an ownerless job's 24-hour age?
- **Answer:** `job.abandon` reads the time through an optional `runtime.now`
  (default `Date.now`), as other runtime doubles (`gh`, `git`) are injected.
- **Answered by:** agent
- **Options:** (a) an injectable clock; (b) rewrite recorded event times in
  tests.
- **Reversibility:** reversible.
- **Decision:** (a).

### A superseded observation is marked ungoverned in status

- **Question:** AC3 says status reports a repository whose ungoverned
  `INTEGRATED` was superseded as merged outside. Where?
- **Answer:** Recording the outside merge marks that repository's
  `integrations` entry `governed: false` with `supersededBy` (the outside
  record); the journal keeps the original event.
- **Answered by:** agent
- **Options:** (a) mark the projected integration; (b) report only the
  outside record's `supersedes`.
- **Reversibility:** reversible; a projection of recorded events.
- **Decision:** (a).

### No new goal terminal for a closed run

- **Question:** A goal run closed by an outside merge reports
  `goal.terminal: null`, so the Stop hook blocks until its three-block
  admission. Should closure be a goal terminal?
- **Answer:** A new terminal value changes the goal contract, the goal skill
  text, the Stop hook and the Desktop goal badge. It is outside the approved
  spec. A human merged the PR, so the human is present; the Stop hook admits
  the stop after three blocks.
- **Answered by:** agent
- **Options:** (a) leave goal terminals unchanged and file a follow-up;
  (b) add `closed` as a goal terminal (scope change).
- **Reversibility:** reversible; a later feature can add the terminal.
- **Decision:** (a). Listed as a follow-up in the PR.
