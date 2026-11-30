# Branch Tracker - tb-run-store-relocation

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-11-28

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Root | IMPLEMENTED | - | run-stores.test.js: default/override/XDG, whole-root publication, 7 refusals, pre-boot device |
| R2 | Keys | IMPLEMENTED | - | run-stores.test.js: 8 URL forms, file/local/multi, vector key, flat folder for "/" IDs |
| R3 | Creation | IMPLEMENTED | - | run-stores.test.js: 9-field origin, linked-worktree checkout/workspace, abandoned staging; review-activity.test.js R9 (nothing in worktree) |
| R4 | Use | IMPLEMENTED | - | run-stores.test.js: 4 bad origins; run-store-lifecycle.test.js R6: database.path in store; review-activity.js diff = progress folder only |
| R5 | Shared run | IMPLEMENTED | - | run-store-lifecycle.test.js R5: 2 worktrees, 2 processes, 40 new events, intact chain |
| R6 | Migration | IMPLEMENTED | - | run-store-lifecycle.test.js R6: database/objects/scratch forms, tracked files unchanged, 3 open-job outcomes, 4 symlink kinds |
| R7 | Copy and recovery | IMPLEMENTED | - | run-store-lifecycle.test.js R7: copy under EXCLUSIVE, waiting writer fails, 3+5 phases, detach and origin-write interruptions |
| R8 | Other worktrees and conflicts | IMPLEMENTED | - | run-store-lifecycle.test.js R8: other worktree, conflict, multi-repo non-git root |
| R9 | Migrate command | IMPLEMENTED | - | run-store-lifecycle.test.js R9: default, --all (nested feature ID), outcomes; --open-jobs in R6 |
| R10 | Write re-check | IMPLEMENTED | - | run-store-lifecycle.test.js R10: renamed while waiting, 0 rows committed |
| R11 | Fingerprint | IMPLEMENTED | - | run-stores.test.js R11/R21: vectors (independent Python reference), checkpoint, lower database, views change |
| R12 | Receipt currency | IMPLEMENTED | - | run-stores.test.js R12: schema, storeId, 1 database, objects, .tmp ignored |
| R13 | Lock | IMPLEMENTED | - | run-stores.test.js R13: whole publication, live wait, takeover <10 s, 5 s refusal, killed acquisition; macOS CI step |
| R14 | Sweep preview | IMPLEMENTED | - | run-store-lifecycle.test.js R14: 5 states, reasons, 6 age tests, preview writes 0 files |
| R15 | Removal | IMPLEMENTED | - | run-store-lifecycle.test.js R15: confirmed-fingerprint binding, progress/handoff, 6 recovery cases, pruning, --remove ID, --apply prompt |
| R16 | Worktree sweep | IMPLEMENTED | - | worktree-sweep.test.js R16: 3 forms + moving folder, kept in both modes, completion from root and old store, conflict label |
| R17 | Desktop | IMPLEMENTED | - | apps/desktop/test/watcher.test.js: 1 refresh per kind; projection regenerated |
| R18 | Test isolation | IMPLEMENTED | - | run-stores.test.js R18; private-scratch helper, isolated runner, Python test, portable acceptance |
| R19 | Compatibility | IMPLEMENTED | - | existing suites with location-only test changes; contract and database name unchanged |
| R20 | Records and public text | IMPLEMENTED | - | public-text-scan.test.js; scans before publication; PR-state check at the PR |
| R21 | Interoperability vectors | IMPLEMENTED | - | run-store-contract-vectors.json + run-stores.test.js R11/R21 |
| R22 | After merge: live harvester interoperability | TODO | - | after merge |

## Review Log

Append pull-request review boundary entries here.

- 2026-11-28, design: independent planning reviews (Codex) rounds 1 to 5. Rounds 1 to 4 failed (3, 4, 3 and 3 findings, all fixed in the design). Round 5 assessed the mandate PASS with 3 medium findings, carried into the spec as AC6, AC7 and AC13. Design approved under mandated authority.
- 2026-11-29, spec: independent planning reviews (Codex) rounds 1 to 10 all
  failed, each with narrower findings, all fixed:
  - rounds 1 to 5: 6, 6, 6, 4 and 4 findings;
  - round 6: Trent chose continue past the hand-back;
  - rounds 6 to 10: 4, 4, 7, 3 and 4 findings.

  After round 10, Trent chose "Fix, then you authorize": the 4 round-10 fixes
  were applied, and he authorizes implementation himself.
- 2026-11-29, FEATURE candidate against base `4d530c7`, paired boundary round 1:
  Codex FAIL (13 findings: 7 high, 6 medium) and Claude FAIL (5 medium, 7
  low). All 25 were fixed and claimed with sweep records. Fault tests now kill
  real processes at every creation, migration and removal point, with a real
  cross-device pair where the host has one.
- 2026-11-29, paired boundary round 2: Codex FAIL (5 high, 3 medium, 3 low)
  and Claude FAIL (1 medium, 2 low). All but 2 lows were fixed and claimed.
  The lows not fixed: Codex F10 (no desktop refresh before the run-store root
  first exists) and Codex F12 (a narrow takeover race between 2 waiters).
- 2026-11-29, paired boundary round 3, after Verification passed on
  `71b11ec7`: Codex FAIL (3 high, 1 medium, 2 low) and Claude could not
  assess, because hosted CI and PR evidence don't exist yet (1 low). Fixed
  and claimed:
  - status fails on an unsafe run-store root, naming the root;
  - the sweep refuses a store whose origin names another folder, and orphan
    receipts follow the same rule;
  - the public-text scanner compares projects by full canonical remote;
  - `store migrate --all` moves an idle old store in a detached, unconfigured
    worktree;
  - the stale staging-name assertion in the fault tests is corrected.

  The 2 Codex lows carried over from round 2 remain unfixed (F5, the takeover
  race; F6, the desktop refresh before the root exists).
- 2026-11-29, paired boundary round 4, after Verification passed on
  `9436a039`: Codex FAIL (3 high) and Claude could not assess, without hosted
  CI and PR evidence (2 low). Fixed and claimed:
  - every root-inspection failure is a root refusal naming the root, including
    a dangling symbolic link;
  - status fails on any run-store refusal, such as an invalid origin, naming
    the store;
  - a publication scan is refused without the local linked-environment term
    list, and reports its term count per group.

  Claude's low F1 (the detached-worktree fallback missing from the worktree
  sweep's conflict label) is fixed through a shared helper. Claude's low F2
  (nested project folders) and the 2 carried-over Codex lows remain unfixed.
- 2026-11-29, paired boundary round 5, after Verification passed on
  `ad1e6fd4`: Codex FAIL (3 high) and Claude could not assess, without hosted
  CI and PR evidence (0 new findings). Fixed:
  - origin validation checks field types, and any validation failure is an
    origin refusal naming the store;
  - the worktree sweep's completion reader uses the protocol's link-refusing
    old-store reader and refuses a linked database;
  - it lets store refusals through, so the worktree is skipped with a reason
    naming the store or link.

  Round 6 is the human's decision under the round policy.
- 2026-11-29, paired boundary round 6 (Trent said to proceed), after
  Verification passed on `d4ccc898`: Codex FAIL (3 high) and Claude could not
  assess, without hosted CI and PR evidence (0 new findings). Fixed, each
  across its class:
  - origin and receipt identifiers are type-checked before they are matched
    (`RegExp.test` coerces its argument);
  - every failure to read an origin is an origin refusal, and a read-only store
    resolution that fails for any reason is a store refusal naming the
    feature's store, so status never succeeds without it;
  - the worktree sweep's matters list reads an old store through the
    link-refusing reader, so a linked old store that git status lists is a
    named skip.
- 2026-11-29, final paired review on the PR head `a7c7605f` (after Trent's
  instruction to open the PR and proceed, recorded as a review-rounds
  continue), consuming hosted CI plus recorded PR-state, per-commit,
  close-reference and issue-body checks. Codex FAIL with 1 high: `store migrate
  --all` discovery read a linked `docs` or `docs/issues` folder before any
  refusal. Both reviewers also raised the medium leaf case: a linked old store
  was silently skipped. Fixed together: discovery checks `docs` and
  `docs/issues` itself, and reports a linked old store or a directory link on
  the way to one as a refused row naming it, never followed. This also fixes
  #189. R20 stays unassessable for publications before this point: their
  scans ran but weren't recorded as checks; from this push on, the pre-push
  checks are recorded.
- 2026-11-30, paired review of that fix (`f8fd35ee`, local Verification with
  the pre-push checks recorded): Codex FAIL with 1 high: discovery resolved a
  non-store link with `stat` to decide whether to refuse it, and dropped a
  dangling link. Fixed: every symbolic link under `docs/issues` is a refused
  row, checked with `lstat` only and never resolved. Claude raised nothing new;
  its open items are the hosted CI on the new head and the unrecorded scans of
  earlier publications.
