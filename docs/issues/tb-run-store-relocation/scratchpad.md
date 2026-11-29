# Decision Scratchpad - tb-run-store-relocation

**Feature start:** 2026-11-28

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**.

## [1] Design decisions live in the interview

- **Answered by:** agent
- **Decision:** The design-phase decisions are recorded in `interview.md`
  (D1 to D35), including how each independent review round's findings were
  resolved. `decisions.md` promotes the material ones at the PR boundary.
- **Reversibility:** n/a (record keeping).

## [2] Spec refinements beyond the frozen design

- **Answered by:** agent (spec review rounds 1 to 5, Codex)
- **Decision:** The spec tightens the design in places. The design stays frozen,
  and these are recorded here for triage at the boundary.
  - Removal is bound to the fingerprint the human confirmed, not only to the
    current receipt. `--remove` takes `<storeKey>:<fingerprint ID>`.
  - Harvest states are chosen by 5 ordered rules.
  - A store without a database is never removable
    (`no harvestable content`).
  - The root is created by staging and one rename.
  - The maintenance lock is published by staging and one rename.
  - Migration recovery reads the observed folders before trusting the
    recorded phase, and has phases for both the same-device and copy modes.
  - In copy mode, every database file is held under `BEGIN EXCLUSIVE`.
  - A worktree holding an unmoved store is never removed by the worktree
    sweep.
  - Last change has a defined source, ignoring database-file times.
  - The run-store unit tests also run in the hosted macOS job.
- **Alternatives:** amend the design for each. Rejected: they refine the
  chosen shape without changing it.
- **Reversibility:** High.

## [3] Spec review stopped at round 10 by human choice

- **Answered by:** human (Trent, 2026-11-29: "Fix, then you authorize
  (Recommended)")
- **Decision:** After round 10's fixes (an atomic `origin.json` during
  migration, a guard and `.gitignore` for `.gatereeve-moving-*`, R5 counting
  new events, tracked files unchanged), no round 11 runs. Trent authorizes
  implementation as a human decision. The paired boundary reviews still check
  every criterion.
- **Residual risk:** round 10's fixes were not re-reviewed by a planning
  reviewer.

## [4] Adding a first remote mid-run starts a new store

- **Answered by:** agent (found by the CLI standing-authority test)
- **Decision:** The repository key comes from the configured remote. A run
  started in a repository with no remote is keyed `local/<checkout hash>`, so
  adding a remote later makes the next operation resolve a different, empty
  store. The old one stays listed by `store sweep`.
  - This is a case of the design's recorded open risk ("a rename or transfer
    changes the key").
  - No automatic re-keying is added in this PR. The PR lists it as a known
    limit, and a follow-up issue proposes an explicit re-key command.
- **Alternatives:** look up the `local/` key as a fallback and move it
  (rejected for now: it changes the store contract that Trent fixed, D3).
- **Reversibility:** High.

## [5] Metrics inspection reads the run store

- **Answered by:** agent
- **Decision:** The reporting projection records the run store directory
  (`store`) beside the feature home, and `database.inspect` reads it. A
  projection recorded before #173 falls back to the old in-worktree folder.
  Workflow identities (`<feature home>:<runId>`) are unchanged.
- **Reversibility:** High.

## [6] Feature base moved to the rebased main

- **Answered by:** agent
- **Decision:** Run start recorded `featureBaseSha` as the main of that moment
  (`257be006`). Before implementation began, the planning commits were rebased
  onto the current main (`4d530c75`: #176 follow-up records and #182, the
  dependency-scan gate). The local workspace configuration's `featureBaseSha`
  is set to `4d530c75`, so the feature review covers only this feature's
  changes.
- **Reversibility:** High.
