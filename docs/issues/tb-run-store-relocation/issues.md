# Issues - tb-run-store-relocation

**Feature:** `tb-run-store-relocation`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-11-28

Operational task breakdown derived from the plan. GitHub issues #173 and #174.

## I-1 - Run-store storage module

- **Status:** in-review
- **Estimate:** 4h
- **Plan steps:** P1, P2
- **Rubric criteria:** R1, R2, R3, R11, R12, R13, R21
- **Depends on:** none
- **PR:** -

Root, keys, origin, lock, fingerprint and receipt currency.

## I-2 - Protocol on the external store

- **Status:** in-review
- **Estimate:** 4h
- **Plan steps:** P3, P4
- **Rubric criteria:** R3, R4, R5, R10, R18, R19
- **Depends on:** I-1
- **PR:** -

`CurrentCore`, `CurrentStore.area`, the database, the runner key and progress. Existing tests repointed.

## I-3 - Migration

- **Status:** in-review
- **Estimate:** 4h
- **Plan steps:** P5
- **Rubric criteria:** R6, R7, R8
- **Depends on:** I-2
- **PR:** -

Moves on write and by command, cross-device copy, recovery, other worktrees and conflicts.

## I-4 - Store CLI and worktree sweep

- **Status:** in-review
- **Estimate:** 4h
- **Plan steps:** P6, P7
- **Rubric criteria:** R9, R14, R15, R16
- **Depends on:** I-3
- **PR:** -

`store migrate` and `store sweep` (preview, removal, recovery, pruning), plus the worktree sweep changes.

## I-5 - Desktop, docs and records

- **Status:** in-review
- **Estimate:** 2h
- **Plan steps:** P8, P9
- **Rubric criteria:** R17, R20, R22
- **Depends on:** I-4
- **PR:** -

Desktop watcher and projection, `RUN-STORES.md`, protocol and user docs, issue text and the public-text check.
