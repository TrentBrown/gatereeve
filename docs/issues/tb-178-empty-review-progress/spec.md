# Spec - tb-178-empty-review-progress

**Feature:** `tb-178-empty-review-progress`
**Created:** 2026-12-26

## Summary

Exclude unsubstantiated attempts from review watch (#178).

## Definition of Done

The global Definition of Done in the software development workflow applies.

## Failure model

Handle an empty or incomplete start line in a normally named progress file, with and without a journal reviewer job. Each snapshot sees only complete lines. A planning review may first appear on a later invocation after the header arrives. A lost trailer after a successful header and corrupted journal data are outside this change. Continue refusing unsafe job identifiers and unknown explicit jobs with clear errors.

## Acceptance Criteria

- **AC1.** A headerless file without a journal reviewer job contributes no row to the snapshot. Explicit lookup returns the usual unknown-attempt error.
- **AC2.** With just that file the snapshot is empty and final and follow exits on the first read without modifying the file.
- **AC3.** With an orphan alongside a real planning attempt, the header-bearing attempt remains visible while running and after completion.
- **AC4.** A reviewer job with an empty file or incomplete header keeps its journal start and model and remains visible as running until the journal records completion, then reports progress unavailable.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 orphan selection | Empty and partial headers without jobs yield no rows and explicit lookup reports unknown | A phantom row, successful lookup or missing or incorrect error | Real file and selector tests |
| R2 | AC2 termination | Empty final snapshot, one follow read, no sleep, file intact | Extra rows, wrong read count, sleeping, nonfinal result or file change | Bounded CLI watch test with real progress |
| R3 | AC3 planning visibility | Only the planning row appears, running and nonfinal with a header, then done and final with its trailer | Wrong rows, states or final flag | Mixed file test |
| R4 | AC4 journal fallback | For both empty and incomplete headers, the row has the journal time and model, running before completion and progress unavailable afterwards | Lost attempt, metadata or wrong state | Reviewer job test |

## Changes

Initial specification.
Planning review clarified the unknown-attempt error and both journal fallback cases.
