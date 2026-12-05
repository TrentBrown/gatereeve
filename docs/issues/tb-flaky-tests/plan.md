# Plan - tb-flaky-tests

**Feature:** `tb-flaky-tests`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-05

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

There is one small product change (`performance/run.js`) with its staged
Desktop copy. The rest is test hardening and diagnostics in three test
files, plus one doc update. Each step ships with its own focused test.

Load proof runs in parallel with implementation:
- on the Mac for #184;
- in a local Linux container (Docker, overlayfs, `stress-ng`) for #184 and
  #190;
- on GitHub-hosted `ubuntu-24.04` for #184, #196 and the full suite
  (design Changes, scratchpad S1).

Its counts go into `verification-load.md`. The work is one FEATURE candidate.
Local Verification of the focused and affected suites runs during review
rounds, and the exact-head hosted Plugin CI run is the final Verification.

## Steps

- **P1.** #184 product fix: `runMeasured` installs its listeners before the
  first `await`, cancels a launch whose signal arrived first, forwards later
  signals, and removes the listeners after settlement. Restage
  `apps/desktop/resources/performance/run.js` with
  `apps/desktop/scripts/stage-protocol.mjs`, keeping only the `performance/`
  change. **Advances:** R1, R7.
- **P2.** #184 tests in `cli/test/performance.test.js`:
  - the gated pre-spawn driver test and the gated post-exit driver test
    (AC2);
  - the hardened "wrapper forwards termination" test for each of SIGTERM,
    SIGINT and SIGHUP, with a bounded `exit` wait, a PID-gone assertion and
    `t.after` cleanup, plus a handled-signal test (child exits 3) (AC3).

  Record once each, in `verification-load.md`:
  - the pre-spawn driver against the unfixed `run.js` (`PASS` plus marker);
  - the post-exit driver against the unfixed `run.js` (no signal returned);
  - the hardened test against a deliberately leaking variant (bounded
    failure, no hang, and neither the wrapper nor the child PID alive
    afterwards).

  **Advances:** R1, R2, R3.
- **P3.** #190: pipe and keep the R5 worker stderr in
  `cli/test/run-store-lifecycle.test.js`. A non-zero exit then fails as
  `worker <tag> exited <code>: <stderr tail>`. Quote the strict-control
  failure message. **Advances:** R4.
- **P4.** #196: in `cli/test/helpers/isolated-tests.js`, parse file-level
  signals from a failed shard's TAP. The failure names the shard, the file
  and the signal, plus `docs/libuv-abort.md` for SIGABRT. In
  `cli/test/test-shards.test.js` add:
  - a unit test of the parser and message on TAP with and without a signal;
  - an end-to-end fixture shard whose case kills its own file process with
    SIGTERM, asserting the harness failure names the shard, file and signal.

  Add the hosted-evidence section to `docs/libuv-abort.md`.
  **Advances:** R5.
- **P5.** Load proof: loops (a) to (e) per AC6, run in the background
  alongside P1 to P4 and rerun on the final source where it changed:
  - (a) and (b) on the Mac;
  - (b) and (c) in the local Linux container;
  - (b), (d) and (e) on GitHub-hosted `ubuntu-24.04`, through a temporary
    workflow on the never-merged branch `tb-flaky-tests-load-proof`
    (scratchpad S1).

  The scripts are kept in `load-proof/` in this feature folder: the race
  harness, the loop script and a copy of the temporary workflow. Write
  `verification-load.md`. **Advances:** R6.
- **P6.** Delivery and reporting:
  - after local Verification, push and open the PR into `main` (ready for
    review, unmerged) before the final boundary round, so Plugin CI runs on
    the exact head (design Changes);
  - record the exact-head hosted CI run as the final Verification, and
    qualify acceptance;
  - decide follow-ups, and publish the review summary;
  - comment with the PR link on #184, #190 and #196, and post a status
    comment on #219.

  **Advances:** R7.

## Verification

- **Focused:** `performance.test.js`, the R5 test in
  `run-store-lifecycle.test.js` and `test-shards.test.js`.
- **Affected:**
  - the whole `run-store-lifecycle.test.js`;
  - `current-measurement.test.js` (copy match);
  - `scratch-cleanup.test.js`;
  - `metrics-repair.test.js` (run with a real-path `TMPDIR` on the Mac);
  - one isolated-shard file (`current-dials.test.js`) to exercise the
    harness end to end;
  - `plugin lint`.
- **Load:** `verification-load.md` (AC6).
- **Scope check (R7):** `git diff --name-only origin/main...HEAD` is
  compared with the P1 to P4 files and this feature folder, and with the #223/#225 file
  lists. The test diffs are reviewed for any removed or weakened
  pre-existing assertion. The result is recorded in `verification-load.md`.
- **Final step:** hosted CI on the exact head as the final Verification, then
  full rubric evaluation and the completion report.
