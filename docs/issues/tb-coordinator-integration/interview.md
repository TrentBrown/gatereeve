# Interview - tb-coordinator-integration

**Feature start:** 2026-12-08
**Status:** closed 2026-12-08

Design record for three related GateReeve changes in dispatch and run state:
TrentBrown/gatereeve#264 (report-to-coordinator steps), #267 (steer
governance) and the GateReeve side of TrentBrown/warren#7 (an explicit model
in the Warren dispatch request and grant). This is a goal run. Trent's
instruction, relayed by the manager thread, was "start A through E"; this run
is A. The human was not asked; the agent answered every question below from
the issues, #219's program rules, GateReeve at `ab71b210` (`main`) and Warren
at `d1f90b84` (`main`, which includes steering authority, warren#28).

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and
**Reversibility:**.

## Context at interview start

- Branch `tb-coordinator-integration` at `ab71b210`, equal to `origin/main`.
- **`next` today.** `status`, `snapshot` and `next` return the same snapshot.
  Its `delivery.next` is one step chosen from recorded state only
  (`delivery-guidance.js`, `delivery-steps.js`, `delivery-hosted.js`), for
  example `parked`, `ready`, `ci-failed`, `authorize`, `complete` or
  `closed`. Nothing in run state names who launched the run or who should
  hear about it.
- **Stop hook today.** `stop.js` blocks a goal run's turn from ending while
  `goal.terminal` is null, with a stall valve after 3 blocks without a new
  event. It never blocks a non-goal run.
- **Warren dispatch today.** `buildWorkloadRequest` (`warren-api.js:122`)
  sends `modelOverride` (#246) and carries `workflowId` only inside
  `metadata.gatereeve`. Warren's `POST /runs` reads a top-level `workflowId`
  and `coordinatorId` (warren#23, warren#28); older Warren ignores unknown
  keys. Warren's run projection for operators carries `workflowId`
  (`null` when untagged) and `coordinatorId`; Warren before warren#28 has no
  `workflowId` key on a run.
- **Warren steers.** `GET /runs/:id/steers` returns
  `{steers: [{id, runId, sentAt, principal, sender, kind, kindSource, body,
  questionId, workflowId, runCoordinatorId, runWorkflowId, priority,
  disposition, messageId, grantQuestionId}]}`. Warren delivers `answer` and
  `guidance` through the inbox, refuses every `scope-change` (filing a grant
  request) and does not judge content. Built-in harnesses are spawn-only, so a
  steer reaches a GateReeve workload only when sent before the workload
  spawned; it is folded into the agent's prompt as a header line
  (`[steer stc_… · kind: … · from: …]`), a fixed rule line and the body.
- **Model (warren#7).** #246 merged as `0e533de7`: the operator grant takes an
  optional `model`, the host policy file an optional `model`, the default is
  `claude-opus-5-5` (`resolveDispatchModel`), new admissions pin it, replays
  keep the admitted model, bootstrap carries it and every workload request
  sends it as `modelOverride`.

## Entries

### 1 — Is the GateReeve side of warren#7 still open?

**Question:** #219 still shows warren#7's GateReeve side unchecked. What is
left to build?
**Answer:** Nothing. #246 (`0e533de7`) implemented exactly what the issue and
Trent's 2026-12-06 decision ask: the dispatch request carries the model
(`modelOverride`), the grant can name one (`model`), Opus 5.5 is the default,
and the admission pins it so a later policy edit cannot change a running
workflow. The #219 checkbox was not updated when #246 merged.
**Answered by:** agent
**Options:** (a) re-implement or extend the model path; (b) verify it on the
current head with a receipt and record it as delivered by #246; (c) split it
out as a separate issue.
**Reversibility:** fully reversible; no code changes.
**Decision:** (b). This feature changes no model code. Its evidence proves the
current head still pins and sends the model (the existing #246 suites run in
Verification), and the issue comments name #246 as the delivering PR. Nothing
is split out.

### 2 — Where does the report target live, and how is it set?

**Question:** `run.start` takes an optional report target. Runs that already
exist (including manager-launched ones) also need one. Where is it recorded?
**Answer:** `run.start` accepts `report: {target, title?}` and records it in
`STARTED`. A new operation `report.target` sets, replaces or clears it on an
existing run (`REPORT_TARGET_SET`), so a run started earlier or started by
the human can still report. The target is routing, not authority: either
actor may set it, and it changes no gate.
**Answered by:** agent
**Options:** (a) `run.start` only; (b) `run.start` plus `report.target`;
(c) a workspace configuration key.
**Reversibility:** reversible; a later run can ignore the field.
**Decision:** (b). A workspace configuration key was rejected because the
target belongs to one run, not to every run of a workspace.

### 3 — Target syntax

**Question:** What target strings are valid?
**Answer:** `t3:<threadId>` where the thread ID is 1 to 200 characters of
letters, digits, `:`, `.`, `_` and `-` (T3 thread IDs such as
`mcp:launch:<hex>` and UUIDs fit), and `warren:<coordinatorId>` where the ID
is Warren's `crd_` plus 12 characters of its base32 alphabet
(`0-9a-hjkmnp-tv-z`). The optional `title` is 1 to 120 characters without
control characters. Anything else is refused before anything is written.
**Answered by:** agent
**Options:** free text; a strict grammar per kind.
**Reversibility:** reversible; widening the grammar later is compatible.
**Decision:** strict grammar per kind, failing closed.

### 4 — Which states produce a report, and how is each identified?

**Question:** The issue lists ready-pr, terminal/done, merged, a park or
question needing the human, failed, and blocked on an external dependency.
How does each map to recorded state, and when is a report "the same" one?
**Answer:** Each report state comes from recorded state only, with a key that
names the exact occurrence, so a new occurrence is reported again and a
repeated status read is not:
- `done`: the completion milestone recorded, or the run closed by an outside
  merge. Key: the completion or closure event.
- `merged`: every repository of the FEATURE candidate integrated, completion
  not yet recorded. Key: the candidate.
- `parked`: a recorded `goal.park`. Key: the park event.
- `blocked`: a recorded external merge blocker, a delegation hand-back, a
  paused run, or a delivery step `unsupported`. Key: the blocking record.
- `failed`: hosted CI failed on the exact candidate head (step `ci-failed`).
  Key: the candidate.
- `ready-pr`: `goal.terminal` is `ready-pr`, or a non-goal FEATURE whose
  published PR waits for the human's merge authorization (step
  `authorize`). Key: the candidate and its published head.
- `question`: a recorded `decision.ask` not yet followed by a human decision
  of that kind, or a delivery step whose actor is the human (acceptance,
  stay-light, follow-ups). Key: the ask event, or the step and candidate.
When several hold, the first in that order is the one reported.
**Answered by:** agent
**Options:** (a) report every transition; (b) report only the listed states,
keyed by occurrence, one at a time; (c) let the agent choose when to report.
**Reversibility:** reversible; the mapping is one module.
**Decision:** (b). `failed` is the only failure GateReeve records on its own
(hosted CI on the exact head); other failures surface as park or blocked.
(c) contradicts the issue: GateReeve owns when a report is due.

### 5 — How does `next` include the report step?

**Question:** `next` already names one delivery step. How does a report fit?
**Answer:** `delivery.report` always describes the current report state (or
null). When a report is due and must be sent by the agent (a `t3:` target and
no `REPORTED` event for its key), `delivery.next` becomes a `report` step that
carries the prewritten message, the send instruction and the exact
`report.record` input, and keeps the step it displaced as `then`. Once
recorded, `next` returns to the displaced step.
**Answered by:** agent
**Options:** (a) a separate field only; (b) replace `next` while due, keeping
the displaced step; (c) append to every step's label.
**Reversibility:** reversible.
**Decision:** (b), so an agent following `next` sends the report first and
loses nothing.

### 6 — Message format

**Question:** What does the prewritten message say?
**Answer:** Five parts, matching the manager's reporting rule: the title
(the target's `title`, else the feature ID); `STATE: <state>`; one or two
summary lines from the recorded state (for example the park blockers or the
CI failure); `NEEDS: <exact decision or action, or "nothing">`; and the PR URL
and head SHA when a PR is recorded (`PR: none recorded` otherwise). The URL is
built from the configured remote's GitHub owner/repository and the recorded
PR number. No local paths, host names or secrets are included.
**Answered by:** agent
**Options:** free-form; a fixed five-part format.
**Reversibility:** reversible.
**Decision:** fixed five-part format.

### 7 — How is a sent report recorded?

**Question:** What makes a missing report visible?
**Answer:** `report.record {key}` appends `REPORTED {key, state, target,
messageDigest}`. It is refused unless the run has a `t3:` target and the key
is the currently due report's key, so the record can only confirm the report
GateReeve asked for. A replay with the same operation ID is idempotent. A due
report without a `REPORTED` event stays visible in `status` and in `next`.
**Answered by:** agent
**Options:** record any key; record only the due key.
**Reversibility:** reversible.
**Decision:** only the due key, failing closed on anything else.

### 8 — What does the step do for a `warren:` target?

**Question:** The issue says that for a Warren target the step only confirms
Warren holds the state. How is that confirmed, and is anything recorded?
**Answer:** Nothing is sent and nothing is recorded: a managed workload must
not append events after its handoff (host qualification requires the handoff
to be the last event). Warren holds the state when the run is bound to a
Warren admission (`WARREN_ADMITTED`) whose coordinator is the target's
coordinator. Then `delivery.report` says `held: true` and tells the reader the
coordinator reads `warren runs --parent` and `warren wait --parent`; `next` is
not displaced. For that to be true, GateReeve's dispatch must tag every
workload with the coordinator (entry 10) and the bind must record it. Before
the run is bound (the human's local preparation), `delivery.report` says
`held: false` and explains that Warren holds the state only after dispatch.
**Answered by:** agent
**Options:** (a) record a confirmation event; (b) derive "held" from the
recorded binding and dispatch tag, record nothing; (c) query Warren from the
workload.
**Reversibility:** reversible.
**Decision:** (b). (c) is impossible: the workload has no Warren credential.

### 9 — Backstop for a missed report

**Question:** Trent agreed to #264 "with backstop". What stops an agent from
ending without sending a due report?
**Answer:** The Stop hook also blocks while a `t3:` report is due, in any
autonomy, naming the message and the `report.record` command. The existing
stall valve (3 blocks with no new event) still admits the stop, so a stuck
agent cannot loop; recording the report is a new event and clears the block.
The manager's own polling remains its own backstop.
**Answered by:** agent
**Options:** (a) no hook; (b) block only goal runs; (c) block any run with a
due `t3:` report, with the stall valve.
**Reversibility:** reversible.
**Decision:** (c). A run without a report target is never affected.

### 10 — Dispatch tags: `workflowId` and `coordinatorId`

**Question:** How does the dispatch pass the tags Warren's steer, workflow and
coordinator views use?
**Answer:** Every workload request sends `workflowId: admission.workflowId`
top-level (Warren requires at most 200 characters without control
characters; GateReeve's are `wf-` plus 32 hex). The coordinator is a
pre-dispatch grant policy: the operator grant may name `coordinatorId`, the
admission pins it (optional, so earlier admissions keep their identity, like
`model`), replays keep the admitted value, bootstrap carries it, the bind
records it, and every workload request sends it. Dispatch refuses (before any
effect) a prepared run whose report target is `t3:` (a workload cannot send
it) or `warren:` naming a different coordinator than the grant. Warren
itself refuses an unknown coordinator (404) or one at its worker limit (409),
before spawning.
**Answered by:** agent
**Options:** (a) workflowId only; (b) workflowId plus coordinatorId from the
grant; (c) coordinatorId read from the run's report target at dispatch.
**Reversibility:** reversible; admissions without the field keep working.
**Decision:** (b), with the run's target checked against the grant. (c) would
make a mutable run field decide a dispatch identity, against #219's rule that
authority decisions are pre-dispatch grant policies.

### 11 — How does GateReeve check steers against the mandate?

**Question:** Warren cannot tell when a `guidance` or `answer` body is really a
scope change. GateReeve has no text classifier either. What checks it?
**Answer:** Three layers, all fail-closed:
1. The workload agent sees each delivered steer in its prompt. The fixed
   bootstrap prompt tells it to record every steer with `steer.assess`
   (steer ID, kind, verbatim body, sender, assessment `in-mandate` or
   `scope-change`, reason) before acting on it, and never to apply a
   scope change.
2. Recorded assessments join the agent decision entries that both
   independent boundary reviewers already assess against the fixed mandate
   (goal runs), with the verbatim body. A guidance steer the agent wrongly
   called in-mandate is a mandate finding.
3. Before authorizing delivery, the host reads `GET /runs/:id/steers` for
   every workload of the workflow and refuses delivery when a delivered
   steer has no assessment with the same ID, kind and body, or when a steer's
   workflow tag names another workflow.
**Answered by:** agent
**Options:** (a) refuse every delivered steer (park on any steer); (b) a
keyword classifier; (c) agent assessment checked by the independent reviewers
and cross-checked by the host against Warren's record; (d) the host passes
Warren's records into the workload at bootstrap so the agent assesses by ID.
**Reversibility:** reversible.
**Decision:** (c). (a) makes guidance useless; (b) is not a real check. (d)
is stronger against a transcription slip but needs new checkpoint-scope
plumbing; it is recorded as a follow-up option, and the host cross-check
already fails closed on any mismatch.

### 12 — What happens to a steer assessed as a scope change?

**Question:** The issue says a mislabeled scope change is refused or turned
into a grant request or park.
**Answer:** A `scope-change` assessment means the agent did not apply it.
The acceptance milestone then misses `steer: <id> asks for a scope change`
until a `goal.park` recorded after the assessment has been cleared by the
human's `run.continue`, and `next` names the park step. In a managed workload
the park reaches Warren's questions inbox through the existing host path, so
the human's answer is the grant decision; a real grant still needs a human
mandate change, which the agent cannot make.
**Answered by:** agent
**Options:** refuse silently; park for a grant.
**Reversibility:** reversible.
**Decision:** park for a grant. `steer.assess` is accepted only in goal runs
(every Warren-managed run is one).

### 13 — What exactly does the host check, and when?

**Question:** Which steers, which comparisons, and what if Warren predates
steering?
**Answer:** In `qualifyLiveWarrenDelivery`, before any delivery intent is
reserved:
- For each workload run of the workflow, read the run. A run without a
  `workflowId` key comes from a Warren that predates steering, so it cannot
  have steers: skip it. Otherwise the run's `workflowId` must be null (a
  workload dispatched before this change) or this workflow's ID.
- Read its steers; a read failure refuses delivery.
- A steer whose own or run workflow tag names another workflow refuses
  delivery.
- A `delivered` `answer` or `guidance` steer needs a recorded assessment with
  the same ID and kind and the same body (compared after trimming trailing
  whitespace). `refused` and `failed` steers delivered nothing and need none.
The refusal goes through the existing failure path (the coordinator records
the blocker and hands back), so nothing is delivered on a mismatch.
**Answered by:** agent
**Options:** check only the last workload; check every workload of the
workflow.
**Reversibility:** reversible.
**Decision:** every workload, because a steer folded into an earlier workload
may have shaped the delivered work.

### 14 — Split anything out?

**Question:** Should any of the three be split into its own PR?
**Answer:** No. warren#7's GateReeve side needs no code (entry 1). #264's
Warren target needs the dispatch coordinator tag, which shares the admission,
bootstrap and request changes with #267's workflow tag, so splitting would
make two PRs edit the same lines.
**Answered by:** agent
**Options:** one PR; split #267 item 1; split #264.
**Reversibility:** reversible before implementation.
**Decision:** one PR.

### 15 — What stays out of scope?

**Question:** What does this feature not do?
**Answer:** No Warren change (the receiving coordinator skill is warren#32);
no T3 tool call from GateReeve (it only prints the message and the target);
no release conductor or script change (#265, #271, #272); no review
publishing or code-health path change (#208, #207); no merge, release,
deploy, Playpen or remote-host change. Telemetry for reports is not added.
**Answered by:** agent
**Options:** n/a.
**Reversibility:** n/a.
**Decision:** as stated.

## Design review round 1 (Codex, FAIL) and the answers

The first independent design review (Codex `gpt-6-sol`, high) failed with five
findings. Each entry below answers one and supersedes the earlier entry it
names.

### 16 — Steers and review publishing (review F1)

**Question:** The design said steer assessments are listed by
`review.publish`, but the mandate keeps review publishing out of scope.
**Answer:** `publication.js` is not changed. Steer assessments join the agent
decision entries that the planning and boundary reviewers receive and that the
goal-ready record binds (through a helper in `goal.js` used by the review,
delegation, goal-status and Warren finalization paths), but the published PR
summary keeps listing only the document entries it lists today.
**Answered by:** agent
**Options:** change publication to list steers; leave publication unchanged.
**Reversibility:** reversible; publication can list them in a later feature.
**Decision:** leave publication unchanged. Supersedes the `review.publish`
part of entries 11 and the design.

### 17 — When is a steer independently checked? (review F2)

**Question:** A steer arriving after planning review is assessed by the agent;
what independent check happens before its effect is delivered?
**Answer:** Three facts make the independent check precede delivery. (1) A
steer reaches a workload only at spawn, so its record is in place before the
agent starts work (entry 18). (2) A new assessment changes the agent decision
entries, which every boundary review binds; reviews recorded before it no
longer match, so acceptance (and therefore the Warren handoff and host
delivery) needs a new paired boundary review that assesses the assessment
against the mandate, with the verbatim body. (3) Reviewers judge the
candidate's actual diff against the mandate whatever the steer's label, so
scope-widening work is a mandate finding even if mislabelled.
**Answered by:** agent
**Options:** rely on the host text match; require the boundary reviews to be
current with every assessment.
**Reversibility:** reversible.
**Decision:** require it, and state it in the design and spec.

### 18 — Self-healing instead of transcription (review F5)

**Question:** A mistranscribed steer made the host refuse delivery and hand
back, with no self-heal path.
**Answer:** Option (d) of entry 11 is adopted. When the host connects a
workload it reads that run's steers from Warren and passes them in the
bootstrap scope (the trusted host channel that already carries park answers).
The bootstrap records them with a managed-only operation (`STEERS_OBSERVED`).
`steer.assess` then takes only the steer ID, the assessment and the reason;
kind, sender and body come from the host's record, so nothing is
transcribed. Until every observed delivered `answer` or `guidance` steer is
assessed, the acceptance milestone misses it and `next` names the assessment,
so the run heals itself inside the workload. The host check at delivery
compares Warren's current records with the observed records and assessments
(same ID, kind and body) and still fails closed on any difference.
**Answered by:** agent
**Options:** keep agent transcription; host-observed records at bootstrap.
**Reversibility:** reversible.
**Decision:** host-observed records. Supersedes the transcription parts of
entries 11 and 13.

### 19 — Reports per recipient (review F3)

**Question:** After the target changes, a report already sent to the old
target suppressed the report to the new one.
**Answer:** A report is due when no `REPORTED` event has the same key and the
same target.
**Answered by:** agent
**Options:** key only; key and target.
**Reversibility:** reversible.
**Decision:** key and target. Supersedes the "due" rule of entries 5 and 7.

### 20 — Every holding report state is due (review F4)

**Question:** Choosing one report by precedence could hide another state for
good, for example `merged` behind `done` after an outside merge.
**Answer:** Every report state that currently holds is due until reported to
the current target. `delivery.report` lists them all; `next` presents the
first due one in a fixed order (`blocked`, `failed`, `parked`, `question`,
`ready-pr`, `merged`, `done`) and the next appears once it is recorded.
**Answered by:** agent
**Options:** one state by precedence; all holding states.
**Reversibility:** reversible.
**Decision:** all holding states. Supersedes the precedence rule of entry 4.

## Design review round 2 (Codex, FAIL) and the answers

### 21 — The Warren report step (review round 2 F1)

**Question:** For a `warren:` target `next` carried no report step, even when
Warren did not hold the state.
**Answer:** `next` carries the report for every target. For a `warren:`
target that Warren holds, the current step gains a `report` field (state,
key, message, `held: true`, `action: "none"`) confirming Warren holds the
state; nothing is displaced, sent or recorded. When Warren does not hold it
(the run is not bound by a coordinator-tagged dispatch), `next` fails closed:
it becomes a `report` step whose resolution is `report.target` (name a `t3:`
target or clear the target), with the displaced step as `then`. A run that is
not bound may still change its target, so the step is always resolvable.
**Answered by:** agent
**Options:** informational only; a confirming field when held and a
blocking retarget step when not held.
**Reversibility:** reversible.
**Decision:** the latter. Supersedes the `next` part of entry 8.

### 22 — Proving Warren accepted the coordinator tag (review round 2 F2)

**Question:** An older Warren ignores an unknown `coordinatorId`, so a local
binding alone cannot prove Warren holds the run for that coordinator.
**Answer:** When the admission names a coordinator, every dispatch (initial
and continuation) refuses before any effect unless `GET /instance`
advertises `capabilities.coordinators: true` and `GET /coordinators/:id`
returns that coordinator. After the POST, the response run must carry the
same `coordinatorId` (and, when it has a `workflowId` key, the same workflow
ID); otherwise the dispatch is treated as a mismatched response, reconciled
and never retried. The binding records the coordinator only from an admission
whose dispatches are verified this way, so `held` rests on Warren's own
acknowledgement.
**Answered by:** agent
**Options:** trust the request; verify capability, coordinator and response.
**Reversibility:** reversible.
**Decision:** verify.

## Design review round 3 (Codex, FAIL; mandate PASS) and the answer

### 23 — A `warren:` target before dispatch (review round 3 F1)

**Question:** Before dispatch an unbound `warren:` run was blocked by a report
step whose only resolutions removed the target, and after binding the target
could not be restored.
**Answer:** Before the run is bound, Warren does not hold its state, so a
holding report for a `warren:` target is due exactly like a `t3:` one: `next`
becomes a `report` step telling the agent to deliver the message to that
coordinator's session itself (the human preparing the run is present at this
stage), then record it with `report.record`. Retargeting stays possible but
is never required, so the target survives to dispatch. Once the run is bound
by a dispatch naming that coordinator, Warren holds its state, nothing is due
and `next` only carries the confirming `report` field. `report.record` is
therefore allowed for a `warren:` target while the run is not bound, and
refused once it is.
**Answered by:** agent
**Options:** block until retarget; agent delivers and records before binding.
**Reversibility:** reversible.
**Decision:** agent delivers and records before binding. Supersedes the
"not held" part of entry 21.

## Design review round 4 (Codex, FAIL) and the answer

### 24 — A `warren:` report only confirms (review round 4 F1)

**Question:** Entry 23 had the agent deliver a `warren:` report itself before
dispatch, but the mandate says a Warren-target step only confirms that Warren
holds the state. Rounds 2 to 4 together ask for three things: `next` always
carries the Warren report (round 2), it never blocks with only
target-removing resolutions (round 3), and it never sends (round 4).
**Answer:** All three hold with this shape. For a `warren:` target nothing is
ever sent or recorded, and `report.record` refuses it. `next` always carries
the holding reports in a `report` field on its current step (the step is not
displaced):
- after a dispatch naming the coordinator binds the run (Warren acknowledged
  the tag, entry 22), the field confirms `held: true` and names
  `warren runs --parent` and `warren wait --parent`;
- before dispatch, the field states `held: false` and why. The run is the
  human-attended local preparation that a coordinator has not dispatched yet,
  so there is no coordinator watching it and nothing to deliver; Warren holds
  its state from the dispatch on, and dispatch refuses a target that names
  another coordinator than the grant (entry 10).
- A bound run whose binding does not name the target's coordinator cannot be
  produced by the dispatch checks; if one is ever observed, `next` fails
  closed with a `report` step that stops for the human (`actor: human`),
  because neither the target nor the binding may be changed in a bound run.
**Answered by:** agent
**Options:** agent delivers before dispatch (refused by the mandate); block
until retargeted (refused in round 3); confirmation field before and after
dispatch, failing closed only on an impossible mismatch.
**Reversibility:** reversible.
**Decision:** the confirmation field. Supersedes entry 23 and the "not held"
part of entry 21. `report.record` applies only to `t3:` targets again.
