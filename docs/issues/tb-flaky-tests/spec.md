# Spec - tb-flaky-tests

**Feature:** `tb-flaky-tests`
**Created:** 2026-12-05

## Summary

The three CLI tests in #184, #190 and #196 become deterministic under load.
In detail:

- the measured-command wrapper can no longer orphan its child on an early
  termination signal (#184 root cause);
- the #184 test fails fast and names any leak instead of hanging;
- the #190 R5 test names the worker's actual refusal;
- the isolated-test harness names a shard file process that dies by a signal
  (#196), with the existing libuv analysis updated with hosted evidence.

Each fix is proven by repeated runs under CPU stress. The approved
[design](design.md) controls scope.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Project additions:

- the staged Desktop copy of `plugin-src/shared/resources/performance/` matches
  the canonical source (checked by the existing copy-match test in
  `cli/test/current-measurement.test.js`);
- no non-test file that PR #223 or PR #225 changes is edited, including every
  `plugin-src/shared/resources/protocol/current/*.js` file and
  `apps/desktop/resources/desktop-projection.json`.

## Failure model

Handled conditions:

- **FM1. Termination signals around a measured launch.** SIGINT, SIGTERM or
  SIGHUP reaches a `runMeasured` wrapper (CLI `metrics run`, or
  `performance/command.js`) at any of these points:
  - before its child is spawned, including during metrics setup;
  - while the child is starting;
  - while the child runs;
  - after the child has exited.

  The metrics store may be enabled, disabled or unavailable.
- **FM2. A wrapped child that outlives its wrapper** in the #184 test, for
  example because of a future regression: the child keeps the test's pipes
  open after the wrapper exits.
- **FM3. A worker refusal in the R5 concurrent-append test:**
  - a `Concurrent update` or `database is locked` refusal (expected, and
    counted);
  - any other error, such as the pre-#213 `Unsafe workflow database
    sidecar`, which makes the worker exit with code 3.
- **FM4. A shard file process that dies by a signal** (SIGABRT, or any other)
  in `isolatedTests`, whether or not its subtests passed.

Outside the model, the feature fails with a clear message and never retries:

- an orphaned child that cannot be observed or killed is reported, not
  ignored;
- a shard failure with no signal in its TAP keeps the existing aggregate
  failure unchanged;
- no test retries a failed worker, shard or wrapper;
- no timeout is lengthened.

## Acceptance Criteria

- **AC1. No orphan on early termination (#184 root cause).** Within FM1,
  `runMeasured` holds its SIGINT/SIGTERM/SIGHUP listeners from before its
  first `await` until its result is settled.
  - A signal received before the child is spawned cancels the launch: the
    command is not executed, and the result is `{outcome: 'CANCELLED', code:
    null, signal}`, recorded as `CANCELLED` when metrics are enabled.
  - A signal received after spawn and before the child's exit has been
    observed is forwarded to the child, as before. The result is the child's
    own: a child killed by the signal yields `CANCELLED` with that signal; a
    child that handles the signal and exits keeps its exit code (the wrapper
    stays transparent).
  - A signal received after the child's exit has been observed (while the
    final metrics record is written) is not forwarded. The recorded outcome
    stays the child's own (`PASS`/`FAIL`), and the returned result carries
    that signal in `signal`, so the caller still ends by it.
  - Callers re-raise `result.signal` after the listeners are removed. The
    wrapper therefore ends by the received signal when the launch was
    cancelled, when the child was killed by the forwarded signal, and when
    the signal arrived after the child's exit. The one exception is a child
    that handled a forwarded signal and exited on its own: the wrapper keeps
    that exit code.
  - Results with no signal received are unchanged (`PASS`/`FAIL`/`UNAVAILABLE`
    and exit code).
- **AC2. Deterministic pre-spawn regression test.** Within FM1, a test drives
  `runMeasured` in a separate process through the established ordering in
  design Chosen shape 2: an injected store whose `config()` resolves only
  after the driver's own SIGTERM listener has run. It asserts all of:
  - `CANCELLED` with signal `SIGTERM` and code `null`;
  - the command's marker file is absent;
  - a metrics record with outcome `CANCELLED`.

  The same driver on the unfixed `run.js` produces `PASS` and the marker,
  which is demonstrated once and recorded. A second gated test covers the
  post-exit phase: the injected store's final (non-`RUNNING`) `put` sends the
  driver SIGTERM and waits until the driver's own listener has run. It asserts
  the result `{outcome: 'PASS', code: 0, signal: 'SIGTERM'}` and a metrics
  record with outcome `PASS`.
- **AC3. The #184 test cannot hang (FM2).** "wrapper forwards termination and
  preserves terminal signal":
  - waits for the wrapper's `exit`, bounded at 30 s, with a failure message
    that names the hang;
  - asserts the wrapper ended by SIGTERM and the recorded outcome is
    `CANCELLED`;
  - asserts within a bounded 5 s that the wrapped child's PID no longer
    exists, failing with a message naming the surviving PID;
  - in `t.after`, destroys the pipes and SIGKILLs the wrapper and the
    child if they are still running (FM2).
- **AC4. R5 names its refusal (#190).** Within FM3, a worker that exits
  non-zero fails the test with `worker <tag> exited <code>: <stderr tail>`.
  Expected refusals are still counted and asserted as today, and the exact
  40-event chain check is unchanged. No retry is added.
- **AC5. Shard signal deaths name themselves (#196).** Within FM4, when an
  isolated shard fails and its TAP output reports a file-level `signal:
  'SIG…'`, the harness's failure names:
  - the shard (`i/n`);
  - the test file;
  - the signal;
  - for SIGABRT, `docs/libuv-abort.md`.

  Shard results, case counting and the existing failure output are otherwise
  unchanged. `docs/libuv-abort.md` records the hosted before/after counts
  from the interview (Q7).
- **AC6. Load proof recorded as Verification.** `verification-load.md` in the
  feature folder records each loop:
  - command;
  - environment (host or container, OS, kernel, Node, libuv, stress level);
  - iterations;
  - failures.

  It meets these thresholds:
  - **(a) #184 race, Mac, 42 CPU hogs.** At least 800 scenario repetitions
    with 0 orphans on the fix, alongside the recorded unfixed baseline
    (53 in 400).
  - **(b) #184 test file.** At least 50 runs of `performance.test.js` under
    CPU stress, on the Mac and on Linux (the local container or a
    GitHub-hosted `ubuntu-24.04` runner), with 0 failures and no hang.
  - **(c) #190 R5.** At least 200 runs in the Linux container on overlayfs
    under `stress-ng` with 0 failures. The pre-#213 strict-check control is
    run the same way and its failures recorded.
  - **(d) #196.** These run in one environment, where the libuv positive
    control (`docs/libuv-abort-repro.mjs`) aborts with SIGABRT in at least
    one of its runs. A control that never aborts makes (d) FAIL. The local
    container did not abort in 3 runs (scratchpad S1), so the environment is
    a GitHub-hosted `ubuntu-24.04` runner, the image where #196 occurred.
    That environment also runs:
    - a trigger arm, recorded as mechanism evidence: the three affected files
      (`current-core`, `current-delivery-targets`, `current-delegation`) with
      a background `lsof -nP -F0fDin` loop, the pre-#186 trigger. Its
      signal deaths are recorded; this arm has no threshold;
    - a mitigated arm with no `lsof` loop: at least 20 runs of each of the
      three files under `stress-ng`, with 0 file-level signal deaths.
  - **(e) Full suite.** At least 2 full CLI suite runs on GitHub-hosted
    `ubuntu-24.04` under `stress-ng`, with no failure of the three target
    tests and no file-level signal death. Every other failure (outside
    FM1–FM4) is listed with its cause.
- **AC7. Invariants.** These are unchanged at the final candidate head:
  - the CLI contract of `metrics run` (exit code or re-raised signal);
  - the staged Desktop copy;
  - every other test.

  The affected suites pass locally, and hosted Plugin CI passes on the exact
  head.

## Rubric

A row that can only be checked after merge (release, deployment or live
acceptance) starts its criterion with `After merge:`. Boundary reviews leave
such rows out. The endpoint steps (ready unmerged PR, issue comments, #219
status) follow acceptance and are deliberately not rubric rows.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | (within FM1) AC1: no orphan on early termination | A pre-spawn signal yields `CANCELLED`/signal/`code: null` with no launch. A signal while the child runs is forwarded, and the result is the child's own (killed: `CANCELLED` and the CLI ends by the signal; handled: the child's exit code). A post-exit signal keeps the child's recorded outcome and returns that signal, so the CLI ends by it. Listeners are removed after settlement. Results with no signal are unchanged. | Any phase leaves no listener, the launch proceeds after a received signal, a post-exit signal is lost or changes the recorded outcome, listeners leak, or a no-signal result changes. | `run.js` diff; AC2 (pre-spawn and post-exit) and AC3 tests; existing `performance.test.js` cases pass. |
| R2 | (within FM1) AC2: deterministic pre-spawn and post-exit regression tests | Both gated driver tests pass on the fix. Run against the unfixed `run.js`, the pre-spawn driver reports `PASS` with the marker present (recorded once). | The test depends on scheduling (no gate), passes on the unfixed code, or is flaky in AC6 loops. | Test source; recorded unfixed-code run in `verification-load.md`; AC6 (b) loop counts. |
| R3 | (within FM2) AC3: the #184 test cannot hang | The bounded `exit` wait, the SIGTERM and `CANCELLED` assertions, the PID-gone assertion with a named failure and the `t.after` cleanup are all present. A simulated leak (child that survives) fails within the bounds instead of hanging. | Any wait is unbounded, a leaked child goes unreported, or cleanup leaves a process running. | Test source; one recorded run against a deliberately leaking variant (`verification-load.md`). |
| R4 | (within FM3) AC4: R5 names its refusal | A non-zero worker exit fails with tag, code and stderr tail. Expected refusals and the 40-event chain assertions are unchanged, and there is no retry. | The failure omits stderr, a refusal is swallowed or retried, or the existing assertions are weakened. | Test diff; the strict-check control failure message quoted in `verification-load.md`. |
| R5 | (within FM4) AC5: shard signal deaths name themselves | The harness failure names shard, file and signal (plus `docs/libuv-abort.md` for SIGABRT). A unit test drives the parser and message on a TAP sample with and without a signal. Non-signal failures are unchanged. `docs/libuv-abort.md` has the hosted counts. | No signal detail, a retry, changed counting, or missing doc evidence. | Helper diff; unit test in `cli/test/test-shards.test.js`; doc diff. |
| R6 | AC6: load proof recorded as Verification | Every loop (a) to (e) in `verification-load.md` meets its threshold, with environment and command recorded. | A threshold is missed, a loop is missing, or counts lack command or environment. | `verification-load.md`; container and host logs summarized there. |
| R7 | (within FM1 to FM4) AC7: invariants | Affected suites (`performance`, `run-store-lifecycle`, `test-shards`, `current-measurement` copy match, `scratch-cleanup`) pass locally, and hosted Plugin CI is green on the exact head. No #223/#225 non-test file is touched. | A suite fails, copies differ, CI is red, or a protected file is edited. | Verification receipts; hosted CI run; `git diff --name-only` against the #223/#225 file lists. |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.
