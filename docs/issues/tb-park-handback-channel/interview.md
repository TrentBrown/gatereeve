# Interview: park handback channel (#219, P1)

Design interview for how an autonomous GateReeve-on-Warren run that parks reaches the human, and how the human's answer resumes it. Closely related to policies decided in advance in the dispatch grant.

Settled from the code before the interview:
- A Warren-mode park ends the workload and keeps a checkpoint.
- Resumption is a human grant (today `gatereeve warren extend` + `continue`).
- Warren run states are queued, running, succeeded, failed and cancelled only.

## D1 — Design target: rare exception path, kept open to two-way traffic

**Question:** Build the channel for (a) a rare exception path, where grant policies absorb authority questions and parks are genuine surprises, or (b) normal two-way traffic with frequent, uniform decisions?

**Answer:** Push firmly toward (a) and start there because it's simpler. Be able to handle (b) traffic if it turns up. Let early (b)-style parks show which grant policies, optimizations or configuration (a) needs. Optimize as failures appear rather than building (b) up front.

**Answered by:** human

**Decision:** Build for (a). Two things keep (b) open cheaply:
1. Every park carries a **structured record**: question, options, recommended default, and what each answer authorizes. It is rendered as text in v1, but it is machine-readable, so later structured or quick replies need no redesign.
2. Park **reasons are classified and counted**, so the data, not impressions, decides when to invest in (b) or in more grant policies.

Revisit trigger: to be set (Q2).

## D2 — Park-rate targets and revisit triggers

**Question:** What signal, at what value, says (a) has failed and investment should shift?

**Answer:** One park in ten runs would be very pleasing. Half the runs parking is faulty. Around 75% of runs finishing without a park might be bearable, but would need improvement soon.

**Answered by:** human (numbers structured by agent, confirmed in the following turn)

**Decision:**
- **Park rate** = share of runs with at least one park, over the last 10 runs (last 20 once there are enough):
  - **Target** ≤10%.
  - **Bearable** ≤25%: work to improve starts.
  - **Faulty** ≥50%: stop scaling up runs and fix first.
- **Repeat trigger:** any park reason seen 3 or more times gets an explicit disposition: a grant policy, a GateReeve fix, or "genuine judgment, keep." It must not stay unaddressed.
- **Trigger for (b):** only when parks remain above bearable *after* the repeat dispositions **and** the remaining parks are genuine judgment calls. Faster answering is the last resort, not the first.
- **Counted separately:** GateReeve false blocks (bugs) versus genuine parks, and crashes or failures versus parks. Each needs a different fix.
- **Baseline before Warren:** measure the current park rate of goal runs in T3 from existing telemetry (the park-reason analysis item in #219), so we start from a number.

## D3 — Where a park reaches the human

**Question:** GitHub only, GitHub plus a phone push, or the Warren console?

**Answer:** GitHub plus a phone push; the console later.

**Answered by:** human

**Decision:**
- **The GitHub comment is the record.** It goes on the issue, or on the PR once one exists, @-mentioning the human, and renders the structured park record (D1).
- **A phone push is the interrupt:** a short summary plus a link to the comment. Which push service is still open.
- **A "needs input" view in the Warren console is deferred.** It needs a Warren core change, which the program allows only for a demonstrated missing contract.

## D4 — Push channel

**Question:** Which push service carries the interrupt (D3)?

**Answer:** Use the existing Slack DM already used for fleet notifications (https://qualityprocess.slack.com/archives/D0BSVK8HGAY) to start with. Its name isn't ideal.

**Answered by:** human

**Decision:**
- Park pushes go as Slack DMs through the existing Daily Brief bot, the same one Fleet uses. On Playpen, `SLACK_BOT_TOKEN` and `SLACK_TARGET_USER_ID` are already in Dagu's private environment (`fleet/docs/fleet.md:619`).
- Like Fleet, a Slack delivery failure is reported but never changes the run's state.
- Renaming the bot or channel, or creating a dedicated app, is deferred, as Fleet deferred it.

## D5 — What notices a park

**Question:** Today `coordinate`/`observe` are foreground commands with a time limit (default 30 minutes; `cli/src/commands/warren.js:54-71`), so a park after they stop notifies no one. What should notice: an always-on coordinator service, a scheduled sweep, or Warren pushing events?

**Answer:** A scheduled sweep for v1, using Dagu.

**Answered by:** human

**Decision:**
- A Dagu job on Playpen runs a new one-shot `gatereeve warren sweep` every few minutes over all active workflows.
- For each newly observed park it posts the GitHub comment exactly once and sends the Slack DM. Idempotency comes from a notification record in the durable lifecycle ledger.
- It also restarts `coordinate` for any workflow whose controller has died, so the sweep is the reliable layer and `coordinate` needn't run forever.
- The sweep is the only thing that posts park notifications, so no park is reported twice.
- A delay of a few minutes is acceptable: parks wait hours for a human anyway.
- Deferred: an always-on coordinator service, and Warren pushing events or webhooks.

## D6 — Where the human answers: a Warren questions inbox, in v1

**Question:** How does the human answer a park? CLI on the host, a T3 thread, a GitHub comment command, or the Warren fork's console? If Warren, in v1 or v2?

**Answer:** Authority isn't a concern for now: every host is on the human's Tailscale network. Bite the bullet and add a Warren questions inbox in v1, provided answering in the inbox closes the loop.

**Answered by:** human

**Decision:**
- **Warren gains a generic questions inbox, not a run state.**
  - An external controller posts a structured question (D1 record) against a project and its last run.
  - The run stays terminal. The question is open, then answered or withdrawn.
  - The console shows a "Needs input" list, and the human picks an option and/or adds a note.
  - The controller reads the answer back through the authenticated API.
  - It is GateReeve-agnostic, so it qualifies as a demonstrated missing contract. An extension is preferred over core if Warren's extension seam supports it.
  - Warren's old paused state (running → paused → running) is not revived: a GateReeve park ends the workload.
- **The loop:** the run parks, the sweep (D5) posts the question to the inbox, a GitHub comment as the record, and a Slack DM linking to the question's console page. The human answers in the console. The next sweep reads the answer, builds the grant from the selected option, dispatches the continuation, and closes the question with a link to the new run.
- **Authority for v1:** reaching and signing in to Warren over the tailnet counts as the human. The answer's provenance is recorded in the grant: Warren question ID, answer ID and timestamp.
- The `gatereeve warren answer` CLI stays as the fallback, and T3 can reach it.

## D7 — What answers the inbox accepts

**Question:** Should the inbox handle (a) choosing an option, (b) giving direction, (c) changing requirements, (d) stopping? Where's the line for (c)?

**Answer:** Full range, including amendments of any size, with safeguards. The human asked what the problem with unrestricted (c) was. The agent's concerns were quality risks: ambiguity with no one to ask, the human not seeing the amended text, and large ripple effects. All of them are bounded by the run ending at an unmerged PR the human reviews, so the worst case is wasted work, not merged bad code.

**Answered by:** human

**Decision:** All four answer kinds are supported in v1. Safeguards for amendments:
1. The note is recorded word for word as a human `amend` decision, bound to the Warren question and answer IDs. Existing amendment machinery re-pins the changed documents.
2. The continuation restates the amendment as a spec diff and shows it in the GitHub record comment and in the PR explainer ("requirements changed mid-run by human answer").
3. The continuation first checks that the amendment is clear enough to act on. If not, it parks with a specific clarifying question that has options, rather than guessing.

"Handle in T3" stays available as a human choice, not an imposed limit.

## D8 — Unanswered questions

**Question:** What happens while a park goes unanswered for hours or weeks?

**Answer:** A daily digest is fine; keep retained state indefinitely.

**Answered by:** human (agent proposal confirmed)

**Decision:**
- No expiry and no automatic cancellation. A park waits until it is answered or withdrawn.
- The initial Slack DM per park, then one daily digest DM listing open questions older than 24 hours, oldest first, with their ages. No repeated pings per question.
- On a late answer, the continuation first catches up with target drift (existing `continue-target` handling), then acts on the answer. Being stale is not itself a reason to park.
- Withdrawal from the inbox is explicit. It cancels the workflow, and retained state is freed only after harvest.
- Retained checkpoint, store and source for open parks are kept indefinitely on Playpen.
- The inbox shows each open question's age.

## D9 — Grant policies: minimal policy file now, learned from parks later

**Question:** Should answering a park also teach future runs (an "apply to future runs" checkbox writing standing policies), and should the grant-policy format be designed inside this feature?

**Answer:** The middle path. Include a minimal policy file, edited by hand. Instead of the checkbox, the human suggested showing a fragment that could be pasted into the policy file by hand.

**Answered by:** human (the snippet idea is the human's)

**Decision:**
- **A minimal host-side policy file in v1.** It covers only kinds already known to be needed: continuation allowance, code-health opt-out (from #216 option B), CI remedy policy (already exists ad hoc as `--ci-remedy-policy`), and accepting the risk on low-severity follow-ups. Dispatch reads it into the grant. It is edited by hand; the CLI may validate it.
- **Instead of an "apply to future runs" checkbox,** every answered *authority* question shows a **ready-to-paste policy snippet** that would have pre-authorized that answer. It appears on the question's console page after answering and in the GitHub record comment. Amendments and direction get no snippet, since they're specific to one feature.
- **Why:** the console never writes policy, so the human stays in control and reviews every rule. Nothing new needs authorizing. And the snippets show which answers repeat, which feeds D2's repeat trigger, with no extra mechanism.
- **Deferred to when data supports it:** writing policies from the console, and new policy kinds beyond the four.

## Closing summary (2026-12-04)

**Solid:**
- Built for rare parks, with measured triggers for change (D1, D2).
- The loop: a Dagu sweep notices parks; a GitHub record comment plus a Slack DM tell the human; the human answers in a Warren questions inbox; the sweep resumes the run (D3–D6).
- The full range of answers, with amendment safeguards (D7).
- No expiry, a daily digest, and retained state kept indefinitely (D8).
- A minimal hand-edited policy file plus paste-ready snippets (D9).

**Shaky:**
- Park-rate targets are guesses until a T3 goal-run baseline exists (D2).
- The free-text amendment path's quality depends on the agent recognising ambiguity (D7, safeguard 3).
- v1 authority is "can reach Warren over the tailnet" (D6). That holds only while every host and user is private.

**Unresolved (design or spec level, answerable from code):**
1. Whether Warren's extension seam can host the inbox. A first look found no general loader or UI hook, so it is likely a small core addition in the fork.
2. The park-reason taxonomy and who assigns it, the agent or the sweep.
3. The policy file's location, format and validation, and how dispatch merges it into the grant.

**Meta:** this interview ran outside a GateReeve run, in the #219 coordinating thread. Register it in a run (run.start, then design approval via `human.decide approve-design`) when the feature's own thread starts.
