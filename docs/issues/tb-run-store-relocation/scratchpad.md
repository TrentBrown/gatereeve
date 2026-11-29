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
