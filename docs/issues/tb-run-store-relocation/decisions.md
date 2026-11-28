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
