# Why goal runs come back

**Issue:** #229 · **Program:** #219 (P1) · **Snapshot:** 2026-12-05, about 17:53 UTC (stores and threads as read then)
**Method:** [interview.md](interview.md) Q4–Q10 · [design.md](design.md)

## Headline

- **Park rate: 50% (9 of 18 goal runs)** came back to the human at least once
  before reaching a ready PR. That is the #224 D2 "faulty" threshold (≥50%).
  By verdict:
  - **44% (8/18) had a false block**;
  - **28% (5/18) had a genuine park** (up to 39% allowing for the two
    single-source pilot runs);
  - **11% (2/18) had a crash or infrastructure stop**.

  There were 27 blocker instances (1.5 per run) across 22 human or operator
  touches.
- **Most returns were not judgment calls.** 17 of the 27 instances were
  false blocks:
  - 9 were policy-settleable stops (round 6, code-health opt-out) that the
    human answered with the recommended option and nothing added;
  - 8 were mechanical stops or defects, 6 of them on the Warren pilots.

  Stops containing a round-6, code-health or post-acceptance-row blocker
  account for 42.4 of the 46.1 hours of known wait.
- **The leading cause is the round-6 review hand-back:** 7 instances in 3
  runs, 21.7 h of wait. The next causes are:
  - hosted CI not set up in the target repository: 4 instances, genuine;
  - no code-health setup: 3 instances, 12.3 h;
  - the spec row that needed post-acceptance evidence: 2 instances, 8.4 h;
  - scope already sequenced to other issues, reopened by a reviewer: 2
    instances.

  Five single-instance Warren-pilot causes join the top group for their
  operator cost.
- **After the endpoint** there were 8 more instances in 4 runs. Counting
  those, 11 of 18 runs needed the human for something other than the merge
  itself. 8 of the 12 merged goal runs also looped in the Stop hook after
  their PR merged (#199), but only one of those loops needed a human; the
  rest were admitted by the stall limit.
- **What fixing the causes would buy:**
  - Settling round 6 and code-health by policy, and fixing the spec rule:
    **33% (6/18)**.
  - Also confirming the shipped Warren fixes: **28% (5/18)**. That is still
    above D2's "bearable" 25% until repository setup is checked at the grant
    (#231) and sequencing is in the review packet (#234).
- **New issues:**
  - #230: round 6;
  - #231: grant preflight for repository setup;
  - #232: post-acceptance rubric rows;
  - #233: confirm the Stage B fixes live;
  - #234: settled sequencing reopened by reviewers.

  Already covered: #199, #224.

## 1. Method

### Population

Every goal-autonomy GateReeve run evidenced by any source, except runs still
in progress with no stop when the analysis was taken (this run, the flaky-test
run and the warren#8 run, all started on 2026-12-05). `mandated` runs are
outside the population (interview Q4); appendix B counts them.

That gives **18 runs**, listed in appendix A:

- **16 local goal runs** from the run stores. Each one matches a T3 goal
  thread (keys G1–G16 below). The T3 sweep found 19 goal threads; the other
  three are the in-progress exclusions.
- **2 Warren-managed pilot workflows**, Pilots A and B, from the #213 record.
  They are labelled PA and PB.

The D2 cohort is the 20 most recent eligible runs. Only 18 are eligible, so
the cohort is all 18.

### What counts as an instance

An instance is a point where the run needed a human before it could reach or
settle at its endpoint, a ready unmerged PR (interview Q5). A human merge
instruction after `ready-pr` is the designed endpoint, not an instance.
Instances after the human's merge instruction, or after the merge, are
**post-endpoint**. They are listed, but they are left out of the park rate.

### Verdict test

Applied in order; the first rule that matches decides (interview Q7):

1. **Crash or infrastructure:** a process, harness, provider, usage-limit or
   host failure, not a GateReeve decision.
2. **Genuine park:** a decision the protocol reserves for the human: a
   repository setting or secret, deployment, a release merge, a change to the
   mandate or requirements, or risk acceptance on an open high. Also any
   answer that supplied new information or changed what the run did.
3. **False block:** GateReeve stopped for a mechanical reason, or because of a
   defect since fixed or filed.
4. **False block (policy):** correct under today's rules, of a kind a grant
   policy may settle in advance, and answered with the recommended option
   every time it was asked.
5. Anything left is a genuine park.

An answer "changed what the run did" (rule 2) when the human chose an option
other than the recommended one, or added instructions beyond it. The unit
is the **blocker**: a stop whose question covers two independent blockers,
each of which alone would have stopped the run, is two instances. They share
the stop's wait and its one human touch.

### Sources

| Source | What it supplied |
|---|---|
| GateReeve run stores (`~/.local/share/gatereeve/run-stores`, 46 stores, plus in-checkout stores; 58 databases, read with SQLite `mode=ro`) | Every `PARKED`, `RESUMED`, `DECISION_PENDING`, human `DECIDED`, `DIAL_SET` and `GOAL_READY` event of the 16 local goal runs, with blocker text and timestamps. Authoritative. |
| T3 Code goal-mode threads | Returns that leave no protocol event: stop-hook stops, crashes, limits, questions answered in chat, runs stuck after a merge. |
| #213 Stage B record (`docs/issues/tb-portable-autonomous-workflows/verification/stage-b-preflight.md` on `main`) | The two Warren-managed pilot workflows. Their stores live on Playpen. |
| gatereeve-telemetry metrics store (`~/.local/share/gatereeve/performance/metrics.sqlite`, the store the harvester uploads) | Nothing usable: 2 `records` rows, and a reporting projection of 2834 workflows that is mostly test fixtures (#197) and holds **no park event**. See section 6. |

Wait is measured from the stop (`PARKED`, or the T3 message where the run
stopped) to the human event or message that **resolves that stop**: the
`RESUMED` or human `DECIDED` event recording the answer, or the human
message giving the decision the run then acted on. A reply that only asks
for more context does not end the wait. A stop never answered would be
measured to the analysis time and marked "open"; none was open. "unknown"
means a time was not recorded.

Every fact in the instance tables can be checked against the Verification
receipts listed in appendix C. They extract the run-store events, the T3
thread messages, the #213 pilot record and the cited issues, read-only, at
the candidate head.

## 2. Instances

Columns: **#225 class** is the `reasonClass` (`authority | judgment |
clarification | external`); **row** is the #225 handback-cause row, or "—"
when no row fits (section 5). Run IDs are prefixes. Each run key (G1–G16,
PA, PB) resolves to its T3 thread ID in appendix A.

Thread keys: G1 PR 2 verdict normalization (#141) ·
G2 publish byte check (#155) · G3 storage root identity (#159) ·
G4 briefScope fixes (#156, #157) · G5 reviewer self-validation (#142) ·
G6 severity calibration (#143) · G7 sweep records (#144) ·
G8 metrics remainder (#149) · G9 telemetry viewer (gatereeve-telemetry) ·
G10 Warren governed delivery (warren#3) · G11 P0-1 self-healing acceptance
(#222) · G12 P0-2 delivery guidance by mode (#223) · G13 P0-3 Warren token
and model (warren#12) · G14 P1 park handback (#225) · G15 its Warren sibling
(warren#13) · G16 its Fleet sibling (fleet#55). The T3 thread IDs are in
appendix A.

### 2.1 Before the endpoint (these count toward the park rate)

Verdict codes:
- **FB-p:** false block (policy).
- **FB:** false block.
- **G:** genuine park.
- **CI:** crash or infrastructure.

The number after the code is the Q7 rule that decided it.

**Stop** names the stop and its one resolving human or operator action. Rows
that share a stop share its wait and its touch. There are 22 stops, so 22
touches, and 27 instances.

| ID | Stop | Run | Date | What stopped it | Cause | #225 class / row | Verdict | Wait | Source |
|---|---|---|---|---|---|---|---|---|---|
| I1 | S1 | G9 `run-start-tb` | 11-26 | Spec planning review reached round 6; the round policy needs a human `review-rounds` decision. Answer: "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 2 min | store, thread |
| I2 | S2 | G9 | 11-26 | Slice 2 review round 6. "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 65 min | store, thread |
| I3 | S3 | G9 | 11-26 | Slice 3 review round 6. "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 267 min | store, thread |
| I4 | S4 | G9 | 11-27 | Slice 6 review round 6. "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 567 min | store, thread |
| I5 | S5 | G8 `d8a93770` | 11-27 | Parked at round 2, blocker 1: "Please confirm the #148 sequencing". Codex wanted half of measure 2 shipped here instead of with #148. Answer: "Confirm #148 + amend AC6 (Recommended)". | C5 | clarification / — | FB (3: the answer kept the planned sequencing; the reviewer lacked it, a review-packet defect filed as #234) | 202 min | store, thread |
| I6 | S5 | G8 | 11-27 | Same park, blocker 2: "The waiver rule differs from AC6". Approving it amended AC6, a requirements change. | C5 | clarification / — | G (2: requirements change) | 202 min (shared with I5) | store, thread |
| I7 | S6 | G10 `cf191de7` | 12-02 | "Hosted CI cannot run: TrentBrown/warren is a fork with GitHub Actions workflows never enabled." | C3 | external / — | G (2: repository setting) | 9 min | store, thread |
| I8 | S7 | G10 | 12-02 | Parked again on the same blocker until Trent confirmed "Enabled now". | C3 | external / — | G (2: repository setting) | 9 min | store, thread |
| I9 | S8 | G10 | 12-02 | Hosted `design-review` check "fails closed ... because the fork has no ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN Actions secret". Trent waived it and disabled the workflow. | C3 | external / — | G (2: secret) | 2 min | store, thread |
| I10 | S9 | G12 `delivery` | 12-05 | Feature-final review round 6. "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 2 min | store, thread |
| I11 | S9 | G12 | 12-05 | Same park, blocker 2: the Codex boundary review was UNAVAILABLE at round 6. Its only open item was the post-acceptance evidence demanded by row 9 of #223's spec; UNAVAILABLE cannot be adjudicated. | C6 | judgment / — | FB (3: spec-authoring defect, filed as #232) | 2 min (shared with I10) | store, thread |
| I12 | S10 | G12 | 12-05 | "[Row 9] amendment needs human approval": row 9 of #223's spec asked for `review.publish` and `goal.terminal ready-pr`, which no boundary review can see. Answer: "Approve amendment (Recommended)". | C6 | judgment / — | G (2: requirements change; avoidable by #232) | 499 min | store, thread |
| I13 | S11 | G14 `tb-park-` | 12-05 | Spec planning review round 6. "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 103 min | store, thread |
| I14 | S12 | G14 | 12-05 | Feature-final review round 6. "Continue (Recommended)". | C1 | authority / — | FB-p (4) | 297 min | store, thread |
| I15 | S13 | G16 `fleet-pa` | 12-05 | "code-health is UNAVAILABLE": Fleet has no Habit Hooks config. Answer: "Opt out and accept local CI (Recommended)". | C2 | authority / — | FB-p (4) | 442 min | store, thread |
| I16 | S13 | G16 | 12-05 | Same park, blocker 2: a Codex FAIL on one medium finding, `codex/review-ci-plan`. Fleet has no hosted CI; the same answer accepted local CI. | C3 | external / — | G (5: waiving a medium review finding is not reserved under rule 2, and no policy kind covers it under rule 4, since accept-risk covers lows only) | 442 min (shared with I15) | store, thread |
| I17 | S14 | G15 `warren-p` | 12-05 | Warren has no Habit Hooks config, and only the human can opt a run out. Asked through G14's question. Answer: "Opt this run out (Recommended)". | C2 | authority / — | FB-p (4) | ≈298 min¹ | store, thread |
| I18 | S14 | G15 | 12-05 | Same question, blocker 2: the UI golden images needed a human `ui-baseline-approved` label. | C9 | judgment / — | G (5) | ≈298 min¹ (shared with I17) | thread |
| I19 | S15 | PA | 12-03 | Code-health UNAVAILABLE (no committed `.habit-hooks/config.toml`). The slice was not accepted and the single continuation was used up. Trent approved a run-specific opt-out and one more continuation. | C2 | authority / "continuation allowance exhausted" | FB (3: admission gap, #213 B18, fixed in 207098c7, plus #216 in 4a5e87c3)² | unknown (≤61 min to the next dispatch) | #213 record |
| I20 | S16 | PA | 12-03 | After a host-only controller update, a module-private context guard refused the host's mixed-package context. The operator reconnected the live run by hand with the matching resolver. | C13 | external / — | FB (3: mechanical host step; #233) | unknown | #213 record |
| I21 | S17 | PB | 12-03 | Before dispatch, a new empty scratch directory failed closed; the operator registered it. | C8 | external / — | FB (3: fixed in 207098c7) | unknown | #213 record |
| I22 | S18 | PB | 12-03 | Reviewers found evidence gaps. The Claude harness refused live steering (HTTP 409), so the operator placed the host receipt into the run's scratchpad. | C7 | external / — | CI (1: harness) | unknown | #213 record |
| I23 | S19 | PB | 12-03 | Delivery withheld: "the original pinned package's local handoff accepted a content-equivalent dependency-scan result without binding it to that exact candidate". The allowance was used up and Trent extended it. | C4 | authority / "continuation allowance exhausted" | FB (3: fixed by branch commit 5a93e1ed, squash-merged in 207098c7) | unknown (same day) | #213 record |
| I24 | S20 | PB | 12-03 | The finalizer recorded green CI but refused acceptance on a historical coverage record (absolute `node` path against literal `node`). The operator ran a host-only corrected finalizer. | C4 | external / "blocked-finalization" | FB (3: fixed by #214 part 2, merged in 4a5e87c3) | unknown | #213 record |
| I25 | S6 | G10 | 12-02 | Same park as I7, question 2: "Should I add an explicit read-only capabilities.governedDelivery field to the operator GET /instance as a small addition to PR #3?" Answer: "Yes, add it (Recommended)", recorded as a human `amend`. Listed last to keep earlier IDs stable. | C14 | clarification / — | G (2: requirements change) | 9 min (shared with I7) | store, thread |
| I26 | S21 | PA | 12-03 | The first Pilot A workload (`run_hcye76zb6b2a`) stopped before implementation authorization. The model-facing bootstrap left out the admitted reviewer descriptors, so the agent guessed model IDs and the descriptor guard rejected each one. The operator recorded a remedy and dispatched the one pre-approved continuation. Listed last to keep earlier IDs stable. | C16 | external / — | FB (3: bootstrap defect, #213 B17; fixed for later dispatches in 207098c7) | unknown | #213 record |
| I27 | S22 | PA | 12-03 | The first PR publication failed on the installed `gh`'s retired Projects classic GraphQL query. The host retried only the publication, through a REST call. | C17 | external / — | CI (1: tool failure on the host) | unknown | #213 record |

¹ The store shows `GOAL_READY` for G15 at 07:38, before the question. The
thread shows that the opt-out and the label were still needed before
acceptance could stand, and verification and review re-ran after the answer.
The wait runs from G14's question (10:35) to the answer (15:33).

² The #213 record does not say which option was recommended, so rule 4
cannot be shown for I19. Rule 3 decides it first anyway. #213's decision
B18 records that admission should have refused the missing code-health
setup before dispatch. That product gap is fixed: in #213 (207098c7) and in
#216 option B (4a5e87c3).

### 2.2 After the endpoint (listed, not in the park rate)

The same instance rule applies: a recorded stop for the human, or a human
action that unblocked the run. Eight post-endpoint instances meet it, in 4
runs (G7, G8, G10, G13).

| ID | Stop | Run | Date | What happened | Cause | #225 class / row | Verdict | Wait | Source |
|---|---|---|---|---|---|---|---|---|---|
| E8 | P8 | G13 | 12-05 | After "merge #12", the post-merge Stop-hook loop ran 4 or more blocks until Trent interrupted the turn. | C10 | does not fit (not a park; #199) | FB (3: #199) | unknown | thread |
| E9 | P9 | G7 `tb-conve` | 11-27 | After "merge if ready", main moved; the catch-up reviews found real bugs and hit round 6. "Continue". | C1 | authority / — (in-workload park) | FB-p (4) | 3 min | store, thread |
| E10 | P10 | G7 | 11-27 | To clear that park the agent set autonomy to supervised, which dropped implementation authority. Round 7 was refused until Trent re-authorized. | C11 | authority / — (re-authorization) | FB (3: procedure, #230) | 1 min (ask 20:07 in the transcript, decision 20:08 in the store) | store, transcript |
| E11 | P11 | G8 | 11-27 | Round 6 during the merge catch-up. "Continue one round (Recommended)". | C1 | authority / — (in-workload park) | FB-p (4) | 16 min | store, thread |
| E12 | P12 | G10 | 12-02 | "Protected merge refused: GateReeve merge.execute requires every PR check green, but the human-waived design-review check run ... cannot be cleared". Trent squash-merged in GitHub. | C12 | external / "blocked-delivery" (nearest; its "retry" option cannot help) | FB (3: mechanical) | 14 min | store, thread |
| E13 | P12 | G10 | 12-02 | Same park: Playpen deployment needed a scope decision (two Playpen-only patches not on main). | C15 | judgment / — | G (2: deployment) | 14 min (shared) | store |
| E14 | P13 | G10 | 12-03 | After returning to supervised, completion waited on a release observation that the fork, with no release process, can never produce. Trent: "Yes, you may skip the release check for the delivery feature." | C18 | authority / — (gate waiver) | FB (3: mechanical; no release process to observe) | unknown (the stop was not recorded; Trent's answer is at 00:11 in T3 and 00:17 in the store) | store, thread |
| E15 | P14 | G10 | 12-03 | Completion then refused a Codex review FAIL that had been settled under goal but no longer counted under supervised. Trent: "Yes, waive it (Recommended)". | C11 | authority / — (review waiver) | FB (3: procedure, #230) | 11 min (ask 00:18 in the transcript, decision 00:29 in the store) | store, transcript |

**Post-merge Stop-hook loops that are not instances.** In G1, G3, G4, G5, G8, G9 and G11, the Stop hook kept demanding
`ready-pr` after the PR merged:
- G1 cleared after 1 block; the agent then switched the run to supervised.
- G3, G4, G5, G8 and G11 were admitted by the stall limit after 3–5 blocks.
- G9 cleared after 1 block.

No human acted to unblock any of them, so they meet neither condition. They
are the #199 symptom: the run is left unreconciled after a merge made
outside GateReeve. Only G13's loop (E8) needed a human.

Also not counted as instances, because no human acted:
- Stop-hook stall admissions while a run waited on its own background work
  (G1, G5, G11, G14; up to 7 per run).
- G13's adapter/CLI version skew; it re-recorded through the adapter.
- Two "Server shut down" turn cancellations while G8 and G9 were already
  parked; T3 re-delivered the answer.

Goal grants refused because the release branch was unprotected (G9, G10)
happened at the grant, with Trent present.

## 3. Ranking

Ordered by instances, then runs affected, then total known wait (design,
Ranking). **High cost** means host-side operator work, or 8 hours or more of
known wait. The top group is the first five plus the high-cost causes.

### 3.1 Before the endpoint

Within one cause, a stop's wait counts once. A shared answer counts as one
touch per cause.

| Rank | Cause | Instances | Runs | Touches | Known wait (unknown) | Verdicts | High cost | Top group | Issue |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **C1 Round-6 review hand-back**, answered "Continue" every time | 7 (I1–I4, I10, I13, I14) | 3 | 7 | 1303 min ≈ 21.7 h (0) | FB-p ×7 | yes: wait | yes | **new: #230** |
| 2 | **C3 Target repository's hosted CI not set up** (Actions disabled, missing secret, no hosted CI) | 4 (I7–I9, I16) | 2 | 4 | 462 min ≈ 7.7 h (0) | G ×4 | no | yes | **new: #231** (check at the grant) |
| 3 | **C2 Target repository has no code-health setup**; only a human can opt out | 3 (I15, I17, I19) | 3 | 3 | 740 min ≈ 12.3 h (1) | FB-p ×2, FB ×1 | yes: wait | yes | Warren: #224 (open) decides the opt-out before dispatch. Standalone goal runs: **new: #231** |
| 4 | **C6 Spec rubric row needs post-acceptance evidence** | 2 (I11, I12) | 1 | 2 | 501 min ≈ 8.4 h (0) | FB ×1, G ×1 | yes: wait | yes | **new: #232** |
| 5 | **C5 Scope already sequenced to another issue**, reopened by a reviewer | 2 (I5, I6) | 1 | 1 | 202 min (0) | FB ×1, G ×1 | no | yes | **new: #234** |
| 6 | **C4 Stale or historical proof refused** on the exact head | 2 (I23, I24) | 1 | 2 | 0 (2) | FB ×2 | yes: operator | yes | Fixed: #213 squash merge 207098c7 (branch commit 5a93e1ed) and #222 merge 4a5e87c3 (#214 part 2). **New: #233** confirms in live runs |
| 7 | C9 UI golden approval needs a human label | 1 (I18) | 1 | 1 | ≈298 min (0) | G ×1 | no | no | — |
| 8 | C14 Agent-proposed in-scope addition needing a human amendment | 1 (I25) | 1 | 1 | 9 min (0) | G ×1 | no | no | — |
| 9 | **C7 Harness refuses live steering** (409) | 1 (I22) | 1 | 1 | 0 (1) | CI ×1 | yes: operator | yes | Fixed in #213 (207098c7) by typed continuation-evidence transport. **New: #233** confirms |
| 10 | **C8 Scratch preflight fails closed** on a new empty directory | 1 (I21) | 1 | 1 | 0 (1) | FB ×1 | yes: operator | yes | Fixed in #213 (207098c7). **New: #233** confirms |
| 11 | **C13 Host controller context refused after a controller update** | 1 (I20) | 1 | 1 | 0 (1) | FB ×1 | yes: operator | yes | **New: #233** (not known to be fixed) |
| 12 | **C16 Workload bootstrap omitted admitted reviewer descriptors** | 1 (I26) | 1 | 1 | 0 (1) | FB ×1 | yes: operator | yes | Fixed in #213 (207098c7, decision B17). **New: #233** confirms |
| 13 | **C17 Host `gh` publication failed on a retired GraphQL query** | 1 (I27) | 1 | 1 | 0 (1) | CI ×1 | yes: operator | yes | **New: #233** (not known to be fixed) |

C4 has the same instance and run counts as C5 but less known wait, so no
cause ties C5 on all three keys. C7, C8, C13, C16 and C17 tie on all three
keys and on touches, so the lower cause number ranks first (spec AC2). All
five are in the top group as high-cost causes. Overall known wait, counting each stop
once, is 2764 min (46.1 h) over the 14 stops with a known wait.

### 3.2 After the endpoint

Same keys as §3.1 (instances, runs, known wait), with ties broken by touches
and then cause number.

| Rank | Cause | Instances | Runs | Known wait | Issue |
|---|---|---|---|---|---|
| 1 | C1 Round 6 during the merge catch-up after main moved | 2 (E9, E11) | 2 | 19 min | #230 |
| 2 | C11 Leaving goal autonomy drops authority or settled findings | 2 (E10, E15) | 2 | 12 min | #230 (clearing a park without dropping authority) |
| 3 | C12 Protected merge refuses a human-waived red check | 1 (E12) | 1 | 14 min | — |
| 4 | C15 Deployment scope after the merge | 1 (E13) | 1 | 14 min (shared) | — (a genuine deployment decision) |
| 5 | C10 Run stuck after its PR merged, needing a human | 1 (E8) | 1 | unknown | #199 (open) |
| 6 | C18 Release observation on a repository with no release process | 1 (E14) | 1 | unknown | — |

C10 is the most widespread *symptom* after the endpoint: 8 of the 12 merged
goal runs looped in the Stop hook after their PR merged. Only one loop
needed a human. #199 covers reconciling these runs.

### 3.3 What the top causes have in common

- **C1, C2 and C6 (12 instances) are avoidable without weakening any check.**
  - Every C1 question, and every C2 question with a recorded
    recommendation, was answered with the recommended option and nothing
    added. A policy decided at the grant could have answered them.
  - C6 is a spec-writing rule.
  - Stops containing one of these blockers account for 42.4 of the 46.1
    hours of known wait. In two of those stops (G15, G16) a genuine blocker
    was also present.
- **C3 and C5, the top causes that involve genuine parks, are knowable before
  the run starts.**
  Repository CI setup can be checked at the grant, the way release
  protection already is (#231). Cross-issue sequencing can be put in the
  review packet (#234).
- **C4, C7, C8 and C16 are already fixed; C13 and C17 are not known to be
  fixed.**
  Only the Warren pilots exercised them, and the Stage B rows are still NOT
  YET. #233 confirms the fixes in live runs.

## Issues filed by this analysis

- #230: Round-6 hand-back in goal runs (C1, C11).
- #231: Goal grant preflight for target-repository setup: code-health config,
  hosted CI and required secrets (C2 standalone, C3).
- #232: Goal-run specs: rubric rows that require post-acceptance evidence
  make reviews UNAVAILABLE and force a park (C6).
- #233: Confirm the Stage B fixes in live Warren goal runs (C4, C7, C8, C13,
  C16, C17, and C2 on the Warren side).
- #234: Record work assigned to other issues in the review packet (C5).

## 4. Baseline park rate (#224 D2)

Cohort: all 18 eligible runs (appendix A), from 2026-11-25 to 2026-12-05.
A run counts once in each row where it has at least one instance before its
endpoint. Source coverage is in appendix A. PA and PB rely on a single
source, the #213 record (with the M1 thread), so they are marked (spec
AC3). Each rate is a range:
- the low end counts observed instances;
- the high end adds every marked run not already counted in that row, as
  if it had one more unobserved instance of the row's kind.

| Measure | Runs (observed – with marked runs) | Rate |
|---|---|---|
| **Came back before the endpoint (any verdict)** | **9 / 18** (both marked runs already count) | **50%** |
| … with at least one false block (incl. policy) | 8 / 18 (both already count) | 44% |
| … with at least one genuine park | 5 – 7 / 18 | 28% – 39% |
| … with at least one crash or infrastructure stop | 2 / 18 (both already count) | 11% |
| Instances before the endpoint | 27 | 1.50 per run; 3.0 per run that came back |
| Without C1 (round 6) | 7 / 18 (both already count) | 39% |
| Without C1, C2 and C6 (settled by policy or a spec rule) | 6 / 18 (both already count) | 33% |
| … and without the already-fixed C4, C7, C8, C16 | 5 – 6 / 18 | 28% – 33% |
| Post-endpoint instances (E8–E15, separate from the rate) | 8 in 4 runs | — |
| **Runs with any instance, before or after the endpoint** | **11 / 18** | **61%** |

Runs in each row:
- Any verdict: G8, G9, G10, G12, G14, G15, G16, PA, PB.
- False block: G8, G9, G12, G14, G15, G16, PA, PB.
- Genuine: G8, G10, G12, G15, G16.
- Crash or infrastructure: PA, PB.
- Without C1, C2 and C6: G8, G10, G15, G16, PA, PB.
- Then also without C4, C7, C8 and C16: G8, G10, G15, G16, PA. PA stays
  because of C13 and C17.
- Post-endpoint: G7, G8, G10, G13.

G1, G2, G3, G4, G5, G6 and G11 never needed the human for anything except
the merge instruction.

Against #224 D2 (≤10% target, ≤25% bearable, ≥50% faulty), today's rate sits
at the faulty line. D2 also asks for a disposition for every reason
repeated 3 or more times:

| Reason | Count | Disposition |
|---|---|---|
| C1 | 9 with post-endpoint | #230 |
| C11 | 2 post-endpoint (below 3; listed for completeness) | #230 |
| C3 | 4 | #231 |
| C2 | 3 | #224 for Warren, #231 for standalone runs |

## 5. Fit with the #225 park-reason categories

The #225 spec is still a draft (PR #225). Its four `reasonClass` values fit
every instance, but they describe *who* must answer, not whether the stop
was avoidable. Its cause table and policy kinds miss most of the top causes:

| Cause | #225 fit | What is missing |
|---|---|---|
| C1 Round-6 hand-back | Class `authority` fits. No host row: it reaches the host only as an in-workload `PARKED` question. | No policy-file kind for `review-rounds`, so no snippet can pre-authorize it, though it is the top cause (#230). |
| C2 Code-health setup missing | On Warren, `codeHealthOptOut` covers it before dispatch. Pilot A surfaced it only as "continuation allowance exhausted". | The row names the symptom (allowance) not the cause, so the snippet offered would extend the allowance rather than opt out. Standalone T3 goal runs have no policy file (#231). |
| C3 Hosted CI not set up | Nearest row: `blocked-ci-unavailable` (`external`). | Its default option is "retry", which cannot help. The real options are "fix the repository setting" or "waive the check". |
| C4 Stale or historical proof | `blocked-finalization` (`external`), or allowance exhausted (`authority`). | A GateReeve defect is labelled `external`, so a park count by class would hide it as an outside failure. |
| C5 Scope already sequenced elsewhere | `clarification` fits, with the agent's options. | Avoidable upstream: the reviewer lacked the sequencing record (#234). |
| C14 Agent-proposed in-scope addition | `clarification` fits, with the agent's options; the standard "Amend requirements" option covers the approval. | — |
| C6 Post-acceptance rubric row | Arrives as an in-workload question. The standard "Amend requirements" option fits the approval (I12, genuine under rule 2). | The UNAVAILABLE review that forced it (I11) has no class or row. Avoidable upstream by the spec rule in #232. |
| C7 Harness refuses steering | `external` at best. | Not a GateReeve park; an operator action with no record. |
| C8 Scratch preflight | Outside #225: before dispatch, so no run and no park. | — |
| C9 UI golden approval | `judgment` fits; "Direction" can carry the approval. | No option kind for "approve this artifact". |
| C10 Stuck after merge | Not a park at all. | Not modelled. #199 covers reconciling the run. |
| C13 Host controller context refused | Not a park: an operator step on the host. Closest class: `external`. | No record of the operator's action (#233). |
| C11 Leaving goal drops authority or settled findings | `authority` fits (re-authorization, review waiver). | No row: the run had left goal autonomy, so it is not a goal park (#230). |
| C12 Protected merge refuses a waived red check | Nearest row `blocked-delivery` (`external`). | Its "retry" option cannot clear a red check the human waived; the real options are "merge outside GateReeve" or "re-run the check". |
| C15 Deployment scope after the merge | `judgment` fits. | Post-endpoint deployment is outside the goal run's scope; no row needed. |
| C18 Release observation with no release process | `authority` fits (a gate waiver). | No row: it is a completion-time obligation after the run left goal. |
| C16 Bootstrap omitted reviewer descriptors | `external` at best. | An operator remedy, not a park; fixed (#213 B17). |
| C17 Host `gh` publication failure | `external` at best. | An operator retry with no park record (#233). |

**Suggestion for #225:** record the stop's avoidability next to
`reasonClass`, for example `avoidable: policy | defect | none` and the policy
kind that would have settled it. Without that field, D2 can count parks but
cannot separate false blocks from genuine parks, which is the split this
report had to make by hand.

## 6. Limits

- **Hosts not read:** upcloud-1 did not respond to the T3 sweep (twice). Its
  goal threads for #173 and gatereeve-telemetry#22 are not in the
  population. aws-1 was not checked. The Playpen Warren database was not
  read; only the two #213 pilots are in.
- **Telemetry cannot count parks yet.** The harvested metrics store has no
  park events, and its projection is mostly test fixtures (#197).
  gatereeve-telemetry#32 and #224's park counting are needed before D2 can
  be tracked automatically.
- **Stop-hook evidence:** the T3 state keeps "Stop hook asked Claude to
  continue" notices only from 2026-12-02. Earlier stops come from the Claude
  transcripts.
- **Waits** include Trent's sleep. The order leans on frequency for that
  reason. The pilots' waits are unknown, because the #213 record gives
  dispatch and terminal times, not answer times.
- **G15** has a `GOAL_READY` before its code-health question (footnote 1).
  Dropping I17 and I18 would take G15 out of the numerators: 8/18 = 44%
  overall, 4/18 genuine.
- **Snapshot:** the stores and threads were read at about 17:53 UTC on
  2026-12-05. Runs that were in progress then were excluded. Since the
  snapshot, the warren#8 run (excluded) has parked at 18:58 UTC on missing
  code-health setup, a fourth C2 instance. It is not in these numbers; with
  it, the rate would be 10/19.
- **Selection:** runs still in progress with no stop were excluded, while
  unfinished runs that had already stopped are in (G12, G14, G15, G16). The
  rate is therefore conditioned on what was observable on 2026-12-05 and may
  overstate the eventual rate across all recently started runs.
- **Small sample:** 18 runs, and 10 of the 13 pre-endpoint causes have one
  or two instances. The
  ranks below the top three are not meaningful.
- **Analyst bias:** a GateReeve agent classified GateReeve's stops. The
  written test (section 1) and the facts per row let a reader reclassify.

## Appendix A. Runs in the population

| Key | Run (feature, run ID prefix) | Started (UTC, first store event) | Rigor | PR | T3 thread ID | Sources | Before endpoint | After |
|---|---|---|---|---|---|---|---|---|
| G9 | tb-eval-telemetry-viewer `run-start-tb` | 2026-11-25 20:48 | full | gatereeve-telemetry#15 (slices #12–#18) | `51379e4b-1e5a-4a05-a148-f9d04dcea5cb` | store, thread | I1–I4 | — |
| G1 | tb-review-verdict-normalization `tb-revie` | 2026-11-26 16:56 | full | #158 | `mcp:launch:d4da2fc9cc20ccaa42b26411aa6ab9d61f80698a0f10bd0c173b61247e857f42` | store, thread | — | — |
| G3 | tb-storage-root-identity `tb-stora` | 2026-11-27 05:47 | light | #164 | `mcp:launch:71010e3e8b87241bab6cc207e46f7e5aa2b1246b2226a9e9a6fd66f1f6196aa8` | store, thread | — | — |
| G2 | tb-publish-github-rewrites `87f83b4a` | 2026-11-27 05:47 | light | #160 | `mcp:launch:a6e672652cf4a8561d4f5c76f0660ca6ef88cf3a6611962c7b430d6d577438ab` | store, thread | — | — |
| G4 | tb-brief-scope-fixes `tb-brief` | 2026-11-27 05:48 | light | #162 | `mcp:launch:1d81fa13c649c55948b8ca8a895050b77ab4b3320df560d3d06b41ae829bf700` | store, thread | — | — |
| G5 | tb-review-self-validation `tb-revie` | 2026-11-27 06:24 | full | #166 | `mcp:launch:842cfbe3ae374fd3207d3bc7824548474e0379ca5a5dda187c13b5b4cf39d20b` | store, thread | — | — |
| G7 | tb-convergence-sweep-records `tb-conve` | 2026-11-27 06:51 | full | #168 | `mcp:launch:b0effb369de4a14c136dd9367cbfb93d85baef210cb5e2b1303530a7baea5b00` | store, thread | — | E9, E10 |
| G6 | tb-convergence-severity-calibration `tb-conve` | 2026-11-27 06:52 | full | #171 | `mcp:launch:231148e01809da6b26bc5da1773291e667dafd0c0d22387ff54eb4bac5f8abc3` | store, thread | — | — |
| G8 | tb-metrics-remainder `d8a93770` | 2026-11-27 07:24 | full | #169 | `mcp:launch:d46808eb354a036089bbeb319a6e59c7596fe9b881583c162e2564f5ecc01278` | store, thread | I5, I6 | E11 |
| G10 | warren tb-governed-delivery-workspace-hygiene `cf191de7` | 2026-12-02 18:04 | full | warren#3 | `mcp:launch:1373dc8638eb0fc4b2bb840df8bbce0fdddbb29e4ff7a8ff01f44789de93bcb3` | store, thread | I7–I9, I25 | E12–E15 |
| PA | Warren Stage B Pilot A (gatereeve-warren-pilot-20261202, Warren runs `run_hcye76zb6b2a`, `run_5garxxaejhyn`, `run_787cxhgvv60c`) | 2026-12-03 00:41 (first workload `run_hcye76zb6b2a` restored in Goal) | full | pilot PR #2 | in M1 (#213 thread) | #213 record (+ M1 thread) | I19, I20, I26, I27 | — |
| PB | Warren Stage B Pilot B (workflow `wf-d3e6d445…`, runs `run_8nysfsjvqvjf`, `run_5mfr30xafa02`, `run_pywydbhaz0dk`) | 2026-12-03, before 02:57 (the record gives only its first workload's reap time) | full | pilot PR #5 | in M1 (#213 thread) | #213 record (+ M1 thread) | I21–I24 | — |
| G13 | warren tb-warren-token-and-model `a5e25ea7` | 2026-12-05 00:45 | full¹ | warren#12 | `mcp:7f9a27fa-c11f-427e-804b-2cad73a1bd7b` | store, thread | — | E8 |
| G11 | tb-self-healing-acceptance `self-hea` | 2026-12-05 00:45 | full | #222 | `mcp:2736bdc9-652f-47c4-88b1-9ea68b08c4dc` | store, thread | — | — |
| G12 | tb-mode-selected-delivery-guidance `delivery` | 2026-12-05 00:46 | full | #223 | `mcp:8c2ec41f-850d-4241-aa8d-81141b1513c4` | store, thread | I10–I12 | — |
| G14 | tb-park-handback-channel `tb-park-` | 2026-12-05 02:10 | full | #225 | `mcp:01f27a40-743a-4fe0-aa2f-fac9188e1867` | store, thread | I13, I14 | — |
| G15 | warren tb-park-handback-channel `warren-p` | 2026-12-05 05:15 | full | warren#13 | `thread:subagent:2e063f8bbc880bb5` (in G14) | store, thread | I17, I18 | — |
| G16 | fleet tb-park-handback-channel `fleet-pa` | 2026-12-05 07:45 | full | fleet#55 | `thread:subagent:d50565d96a3b4143` (in G14) | store, thread | I15, I16 | — |

Of the post-merge Stop-hook loops (G1, G3, G4, G5, G8, G9, G11, G13), only
G13's (E8) is an instance; see §2.2. ¹ G13 started light and was raised to full. Pilot start times come from
the #213 record. Pilot B's first dispatch time is not recorded; ordering
does not matter because the cohort is all 18 runs.

The discovery receipt (appendix C) lists two sets of T3 threads:
- every thread whose messages or question-tool answers mention a goal run
  since 2026-11-20;
- every thread on a goal run's branch.

Every population thread appears in it. The other matches are not goal runs
of their own:
- coordinators and the program manager;
- subagents;
- mandated, supervised and design-interview threads;
- the three in-progress exclusions.

The T3 sweep found no goal run in a thread without a run store. The same
receipt lists every goal and mandated run in the stores, with start times.

## Appendix B. Mandated runs (not in the population)

The run stores hold 15 `mandated` (formerly `autonomous`) runs: 10 in
GateReeve and personal repositories, and 5 in other projects. Mandated runs
ask the human by design, so they are not in the population. The T3 sweep
read the mandated GateReeve threads (#140, #145, #146, #147, #148, the
dependency-scan gate, #213 and the Fleet runs). They show the same leading
patterns: round-6 hand-backs answered "Continue" (#140, #148, #213, Fleet
slices), plus waivers re-asked after main moved. They also show more
infrastructure stops than the goal runs did: a 10-minute and a 2-hour
background-job limit, a revoked Codex token, a dedicated Codex login for
the Warren sandbox, and "Server shut down" turn cancellations.

## Appendix C. Evidence receipts and queries

The feature folder is not part of GateReeve's reviewed source tree. The
final Verification therefore carries these read-only extraction checks,
run at the candidate head. Their output is retained as receipts.

| Check | What it prints | Supports |
|---|---|---|
| Report content | The head SHA, the blob ID of `report.md` at that head, and the committed text | All sections |
| Run-store extraction | For the 16 local goal runs, every `STARTED`, autonomy `DIAL_SET`, `PARKED` (with blockers and PR), asked `DECISION_PENDING`, `RESUMED` and human `DECIDED` (with the instruction), and `GOAL_READY`. Each line carries the timestamp, and park-to-answer waits are computed from the event times. It reads every store with SQLite `mode=ro`. | §2 store rows, waits, appendix A |
| T3 thread extraction | For the 14 top-level goal threads: human and relayed messages, question-tool asks and answers, "Stop hook asked Claude to continue" notices, and errors. Read from the T3 state database with `mode=ro`. | §2 thread rows, E8–E15 |
| Pilot record | The complete Pilot A and Pilot B sections of `stage-b-preflight.md` (from the initial Pilot A dispatch through the final corrective continuation), and decisions B17–B19 of the #213 scratchpad, at the head | I19–I24, I26, I27 |
| Cited issues | #199, #213, #222, #224 and #229–#234, with state and body, plus the #213 and #222 merge commits | §3 issue mapping, AC6 |
| Claude transcripts | For the population's Claude transcripts on this machine: Stop-hook blocks, stall admissions (3 or more blocks with no new protocol event), question-tool asks and human messages, read-only | The post-merge loops and other non-instances in §2.2, pre-2026-12-02 Stop-hook evidence |
| #225 categories | The #225 spec's AC1 reason classes and its handback-cause table, read from the `tb-park-handback-channel` branch head | §2 class/row columns, §5 |
| Population discovery | Every run in the stores whose autonomy was ever goal or mandated (other projects' names withheld), with start, events, parks and first ready-pr; and every T3 thread since 2026-11-20 whose messages mention a goal run | §1 population, appendix A, AC3 cohort |

The G15 and G16 sibling runs ran as subagents of G14. Their human answers
appear in G14's thread and in their own run stores. Stop-hook notices before
2026-12-02 come from the Claude transcripts, as described in section 6.

