# Interview - tb-live-run-unblock

**Feature start:** 2026-12-06
**Status:** closed 2026-12-06

Design record for the defects that stopped the #233 live Warren goal run
(Pilot C, `wf-7e756560…`): #247 (the blocker), #249, #248 and #241. Part of
the Warren autonomy program tracked in #219. This is a goal run: Trent granted
goal autonomy for the interview and the planning documents ("let's begin with
goal autonomy with those so that the interview phase and the creation of
design plan and other documents can be done autonomously as well",
2026-12-05). The agent answered every question below from the issues, the
#233 run record and the code.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and **Reversibility:**.

## Context at interview start

- Branch `tb-live-run-unblock` at `22a1f129` (equal to `origin/main`, rc.40).
- **Lease transport.** `connectWarrenWorkflow` (`warren-controller.js`) opens
  two loopback HTTP servers inside the coordinator process (checkpoint and
  review transports), each with a random bearer token. It writes
  `checkpoint.json` and `review.json` into the private lease directory (`wx`,
  mode 0600). Each lease names `endpoint`, `token`, `workflowId` and
  `writer {runId, requestId}`. Its `close()` stops both servers and unlinks
  both files.
- **The bound.** `serveWarrenOperator` (`warren-operator.js`) holds the
  controller lock (`controller.lock`, the owner PID), waits for the workspace,
  connects, then polls `advanceWarrenWorkflow` every 1.5 s until
  `--timeout-seconds` (default 1800) expires. On expiry it throws
  `Bounded host observation expired…`, and its `finally` calls
  `connected.close()`, removing the leases of a workload that is still
  running. `coordinateWarrenOperator` passes the remaining coordinator time to
  `serve` and records an `observation-timeout` handback when its own deadline
  passes.
- **Restart.** The sweep (every 5 minutes) spawns a detached
  `coordinate --recover-controller` when `lifecycle.active` and the
  controller PID is dead. Recovery (`acquireWarrenControllerLock`) refuses a
  live owner, deletes exact-writer leases of a dead owner, then a fresh
  `connect` writes new leases with a new endpoint and token. A clean exit
  leaves no lock, and `serve` then refuses any leftover lease
  (`Existing scoped leases require explicit controller recovery`).
- **Workload side.** Every GateReeve CLI call in the workload reads the lease
  file afresh (`workloadCheckpointConfig`), builds a client and calls the
  loopback endpoint. A missing file fails at `lstat` (the #247 `ENOENT`). A
  dead endpoint fails with `fetch failed` / `ECONNREFUSED`. Nothing retries.
- **Park links (#248).** `warrenQuestionsClient(...).pageUrl()` builds
  `<baseUrl>/questions/<id>` from the operator API address. On Playpen that is
  `http://127.0.0.1:8090`. The URL is recorded in the ledger's `warren` post
  and reused by the GitHub comment, the Slack DM and the digest.
- **Slack pending (#241).** `notifySlack` records `pending`, then calls
  `chat.postMessage`. `channelDue` retries Slack only after `failed`, so a
  sweep killed between the two leaves `pending` for ever.
- **Mounts (#249).** Warren's local runtime builds the sandbox from the
  project's host clone `burrow.toml` `[sandbox] read_only_paths`
  (`src/runtime/local/profile.ts`): a line-based reader, `~` expanded
  against the host home, and non-existent entries dropped. Warren's operator
  API returns the project's `localPath` (redacted only for public readers).
  GateReeve dispatch (`dispatchWarrenWorkflow`) already reads the project
  and has `bootstrapConfig {packageRoot, nodePath, leaseDirectory}`. Nothing
  checks the mounts.
- PR #246 (open) changes `warren-admission.js`, `warren-api.js`,
  `warren-bootstrap.js`, `warren-lifecycle.js`, `warren-operator.js` and
  `warren-policy.js`. The `tb-park-rate-reducers` thread changes the review
  round policy, spec validation and the candidate revision.

## Decisions

### D1 — Delivery shape

**Question:** One PR for all four issues, or one per issue?
**Answer:** One FEATURE PR. #241 and #248 sit in the same sweep/notify code
as the park path #247 restores, and #233's rerun needs all of them in one
rc.41. #249 is implemented last, after rebasing onto `main` once #246 has
merged, as the brief requires.
**Answered by:** agent
**Options:** one PR; four PRs; #247 alone first.
**Reversibility:** high. The work splits cleanly by issue if a reviewer asks.
**Decision:** One PR, closing #247, #248, #241 and #249. Order: #247, #241,
#248, then rebase and #249.

### D2 — Who owns a live workload's leases (#247)

**Question:** What rule replaces "the coordinator's bound ends the session"?
**Answer:** The leases belong to the live workload, not to one coordinator
process. A coordinator serves them while it runs, but it never removes the
lease files of a writer the ledger still records as active. Lease files are
removed only once that writer is no longer active (its run ended and was
reconciled, or the workflow was cancelled).
**Answered by:** agent
**Options:** (a) tie removal to the writer's ledger state; (b) renew the bound
while the workload reports progress; (c) a longer timeout.
**Reversibility:** high (code only, no stored format change).
**Decision:** (a). Removal is keyed to the ledger, which is what already
decides activity everywhere else. (c) is excluded by the brief.

### D3 — What the coordinator's bound means

**Question:** Does `--timeout-seconds` still bound anything?
**Answer:** Yes: it bounds waiting the coordinator does on its own account,
not a workload's lifetime. Once `serve` has connected a live workload, it
keeps serving until the run ends, the workflow is cancelled, or the process
stops. Before the connection (workspace start-up) the bound still applies.
After a workload ends, the post-workload phases (delivery reconciliation,
hosted CI, finalization) get a fresh window of the same length, so a long
workload cannot turn into an immediate `observation-timeout` park.
**Answered by:** agent
**Options:** (a) bound only owned waits; (b) renew on transport activity, hand
off when idle; (c) keep the bound and hand off at expiry every 30 minutes.
**Reversibility:** high.
**Decision:** (a). (b) adds a heartbeat that a long reviewer call or test run
can legitimately miss, so it would churn controllers for no benefit. (c)
works with D4 and D5 but opens a reconnect gap every 30 minutes. Warren's own
run timeout (`burrow.toml` `timeout_minutes`) still bounds the run.

### D4 — A coordinator that exits while its workload is live

**Question:** What happens when the coordinator stops anyway (an error, a
signal, a host restart)?
**Answer:** It hands off. On any exit while the writer is still active it
closes its two servers and releases the lock, but leaves both lease files in
place. A crash (no `finally`) leaves the same state plus a dead-PID lock,
which the existing recovery handles. The workload sees a refused connection
until a successor takes over (D5, D6).
**Answered by:** agent
**Options:** hand off; tear down as today; refuse to exit.
**Reversibility:** high.
**Decision:** Hand off. The coordinator returns a non-error
`controller-handoff` result instead of throwing, records no handback (the
workload is still running) and exits 0.

### D5 — How a successor takes over

**Question:** How does the next coordinator pick up leases it did not write?
**Answer:** After it holds the lock, `serve` classifies every entry in the
lease directory. A lease for this workflow's active writer is adopted: the
new connection replaces each file atomically (write a private temporary
file, then `rename`), so the file never disappears. A lease for a writer the
ledger no longer records as active is inert and is removed. Anything else
(a foreign name, an unreadable or malformed lease, an unknown writer) fails
closed as today. Dead-owner lock recovery keeps its PID checks but no longer
deletes an active writer's leases.
**Answered by:** agent
**Options:** atomic replace; unlink then create (today); keep the old
endpoint alive in a separate process.
**Reversibility:** high.
**Decision:** Atomic replace with ledger-based classification. A separate
long-lived lease server would be a new daemon, out of scope.

### D6 — The workload side of a handoff

**Question:** What does the workload do while no coordinator is serving?
**Answer:** It waits and retries for a bounded window, re-reading the lease
file before each attempt. It retries only when the request cannot have
reached a host: the lease file is missing, the connection is refused, or
the host answered 401 and the lease file now holds a different token. Every
other failure (409 rejection, a reset mid-request, a different workflow or
writer in the new lease) fails as today. The window defaults to 15 minutes,
which covers the sweep's 5-minute restart tick plus start-up, and can be
lowered by tests.
**Answered by:** agent
**Options:** bounded retry on undelivered requests; retry everything; no
retry.
**Reversibility:** high.
**Decision:** Bounded retry on undelivered requests only. A reset mid-POST is
ambiguous, so it keeps today's behaviour; the checkpoint POST already carries
a stable `operationId` and `prior`, so a later governed call reconciles it.

### D7 — Restarting a dead coordinator

**Question:** Should the coordinator's exit path start its successor at once?
**Answer:** No. With D3 a coordinator no longer exits while its workload is
live except on errors or signals. The sweep's existing restart (every 5
minutes) is inside the D6 window. Both exit shapes reach it: the sweep's
`controllerLive` (`warren-sweep-host.js`) reads `controller.lock` and treats
a missing lock (a clean handoff released it) and a dead owner PID (a crash)
alike as not live, so `lifecycle.active` plus either shape spawns
`coordinate --recover-controller`. The successor takes the lock and adopts the
leases (D5). (Revised after design review F1, which asked for this to be
explicit.)
**Answered by:** agent
**Options:** sweep restart only; the log wrapper relaunches on exit; a
systemd-managed coordinator.
**Reversibility:** high; a wrapper relaunch can be added later.
**Decision:** Sweep restart only. Tests cover both exit shapes: after a
clean handoff (no lock) and after a crash (dead-PID lock), the sweep spawns a
successor and the successor adopts the leases.

### D8 — Test for #247

**Question:** What proves the fix?
**Answer:** The issue's test: a coordinator whose bound expires while the
workload runs, after which the workload can still checkpoint and park. Plus
a handoff test: one coordinator exits, a successor adopts the leases, and a
workload call that started in the gap completes against the successor. Plus
cleanup: leases of an ended writer are removed, foreign leases still fail
closed.
**Answered by:** agent
**Options:** unit tests with fakes; a live Warren run.
**Reversibility:** n/a.
**Decision:** Unit tests in `cli/test` with the existing Warren fakes. The
live rerun is #233, after rc.41, and is out of scope.

### D9 — Killed sweep and Slack (#241)

**Question:** How does a later sweep tell "never sent" from "maybe sent"?
**Answer:** Record two steps. `pending` is the intent; `sending` is recorded
immediately before `chat.postMessage` is called. A later sweep retries a
leftover `pending` (no request was made), counting the attempt against
`SLACK_MAX_ATTEMPTS`. A leftover `sending` is recorded as `uncertain`
(reason `interrupted`) and not retried, matching the existing rule that a
possibly delivered DM is never sent twice (spec R3 of #224).
**Answered by:** agent
**Options:** two-step record; retry every leftover `pending`; mark every
leftover `pending` uncertain.
**Reversibility:** high; the statuses are additive.
**Decision:** Two-step record. The Slack sender takes a `beforeSend`
callback so the record is written right before the network call.

### D10 — External park links (#248)

**Question:** Where does the human-facing link come from?
**Answer:** A new optional host-config key `consoleUrl`, an `https:` origin
(no path, query, credentials or fragment). Links become
`<consoleUrl>/questions/<id>`. Without it, a non-loopback `baseUrl` is used
as today. Without it and with a loopback `baseUrl`, no link is recorded: the
GitHub comment names the question ID, says the console has no external
address and how to set one, and keeps the on-host answer commands; Slack and
the digest link the GitHub comment instead. `baseUrl` stays the API address.
**Answered by:** agent
**Options:** `consoleUrl`; rewrite the loopback host; always use the GitHub
comment link.
**Reversibility:** high; the key is optional.
**Decision:** `consoleUrl`, as the issue proposes. On Playpen it is the
tailnet HTTPS address; setting it is a deploy step for rc.41, not part of this
PR.

### D11 — Mount preflight (#249)

**Question:** How does dispatch prove the workload can see its package,
toolchain and leases?
**Answer:** Statically, the way Warren builds the sandbox. Before reserving
a dispatch, read the project's `localPath` from the operator API, parse
`<localPath>/burrow.toml` `[sandbox] read_only_paths` with the same
line-based rules as Warren (`#` comments, single-line arrays, `~` against the
host home, missing entries dropped), and require an entry equal to or
containing each of: the package root, the Node executable path and its real
path, and the lease directory. Otherwise refuse with a named error that lists
each missing path and the exact remedy. This runs for every dispatch,
continuations included, so nothing is reserved or spent.
**Answered by:** agent
**Options:** static check at dispatch; a probe run inside the sandbox; a check
in the workload's bootstrap.
**Reversibility:** high.
**Decision:** Static check at dispatch, for the local runtime (the only one
GateReeve's Warren source layout supports). A sandbox probe would cost a
Warren run, and a bootstrap check cannot run when the package itself is not
mounted, which is exactly #249's failure.

### D12 — Documentation

**Question:** What do operators need to read?
**Answer:** The USER-GUIDE Warren section: the `burrow.toml` mount step and
the new preflight error, `consoleUrl`, and the coordinator handoff
behaviour. PROTOCOL.md where it describes the coordinator bound.
**Answered by:** agent
**Options:** USER-GUIDE and PROTOCOL; USER-GUIDE only.
**Reversibility:** high.
**Decision:** Both, where they already describe these surfaces.

### D13 — Compatibility with the parked #233 workflow

**Question:** Can the parked workflow resume on rc.41 without a migration?
**Answer:** Yes. The ledger, lease file format and park records do not change
shape; `consoleUrl` is optional; the new Slack statuses only appear on new
sends. The workload-side retry comes from the mounted rc.41 package.
**Answered by:** agent
**Options:** n/a.
**Reversibility:** n/a.
**Decision:** No migration. This PR does not touch Playpen or the parked
workflow.

**Correction (2026-12-07, #254):** This answer was wrong. Every operator
action calls `bindOperator`, which requires the host's package to equal the
admitted one, and the workload bootstrap and runtime pin refuse any other
package, so a workflow admitted at rc.40 could not be operated by rc.41 or
later. The parked #233 workflow could not pick up the fix without a
migration. #254 adds the explicit, human-authorized move:
`gatereeve warren repin` (see `docs/issues/tb-workflow-release-repin/`).

## Amendment after spec review round 2 (2026-12-06)

### D14 — Temporary files from an interrupted lease replacement

**Question:** D5 replaces a lease by writing a temporary file in the lease
directory and renaming it. What does a successor do with a temporary file a
stopped coordinator left behind?
**Answer:** Remove it. It is the host's own partial write, never read by
the workload (which only opens `checkpoint.json` and `review.json`), and its
name is fixed (`.checkpoint.json.<16 hex>.tmp` or `.review.json.<16 hex>.tmp`).
Failing closed on it would turn a rare crash into a manual repair.
**Answered by:** agent
**Options:** remove matching temporary files; fail closed; write the
temporary file outside the lease directory.
**Reversibility:** high.
**Decision:** Remove exactly that name pattern; every other unknown entry
still fails closed. Writing outside the directory would risk a cross-device
`rename`.

### D15 — A Slack `pending` left by an earlier version (#241)

**Question:** D9 retries a leftover `pending`. A `pending` recorded by rc.40
or earlier, whose sweep was killed after calling Slack, may already have
been delivered. Is it retried?
**Answer:** No. The two-step `pending` carries a marker (`twoStep: true`).
A leftover `pending` with the marker is retried; one without it (written by
an earlier version) is recorded as `uncertain` (`interrupted`) like a
leftover `sending`. Either way nothing stays `pending` for ever, and a
possibly delivered DM is never sent twice.
**Answered by:** agent
**Options:** marker; retry every leftover `pending`; mark every leftover
`pending` uncertain.
**Reversibility:** high.
**Decision:** Marker, as above.

### D16 — A signal is a crash

**Question:** D4 says the coordinator hands off on any exit. What does a
signal do?
**Answer:** A signal (or a host restart) ends the Node process without
running its cleanup, exactly like a crash: the lease files stay, the lock
names a dead process, and nothing is recorded, so no handback either. The
sweep restarts a controller with `--recover-controller`, which adopts the
leases (D5, D7). Only a handled error inside the serving loop returns the
`controller-handoff` result. No signal handler is added.
**Answered by:** agent
**Options:** treat a signal as a crash; add a signal handler that runs the
clean handoff.
**Reversibility:** high; a handler can be added later.
**Decision:** Signal = crash shape. Tests cover the state a signal leaves
(lease files present, a dead-PID lock) and the successor's recovery from it.
