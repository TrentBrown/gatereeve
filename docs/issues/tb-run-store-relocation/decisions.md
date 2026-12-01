# Decisions - tb-run-store-relocation

**Feature start:** 2026-11-28

Permanent record of decisions promoted from `scratchpad.md` and
`interview.md` at the PR boundary. Rigor full; autonomy mandated (D1), with
the human's goal and 10 constraints recorded in the run's grant.

## DEC-1. Store root

- **Answered by:** human
- **Decision:** `~/.local/share/gatereeve/run-stores` on every OS, overridden
  only by `GATEREEVE_RUN_STORE_ROOT`. `XDG_DATA_HOME` is ignored. A root inside
  a git working tree is refused.
- **Source:** interview D2, D20.

## DEC-2. Store key

- **Answered by:** human
- **Decision:** `storeKey = sha256hex("<repositoryKey>/<featureId>")`. The
  repository key is the normalized canonical remote URL. For
  multi-repository workspaces it is the sorted remote keys joined with `+`.
- **Source:** interview D3, D13, D28.

## DEC-3. Migration and sharing

- **Answered by:** human
- **Decision:** Old in-worktree stores move on their next write, or by
  `gatereeve store migrate`. Worktrees on one host share a feature's store and
  run.
- **Source:** interview D4, D5, D12, D32, D33.

## DEC-4. Cleanup rule

- **Answered by:** human (rule), agent (mechanism)
- **Decision:** A store is removed only with a current harvest receipt covering
  every database row and every object, with the human's per-store
  confirmation, and once its run is complete or it has been idle for 30 days.
  Removal is two-phase (`.removing-` then `.deleting-`) and serialized against
  writes.
- **Source:** interview D14 to D16, D21, D22, D25, D27, D30, D31.

## DEC-5. Spec review ended by the human at round 10

- **Answered by:** human
- **Decision:** After 10 independent spec review rounds, each finding narrower
  edge cases, Trent chose "Fix, then you authorize". The round-10 fixes were
  applied, and he authorized implementation himself.
- **Residual risk:** round 10's fixes were not re-reviewed at the planning
  stage. The boundary reviews cover them.
- **Source:** scratchpad [3], tracker review log.

## DEC-6. Spec refinements beyond the frozen design

- **Answered by:** agent
- **Decision:** The spec tightens the design without changing its shape.
  - Removal is bound to the confirmed fingerprint, and `--remove` takes
    `<storeKey>:<fingerprint ID>`.
  - Harvest states follow 5 ordered rules.
  - The root and the maintenance lock are each published by one rename.
  - Recovery reads the observed folders before trusting the recorded phase.
  - A worktree holding an unmoved store is never removed by the worktree
    sweep.
  - The run-store unit tests also run on hosted macOS.
- **Source:** scratchpad [2].

## DEC-7. Known limit: adding a first remote mid-run

- **Answered by:** agent
- **Decision:** The key follows the configured remote. A run started without a
  remote is keyed by its checkout path, and adding a remote later starts a new
  store. No automatic re-key is added here (it would change the store contract
  Trent fixed). The PR lists it, and a follow-up issue proposes an explicit
  re-key command.
- **Source:** scratchpad [4].

## DEC-8. Metrics inspection reads the run store

- **Answered by:** agent
- **Decision:** The reporting projection records the store directory, and
  `database.inspect` reads it, falling back to the old run folder for earlier
  projections. Workflow identities are unchanged.
- **Source:** scratchpad [5].
