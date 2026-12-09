# Design - tb-coordinator-integration

**Status:** draft

## Problem

Coordinators launch GateReeve workers: T3 sub-threads today and Warren runs
under warren#21. A coordinator learns that a worker finished, parked or got
blocked only if the worker remembers a sentence from its brief, or if the
coordinator polls (#264). Warren now records steers with their sender and
declared kind (warren#28), but it does not hold the mandate, so a `guidance`
steer that is really a scope change reaches a governed workload unchecked,
and GateReeve's dispatch does not pass the workflow tag that Warren's steer
and run views use (#267). #219 also still lists the GateReeve side of
warren#7 (an explicit model in the dispatch request and grant) as open.

## Intent

- GateReeve decides when a report is due and writes it. The host delivers it:
  the agent sends a `t3:` report, and Warren already holds a managed run's
  state for a `warren:` coordinator.
- A steer can never silently widen a governed run's scope: every delivered
  steer is assessed against the mandate, checked by the independent
  reviewers, cross-checked by the host before delivery, and a scope change
  becomes a park for the human's grant.
- GateReeve's Warren dispatch tags each workload with its workflow and,
  when the grant names one, its coordinator.
- Everything fails closed, following #219: refusals happen before any effect,
  and authority choices are pre-dispatch grant policies.

## Chosen shape

### Report target and report steps (#264)

- `run.start` accepts `report: {target, title?}` and records it in
  `STARTED`. The new operation `report.target {target|null, title?}` sets,
  replaces or clears it later (`REPORT_TARGET_SET`). Targets are
  `t3:<threadId>` (1 to 200 of `[A-Za-z0-9:._-]`) or `warren:crd_<12 base32>`
  (Warren's alphabet); the title is 1 to 120 characters without control
  characters. Invalid input is refused before anything is written. The
  target is routing, not authority.
- A new module derives the report states that currently hold from recorded
  state only, each keyed by its exact occurrence: `blocked` (external
  blocker, hand-back, pause, unsupported delivery), `failed` (hosted CI
  failed on the exact head), `parked` (park event), `question` (an
  unanswered `decision.ask`, or a delivery step whose actor is the human),
  `ready-pr` (`goal.terminal` ready-pr, or a non-goal FEATURE waiting for
  merge authorization), `merged` (FEATURE candidate integrated) and `done`
  (completion or closure event). Several can hold at once; none hides
  another.
- For a `t3:` target, every holding state is due until a `REPORTED` event
  records the same key for the same target, so a changed target receives the
  report again.
- The message has five parts: title (target title, else feature ID),
  `STATE: <state>`, one or two summary lines, `NEEDS: <…>`, and the PR URL
  and head when a PR is recorded. It never includes local paths, host names
  or secrets.
- `status`/`next` carry `delivery.report` (null without a target): the
  target, for `warren:` whether Warren holds the state, and every holding
  report with its message and, for `t3:`, whether it is due. With a due
  `t3:` report, `delivery.next` becomes a `report` step for the first due one
  in the order above, with the message, the send instruction (the agent sends
  it with its host's thread tool) and the exact `report.record` input; the
  displaced step stays in `then`. The next due report appears once it is
  recorded.
- `report.record {key}` appends `REPORTED {key, state, target,
  messageDigest}`. It is refused unless the target is `t3:` and the key is
  due for it. `REPORTED` and `REPORT_TARGET_SET` never make a published goal
  summary stale.
- For a `warren:` target nothing is ever sent or recorded; the report step
  only confirms whether Warren holds the state. `next` keeps its step and
  carries the holding reports in a `report` field (`action: "none"`):
  - after a dispatch naming the coordinator binds the run (the binding records
    the coordinator only from an admission whose dispatches Warren
    acknowledged, below), the field confirms `held: true` and names
    `warren runs --parent` and `warren wait --parent`;
  - before dispatch, it states `held: false` and why: the run is the
    human-attended local preparation, no coordinator has dispatched it yet,
    and Warren holds its state from the dispatch on;
  - a bound run whose binding names another coordinator (which the dispatch
    checks prevent) fails closed: `next` becomes a `report` step that stops
    for the human.
- `report.target` and `report.record` are refused in a Warren-bound run and
  inside a managed workload, so nothing is appended after a handoff.
- The Stop hook also blocks, in any autonomy, while a `t3:` report is due,
  with the existing stall valve.

### Dispatch tags (#264, #267 item 2)

- Every workload request sends top-level `workflowId`.
- The operator grant may name `coordinatorId`; the admission pins it as an
  optional field (earlier admissions keep their identity), replays keep it,
  bootstrap carries it, `warren.bind` records it, and every workload request
  sends it.
- Dispatch refuses before any effect when the prepared run's report target is
  `t3:` (a workload cannot send it), or is `warren:` and the grant's
  `coordinatorId` is absent or names another coordinator.
- When the admission names a coordinator, every dispatch (initial and
  continuation) refuses before any effect unless `GET /instance` advertises
  `capabilities.coordinators: true` and `GET /coordinators/:id` returns that
  coordinator. After the POST, the response run must carry the same
  `coordinatorId`, and, when it has a `workflowId` key, the same workflow ID;
  otherwise the dispatch is a mismatched response that is reconciled, never
  retried. An older Warren that ignores the tags therefore cannot make
  GateReeve believe Warren holds the run for a coordinator.

### Steer governance (#267 item 1)

- When the host connects a workload, it reads that run's steers from Warren
  (`GET /runs/:id/steers`) and passes them in the bootstrap scope, the
  trusted host channel that already carries park answers. A read failure
  stops the connection. The bootstrap records them with a managed-only
  operation that appends `STEERS_OBSERVED`. A Warren without steering (its
  run has no `workflowId` key) yields none. Steers reach a workload only at
  spawn, so the records are in place before the agent starts work.
- `steer.assess {steerId, assessment, reason}` (goal runs only) appends
  `STEER_ASSESSED` for an observed delivered `answer` or `guidance` steer,
  with assessment `in-mandate` or `scope-change`. Kind, sender and body come
  from the observed record; nothing is transcribed. An identical repeat is
  idempotent; a different one is refused.
- Until every observed delivered `answer` or `guidance` steer is assessed,
  the acceptance milestone misses it and `next` names `steer.assess`: the run
  heals itself inside the workload.
- Assessments join the agent decision entries (through a helper in `goal.js`)
  that the planning and boundary reviewers assess against the mandate, with
  the verbatim body, and that the goal-ready record binds. A new assessment
  therefore makes earlier boundary reviews no longer current, so acceptance,
  the Warren handoff and host delivery all need a paired review that has
  independently assessed it. Reviewers also judge the actual diff against the
  mandate whatever a steer's label. The published PR summary is not changed
  (review publishing is out of scope).
- A `scope-change` assessment blocks acceptance until a `goal.park` recorded
  after it has been cleared by the human's `run.continue`; `next` names the
  park step. The steer is never applied.
- The fixed bootstrap prompt tells the workload agent to assess every steer
  in its prompt before acting and never to apply a scope change.
- The host, in `qualifyLiveWarrenDelivery` before reserving any delivery
  intent, reads every workload run of the workflow and its steers again. It
  skips a run from a Warren without steering, refuses a run or steer tagged
  with another workflow, refuses on a read failure, and refuses when a
  delivered `answer` or `guidance` steer is not both observed (same ID, kind
  and body) and assessed in the retained checkpoint.

### Model (warren#7 GateReeve side)

- No change: #246 (`0e533de7`) delivered it. Verification reruns its suites
  on this head, and the issue comments name #246.

## Alternatives considered

- **Reports:** reporting every transition (noisy); letting the agent decide
  when to report (contradicts #264); recording a confirmation event for
  Warren targets (would land after a workload's handoff, which host
  qualification refuses).
- **Coordinator tag from the run's report target at dispatch:** rejected; a
  mutable run field would decide a dispatch identity. The grant decides and
  the run's target is checked against it.
- **Steers:** parking on every delivered steer (makes guidance useless); a
  keyword classifier (not a real check); the agent transcribing each steer
  from its prompt (a slip would refuse delivery with no self-heal path; the
  first design review rejected it).
- **Reports:** one report chosen by precedence (could hide another state for
  good; the first design review rejected it).
- **Splitting the PR:** the coordinator and workflow tags share the
  admission, bootstrap and request changes, and warren#7 needs no code.

## Constraints

- Mandate: one ready, unmerged PR on `tb-coordinator-integration` from
  `origin/main`; no merge, release, deploy, Playpen or remote-host change;
  fail closed per #219; stay out of the release conductor and scripts
  (#265, #271, #272) and of review publishing and the code-health path
  (#208, #207).
- Admissions recorded before this change keep their identity and behaviour.
- Runs without a report target and workloads without steers behave exactly
  as before.
- New modules under `protocol/current/` are listed in the workflow
  inventory, and new files stay within the code-health size limits.
- GateReeve calls no T3 tool and depends on no T3 code.

## Open risks

- Steers reach a workload only at spawn today. If Warren later delivers
  steers mid-run, one sent after the workload connected is not observed by
  it; the host check then refuses delivery (fail closed) and the run hands
  back, because no continuation path re-observes steers yet.
- The published PR summary does not list steer assessments (review
  publishing is out of scope); the reviewers and the run record do.
- The report's `failed` state covers only hosted CI failure; other failures
  surface as `parked` or `blocked`.
- Delivery of a `t3:` report depends on the agent; the Stop hook backstop is
  bounded by the stall valve.

## Changes
