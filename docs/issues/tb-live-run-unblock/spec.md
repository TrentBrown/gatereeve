# Spec - tb-live-run-unblock

**Feature:** `tb-live-run-unblock`
**Created:** 2026-12-06
**Issues:** #247, #241, #248, #249 (part of #219)
**Design:** [design.md](design.md), interview D1–D16

## Summary

When this branch is complete, a Warren coordinator that stops, for any
reason, no longer takes the leases away from a live workload. Leases are
removed only once the ledger says their writer has ended. A coordinator's
`--timeout-seconds` bounds its own waiting, not the workload's lifetime. A
coordinator that stops while its workload is live hands the leases to a
successor, which adopts them, and the workload's GateReeve calls ride out the
gap. A killed sweep no longer leaves a Slack send pending for ever. Park
links use a configurable external console address. Dispatch refuses, before
reserving anything, a workload whose sandbox would not mount the GateReeve
package, the Node toolchain or the lease directory.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Project-specific items:

- The Desktop protocol projection (`apps/desktop/resources`) is regenerated
  from `plugin-src/shared/resources` and matches it.
- Every new `protocol/current/*.js` module is listed in
  `plugin-src/contracts/workflow-inventory.json`; plugin lint passes.
- Every new `cli/test/*.test.js` file starts with
  `import './helpers/private-scratch.js';`.
- Code health passes: new files at most 200 lines, changed files within the
  configured limits.

## Failure model

Handled conditions:

- A coordinator whose `--timeout-seconds` elapses while its workload runs.
- A coordinator that stops while its workload is live: a handled error in its
  serving loop (clean handoff, lock released), or a crash or signal (lock
  left naming a dead process).
- A lease directory holding: nothing; the active writer's leases; leases of
  a writer the ledger records as ended (same or another workflow in this
  ledger); temporary files from an interrupted atomic replacement.
- Workload GateReeve calls made while no coordinator serves: lease file
  missing, endpoint refusing connections, or a stale token after a successor
  rewrote the lease.
- A sweep killed after recording a Slack send as `pending` and before or
  after calling Slack.
- Host configurations with and without `consoleUrl`, and with a loopback or
  non-loopback `baseUrl`.
- `burrow.toml` files that are missing, have no `[sandbox]` section, list the
  required paths directly, list an ancestor of them, use `~/`, carry `#`
  comments, list paths that do not exist, or use a multi-line array.

Outside the model, the feature detects and refuses with a clear error, never a
silent best effort:

- A lease-directory entry that is not a lease file or temporary file, an
  unreadable or malformed lease, or a lease of a writer the ledger does not
  record or still records as live in another workflow: the controller
  refuses to serve.
- A reloaded lease naming a different workflow or writer: the workload call
  fails.
- A workload call that is still undeliverable when the reconnect window ends,
  or that fails for any other reason (a 409, a reset mid-request, a 401 under
  an unchanged token): it fails as before.
- An invalid `consoleUrl` (not `https:`, loopback, or with a path, query,
  fragment or credentials): the operator refuses the host configuration.
- A Warren instance whose runtime is not `local`, or a project response with
  no absolute `localPath`: dispatch refuses, naming the cause.

## Acceptance Criteria

- **AC1. Leases belong to the live writer (#247).** No controller path
  removes `checkpoint.json` or `review.json` while the ledger records their
  writer as the workflow's active writer. Once the writer is no longer
  active (its run ended and was reconciled, or the workflow was cancelled),
  the controller that observed this removes them.
- **AC2. The bound covers owned waits only (#247).** `serveWarrenOperator`
  applies `timeoutSeconds` only while waiting for the workspace. Once
  connected it serves until the ledger no longer records its writer as the
  workflow's active writer: the run ended (the existing reconciliation records
  the terminal run and clears `active`) or the workflow was cancelled and
  reconciled. It then returns, so the post-workload phases start. A workload
  whose run lasts longer than the coordinator's `timeoutSeconds` can still
  publish checkpoints and record `goal.park` through its leases after that
  time. When `serve` returns because the workload ended,
  `coordinateWarrenOperator` continues with a window of `timeoutSeconds`
  from that moment, so it does not record an `observation-timeout` handback
  just because the workload ran long.
- **AC3. Handoff and adoption (#247).** If the serving loop ends with an
  error while the writer is still active, `serve` stops both transport
  servers, releases the lock, keeps both lease files and returns
  `{state: 'controller-handoff', active, blocker}`; `coordinateWarrenOperator`
  then returns `{ready: false, phase: 'controller-handoff', active, blocker}`
  and records no handback. A signal or host restart ends the process like a
  crash (interview D16): the lease files stay, the lock names a dead
  process, and nothing is recorded, so no handback either. A successor `serve` (with the lock missing, or
  with `recoverController` and a dead-PID lock) settles the lease directory
  before connecting: it keeps the active writer's leases, removes leases of
  writers the ledger records as ended and leftover temporary files named
  `.checkpoint.json.<16 hex>.tmp` or `.review.json.<16 hex>.tmp` (interview
  D14), and refuses every other entry. Its connection replaces each lease file by writing
  a private temporary file and renaming it, so neither file is ever missing
  while the writer is active. The sweep's `controllerLive` reports a missing
  lock and a dead-PID lock as not live, so an active workflow in either state
  gets `coordinate --recover-controller`. The existing direct
  `acquireWarrenControllerLock` recovery behaviour is unchanged unless the
  caller passes `keepLeases`.
- **AC4. The workload reconnects (#247).** Workload-side checkpoint and
  review transport calls (`workloadCheckpointConfig` and every
  `withWarrenCheckpointRuntime` operation, `awaitWarrenDelivery`, native
  review intents) retry for a bounded window, 900 seconds by default, when
  the lease file is missing, the connection is refused, or the host answered
  401 and the lease file now holds a different token. Before each retry they
  re-read the lease file; a lease naming a different workflow or writer
  fails. Every other failure (failure model), and a failure after the window,
  behaves as before.
- **AC5. A killed sweep's Slack send (#241).** `notifySlack` records
  `pending` with `twoStep: true` before sending and `sending` immediately
  before the Slack request (the sender's `beforeSend`). A later sweep that
  finds a `pending` with `twoStep: true` retries the send, counting the
  attempt toward `SLACK_MAX_ATTEMPTS` (3). A later sweep that finds `sending`,
  or a `pending` without the marker (written by an earlier version, which
  may have sent it; interview D15), records `uncertain` with reason
  `interrupted` and does not send. `failed` retries as before; `sent`, `uncertain` and
  `not-configured` are never retried.
- **AC6. External console links (#248).** The host configuration accepts an
  optional `consoleUrl`, an `https:` origin that is not loopback, with no
  path, query, fragment or credentials; other values (failure model) are refused. The
  questions client's `pageUrl(id)` returns `<consoleUrl>/questions/<id>` when
  it is set, `<baseUrl>/questions/<id>` when `baseUrl` is not loopback, and
  `null` otherwise. The ledger's `warren` post records that value. The GitHub
  park comment links the page when there is a link. When the question exists
  but has no link, the comment names the question ID, says the host has no
  external console address and that `consoleUrl` adds one, and keeps the
  on-host answer commands. The Slack line and the digest use the page link,
  else the GitHub comment link, else the issue or PR link. `baseUrl` is still
  used for every API call.
- **AC7. Mount preflight before dispatch (#249).** Every dispatch through
  `dispatchWarrenWorkflow`, initial and continuation, checks the Warren
  project's sandbox mounts before it reserves anything or calls Warren's
  dispatch API. It reads `localPath` from the operator project response and
  parses `<localPath>/burrow.toml` like Warren's local runtime: the
  `[sandbox]` section, `#` to end of line removed, single-line string arrays
  only, `~` and `~/` expanded against the host home, entries that do not
  exist dropped. Each of the package root, the Node executable path, the
  Node executable's real path and the lease directory must equal or lie
  inside a remaining entry. Otherwise dispatch fails with an error that
  starts `Warren sandbox cannot see`, lists each missing path with its role,
  names the `burrow.toml` path and says to add the paths to
  `[sandbox] read_only_paths`. Nothing is reserved and no allowance is used.
- **AC8. Operator documentation (#247, #248, #249).** The USER-GUIDE
  section on running a prepared feature in Warren states the
  `read_only_paths` setup step and the preflight error, documents
  `consoleUrl`, and describes the coordinator bound and handoff. PROTOCOL.md
  describes the coordinator bound and handoff where it documents the Warren
  coordinator.
- **AC9. The pull request and its announcements.** One ready, unmerged pull
  request into `main` whose head is the final candidate head and whose
  description closes #247, #241, #248 and #249. Once it is open, each of
  #247, #241, #248 and #249 has a comment linking it, and #219 has a short
  status comment linking it.

## Rubric

A row that can only be checked after merge (release, deployment or live
acceptance) starts its criterion with `After merge:`. Boundary reviews leave
such rows out.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1: an active writer's leases are never removed; an ended writer's are | A test shows both lease files survive a serve that hands off while the writer is active, and are removed by the serve that observes the run ended | A controller path unlinks an active writer's lease, or ended leases remain after the observing serve returns | `cli/test` Warren handoff test receipt |
| R2 | AC2: serving outlives the bound; post-workload window | A test with `timeoutSeconds` shorter than the workload: after it elapses the workload publishes a checkpoint and records `goal.park` through its leases; a coordinator test shows no `observation-timeout` handback right after a long `serve` | The serve throws or tears down at the bound, the workload call fails, or the coordinator times out immediately after serve | Warren handoff test receipt; coordinator test receipt |
| R3 | AC3: handoff result and successor adoption | Tests show the `controller-handoff` result with lock released and files kept, and no handback recorded; the state a signal leaves (files kept, dead-PID lock) is recovered by a `recoverController` successor; a successor (missing lock, and dead-PID lock with recovery) adopts and atomically replaces the files; ended-writer leases and temporary files are removed; foreign, malformed and live-other leases are refused; `controllerLive` is false for a missing lock and a dead PID; existing restart test passes unchanged | One of these behaviours differs | Warren handoff and operator test receipts |
| R4 | AC4: bounded workload reconnect | Tests cover each AC4 surface: `workloadCheckpointConfig` waits for a missing lease file; a `withWarrenCheckpointRuntime` operation and `awaitWarrenDelivery` made while the endpoint refuses connections complete once a successor writes a new lease; a native review intent retries a refused connection and a 401 under a rotated token. Shared cases: a different writer, a 409, an unchanged-token 401 and an expired window fail | One AC4 surface does not retry, a retry happens outside these conditions, or the wait is unbounded | Workload reconnect test receipt |
| R5 | AC5: Slack two-step record | Tests: a leftover `pending` with `twoStep` is retried and counted; a leftover `sending`, and a leftover `pending` without the marker, become `uncertain` (`interrupted`) with no send; `failed` is retried until `SLACK_MAX_ATTEMPTS`; `sent`, `uncertain` and `not-configured` are not sent again on a later sweep; `beforeSend` runs right before the request and not for `not-configured` | A leftover marked `pending` is never retried, `sending`, an unmarked `pending`, `sent`, `uncertain` or `not-configured` is sent again, `failed` is not retried within the limit, or attempts are not counted | Sweep test receipt |
| R6 | AC6: console links | Tests: `pageUrl` with `consoleUrl`, with a non-loopback `baseUrl`, and null with a loopback one; invalid `consoleUrl` refused by the client and by the operator config; GitHub comment, Slack line and digest rendering for the linked and unlinked cases | A loopback link reaches a human-facing surface, or one of these cases renders wrongly | Questions/sweep test receipts |
| R7 | AC7: mount preflight | Tests: dispatch refuses before `reserve` and before the dispatch POST for each missing path, naming it and the remedy, for initial and continuation dispatches; passes with direct, ancestor and `~/` entries; comments, non-existent entries and multi-line arrays follow Warren's rules; non-local runtime and missing `localPath` refused | A dispatch reserves or posts without the check, or the parser disagrees with Warren's rules | Mount preflight test receipt |
| R8 | AC8: documentation | USER-GUIDE and PROTOCOL.md text cover every AC8 item | An item is missing or contradicts the code | The changed documentation in the diff |
| R9 | Definition of Done | Desktop projection check, plugin lint and validate, workflow inventory, code health, and the touched Warren suites all pass | One of them fails | Verification receipts |
| R10 | AC9: the pull request and its announcements | A receipt shows the PR open, ready for review, unmerged, on the candidate head, targeting `main`, closing #247, #241, #248 and #249, and a comment linking it on each of those issues and on #219 | One of these differs or a comment is missing | PR state check receipt |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.
