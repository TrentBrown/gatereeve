---
name: goal
description: "Grant a GateReeve goal run: unattended work from the grant to a ready, unmerged pull request without asking the human. Use when the user says goal mode, run this as a goal, take this to a PR without asking me, or asks GateReeve to use /goal; also to raise an existing run to goal autonomy, including after a human-led interview."
---

# Goal run

Resolve `<plugin-root>` as the parent of `skills/` from this file's real path.
Read `<plugin-root>/resources/PROTOCOL.md` (Goal autonomy) and use the current
adapter for every state change.

Goal autonomy (`autonomy: goal`) carries exactly `mandated` authority. It adds
attendance rules: the human is not watching, so the run never asks, records
every choice it makes on the human's behalf, and keeps going until `status`
reports `goal.terminal` as `ready-pr` or `parked`.

The harness's own `/goal` command only arms the harness loop. This skill also
grants the GateReeve authority and records the mandate.

## 1. Collect the grant while the human is present

The grant is the last attended moment. Take from the human's own words:

- the **goal** (objective) and any **constraints**, recorded verbatim as the
  fixed `mandate: {goal, constraints}`;
- **rigor**: `full` unless the human said light.

Then check every prerequisite **before writing anything**, and report the
first failure to the human immediately:

1. The release branch is observed as protected (`status` `branches`; the
   grant is refused otherwise).
2. A usable workspace configuration exists, or the human's grant covers
   writing or replacing it for this feature.
3. Two review providers are available for the paired boundary review. A
   missing second provider would only become a park later, so say so now.
4. The repository is set up for acceptance. Run
   `node <plugin-root>/resources/protocol/grant-check.js --cwd <repository>`
   and present **every** gap in its report at once, with its remedies, grant
   options and snippets (exit 1 means a gap blocks). Record the human's answer
   to each blocking gap in the grant:
   - code health: fix the setup first, or opt out with the report's
     `run.start` `codeHealth` fragment (the human's own words as authority);
   - hosted CI: fix the setup first, or add the human's acceptance of local
     CI to the mandate constraints, verbatim.

   Mention non-blocking gaps and warnings too. Before a goal thread launches
   work in another repository, run the same check there and settle its gaps
   while the human is present; never grant that run with a blocking gap
   unanswered.

## 2a. New grant (no current run)

1. Fetch and create a topic branch from the fresh default branch
   (`<prefix><feature>`).
2. `run.start` with the rigor choice and the human's observed instruction as
   authority, writing or replacing the workspace configuration under that
   authority (`workspace: {replace: true, authority}` when another feature is
   configured), and the human's code-health opt-out, if they chose it, as
   `codeHealth: {optOut: true, authority}`.
3. `run.set-dial` `{dial: autonomy, value: goal, actor: human, runId,
   authority, reason, mandate}`.

## 2b. Raise (an existing run, including after a human-led interview)

Record only `run.set-dial autonomy goal` with the mandate and the named
`runId`. Create no branch, change no rigor, and continue from the run's current
phase. The raise never re-pins `interview.md`: if the record changed since its
last approval, an amendment must pin it before milestones pass.

## 3. Arm persistence

- Where the harness offers a native goal tool, arm it with the exact
  `goal.condition` text from `status`: Claude Code `set_goal`, Codex
  `create_goal`. The human's own words stated the goal, so no confirmation is
  needed.
- Otherwise, say that the GateReeve Stop hook provides persistence. It blocks
  the turn from ending until `goal.terminal` is set. It admits the stop after 3
  consecutive blocks with no new protocol event.
- After a restart or compaction, check the native goal (`get_goal`) and
  re-arm it if it is missing.

## 4. Work rules until the goal is terminal

- **Never ask.** The question tools are denied in a goal run. Answer each
  question yourself with the most defensible, preferably reversible, option.
  Record it with `Answered by: agent`, the options considered and its
  reversibility: in `interview.md` during planning (grill-me continues the
  numbering), and in `scratchpad.md` afterwards (decision-record
  `--answered-by agent`). These entries are assessed by the planning and
  boundary reviewers and listed on the PR under "Decisions made for you".
- **Planning gates** use `planning.review` and `autonomous-evaluator`
  decisions. Settle a completed negative review only with evidence-backed
  judgment.
- **Testing permission.** The grant covers the test methods needed to prove
  the change, even where project files say to ask first: running the app,
  simulators or devices, browser automation and screenshots. List each method
  used where the delivery procedure publishes the change: the PR description
  in hosted delivery, your final report in a Warren-managed workload (the
  host writes the PR). Rules about *how* to test still apply.
  Production, data deletion and harness or system approval prompts are not
  covered.
- **Review rounds.** Check the scope in `status.rounds` before each repair.
  GateReeve records `ROUND_CONTINUATION` before rounds 6–10 and continues
  when the last complete review has fewer open blocking findings or none.
  If incomplete from round 5, recover that same revision within the attempt
  budget before changing source. Park on persistent incompleteness, flat
  positive or rising counts, or after 10 when further work is needed.
  When a human resumes a parked run for repairs, follow that instruction
  once. Check `review-repair` guidance and verify the revised work. Do not
  park again for the same pause or treat resumption as review permission.
  Stop at the limit of the human instruction. A `review-rounds` continue
  permits one next round. Recheck policy
  afterwards. Rounds 11 and 12 each require a separate decision. At 12
  only bounded completion of an unfinished same-revision review is allowed.
  A clean final result may qualify normally. If blocked or out of attempts,
  preserve branch, findings and evidence. Park before another fix, CI repair
  or review. Include recent completion, blocker counts, risks and the scope
  prompt to stop, split or redesign. Do not reset through a new run, changed
  autonomy or amendment. Only a human can authorize genuinely new work.
  For a scope prompt with `pair`, refresh the subject after parking and
  explain that approval permanently excludes older clients. Confirm all
  clients support `pair-continuity/1` first. Keep the operation ID
  and inputs for `review.execute`. Verify before seeking the decision.
  Before reservation, `verificationRefresh` permits the equivalent local
  rerun under the disclosed policy. A `prompt.pair.replaces` instead needs a
  fresh human instruction on the new subject to withdraw and replace the
  unused approval. Keep the original scope and counts. Omit stale explicit
  proof. One start spends both reviewer slots.
  Keep agent-authored decisions and verification evidence stable during
  dispatch. Hold supplemental assessments until both reports are published.
  Returning to a prior passing revision cannot clear an unpublished pair.
  Reconnect the same request only to recover saved results. If a result
  is missing, preserve the evidence and park without retrying either slot.
  A published unavailable result can offer `providerRecovery` in the scope.
  For an option explicitly marked `preauthorized`, use `review.recover`
  with its provider, subject and `preauthorized: true` once. This requires
  a native spawn failure and prior consent via the corresponding
  `prompt.startupOptions` subject. Otherwise, only with fresh human
  approval for that provider, round and revision,
  use `review.recover` with the current subject and original review input.
  This spends one extra attempt with a 30-minute timeout. Preserve the peer
  and stop on another failure. Never open a new round to retry an outage.
  Adjudication stays refused from round 6.
- **Spec rows.** A rubric row a boundary reviewer checks may need only
  evidence that exists before acceptance: the PR is open, ready, unmerged, on
  the candidate head and closes the issue. Leave `review.publish`, its
  readback and `goal.terminal ready-pr` to the endpoint, outside the rubric,
  or mark the row `After merge:`; `spec.validate` refuses them otherwise. If
  such a row is found later, amend it in-mandate under autonomous-evaluator
  authority; it is not a park.
- **Deliverables.** A deliverable kept in the feature folder (a report, an
  evidence note) is reviewed source: commit it before preparing the
  candidate. Only the workflow's own records there stay out of the review.
- **Stay active.** While local verification or independent reviews are pending,
  reconnect to the existing job; use `review.progress` or
  `gatereeve review watch --follow` for reviewers. For hosted CI or review bots
  on an existing PR, wait with a PR watcher (for example `watch_pull_request`)
  instead of ending the turn. Do not create an intermediate PR to wait for
  local work.
- **Blockers.** A blocker is a missing second provider, an unprovable check,
  credentials or production access, a needed mandate change, lost
  protection, or a usage limit you can still act on. When one stops you:
  1. advance as far as you can;
  2. open (or keep) the PR (draft or ready), and list every blocker in its description;
  3. record `goal.park` `{pr: {repository, number}, blockers, evidence, question}`.
     `question` is the structured park question (PROTOCOL.md, Park record): the
     question, its `reasonClass`, 1–4 options with their grant fragments, and
     your recommendation. Inside a managed Warren workload, omit `pr`;
  4. pause the native goal (`pause_goal` / `update_goal` blocked);
  5. ask through the harness question tool with the PR link, the blocker and
     your recommended options.

  A human `run.continue` (`gatereeve run continue <file>`) resumes the run and
  keeps it at goal with its authorization. Never clear a park by changing
  autonomy: setting it to supervised drops the implementation authorization.
  Never bypass a protection or change the mandate.

  These blocker and endpoint steps are the hosted delivery procedure. Follow
  the delivery procedure `status`/`next` names (`delivery.procedure`): inside
  a recorded Warren admission (`delivery-warren-managed.md`) the host owns Git
  delivery, so never push or open a PR; at a blocker record `goal.park` without
  `pr` (the host asks the human) and end without claiming delivery, and end after the host acknowledges your
  `warren handoff`.
- **Follow-ups.** In hosted delivery, before publishing the final summary,
  apply the policy defaults to every undecided follow-up (`followup.decide` with
  `select: {status: "undecided"}`, `defaults: true` and
  `authority: {kind: "policy-default"}`): lows accept the risk, mediums and
  pre-existing conditions are filed as issues. An open high follow-up has no
  default: park (PROTOCOL.md, Follow-up records). In a Warren-managed
  workload the host applies the defaults during finalization; do not run
  them yourself, and park without `pr` on an open high before the handoff.
- **Endpoint.** In hosted delivery, stop at a ready, unmerged final PR:
  acceptance qualifies, every follow-up is decided and `review.publish` has
  published the current summary (`delivery.next` reports step `ready`). In a
  Warren-managed workload, end after the host acknowledges your
  `warren handoff`; the host publishes. Do not merge into the
  release branch. That needs the human's per-PR instruction, and deployment
  is separately authorized.
