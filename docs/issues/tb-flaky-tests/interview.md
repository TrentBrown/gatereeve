# Interview - tb-flaky-tests

**Feature start:** 2026-12-05
**Status:** concluded 2026-12-05

Working design notes from the Grill Me interview. This is the P1 "flaky tests"
item of the Warren autonomy program,
[#219](https://github.com/TrentBrown/gatereeve/issues/219). Trent granted a
full-rigor goal run on 2026-12-05 ("let's begin with goal autonomy with those
so that the interview phase and the creation of design plan and other
documents can be done autonomously as well"). Q1 and Q2 restate the grant, so
they are human answers. Every later question was answered by the agent from
the issues, the code, hosted CI history and local reproductions. Those entries
carry **Options:** and **Reversibility:**.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**.

## Q1 — What is in scope?

- **Question:** Which flakes does this run fix, and where does it end?
- **Answer:** "Fix the three flaky CLI tests tracked in TrentBrown/gatereeve
  #196, #190 and #184 … The endpoint is a ready, unmerged PR. Don't merge
  it." The goal is a suite that is deterministic under load, because in
  unattended runs a flake becomes red CI, then a continuation, then a park.
- **Answered by:** human (goal grant, 2026-12-05)
- **Decision:** #184, #190 and #196 in one feature and one PR into `main`.
  At the end, comment the PR link on each of the three issues and post a
  short status comment on #219 (grant: "When done: comment on each issue
  with the PR link, and post a short status comment on #219").

## Q2 — What counts as a fix?

- **Question:** May a flake be fixed with a retry or a longer timeout?
- **Answer:** "Find root causes; don't just add retries or longer timeouts. If
  a test turns out to be inherently racy, a bounded timeout plus a clear
  failure (instead of a hang) is acceptable for #184. Say why in the PR."
  "Prove each fix with repeated runs under load … Record the counts as
  Verification." "Avoid editing [#223's and #225's] non-test files."
- **Answered by:** human (goal grant, 2026-12-05)
- **Decision:** Root causes only. Load-loop counts are Verification evidence.
  #223's and #225's non-test files are off limits.

## Q3 — #184: why does the wrapped child survive the wrapper?

- **Question:** The issue lists two candidate causes: the wrapper exits before
  forwarding takes effect, or the child inherits an ignored SIGTERM. Which one
  is it?
- **Answer:** The first. `runMeasured` (`performance/run.js`) registers its
  SIGINT/SIGTERM/SIGHUP forwarders only *after* `spawn()` returns. Between the
  child starting and that registration, the wrapper still has Node's default
  SIGTERM disposition. Under load the child can print `ready` inside that
  window. The test then sends SIGTERM, which kills the wrapper outright, and
  the child is orphaned while it holds the test's stdout/stderr pipes. The
  test waits for `close` with no timeout, so it hangs. The second cause is
  ruled out: libuv's spawn resets every signal disposition to `SIG_DFL` and
  clears the signal mask in the child before `exec`.
  Reproduction (this Mac, Node 24.15.0, 42 `yes` CPU hogs on 14 cores, the
  exact test scenario repeated with 16 in parallel): **53 orphans in 400
  runs** on unmodified `main`, each with the wrapper ending by SIGTERM. With
  the forwarders registered before the first await: **0 orphans in 800**.
- **Options:** (a) register before `spawn` and cancel a launch whose signal
  arrived first; (b) test-only: put the wrapper in its own process group and
  kill the group in `t.after`; (c) both.
- **Answered by:** agent
- **Reversibility:** fully reversible; one function, no stored format.
- **Decision:** (c). (a) is the root-cause fix in product code, because a real
  user's Ctrl-C can orphan the wrapped command the same way. The test also
  gets the hardening in Q4, so a future leak fails fast instead of hanging.

## Q4 — #184: how should the test fail if a child ever leaks again?

- **Question:** Keep waiting for `close`, or bound the wait?
- **Answer:** Wait for the wrapper's `exit`, not `close`, because a grandchild
  that holds the pipes can keep `close` from ever firing. Bound that wait
  (30 s) and fail naming the wrapper. Have the child report its PID, assert
  that it is gone after the wrapper exits (bounded poll), and SIGKILL any
  survivor in `t.after`. The test is not inherently racy once the product fix
  is in, so the bound is a backstop, not the fix.
- **Options:** (a) the bounded `exit` wait with an explicit orphan assertion;
  (b) a per-file `--test-timeout`; (c) leave the test as is.
- **Answered by:** agent
- **Reversibility:** reversible; test code only.
- **Decision:** (a), plus a deterministic regression test for the pre-spawn
  window (Q5).

## Q5 — #184: how is the race proven deterministically, not just statistically?

- **Question:** The window is timing-dependent. How does a test prove that
  the forwarders are in place before the child can exist?
- **Answer:** A driver process injects a metrics store (the existing
  `options.store` parameter) whose `config()` waits until the driver's own
  SIGTERM listener has run, then calls `runMeasured()`, registers that
  listener and signals itself. Setup cannot reach `spawn` before the signal
  has been dispatched, and listeners run in registration order, so the
  ordering is established by the gate, not by event-loop timing (planning
  review D-001). With the fix the launch is cancelled: no marker file, and
  `CANCELLED`/`SIGTERM`, which the CLI re-raises. With the old code the
  signal was already consumed when the late forwarder was registered, so the
  command runs to `PASS` and writes its marker.
- **Options:** (a) a self-signalling driver process; (b) an injected spawn
  hook; (c) statistical loops only.
- **Answered by:** agent
- **Reversibility:** reversible; test only. (b) would add a test seam to
  product code, so it was rejected.
- **Decision:** (a), plus the statistical loop as Verification.

## Q6 — #190: timing assumption or real contention failure?

- **Question:** "worker two exited 3" on `main` at 6b53433. What failed?
- **Answer:** Real contention, already fixed. The failed job's log (Plugin CI
  run 46388973601, attempt 1, job 141746464442) shows the worker's stderr:
  `Unsafe workflow database sidecar`. At 6b53433 the store required every
  SQLite `-wal`/`-shm` sidecar to have exactly one link. On overlayfs (the
  container job) a concurrent `lstat` can observe a sidecar that another
  connection is unlinking with `nlink 0`. Commit 15958cd4 (shipped in #213,
  2026-12-04) re-observes such a sidecar instead of failing. Any user with two
  worktrees on one store could have hit the old refusal. Reproduction in a
  Linux container on overlayfs (Node 24.23.0) with 14 CPU stressors: the
  pre-#213 strict check fails R5 with that exact message, and the current
  code passes. The counts are in Verification.
- **Options:** (a) no further product change and better test diagnostics;
  (b) also relax the strict check on the *earlier-contract* read path
  (`Unsafe earlier workflow database sidecar`); (c) add a retry to the test.
- **Answered by:** agent
- **Reversibility:** reversible.
- **Decision:** (a). (c) would hide real failures. (b) is out: earlier-contract
  databases are opened read-only for provenance and never written, so their
  sidecars do not churn. Editing any `protocol/current/*.js` file would also
  regenerate `apps/desktop/resources/desktop-projection.json`, which #223 and
  #225 both change (Q2). The R5 worker's stderr goes into the failure message
  (the issue asks for this), so a future refusal names itself.

## Q7 — #196: what is left to do?

- **Question:** The issue asks for a dump, a cause, then a fix or an explicit
  retry. What remains?
- **Answer:** The cause was found and the trigger removed by #186 (2026-12-01,
  `docs/libuv-abort.md`). libuv's `uv__epoll_ctl_flush` aborts on late
  io_uring `EPOLL_CTL` completions when another process holds the epoll
  mutex. GateReeve's own scratch cleanup ran `lsof`, which reads every
  process's epoll fdinfo, after each managed run. On Linux it now reads
  `/proc` links instead. Hosted evidence (Plugin CI, every attempt): from
  2026-11-25 until #186 merged on 2026-12-01, **22 of 99** "Ubuntu 24.04
  acceptance" jobs failed with a file-level `signal: 'SIGABRT'` (28 failed in
  all). Since then **0 of 24** completed jobs on that runner aborted (23
  passed; the one failure was an unrelated assertion on the #223 branch). The
  issue was never closed.
- **Options:** (a) close with evidence, add load proof, and make a future
  abort self-diagnosing in the shard harness; (b) add an explicit retry of a
  shard that aborted after its tests passed; (c) nothing.
- **Answered by:** agent
- **Reversibility:** reversible.
- **Decision:** (a). (b) is a retry, which the grant rules out once the root
  cause is known. When a shard's file process dies by a signal, the harness
  failure names the file, the signal and `docs/libuv-abort.md`, so a
  recurrence is diagnosable from the CI log alone. Filing the drafted upstream
  libuv report is outward-facing, so it is left to Trent and noted in the PR.

## Q8 — Where does load proof run?

- **Question:** The Mac has no io_uring or overlayfs, and its idle-inhibitor
  tests hang. Where is each fix proven?
- **Answer:** #184 on the Mac (where it was seen) and in a Linux container.
  #190 and #196 in a local Linux container (Docker, kernel 6.12, libuv
  1.52.1, the same libuv as in the original analysis) on its overlay
  filesystem, with `stress-ng` CPU load. Hosted Plugin CI on the PR head is
  the authoritative broad check.
- **Options:** (a) local Docker; (b) the linked Linux hosts; (c) hosted CI
  only.
- **Answered by:** agent
- **Reversibility:** n/a (evidence only).
- **Decision:** (a) plus hosted CI. The shared hosts are left alone.
