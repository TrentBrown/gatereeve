# Decision Scratchpad - tb-park-handback-channel

**Feature start:** 2026-12-04

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S0 — Design approval re-bound after the status-line edit

**Answered by:** agent
**Context:** Trent approved `design.md` (sha256:7be8efc2…3eed). Design-gate step 6 then marks the status line approved, which changes the bytes the approval is bound to.
**Decision:** Edit only the status line to `approved (gate passed 2026-12-04)` and record a second `approve-design` against the new hash. It cites the same quoted instruction, and its context states that the status line is the only change.
**Alternatives:** Leave the status line as `draft`. Rejected: the procedure and the feature brief both ask for it to be marked approved.
**Reversibility:** High. Both decisions are retained, and the content is unchanged.

## S1 — The questions inbox is a core addition to the Warren fork, shaped as an ingest surface

**Answered by:** agent
**Context:** The design asked whether Warren's extension seam can host the inbox (Open risks).
**Evidence:**
- Warren `origin/main` 8338d735 has no extension loader, package format or route-registration hook. Extensions are compiled into `lifecycle-bus-wiring.ts` (`docs/design/extensions.md:28-42`).
- The console nav and routes are fixed constants (`src/ui/src/components/console/console-nav.ts:29-47`, `src/ui/src/app.tsx:96-188`).
- Extensions may not store data in Warren tables (`extensions.md:159-160`).
- Warren's own design names an acceptable shape: an "ingest-surface promotion", where core owns a typed table and a POST endpoint and an external producer posts to it (`docs/design/corpus-flywheel.md:309+`). That shape needs a conscious PHILOSOPHY amendment.
**Decision:**
- Add the inbox to Warren core as a generic "questions" ingest surface: a table, API routes, console "Needs input" pages and a capability flag.
- Record it in Warren with a design record plus the PHILOSOPHY amendment the corpus-flywheel section calls for.
- Warren learns nothing about GateReeve. The poster supplies the options, and an answer is `{optionId, note}`.
**Alternatives:**
- (a) A separate controller UI or proxy service. Rejected: a new process to run and secure, which is what D5 avoided.
- (b) Waiting for an extension loader and UI slots. Rejected: unscheduled upstream work much larger than the inbox.
**Reversibility:** Medium. It's a fork-local migration plus routes. Upstream is archived, so divergence costs little.

## S2 — Answer provenance is the Warren operator, not a named user

**Answered by:** agent
**Context:** The design said answer provenance includes the "Warren user". Warren is single-user: every bearer holds `OPERATOR_ACTOR` (`src/server/auth.ts:56-75`), and named tokens are descoped (`ROADMAP.md:104`).
**Decision:** Provenance records the question ID, the answer revision, `answeredAt`, the Warren instance ID and `actor: "operator"`. The D6 v1 trust model is unchanged: reaching Warren over the tailnet counts as the human.
**Alternatives:** Add named identities to Warren first. Rejected: out of scope, and descoped upstream.
**Reversibility:** High. A later identity field is additive.

## S3 — Park-reason taxonomy: five classes, host-assigned with an agent proposal, human-correctable

**Answered by:** agent
**Context:** The design left open who assigns the park reason, the agent or the sweep.
**Decision:**
- **Classes:** `authority`, `judgment`, `clarification`, `external`, `false-block`.
- **The host assigns the class** when it records the park, deterministically from the handback cause (spec table).
- **An agent-raised park** (a `goal.park` question from the workload) carries the agent's proposed class, limited to `authority`, `judgment`, `clarification` or `external`. The host keeps it as `proposedBy: agent`.
- **`false-block` is never assigned at park time.** A GateReeve false block is only known in hindsight, so only the answering human sets it, through an optional reclassification on the answer. The record keeps the original class too.
**Alternatives:**
- (a) The sweep alone classifies. Rejected: it can't see why the agent stopped.
- (b) The agent alone classifies. Rejected: host-originated parks (CI, allowance, delivery) have no agent at that point.
**Reversibility:** High. Classes are data; D2 counting reads them.

## S4 — In-workload parks use `goal.park` with a structured question and no PR

**Answered by:** agent
**Context:**
- Warren workload agents may not open PRs (`warren-controller.js:56`). Today they "report the blocker truthfully and end".
- `goal.park` requires an open PR, so no structured question reaches the host.
- Every core append in a managed workload flushes the checkpoint (`core.js:1519-1521`), so a `PARKED` event reaches the host's checkpoint.
**Decision:**
- `goal.park` takes a required `question` record (the D1 shape) in every goal run.
- Inside a managed Warren workload it takes no `pr`, because the host owns delivery.
- The host reads the latest unresolved `PARKED` event from the workflow's checkpoint and uses its question. Otherwise it builds the question from the handback cause.
**Alternatives:**
- (a) A new `park.ask` operation. Rejected: two park paths to keep consistent.
- (b) Keep `question` optional for T3. Rejected: D1 says every park produces the record.
**Reversibility:** Medium. This is a protocol input change, documented in PROTOCOL.md and the goal skill.

## S5 — Policy file: host-config key, private JSON, snapshotted at dispatch, explicit input wins

**Answered by:** agent
**Context:** The design left open the policy file's location, format, validation and precedence.
**Decision:**
- **Location:** an optional `policyFile` path in the host config. Host config validation is exact-key (`warren-operator.js:47-79`), so the key is added there.
- **Format:** private JSON (mode 0600, one link, under 64 KiB), `schemaVersion: 1`, validated with exact keys. A human `authority` statement in the file is the provenance of every decision it pre-authorizes.
- **Snapshot:** dispatch records the policy's digest and content in the workflow ledger as a separate record. It stays outside the admission identity, because the grant is part of `admissionId` (`warren-lifecycle.js:22-54,105-107`).
- **Edits:** a later edit to the file does not change a dispatched workflow; a fresh dispatch reads the new file.
- **Precedence:** an explicit per-run human input wins for the same kind and scope: the dispatch grant's allowance, `--ci-remedy-policy`, or a recorded opt-out. The policy fills only kinds the per-run input leaves unset. Policy never revokes or narrows an explicit grant.
- **Invalid files:** an invalid policy file fails dispatch and sweep with an error naming the key. It is never partly applied.
**Alternatives:**
- (a) YAML. Rejected: adds a dependency, and the other host files are JSON.
- (b) Merge the policy into the grant bytes. Rejected: that changes the admission identity and breaks replay.
- (c) The policy overrides explicit input. Rejected: the more specific human decision should win.
**Reversibility:** High. The schema is versioned.

## S6 — The fourth policy kind (accept-risk on low follow-ups) adds no key

**Answered by:** agent
**Context:** D9 lists accept-risk for low follow-ups as a policy kind.
**Evidence:**
- Lows already default to accept-risk (`follow-ups.js:53-58`).
- Warren finalize already applies the defaults with `policy-default` authority (`warren-finalize.js:239-249`).
- Follow-up parks come only from open highs (`warren-operator.js:506-509`), which have no default by protocol rule.
**Decision:** The policy file has three keys. The spec records the fourth D9 kind as already satisfied by the built-in default. There's no high-severity policy, because PROTOCOL forbids a default for highs.
**Alternatives:** A redundant `followUps.low: "accept-risk"` key. Rejected: it would do nothing and suggest the default is opt-in.
**Reversibility:** High. A key can be added in a later schema version.

## S7 — One GateReeve run per repository, with the Warren contract owned by this spec

**Answered by:** agent
**Context:** The work spans GateReeve, the Warren fork and Fleet.
- A multi-repository GateReeve workspace needs every repository path relative to the workspace root and unable to escape it (`WORKSPACE-CONTEXT.md`, Workspace resolution).
- This run's workspace root is the GateReeve worktree, already started. The Warren and Fleet clones are siblings outside it.
**Decision:**
- **This run (GateReeve repo)** owns the design, this spec and the cross-repo contract. It is delivered as one GateReeve FEATURE PR.
- **The Warren inbox** is a separate full-rigor GateReeve run in a `tb-park-handback-channel` worktree of the Warren fork. Its spec restates the Warren half of this spec's contract (AC5, checked by R15). It is delivered as one Warren PR.
- **The Fleet Dagu job** is a separate run in Fleet, delivered as one Fleet PR. It follows the GateReeve release that ships `warren sweep`.
- **Cross-repo proof:** this run's Verification includes a contract test of GateReeve's questions client against a real local Warren server built from the Warren PR head.
- **Authority:** each run cites Trent's grant ("I grant you goal autonomy to continue the work"), which covers this feature's work in all three repositories.
**Alternatives:**
- (a) One run with a parent workspace holding all three repositories. Rejected: the run is already rooted in the GateReeve worktree, and moving its feature home would orphan the retained run store.
- (b) Vendor the Dagu template into GateReeve. Rejected: Fleet owns its DAGs and their pinned-text tests.
**Reversibility:** Medium.

## S8 — Sweep launches coordinators detached, and stays bounded

**Answered by:** agent
**Context:** `coordinate` blocks for up to an hour. The sweep runs every few minutes under Dagu with `overlap_policy: skip`.
**Decision:**
- The sweep never waits on a coordinator. To resume or recover, it records the protocol effect (extension, continuation dispatch or cancel), then starts `gatereeve warren coordinate <wf> --recover-controller` as a detached process logging to a private file.
- It skips a workflow whose controller lock has a live owner.
- The sweep's own run is bounded by a time budget (default 240 s).
**Reversibility:** High.

## S9 — Channel retry semantics

**Answered by:** agent
**Decision:**
- **Warren post:** the idempotency key is the park ID, so a retry is safe.
- **GitHub comment:** a hidden marker per park ID is searched before posting, so a retry is safe.
- **Slack DM:** a pending receipt is written before sending. `failed` is retried at most 3 times. `uncertain` is not retried, so the message goes out at most once (Fleet's `SlackNotifier` pattern).
- **Missing Slack environment:** recorded as `not-configured`, with no state change.
**Reversibility:** High.

## S10 — Code-health opt-out is not an answer kind

**Answered by:** agent
**Context:**
- The planning review (F5) found the rubric promised a `code-health-opt-out` answer and snippet without an effect.
- #216 option B (PR #222) makes the opt-out a decision taken before dispatch. That PR also refuses extension grants carrying `codeHealthOptOut` and removes the unwired mid-run path.
**Decision:**
- The policy file's `codeHealthOptOut` is the only automated opt-out, and it is applied before admission.
- A mid-run code-health question gets direction, a remedy or "handle in T3", and no snippet.
**Alternatives:** A mid-run opt-out answer. Rejected: it reverses #216 option B, which the #219 program chose.
**Reversibility:** High.

## S11 — Planning review round 1 dispositions

**Answered by:** agent
**Context:** The Codex planning review of the spec (round 1, FAIL) raised F1–F6.
**Decision:** All six are accepted and fixed in `spec.md`:

| Finding | Fix |
|---|---|
| F1 | At most 4 options per row or agent, at most 8 options in total |
| F2 | Grant-fragment table with exact keys |
| F3 | Fallback answer command in the GitHub comment when the inbox is unavailable |
| F4 | "Amendment recorded" comment posted by the sweep once the checkpoint holds the `amend` |
| F5 | S10 |
| F6 | R18 for the sweep budget and rotation |

**Reversibility:** High.

## S12 — Planning review round 2 dispositions and design amendment C1

**Answered by:** agent
**Context:** The round 2 Codex planning review found F1–F4.
**Decision:**
- **F1** (the spec narrowed the design's snippet rule without an amendment): accepted. Rather than narrowing silently, design Change C1 records the limit and is recorded as an in-mandate `amend` under goal autonomy. It is reviewed by the next planning review.
- **F2:** plan P1 fragment kinds now match the spec table.
- **F3:** fallback provenance is defined (`source: cli`), and duplicate answers are refused.
- **F4:** R2 now covers host-cause rows only.
**Alternatives for F1:** invent a high-follow-up policy key. Rejected: PROTOCOL forbids defaults for highs.
**Reversibility:** High.

## S13 — Planning review round 3 dispositions

**Answered by:** agent
**Decision:** All four findings are accepted and fixed:

| Finding | Fix |
|---|---|
| F1 | R2 now checks the question, context and recommendation fields |
| F2 | The clarity-first prompt instruction and `context.followsQuestion` linkage are testable in R8 |
| F3 | New R19 for the Warren console, with cross-repo evidence from the Warren PR head |
| F4 | The sweep and coordinator read only the dispatch snapshot; only dispatch reads and validates the live file |

**Reversibility:** High.

## S14 — Planning review round 4 dispositions

**Answered by:** agent
**Decision:**
- **F1 (high):** Warren validates note-required options and unknown options at entry (422, the question stays open). The CLI validates the same way. The sweep keeps `answer-rejected` as a defence, with a correction path: withdraw and replace, up to 3 times, then flag "needs T3".
- **F2 (high):** R5 now checks one outcome and one follow-up comment per answer kind.
- **F3 (medium, non-blocking in round 4):** fixed anyway. I-6 now owns R17's live round trip.
**Reversibility:** High.

## S15 — Planning review round 5 dispositions

**Answered by:** agent
**Decision:** Both findings were regressions from the round 4 fixes, and both are fixed:
- **F1:** R5 counts answer outcomes and answer comments separately from the R8 "amendment recorded" pair.
- **F2:** the correction path no longer withdraws an answered question. It appends the rejection as an outcome, which AC5 now accepts in every state, then posts the replacement.
**Reversibility:** High.

## S16 — Planning review round 6 dispositions

**Answered by:** agent
**Decision:** All three findings are valid and fixed:
- **F1 (high):** the human's false-block reclassification is now concrete. Generic Warren `labels` are declared by the poster and ticked by the answerer. GateReeve declares `false-block`, and R20 tests it.
- **F2:** outcomes are idempotent on a key.
- **F3:** the digest includes "needs T3" parks.
**Round 6 status:** this was the sixth spec review, so GateReeve's round policy needs a human `review-rounds` decision (continue or split) before another review can qualify. The goal run parks for it.
**Reversibility:** High.

## S17 — Planning review round 7 dispositions

**Answered by:** agent
**Decision:**
- **F1 (high):** an inbox question is reconciled after a CLI answer: an `answered-elsewhere` outcome, then a controller withdrawal.
- **F3 (high):** the design's secret rule is now an AC8 requirement, tested by R21 with seeded secrets across every surface.
- **F2 (medium, not a regression, so non-blocking in this band):** fixed anyway. R3 checks the normal comment's content.
**Reversibility:** High.

## S18 — Planning review round 8 dispositions

**Answered by:** agent
**Decision:** All four findings are fixed:
- **F1 (high, a regression of S17):** "verbatim" means verbatim after secret redaction, with a digest of the unredacted note in the ledger.
- **F2 (high):** the grant allowance is the initial allowance, and the policy is standing extension authority. Both apply, with explicit arithmetic in R11.
- **F3:** the R2 and R3 fail columns are complete.
- **F4:** the Summary states the C1 snippet scope.
**Reversibility:** High.

## S19 — Planning review round 9 disposition

**Answered by:** agent
**Decision:** F1 (high, a regression of S18) is fixed. Warren and the CLI screen notes, withdrawals and outcomes for secret patterns at entry and refuse them with 422, so Warren never stores a secret-like note. R15 checks this against real Warren.
**Alternatives:** have Warren redact notes on storage. Rejected: the answer would silently change from what the human typed.
**Reversibility:** High.

## S20 — Planning review round 10 dispositions

**Answered by:** agent
**Decision:** All three findings are fixed:
- **F1:** the AC3 label-plus-note rule covers the sweep's own records. The agent's later `amend` uses the note alone (AC4). R5 and R8 now split the same way.
- **F2:** R3 checks the inbox link.
- **F3:** R14 checks the withdrawal's human authority and provenance.
**Reversibility:** High.

## S21 — Planning review round 11 dispositions

**Answered by:** agent
**Decision:** All four findings are fixed:
- **F1:** standalone T3 parks carry the full record, checked in R1.
- **F2:** posting limits are per posted question (`parkId` or `parkId#n`).
- **F3:** R5 and R6 fail columns are complete.
- **F4:** redaction scope is GateReeve-written surfaces. Human-typed Warren input is screened at entry.
**Reversibility:** High.

## S22 — Planning review round 12 dispositions

**Answered by:** agent
**Decision:** The three findings were incomplete fail columns. That whole class is closed: every rubric row's Fail column now reads "One of the pass conditions is unmet, including: …", with the named examples kept, so each row is binary.
**Reversibility:** High.

## S23 — Sibling runs executed by foreground subagents

**Answered by:** agent
**Context:** `delegate_task` can't target another project from this thread, and the Warren and Fleet runs (S7) are large and self-contained.
**Decision:**
- Run each sibling as a foreground subagent in its own worktree, with its own GateReeve full-rigor goal run.
- **Warren:** TrentBrown/warren#13 is ready and both reviewers passed it.
- **Fleet:** TrentBrown/fleet#55 is a draft.
- **What blocks them:** both are blocked only on decisions that need a human. Neither repository has Habit Hooks code health, and the opt-out refuses goal authority. Warren also needs its UI-baseline label; Fleet has a CI-plan finding because it has no hosted CI.
**Reversibility:** High.

## S24 — Gates at the FEATURE boundary only

**Answered by:** agent
**Context:** The plan named local slices A–D.
**Decision:** Treat slices A–D as commit milestones and run the mandatory gates once, on the FEATURE candidate, instead of a separate `slice.integrate` for each slice. One paired review then covers the cross-module answer path as a whole, and the slices don't each pay for a review.
**Reversibility:** High.

## S25 — Code-health findings fixed by refactoring, not waived

**Answered by:** agent
**Context:** The first FEATURE Verification's code-health receipt failed. First the tools were missing; after `npm ci`, it reported 14 new findings: complexity, file size, parameter count and unused variables.
**Decision:** Split the sweep into `warren-sweep-notify.js` and `warren-sweep-answer.js`, break up the long functions, and keep `warren-lifecycle.js` under 500 lines. There is no behaviour change, and the tests are unchanged and pass.
**Reversibility:** High.

## S26 — Boundary review round 1 dispositions

**Answered by:** agent
**Context:** Round 1 of the paired review returned FAIL from both Codex and Claude, with 16 blocking findings.
**Decision:** All are accepted and fixed in this round:

| Finding | Fix |
|---|---|
| codex/F1–F4 | A durable per-park report queue (`enqueueReports`, `flushReports`). Every outcome, comment and controller withdrawal is enqueued with its redacted body before sending and retried by later sweeps. A park's queue stops at its first failure, so a withdrawal never precedes its outcome. |
| codex/F5 | A Slack timeout is `uncertain` and never retried. |
| codex/F6 | The budget is enforced inside a visit: each network step starts only while its worst-case time fits (`canCall`), and a visit that skips work is deferred to the front of the next sweep. `gh` calls get a 15-second timeout. |
| codex/F7 | Finalization records the human `run.continue` before the answered follow-up decision. |
| claude-code/PH-R1 | A resumed handback is consumed (`acknowledgeHandback`). A later identical handback becomes a new park occurrence (`baseParkId`), which is asked again. |
| claude-code/PH-R2 | An allowance extension is recorded once per park (`recordExtension`), so a failed dispatch retries without extending twice. A visit failure makes `warren sweep` exit 1. |
| claude-code/PH-R3 | The CLI refuses an answer when the inbox question is already answered or withdrawn. |
| claude-code/PH-R4 | Detached coordinators run through `warren-coordinator-log.js`, which redacts their output before it reaches the private log. The child never sees the Slack token. |
| codex/F8, claude-code/PH-R5 | A new R19 Verification check runs the Warren console browser run against the Warren PR head (27 checks at 390/1440 px, light and dark). It also confirms that head's hosted `ui-visual`, `ci` and `ci-postgres` passed. |
| codex/F9, claude-code/PH-R6 | A new `warren-sweep-robustness.test.js` covers every fix above. It adds a full R21 cycle (park, notify, amend, amendment-recorded, digest, unfiltered ledger rows, sweep stdout, coordinator logs) and tests the sweep host functions and `parkLine`. |
| codex/F10 | The R15 and R19 cross-repo checks have no hosted job by design: they need the sibling Warren checkout. Following the CI qualification rules, they carry no `ciCheck` and are rerun as same-tree checks in the final `ci` Verification. |
| claude-code/PH-R7 (low) | Covered by a client unit test for a server without the capability. |

**Found while fixing:** the R21 test exposed a real cross-workflow hazard. Warren's idempotency key was the bare park ID, so two workflows with equal park IDs could share a question and its answer. The key is now workflow-scoped.
**Reversibility:** High.

## S27 — Boundary review round 2 dispositions

**Answered by:** agent
**Fixed:**

| Finding | Fix |
|---|---|
| codex/N1, claude-code/CR2-3 | Only an `ANSWER_NOT_APPLICABLE` error rejects and re-asks. A transient dispatch failure keeps the answer; the sweep reports the visit failure, exits 1 and retries next time. A policy auto-extension whose dispatch failed is retried with the recorded extension, and is never turned into a question or closed as resolved. |
| codex/N2, claude-code/CR2-4 | A resolved park queues its controller withdrawal in the report queue, which retries it within the budget. |
| codex/N3 | The redactor covers the values of every secret-named environment variable (`*TOKEN*`, `*SECRET*`, `*KEY*`, `*PASSW*`, `*CREDENTIAL*`, `*AUTH*`), for the sweep and for coordinator logs. |
| claude-code/CR2-1 | A park closed for T3, by cancellation or by withdrawal stays answered while its handback persists. It is not re-asked. |
| claude-code/CR2-2 | Report channels fail independently. Only a withdrawal waits for its outcome report. |
| claude-code/CR2-5 (low) | The console check receipt now keeps the full console-run output (no `tail`). |

**Disputed:**
- **codex/N4:** the Warren UI source and image bytes belong to TrentBrown/warren#13. That PR's own GateReeve run had both reviewers inspect them, and its hosted `ui-visual` golden check passes at the head this check pins. R19's evidence row names exactly that evidence: the Warren PR's `ui-visual` CI plus the console run. This repository can't carry the Warren UI source.
- **codex/N5:** the R15 and R19 checks need the sibling Warren checkout, so no GateReeve Plugin CI job can run them. Under the CI-after-convergence rules, they carry no `ciCheck` and are rerun as same-tree checks in the final `ci` Verification.

**Reversibility:** High.

## S28 — Boundary review round 3 dispositions

**Answered by:** agent
**Decision:**
- **claude-code/CR3-1:** after every continuation dispatch, the resumer requires a pending or active workload. A continuation the ledger refuses (for example an exhausted allowance) becomes a not-applicable answer and is re-asked, instead of being reported as dispatched.
- **codex/review/N6:** the full R21 cycle now runs the production `sweepRedactor` with a secret seeded through an ordinary secret-named environment variable.
- **codex/review/N4:** the console report (27 checks) and all 28 captures are now committed in `docs/issues/tb-park-handback-channel/warren-console/`. I inspected them myself before committing.
- **claude-code/CR3-2 (low, non-blocking):** left to the follow-up policy default. A held park after a T3 resume with an identical handback is an edge case outside the handled conditions.

**Reversibility:** High.

## S29 — Boundary review round 4 dispositions: refused continuations and implicit extension

**Answered by:** agent
**Context:**
- Round 4 found that my CR3-1 fix turned a ledger-refused continuation into a rejected answer: codex/review/R4-1 (high), and codex/review/R4-2, claude-code/CR4-1 and claude-code/CR4-2 (medium regressions).
- The stale handback was then re-asked forever. The allowance question and policy auto-extension could never apply.
**Decision:**
- **Refused continuations:** a continuation the ledger refuses is recorded as a `refused` effect. The handback is consumed and the park closed (`continuation refused`), so the next sweep asks the ledger's own park. An allowance park offers Extend or auto-extends by policy; a repeated-failure park asks the judgment question. The sweep never loops or fails on this.
- **Implicit extension:** a human answer that resumes an undelivered workflow on an exhausted allowance also authorizes that one continuation. The sweep records one extension of 1 under the answer's human authority. Without this, the human's direction would be lost behind an "extend?" question, and an external park could never be resumed (CR4-1).
**Alternatives:** Always re-ask with an Extend question. Rejected: it discards the human's direction or amendment and adds a round trip for a decision the human already made by asking to continue.
**Reversibility:** High.
**Not addressed this round:** codex/review/R4-3, R4-4 and R4-5 are non-blocking in the round 4–5 band and left to the follow-up defaults.

## S30 — Boundary review round 5: the extension stays explicit, and the refused answer is carried

**Answered by:** agent
**Context:** codex/review/new-1 (high) showed that the S29 implicit extension let a plain Retry grant an unapproved continuation, possibly past a policy `maxTotal`. claude-code/CR5-1 showed that delivered workflows were not covered.
**Decision:** This replaces the S29 implicit extension.
- **Refused answers:** an answer the ledger refuses for lack of allowance is kept on its `refused` effect (`carried`).
- **Explicit extension:** the ledger's allowance park then asks the explicit Extend question, or the policy auto-extends within `maxTotal`.
- **Carrying the answer:** that extension carries the refused answer into the continuation (`refusedAnswer`, `markCarried`), so the human's direction, amendment or CI remedy is not lost. The same routing serves delivered workflows (a CI continuation).
- **Tests:** the full R21 cycle now also captures the coordinator log and asserts the redaction markers, that the instruction equals the redacted note, and that the stored digest binds the unredacted note (codex/review/new-2).
**Reversibility:** High.

## S31 — Boundary review round 6 fixes, made before the hand-back

**Answered by:** agent
**Decision:**
- **codex/review/new-4 and claude-code/CR6-1 (a high regression of S30):** a carried answer is marked carried only after its continuation is admitted, so a transient dispatch failure retries with it.
- **claude-code/CR6-2:** an exhausted allowance is asked as the ledger's extension question, even while an answered in-workload park is still in the checkpoint.
- **codex/review/new-5 and claude-code/CR6-3:** non-blocking; left to the follow-up defaults.
- **Round 6 hand-back:** under the round policy, a human `review-rounds` decision is needed before round 7 can qualify. The run parks for it.

**Reversibility:** High.

## S32 — Main merge (#222) and the fresh round 8 review

**Answered by:** agent, after Trent's approval to merge on 2026-12-05.
**Decision:**
- **Merge:** #222 merged into `main` first, so `main` was merged into this branch, keeping both sides of `warren-finalize.js`. `featureBaseSha` moved to `4a5e87c`. That changes the repository identity, so round 8 was a fresh full review with no history.
- **claude-code/CR8-1 (high):** the coordinator's handback now keeps its `phase`, and the failing job and step when they are known. The sweep reads them, so a delivered CI failure is asked as the CI remedy question, not an external Retry.
- **codex/F1 (high):** a terminal (cancelled) workflow still has its queued reports flushed.
- **codex/F2 (high):** a delivered-PR Retry is marked `deliveredRetry`. Host finalization records its human `run.continue` in the checkpoint before acceptance. No workload starts for it.
- **claude-code/CR8-2 (medium):** the continuation remedy names the park, so a CLI amendment is matched for its "amendment recorded" comment.
- **codex/F3, codex/F4, CR8-3, CR8-4, CR8-5:** non-blocking; left to the follow-up defaults.
  - F3 is already filed as #226–#228.
  - F4 (a killed sweep leaves Slack `pending`) keeps at-most-once DMs, like `uncertain`.

**Reversibility:** High.

## S33 — Round 9 dispositions

**Answered by:** agent
**Decision:**
- **codex/R9-2 and Claude's code-health regression:** `blockedHandback` was split (`handbackRecord`, `failedCiStep`). Code health passes again against base `4a5e87c`.
- **codex/R9-5:** `tracker.md` and `issues.md` now show the delivered state. R16 and R17 stay NOT YET, since they come after merge and release.
- **codex/R9-1, disputed:**
  - For a delivered PR, a Retry answer does not resume the run. It reruns host coordination: CI and delivery observation, which writes nothing to the checkpoint.
  - The checkpoint holds no in-workload park for a host-level handback. So nothing is "resumed" until either a continuation starts or host finalization accepts the candidate:
    - A continuation records its `run.continue` in the bootstrap.
    - Finalization records the Retry's `run.continue` before verification and acceptance.
  - If coordination blocks again, the run never resumed, and the new handback is asked as a new park occurrence. R5 asks for a `run.continue` before each resumption, and that holds.
  - Writing `run.continue` into a retained checkpoint from the sweep would need a full workspace restore for no change in run state.
- **codex/R9-3 and R9-4:** non-blocking; same as codex/F4 and F3 in S32.

**Reversibility:** High.
