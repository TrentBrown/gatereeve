# Intermittent SIGABRT in the Node test suite (libuv `uv__epoll_ctl_flush`)

**Status:** root-caused in libuv. GateReeve's mitigation shipped with the
code-health feature (design C2, spec C1/R13; slice S4). Upstream report drafted
below, not filed.

## Symptom

`cli/test/current-core.test.js` intermittently dies with `signal: 'SIGABRT'`.
`current-delivery-targets.test.js` and `current-delegation.test.js` do so less
often. In the cases with a dump, a shard's file process aborts after its last
subtest passes. It happens locally (Ubuntu, kernel 7.0.0-44, Node 24.19.0 with
libuv 1.52.1) and on hosted CI (Node 24.22.x), including `main` before this
feature. No log contains libuv's `perror` text or an `Assertion … EEXIST` line,
so every observed abort is the silent `abort()` inside `uv__epoll_ctl_flush`.

## Root cause

Since libuv 1.45 (Node 20.3), libuv on Linux batches `EPOLL_CTL_ADD` and `EPOLL_CTL_MOD`
through an io_uring ring (`IORING_OP_EPOLL_CTL`), whatever `UV_USE_IO_URING`
says. `uv__epoll_ctl_flush` calls `io_uring_enter(ring, n, n, GETEVENTS)` and
then assumes all `n` completions are in the completion queue. It drains what
it finds and treats any failure other than `EEXIST` on an ADD as fatal:

```c
if (op == EPOLL_CTL_DEL) continue;
if (op != EPOLL_CTL_ADD) abort();
if (cqe->res != -EEXIST) abort();
```

That assumption does not hold. io_uring issues `EPOLL_CTL` non-blocking.
`do_epoll_ctl(..., nonblock)` uses `mutex_trylock(&ep->mtx)`, and when the
epoll mutex is held, the op returns `-EAGAIN` and is punted to an io-wq worker.
The wait in `io_uring_enter` can then end before the worker finishes, for
example when SIGCHLD arrives. The syscall still returns `n`, because the
submit count takes precedence over the wait result. libuv leaves the flush
with operations in flight. Their completions land later and are drained by
the *next* flush. By then libuv may have closed or re-registered the
descriptor, so a late MOD fails with `ENOENT` (or a late ADD with `EBADF`).
libuv aborts on it.

**Who holds the epoll mutex.** Anything that reads
`/proc/<pid>/fdinfo/<epoll fd>` holds it while `ep_show_fdinfo` prints the
interest list. **lsof does this for every descriptor of every process it lists.**
One `lsof -nP -F0fDin` on this host opened 9,787 fdinfo files. GateReeve's
scratch cleanup ran exactly that command system-wide every time a managed
scratch run finished (`activity()` → `linuxOpenFiles()` in
`plugin-src/shared/resources/storage/scratch.js`). The suite finishes scratch
runs constantly: a run of the three affected files issued 1,034 such scans in
18 minutes. Each scan read the epoll fdinfo of every running test process.

This is not a descriptor closed behind libuv's back (libuv/libuv#5129). The
dumped batch's registrations themselves succeeded (`res 0`, below).

## Evidence

**Core dump** (`/var/crash/_opt_node-v24.19.0-linux-x64_bin_node.1000.crash`, the
`current-core` shard `{"index":3,"shards":4}` file process):

- The main thread is in `abort()` ← `uv__epoll_ctl_flush(epollfd=15)` (frame
  shown as linux.c:1304) ← `uv__io_poll(timeout=0)`. All three aborts in
  `uv__epoll_ctl_flush` jump to one shared cold block
  (`uv__epoll_ctl_flush.cold`), so the reported line does not identify the
  failing check.
- The ring's fdinfo shows SqHead = SqTail = 43985, CqHead 43983 and CqTail 43985.
  Two unconsumed CQEs are present: `EPOLL_CTL_ADD` on fd 26 and on fd 28, both
  `res:0`. libuv advances `cqhead` before checking each entry, so it had
  consumed CQE 43982 and aborted on it. The two successful completions were
  posted afterwards, by the io-wq worker thread (LWP 1906974) present in the
  dump.

**Live capture under gdb** (standalone reproduction below). This is the same frame
and line. The entry libuv aborted on was a late completion:
`user_data` → fd 24, op `EPOLL_CTL_MOD`, `res = -2` (ENOENT). `cqtail` was 14
entries ahead of `cqhead`, which is completions from earlier flushes still
arriving.

**Mechanism in isolation.** A C program (kept with the investigation's local
evidence, not in the repository) issues the
same batched EPOLL_CTL ADDs through raw io_uring, and an `LD_PRELOAD` spy wraps
libuv's `io_uring_enter`. Under epoll-mutex contention, `io_uring_enter(n, n,
GETEVENTS)` returned `n` with fewer than `n` completions posted ("EARLY", 29 in
15 s), and late CQEs carried `-EEXIST` and `-EBADF`. Without contention there
were none.

## Standalone reproduction

`libuv-abort-repro.mjs` (next to this file) is pure Node. A child process spawns
`echo` in eight parallel loops while two reader processes read its
`/proc/PID/fdinfo/<epoll fd>`.

| Run (this host, Node 24.19.0, kernel 7.0.0-44) | Result |
|---|---|
| `node libuv-abort-repro.mjs` | SIGABRT in seconds (5/5 runs) |
| same with `UV_USE_IO_URING=0` | SIGABRT (1/1); that variable does not control the epoll ring |
| `node libuv-abort-repro.mjs --no-read` | survives 30 s (control) |
| the reader replaced by GateReeve's new `/proc` inventory, 4 loops | survives 60 s (2/2) |
| the reader replaced by `lsof -nP -F0fDin -p PID`, 6 loops, idle host | survived 600 s |

lsof holds the mutex only briefly per scan, so on an idle host it takes far
longer to hit the window than a tight reader. See *Residual risk*.

## GateReeve mitigation

The Linux activity probe no longer runs lsof. `linuxOpenFiles` reads `/proc`
itself: `cwd`, `root`, `exe`, every `fd/*` link (`readlink`, plus `stat` for
device and inode) and `maps`. That is the same handle inventory lsof produced
for `-F0fDin`, and it never opens `fdinfo`. Under strace, one probe opened 396
`/proc` files and no fdinfo; one lsof scan opened 9,787 fdinfo files.
Semantics are unchanged:

- a handle at or below the run path, or the path itself `(deleted)`, makes the run active;
- every inode on the run's device is collected for the tree walk, which still catches hard links and mapped files;
- the controller's own `cwd` must be observed, or the probe is incomplete and scratch is retained;
- processes that vanish are skipped, and so are processes more privileged than the
  user (another user's, non-dumpable, or holding effective capabilities), which
  the user's lsof cannot inspect either;
- any other denied observation makes the probe incomplete, so scratch is retained.

Paths lsof would escape are now handled on Linux by byte comparison, so the
recursive `lsof +D` fallback is used only off Linux. macOS still uses lsof;
macOS has no io_uring.

The regression test is in `cli/test/scratch-cleanup.test.js`: "Linux open-file
inventory reads /proc links and maps, never fdinfo". It runs the inventory
against a fake `/proc` tree whose `fdinfo` entries are FIFOs. Opening one would
block, so any fdinfo read hangs and fails the test. The test also covers each
detection path. The existing real-handle tests (hard link, live cwd) now run
on Linux without lsof installed.

## Hosted evidence after the mitigation

Counted on 2026-12-05 for #196 over every attempt of every Plugin CI run, for
the "Ubuntu 24.04 acceptance" job (the only job that aborted):

| Period | Completed jobs | Failed with a file-level `signal: 'SIGABRT'` |
|---|---|---|
| 2026-11-25 until #186 merged (2026-12-01 23:42 UTC) | 99 | 22 (28 failed in all) |
| After #186, to 2026-12-05 | 24 | 0 (23 passed; 1 unrelated assertion failure) |

The load proof for #196 is recorded in
`docs/issues/tb-flaky-tests/verification-load.md`. On a GitHub-hosted
`ubuntu-24.04` runner under CPU stress:
- the reproduction aborted in 10 of 10 runs;
- the affected files died by SIGABRT in 1 of 5 runs with a background
  `lsof -nP -F0fDin` loop (the pre-#186 trigger);
- with no such loop, they had 0 signal deaths in 20 runs of each file.

If an abort recurs, the isolated-test harness
(`cli/test/helpers/isolated-tests.js`) now fails with the shard, the file and
the signal, for example `Shard 2/4: …/current-core.test.js died by SIGABRT
(known libuv epoll abort, issue #196; see docs/libuv-abort.md)`. It does not
retry. Look for a process reading epoll fdinfo on the host (lsof, a
monitoring agent) at that time.

## Residual risk

- The libuv bug remains. Anything else that reads a Node process's epoll fdinfo
  can still abort it, including a user running lsof, monitoring agents, or
  apport inspecting another crash. GateReeve no longer does it, and before
  this change its own cleanup could abort *unrelated* Node 24 processes of the
  same user, such as editors or agent CLIs.
- The trigger attribution rests on contention measurements, not on a suite
  crash caught in the act. A sentinel process counts its own EPOLL_CTL ops
  that the kernel punts because its epoll mutex is held:
  - idle: 0 punts in about 9–10 million ops over 5 s;
  - during 5 `lsof -nP -F0fDin` scans: 6, and 14 on the 16-core host;
  - across the five post-fix suite runs (77 min): 90 punts, every one in a
    minute when the sampler saw `lsof` running. All of those `lsof` calls came
    from the *installed* GateReeve plugin (rc.35 `plugin-adapter.js`, the
    unfixed cleanup), and none came from the fixed suite. There were no punts
    in minutes without `lsof`.

  `lsof` alone never crashed the standalone repro (600 s idle, 300 s under
  load), and no instrumented suite run caught an EARLY completion. A crash
  needs contention, a signal inside the short wait, and a late failing
  completion all at once, so it stays rare.
- Until a release with this fix replaces installed plugins, their cleanup still
  runs `lsof` and can abort other Node processes on the host.

## Upstream report (draft, not filed)

**Title:** linux: `uv__epoll_ctl_flush` aborts on late io_uring EPOLL_CTL completions when the epoll mutex is contended

**Body:**

> libuv v1.52.1 (Node.js v24.19.0 / v24.22.x), Linux 7.0.0-44 (Ubuntu) and
> GitHub-hosted ubuntu-24.04.
>
> `uv__epoll_ctl_flush()` submits a batch of `n` `IORING_OP_EPOLL_CTL` SQEs with
> `io_uring_enter(ringfd, n, n, IORING_ENTER_GETEVENTS)` and then assumes all
> `n` CQEs are present. The kernel issues `IORING_OP_EPOLL_CTL`
> non-blocking. When `ep->mtx` is held (for example by any process reading
> `/proc/<pid>/fdinfo/<epfd>`, which `ep_show_fdinfo()` does under `ep->mtx`;
> lsof reads every fdinfo), `do_epoll_ctl()` returns `-EAGAIN` and the request
> is punted to io-wq. `io_uring_enter()` can return `n` before those requests
> complete. For example, a signal (SIGCHLD) ends the CQ wait, and the submit
> count takes precedence over the wait result.
>
> libuv then leaves the flush with operations in flight. A later flush drains
> their CQEs after libuv has closed or re-registered the descriptor. A late
> `EPOLL_CTL_MOD` gives `-ENOENT` (or a late ADD gives `-EBADF`), and libuv
> calls `abort()` (`op != EPOLL_CTL_ADD` / `cqe->res != -EEXIST`). Late CQEs can
> also be matched against the wrong `oldevents` slot.
>
> Reproduction (attached `libuv-abort-repro.mjs`, no dependencies): a Node child
> spawns `echo` in 8 parallel loops while two processes read its
> `/proc/<pid>/fdinfo/<epoll fd>`. It aborts within seconds. The control without
> readers survives. `UV_USE_IO_URING=0` does not help, since the epoll-ctl ring
> is unconditional.
>
> gdb at the abort: `uv__epoll_ctl_flush(epollfd=15)`. The last consumed CQE
> was `user_data` fd 24, op MOD, `res -2`, and the CQ tail was 14 entries past
> the head.
>
> Possible fixes:
> (a) after `io_uring_enter`, keep waiting until `n` CQEs from *this* batch
>     have been reaped (retry on a short wait instead of trusting the return value);
> (b) give each batch a generation in `user_data` and ignore failures from
>     earlier generations for descriptors that are no longer watched, as
>     `EPOLL_CTL_DEL` already is;
> (c) fall back to a synchronous `epoll_ctl()` for a batch whose completions
>     are short.
>
> Possibly related: #5129/#5130 (EBADF tolerance) and the reports of "partial"
> `io_uring_enter` completion on kernel 7.0.
