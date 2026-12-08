# Design - tb-live-run-unblock

**Status:** draft

Issues: #247, #249, #248, #241 (part of #219). Interview: D1–D13.

## Problem

The #233 live Warren goal run (Pilot C) stopped without a delivery:

- **#247.** The sweep starts `gatereeve warren coordinate` with a 30-minute
  bound. When the bound expires, the coordinator throws and its cleanup
  removes the workload's lease files while the workload is still running.
  The workload's next GateReeve call (`goal.park` in #233) fails with
  `ENOENT`, it records nothing more, and it ends with delivery `withheld`.
  Any full-rigor workload longer than 30 minutes is lost this way.
- **#249.** Dispatch never checks that the workload's sandbox mounts the
  GateReeve package, the Node toolchain and the lease directory. With a stale
  `burrow.toml`, the workload cannot load its package, and $1.21 was spent
  for nothing.
- **#248.** Park links use the operator API address. On Playpen that is
  `http://127.0.0.1:8090`, which does not open from a phone.
- **#241.** A sweep killed between recording a Slack send as `pending` and
  calling Slack leaves the send `pending` for ever, so no DM is ever sent.

## Intent

A coordinator stopping, for any reason, never takes state away from a live
workload: leases belong to the workload until the ledger says it has ended.
A coordinator that stops hands the leases to its successor, and the workload
rides out the gap. Dispatch refuses, before spending anything, a workload
that could not see its own package or leases. Human-facing park links work
off-host. Every park notification is eventually sent or explicitly
recorded as uncertain.

## Chosen shape

### Lease ownership and handoff (#247)

1. **Ownership by ledger state (D2).** Lease files are removed only when the
   writer they name is no longer the workflow's active writer. Every
   teardown path checks the ledger first.
2. **The bound covers owned waits only (D3).** `serveWarrenOperator` applies
   `--timeout-seconds` while waiting for the workspace. Once connected it
   serves until the run ends, the workflow is cancelled or the process stops.
   `coordinateWarrenOperator` gives the post-workload phases a fresh window
   when `serve` returns.
3. **Handoff on exit (D4).** If `serve` leaves while its writer is still
   active, it closes both transport servers and releases the lock but keeps
   the lease files. It returns a `controller-handoff` result; the coordinator
   records no handback and exits 0.
4. **Successor adoption (D5).** After taking the lock, `serve` classifies
   lease-directory entries. It adopts the active writer's leases and the new
   connection replaces each file atomically (temporary file + `rename`). It
   removes leases of a writer the ledger no longer records as active. Any
   other entry fails closed. Dead-owner lock recovery keeps its PID checks
   and stops deleting an active writer's leases.
5. **Workload reconnect (D6).** The workload's checkpoint and review
   transport calls retry for up to 15 minutes, re-reading the lease file
   before each attempt, when the request cannot have reached a host: a
   missing lease file, a refused connection, or a 401 answered under a token
   that the lease file has since replaced. The new lease must name the same
   workflow and writer. Everything else fails as today.
6. **Restart (D7).** The sweep's existing 5-minute restart of a dead
   controller (`coordinate --recover-controller`) starts the successor. It
   already treats both handoff shapes as a dead controller: `controllerLive`
   returns false when `controller.lock` is missing (a clean handoff released
   it) and when the lock names a dead PID (a crash). So an active workflow in
   either shape gets a successor on the next tick, which takes the lock and
   adopts the leases (step 4). Tests pin both shapes.

### Slack two-step record (#241, D9)

`notifySlack` records `pending` (intent), and the sender records `sending`
through a `beforeSend` callback right before `chat.postMessage`. A later
sweep retries a leftover `pending` within `SLACK_MAX_ATTEMPTS` and turns a
leftover `sending` into `uncertain` (`interrupted`), never sending it again.

### External console links (#248, D10)

Host config gains an optional `consoleUrl` (`https:` origin only).
`pageUrl(id)` returns `<consoleUrl>/questions/<id>`; without `consoleUrl` it
uses `baseUrl` unless that is loopback, in which case it returns `null`. A
`sent` Warren post may then carry no `url`. The GitHub comment says the
question is in the inbox, gives its ID, says the console has no external
address (set `consoleUrl`) and keeps the on-host answer commands. Slack and
the digest fall back to the GitHub comment link.

### Mount preflight (#249, D11)

A new module reads the Warren project's `localPath` (operator API) and its
`burrow.toml` `[sandbox] read_only_paths` with Warren's own line-based rules,
and checks that each of the package root, the Node executable and its real
path, and the lease directory is equal to or inside a listed path that exists.
`dispatchWarrenWorkflow` runs it before reserving a dispatch, for initial and
continuation dispatches alike. A failure names each missing path and the
remedy (add it to `read_only_paths` in that `burrow.toml`). This change is
made after rebasing onto `main` once #246 has merged.

### Documentation (D12)

USER-GUIDE Warren section: mounts and the preflight error, `consoleUrl`,
coordinator handoff. PROTOCOL.md where it describes the coordinator bound.
The Desktop resource projection is regenerated.

## Alternatives considered

- **A longer coordinator timeout.** Excluded by the brief; any finite bound
  shorter than the longest workload repeats #247.
- **Renew the bound on transport activity, hand off when idle (D3 b).** A
  long reviewer call or test run legitimately makes no transport request, so
  it would churn controllers and open reconnect gaps for no gain.
- **A standalone lease server outliving coordinators (D5).** A new daemon
  with its own lifecycle; not needed once handoff is safe.
- **The log wrapper relaunching the coordinator on exit (D7).** Faster
  restart, but a second restart path next to the sweep's; the reconnect
  window already covers the sweep's tick.
- **A sandbox probe run for #249 (D11).** Costs a Warren run, which is what
  the issue is trying to avoid.
- **Retry every leftover Slack `pending` (D9).** Simpler, but can send a DM
  twice when the kill came after the request; #224 R3 forbids that.

## Constraints

- Do not merge; do not deploy to Playpen, cut a release or touch the parked
  #233 workflow.
- Rebase onto `main` after #246 merges before changing dispatch (#249).
- Avoid the review round policy, spec validation and candidate revision code
  (`tb-park-rate-reducers`).
- No change to the ledger, lease or park record formats; the parked #233
  workflow must resume on rc.41 without a migration (D13).
  **Correction (2026-12-07, #254):** D13 was wrong: `bindOperator` and the
  workload bootstrap refuse a package other than the admitted one, so the
  parked workflow could not resume on a newer package. #254 adds the
  explicit, human-authorized `gatereeve warren repin`.
- New `protocol/current/*.js` modules are listed in
  `plugin-src/contracts/workflow-inventory.json`; new files stay under 200
  lines and changed files under the code-health limits.
- No secret, token or private host path appears in prompts, logs or posts.

## Open risks

- **Workload wait while no coordinator runs.** Between a crash and the next
  sweep tick (up to about 5 minutes plus start-up) workload calls wait. If the
  sweep is down for longer than 15 minutes, the workload's call fails as
  today. Mitigation: the window is bounded and documented.
- **Unbounded coordinator lifetime.** A Warren run that never ends keeps its
  coordinator alive. Warren's run timeout bounds this; cancellation still
  ends it.
- **Mount parser drift.** The preflight mirrors Warren's `burrow.toml`
  reader. If Warren changes it, the check could disagree. Mitigation: tests
  pin the parsing rules, and the error names the file and paths.
- **#246 timing.** If #246 does not merge in time, #249 waits; the other
  three fixes are complete without it.

## Changes

- **2026-12-06, after spec review round 2 (interview D14–D16).**
  - Step 4 (successor adoption): a temporary file left by an interrupted
    atomic replacement (`.checkpoint.json.<16 hex>.tmp` or
    `.review.json.<16 hex>.tmp`) is removed; every other unknown entry still
    fails closed.
  - Slack two-step record: the new `pending` carries `twoStep: true`. A
    leftover `pending` with the marker is retried; one without it (written by
    an earlier version, possibly after the request) becomes `uncertain`
    (`interrupted`) like a leftover `sending`.
  - Step 3 (handoff on exit): a signal or host restart ends the process like
    a crash (lease files kept, lock naming a dead process, nothing recorded);
    only a handled error in the serving loop returns `controller-handoff`.
    No signal handler is added.
