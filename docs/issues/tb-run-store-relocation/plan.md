# Plan - tb-run-store-relocation

**Feature:** `tb-run-store-relocation`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-11-28

## Inputs

- `spec.md` controls scope, required behavior and rubric mapping.
- `design.md` supplies the architecture and the exact harvester contract.
- `interview.md` supplies the rationale (D1 to D35) and the review history.

## Strategy

One slice, one PR into `main` that closes #173 and #174.
- The new storage module comes first: the root, keys, origin, lock and
  fingerprint, each with focused unit tests.
- Then the protocol moves onto it: store resolution in `CurrentCore.at`,
  `CurrentStore.area`, the database, the runner key and progress.
- Existing tests are then repointed at the store directory, without changing
  what they assert.
- Migration and recovery follow.
- Then the CLI: `store migrate`, `store sweep`, and the worktree sweep changes.
- Last come the desktop watcher, docs, the projection and the issue text.

Local runs use the focused suites and the isolated test runner. The hosted
Plugin CI (16 checks) on the exact head is the final Verification.

## Steps

- **P1.** `plugin-src/shared/resources/storage/run-stores.js`:
  - root resolution and the `.git`-ancestor refusal;
  - creation and identity check, using the `scratch.js` helpers;
  - the repository key and store key;
  - `origin.json` read and write;
  - staging and publication;
  - the maintenance lock, published whole, with takeover of a holder that's
    verifiably gone.

  The run-store unit tests also run in the hosted macOS job of Plugin CI.
  **Advances:** R1, R2, R3, R13.
- **P2.** The fingerprint and receipt currency, in the same module, with fixed
  test vectors and the shared contract vector file
  (`run-store-contract-vectors.json`). **Advances:** R11, R12, R21.
- **P3.** Protocol wiring:
  - `CurrentCore.at` resolves the store;
  - `CurrentStore` gains `area`, and `.gatereeve-current/` paths map into it;
  - `workflow-database.js` takes the area, refuses to create a missing store
    and re-checks its path after `BEGIN IMMEDIATE`;
  - the runner key and the progress folder use the area;
  - `run.start` and `run.resume-current` create the store and no longer write
    into the worktree;
  - `status` gains `runStore`.
  **Advances:** R3, R4, R5, R10.
- **P4.** Repoint existing tests at the store directory through a fixture
  helper. Set `GATEREEVE_RUN_STORE_ROOT` in the private-scratch helper and the
  isolated runner. **Advances:** R18, R19.
- **P5.** Migration: old-store detection; the open-job rule; the intent record
  and its phases; detach by rename; cross-device copy under
  `BEGIN EXCLUSIVE`; `.gitignore` restored; recovery; checks of other linked
  worktrees; conflicts. **Advances:** R6, R7, R8.
- **P6.** CLI `gatereeve store migrate` and `gatereeve store sweep`: preview,
  removal, recovery and orphan pruning. **Advances:** R9, R14, R15.
- **P7.** `worktree sweep` changes. **Advances:** R16.
- **P8.** The desktop watches the store directory. Regenerate the projection.
  **Advances:** R17.
- **P9.** Docs: `RUN-STORES.md`, `PROTOCOL.md`, the user guide and CLI help.
  Update the bodies of #173 and #174. Add the public-text scanner, run before
  each publication, and the PR-state check. After both PRs merge, check live
  that the harvester produces a current receipt. **Advances:** R20, R22.

## Verification

Focused `node --test` runs per step. The isolated CLI suite, the plugin
lint/build/portability checks and the desktop projection check run before the
boundary review. Hosted Plugin CI runs on the pushed head.
