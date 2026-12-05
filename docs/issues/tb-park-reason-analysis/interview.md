# Interview - tb-park-reason-analysis

**Feature start:** 2026-12-05
**Status:** active

Working design notes from the design interview. This is the P1 item "Why goal
runs come back" of [#219](https://github.com/TrentBrown/gatereeve/issues/219).
The run has goal autonomy: Trent asked for the interview to be done without
him ("let's begin with goal autonomy with those so that the interview phase and
the creation of design plan and other documents can be done autonomously as
well", 2026-12-05). Q1–Q3 restate what the grant already fixes. The agent
answered the rest from the evidence; those entries carry **Options:** and
**Reversibility:**.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**.

## Q1 — What is the deliverable?

- **Question:** Is this an analysis or a fix?
- **Answer:** An analysis. The grant says: rank why goal runs come back to the
  human, so the next fixes target the most common causes; "make no code
  changes beyond the docs". The outputs are an issue for the item, linked from
  #219; a committed report; new issues for uncovered top causes; a ready,
  unmerged PR; a status comment on #219.
- **Answered by:** human (goal grant)
- **Decision:** Docs-only analysis feature.

## Q2 — Which classification scheme?

- **Question:** What categories does each instance get?
- **Answer:** Two labels from the grant. First, the #225 park-reason class
  (`authority | judgment | clarification | external`) and, for host causes,
  the matching row of the #225 handback-cause table, noting where neither
  fits. Second, a verdict: false block, genuine park, or crash or
  infrastructure failure.
- **Answered by:** human (goal grant)
- **Decision:** Both labels on every instance.

## Q3 — Which sources?

- **Question:** Where does the evidence come from?
- **Answer:** gatereeve-telemetry data on this machine, the GateReeve run
  stores, T3 Code goal-mode threads in this project, and the Stage B pilot
  record in PR #213.
- **Answered by:** human (goal grant)
- **Decision:** All four. See Q6 for what each one could actually supply.

## Q4 — Which runs are in the population?

- **Question:** "Goal runs" could mean goal autonomy only, or also `mandated`
  (formerly `autonomous`) runs, which carry the same authority but no
  attendance rules.
- **Options:** (a) goal autonomy only; (b) goal plus mandated; (c) every run
  that ever left supervised.
- **Answer:** (a) for the ranking and the baseline. Only goal runs promise
  "never ask", so only their returns are failures of that promise. Mandated
  runs ask by design. The report lists mandated runs in an appendix count so
  the choice is visible. Include every goal run evidenced by any source: the
  local run stores (GateReeve, Warren, Fleet and personal repositories), the
  T3 goal-mode threads (a goal thread whose run crashed or never recorded
  more than its start still counts, so startup failures stay in the
  denominator), and the two Warren Stage B pilot workflows from the #213
  record. The only exclusion is a run still in progress when the analysis
  was taken, with no stop so far (this run, flaky tests and warren#8, all
  started on 2026-12-05); a run that already stopped counts whatever its age.
- **Answered by:** agent
- **Reversibility:** high; the instance table keeps run IDs, so the population
  can be recut.
- **Decision:** Goal-autonomy runs from every source: 16 in the local stores
  plus 2 Warren pilots, plus any goal run found only in a T3 thread.

## Q5 — What counts as "coming back"?

- **Question:** Which events count as an instance?
- **Options:** (a) only `PARKED` events; (b) `PARKED` plus any human input the
  run needed before its goal endpoint, plus being stuck after the endpoint;
  (c) every human message.
- **Answer:** (b). An instance is any point where the run could not continue
  toward, or settle at, its endpoint without a human. That includes a
  `goal.park`, a question asked outside a park, a stop-hook stop, a crash or
  limit the human had to restart, a host operator stepping in (Stage B), and a
  run stuck after its PR merged (#199). A human merge instruction after
  `ready-pr` is **not** an instance: the per-PR merge instruction is the
  designed endpoint. Planning approvals given while the human was present,
  before the goal grant, are not instances either.
- **Answered by:** agent
- **Reversibility:** high; each instance records its kind, so the count can
  be recomputed under (a).
- **Decision:** (b), with post-endpoint instances counted separately.

## Q6 — What can each source actually supply?

- **Question:** Are the four sources equally usable?
- **Answer:** No. Observed on 2026-12-05:
  - **Run stores** (`~/.local/share/gatereeve/run-stores`, plus in-checkout
    stores): authoritative. They hold every `PARKED`, `RESUMED`,
    `DECISION_PENDING`, human `DECIDED`, `DIAL_SET` and `GOAL_READY` event with
    timestamps and blocker text.
  - **Telemetry metrics store** (`~/.local/share/gatereeve/performance/metrics.sqlite`,
    the store the harvester uploads): its reporting projection has 2834
    workflows, mostly test fixtures (#197), and records no park event. It
    cannot count parks yet. That is what gatereeve-telemetry#32 and #224's
    park counting are for. The bucket holds copies of the same run stores,
    so reading the local stores directly loses nothing.
  - **T3 threads:** the only source for returns that leave no protocol event:
    stop-hook stops, crashes, usage limits, questions answered in chat, and
    runs stuck after a merge.
  - **#213 Stage B record:** the only source for the Warren-managed pilots,
    whose stores live on Playpen.
- **Answered by:** agent
- **Decision:** Run stores as primary, T3 threads as the supplement, #213 for
  Warren, and the telemetry gap reported as a finding.

## Q7 — How is the verdict decided?

- **Question:** When is a stop a false block and when a genuine park?
- **Options:** (a) the agent's own judgment per instance; (b) a written test
  applied the same way to each instance.
- **Answer:** (b). The test is applied in this order; the first rule that
  matches decides:
  1. **Crash or infrastructure:** a process, harness, provider, usage-limit or
     host failure, not a GateReeve decision.
  2. **Genuine park:** the decision is one the protocol reserves for the
     human and forbids deciding in advance or by default: a repository
     setting or secret, deployment, a release merge, a change to the mandate
     or requirements, or risk acceptance on an open high follow-up. These are
     genuine however often the human chose the recommended option. Also
     genuine: any answer that supplied new information or changed what the
     run did.
  3. **False block:** GateReeve stopped for a mechanical reason, or because of
     a defect since fixed or filed.
  4. **False block (policy):** the stop is correct under today's rules, the
     decision is of a kind a grant policy is allowed to settle in advance
     (a review-rounds continue, a code-health opt-out, a continuation
     allowance, a CI remedy, accept-risk on lows), and every time the
     question was asked in the population the human chose the recommended
     option without adding information.
  5. Anything left is a **genuine park**.
- **Answered by:** agent
- **Reversibility:** high; the report gives the facts behind each verdict, so a
  reader can reclassify.
- **Decision:** (b), applied in the report.

## Q8 — How is cost measured?

- **Question:** "Rank by how often and how costly." What is cost?
- **Options:** (a) human wait time (park to resume); (b) count of human
  interactions; (c) both, plus whether the fix needed host-side work.
- **Answer:** (c). Wall-clock wait between the stop and the human's answer is
  the main cost: it is idle time for the run. The report also gives the count
  of human touches. It flags as high cost any cause that needed operator work
  on the host (Stage B) or whose total wait is 8 hours or more. Wait time
  partly reflects when Trent was asleep, so the order leans on frequency,
  with wait as a tie-breaker; high-cost causes join the top group whatever
  their rank (design, Ranking).
- **Answered by:** agent
- **Reversibility:** high.
- **Decision:** (c).

## Q9 — What is the D2 baseline?

- **Question:** #224 D2 sets park-rate targets (≤10% target, ≤25% bearable,
  ≥50% faulty). What number is reported?
- **Answer:** The share of goal runs that came back to the human at least once
  before reaching their endpoint. The cohort is the 20 most recent eligible
  goal runs from the Q4 population, ordered by start time (all of them if
  fewer than 20 are eligible; at least 10). The report lists the cohort. It is counted three ways: runs with at least
  one false block, with at least one genuine park, and with at least one crash
  or infrastructure stop. The overall rate is any of the three. The report
  also gives instances per run and the rate with the round-6 policy stop
  removed, since that is the leading cause.
- **Answered by:** agent
- **Reversibility:** high.
- **Decision:** Per-run rate, split three ways.

## Q10 — Which new issues get filed?

- **Question:** For top categories with no open issue, file what?
- **Answer:** One issue per uncovered cause that ranks in the top group (by
  frequency, or high cost), each naming the evidence instances and a
  suggested direction. Every top-group cause, genuine or not, ends with an
  open issue: (1) an open issue that already covers it, named in the report;
  or (2) a new issue filed by this run. When the cause's fix already shipped
  under a closed issue, the new issue tracks confirming that fix in live
  goal runs (the Stage B rows are still NOT YET), citing the closed issue
  and its merge commit. A cause covered by an open issue gets no new comment
  on that issue.
- **Answered by:** agent
- **Reversibility:** medium; filed issues can be closed.
- **Decision:** As stated.
