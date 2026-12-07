# Plan - tb-live-run-unblock

**Feature:** `tb-live-run-unblock`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-06

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

Fix the blocker (#247) first, keeping every change inside the Warren host
and workload modules. New logic goes into two small new modules so changed
files stay inside the code-health limits: `warren-lease-files.js` (host-side
lease classification, atomic replacement, removal) and
`warren-lease-retry.js` (workload-side bounded reconnect). Then #241 and
#248, which touch the sweep notification path only. Rebase onto `main`
after #246 merges, then #249 in a new `warren-mounts.js` module called from
`dispatchWarrenWorkflow`. Each step lands with its tests. Documentation and
the Desktop projection come last, followed by one FEATURE candidate.

## Steps

- **P1. Host lease ownership.** Add `warren-lease-files.js`
  (`settleLeaseDirectory`, `writeLeaseFile`, `removeLeaseFiles`). Make
  `connectWarrenWorkflow` write leases atomically and return `release` and
  `close`. Rework `serveWarrenOperator`: bound only the workspace wait,
  serve until the writer is inactive, settle the directory after taking the
  lock, hand off (release, keep files) when the loop fails while the writer is
  active, remove an ended writer's files. Add `keepLeases` to
  `acquireWarrenControllerLock`. Give `coordinateWarrenOperator` the
  `controller-handoff` return and the fresh post-workload window.
  **Advances:** R1, R2, R3.
- **P2. Workload reconnect.** Add `warren-lease-retry.js`
  (`readLeaseWithin`, `leaseRequest`), pass `reload` and `reconnect`
  through the checkpoint and review transport clients and the workload
  runtime (`workloadCheckpointConfig`, `withWarrenCheckpointRuntime`,
  `awaitWarrenDelivery`). **Advances:** R2, R4.
- **P3. Tests for #247.** A new `cli/test/warren-handoff.test.js` built on
  the real store, ledger and checkpoint transport: bound elapsed while the
  workload checkpoints and parks; clean handoff and crash-shaped successor
  adoption; ended-writer and temporary-file cleanup; refusals; reconnect
  window cases for every AC4 surface (lease read, a runtime operation,
  `awaitWarrenDelivery`, a native review intent); `controllerLive` shapes;
  coordinator handoff result and post-workload window.
  **Advances:** R1, R2, R3, R4.
- **P4. Slack two-step record (#241).** `slackSender` `beforeSend`,
  `notifySlack` `pending`/`sending`/`interrupted`, `channelDue` retries a
  leftover `pending`. Tests in the sweep suites. **Advances:** R5.
- **P5. Console links (#248).** `consoleOrigin`, `warrenQuestionsClient`
  `consoleUrl` and nullable `pageUrl`, host-config validation, sweep wiring,
  unlinked GitHub comment, link fallbacks. Tests. **Advances:** R6.
- **P6. Rebase after #246, then the mount preflight (#249).** Rebase onto
  `main` once #246 has merged (update `featureBaseSha`). Add
  `warren-mounts.js` (Warren-compatible `[sandbox]` reader, coverage check,
  error text) and call it from `dispatchWarrenWorkflow` before the
  reservation. Update the dispatch test fakes. Tests. **Advances:** R7.
- **P7. Documentation, inventory and projection.** USER-GUIDE and PROTOCOL.md
  (AC8), the workflow inventory for the three new modules, the Desktop
  projection. **Advances:** R8, R9.
- **P8. Candidate and PR.** Verification (touched Warren suites, test
  sharding, plugin lint/validate/build, projection check, code health,
  dependency scan), paired boundary review, PR, a comment linking the PR on
  #247, #241, #248 and #249 and a status comment on #219, then a PR-state
  receipt check and the CI Verification. **Advances:** R9, R10.

## Verification

- Focused suites per step with `GIT_CONFIG_GLOBAL=/dev/null`.
- **Final step:** Run full rubric evaluation and produce the completion report.
