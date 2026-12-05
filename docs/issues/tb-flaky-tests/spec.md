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
    stays the child's own (`PASS`, `FAIL`, `UNAVAILABLE` or `CANCELLED`).
    When the child's own result carries no signal, the returned result
    carries the received signal in `signal`, so the caller still ends by it.
    When the child itself died by a signal, its own signal is kept.
  - Callers re-raise `result.signal` after the listeners are removed. The
    wrapper therefore ends by the received signal when the launch was
    cancelled, when the child was killed by the forwarded signal, and when
    the signal arrived after the child's exit. The one exception is a child
    that handled a forwarded signal and exited on its own: the wrapper keeps
    that exit code.
  - Results with no signal received are unchanged (`PASS`/`FAIL`/`UNAVAILABLE`
    and exit code).
- **AC2. Deterministic pre-spawn and post-exit regression tests.** Within FM1, a test drives
  `runMeasured` in a separate process through the established ordering in
  design Chosen shape 2: an injected store whose `config()` resolves only
  after the driver's own SIGTERM listener has run. It asserts all of:
  - `CANCELLED` with signal `SIGTERM` and code `null`;
  - the command's marker file is absent;
  - a metrics record with outcome `CANCELLED`;
  - no SIGINT, SIGTERM or SIGHUP listener left behind by `runMeasured`
    (listener counts equal the driver's baseline once it settles).

  A second gated test covers the post-exit phase. The injected store's final
  (non-`RUNNING`) `put` sends the driver SIGTERM and waits until the driver's
  own listener has run. It asserts the result `{outcome: 'PASS', code: 0,
  signal: 'SIGTERM'}`, a metrics record with outcome `PASS`, and no listener
  left behind.

  Each driver is also run once against the unfixed `run.js`, and the result
  is recorded: the pre-spawn driver produces `PASS` and the marker, and the
  post-exit driver returns no signal. The drivers use SIGTERM. SIGINT and
  SIGHUP share the same listener in `run.js` and are exercised end to end
  by AC3.
- **AC3. The #184 test cannot hang (FM2).** "wrapper forwards termination and
  preserves terminal signal" runs once for each of SIGTERM, SIGINT and
  SIGHUP. For each signal it:
  - waits for the wrapper's `exit`, bounded at 30 s, with a failure message
    that names the hang;
  - asserts the wrapper ended by that signal and the recorded outcome is
    `CANCELLED`;
  - asserts within a bounded 5 s that the wrapped child's PID no longer
    exists, failing with a message naming the surviving PID;
  - in `t.after`, destroys the pipes and SIGKILLs the wrapper and the
    child if they are still running (FM2).

  A further test covers the transparent case: a wrapped child that handles
  SIGTERM and exits with code 3 makes the wrapper exit with code 3, not by
  the signal, and the recorded outcome is `FAIL`.
- **AC4. R5 names its refusal (#190).** Within FM3, a worker that exits
  non-zero, or dies by a signal, fails the test with `worker <tag> exited
  <code or signal>: <stderr tail>`. The tail is the last 20 lines of its
  stderr, or `(no stderr)`.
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
  - **(a) #184 race, Mac, 42 `yes` CPU hogs (3 per core).** The scenario is
    the #184 test's own: `metrics run` wraps `node -e
    "console.log('ready '+process.pid); setInterval(…)"`, SIGTERM goes to the
    wrapper as soon as `ready` arrives, and 16 run in parallel. An orphan is
    a child PID still alive 1 s after the wrapper exits. The fix needs at
    least 800 repetitions with 0 orphans. The unfixed baseline (53 in 400)
    uses the same scenario. The harness is kept in the feature folder
    (`load-proof/wrapper-race.mjs`).
  - **(b) #184 test file.** At least 50 runs of the final
    `performance.test.js` on the Mac (42 hogs) and 50 on GitHub-hosted
    `ubuntu-24.04` (`stress-ng --cpu $(nproc)`, one stressor per core), with
    0 failures and no hang.
  - **(c) #190 R5.** At least 200 runs in the local Linux container on
    overlayfs (`stress-ng --cpu 14`, one stressor per core), with 0 failures.
    The pre-#213 strict-check control is run the same way. It is a temporary
    edit inside the container's copy that restores the `nlink === 1` check;
    it is never committed. The control must fail at least once with `Unsafe
    workflow database sidecar`; a control with no failures makes (c) FAIL.
  - **(d) #196.** These run in one environment, where the libuv positive
    control (`docs/libuv-abort-repro.mjs`, 10 runs of at most 120 s each,
    all recorded) aborts with SIGABRT in at least one run. A control that
    never aborts makes (d) FAIL. The local
    container did not abort in 3 runs (scratchpad S1), so the environment is
    a GitHub-hosted `ubuntu-24.04` runner, the image where #196 occurred.
    That environment also runs:
    - a trigger arm, recorded as mechanism evidence: the three affected files
      (`current-core`, `current-delivery-targets`, `current-delegation`) with
      a background `lsof -nP -F0fDin` loop, the pre-#186 trigger. Its
      signal deaths are recorded; this arm has no threshold;
    - a mitigated arm with no `lsof` loop: at least 20 runs of each of the
      three files under `stress-ng --cpu $(nproc)`, with 0 file-level signal
      deaths.
  - **(e) Full suite.** At least 2 full CLI suite runs on GitHub-hosted
    `ubuntu-24.04` under `stress-ng --cpu $(nproc)`, with no failure of the three target
    tests and no file-level signal death. Every other failure (outside
    FM1–FM4) is listed with its cause.
- **AC7. Invariants.** At the final candidate head:
  - the CLI contract of `metrics run` (exit code or re-raised signal) is
    unchanged except as AC1 defines;
  - the staged Desktop copy matches the canonical `performance/` source;
  - the branch diff against its merge base with `main` (`git diff
    --name-only origin/main...HEAD`) touches only the files named in plan
    P1 to P4 and this feature folder;
  - no pre-existing test or assertion is removed or weakened. The one
    replaced test, the #184 termination test, keeps every earlier assertion
    (SIGTERM ending, `CANCELLED` record) and adds bounds;
  - the plan's Focused and Affected checks pass on the Mac, and hosted
    Plugin CI passes on the exact head.

## Rubric

A row that can only be checked after merge (release, deployment or live
acceptance) starts its criterion with `After merge:`. Boundary reviews leave
such rows out. The endpoint steps (ready unmerged PR, issue comments, #219
status) follow acceptance and are deliberately not rubric rows.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | (within FM1) AC1: no orphan on early termination | A pre-spawn signal yields `CANCELLED`/signal/`code: null` with no launch. A signal while the child runs is forwarded, and the result is the child's own (killed: `CANCELLED`, and the CLI ends by the signal; handled: the child's exit code). A post-exit signal keeps the child's recorded outcome and is returned unless the child's own result already carries a signal, so the CLI ends by it. Listeners are removed after settlement. Results with no signal received are unchanged. Pre-spawn and post-exit are tested with SIGTERM; the running phase is tested with each of SIGINT, SIGTERM and SIGHUP; one listener serves all three. | Any Pass condition does not hold. Examples: a phase with no listener, a launch after a received signal, a signal not forwarded to a running child, a handled signal whose exit code is replaced, a post-exit signal lost or changing the recorded outcome, leaked listeners, separate per-signal code paths, or a changed no-signal result. | `run.js` diff; AC2 tests (pre-spawn and post-exit, both with listener-count checks); AC3 tests (three signals, handled-signal exit code); existing `performance.test.js` cases pass. |
| R2 | (within FM1) AC2: deterministic pre-spawn and post-exit regression tests | Both gated driver tests pass on the fix, each asserting every AC2 field, including no leaked listener. Run against the unfixed `run.js`, the pre-spawn driver reports `PASS` with the marker present, and the post-exit driver reports no signal (each recorded once). | Any Pass condition does not hold: a test is missing, depends on scheduling (no gate), omits an AC2 assertion, passes on the unfixed code, or fails in any AC6 loop. | Test source; recorded unfixed-code runs in `verification-load.md`; AC6 (b) loop counts. |
| R3 | (within FM2) AC3: the #184 test cannot hang | For each of the three signals: the bounded `exit` wait, the signal-ending and `CANCELLED` assertions, the PID-gone assertion with a named failure and the `t.after` cleanup are all present. The handled-signal test asserts exit code 3 and `FAIL`. A simulated leak (a child that survives) fails within the bounds instead of hanging, and afterwards neither the wrapper nor the child PID is alive. | Any Pass condition does not hold: an assertion or the cleanup is missing, a wait is unbounded, a signal is not exercised, a leaked child goes unreported, a process survives cleanup, or the simulated leak hangs. | Test source; one recorded run against a deliberately leaking variant, with the post-run PID check (`verification-load.md`). |
| R4 | (within FM3) AC4: R5 names its refusal | A worker that exits non-zero or dies by a signal fails with its tag, its code or signal, and the last 20 stderr lines (or `(no stderr)`). The expected-refusal counting and the 40-event chain assertions are unchanged, and there is no retry. | Any Pass condition does not hold: the failure omits the tag, the code or signal, or the stderr tail; a refusal is swallowed or retried; or an existing assertion is removed or weakened. | Test diff; the strict-check control's `Unsafe workflow database sidecar` failure message quoted in `verification-load.md`. |
| R5 | (within FM4) AC5: shard signal deaths name themselves | The harness failure names the shard, the file and the signal (and `docs/libuv-abort.md` for SIGABRT). A unit test drives the parser and the message on TAP with and without a signal, and an end-to-end fixture shard killed by a signal is named. Non-signal failures, results and case counting are unchanged, there is no retry, and `docs/libuv-abort.md` has the hosted counts. | Any Pass condition does not hold: any one of the shard, file, signal or (for SIGABRT) doc reference is missing; the unit or end-to-end test is missing; a non-signal failure, result or count changes; a retry exists; or the doc evidence is missing. | Helper diff; unit and end-to-end tests in `cli/test/test-shards.test.js`; doc diff. |
| R6 | AC6: load proof recorded as Verification | Every loop (a) to (e) in `verification-load.md` meets its threshold, including the (d) positive control aborting at least once, with command, environment, iterations and failures recorded for each. | Any Pass condition does not hold: a threshold is missed, the control never aborts, a loop is missing, or a loop lacks its command, environment, iterations or failures. | `verification-load.md`; the hosted run, container and host logs summarized there. |
| R7 | (within FM1 to FM4) AC7: invariants | The plan's Focused and Affected checks pass on the Mac, and hosted Plugin CI is green on the exact head. `git diff --name-only origin/main...HEAD` lists only the P1 to P4 files and this feature folder, and no #223/#225 non-test file. No pre-existing test or assertion is removed or weakened (the replaced #184 test keeps its earlier assertions). | Any Pass condition does not hold: a check fails, the copies differ, CI is red, an unlisted or protected file is changed, or a pre-existing test or assertion is removed or weakened. | Verification receipts; hosted CI run; the scope-check result and the test-diff review recorded in `verification-load.md`. |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.
