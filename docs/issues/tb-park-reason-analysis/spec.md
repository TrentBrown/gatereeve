# Spec - tb-park-reason-analysis

**Feature:** `tb-park-reason-analysis`
**Created:** 2026-12-05
**Issue:** #229 (program #219, P1)

## Summary

When this branch is complete, `report.md` in this folder explains why
goal-autonomy GateReeve runs come back to the human. It lists every instance
in the population, classifies each one, ranks the causes, gives the #224 D2
baseline park rate, checks the #225 park-reason categories against real stops
and maps each top cause to an issue. The approved [design](design.md)
controls scope. No code changes.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. For this docs-only
feature the build and test items are met by the repository's hosted Plugin CI
on the final head plus the local planning lint. No file outside
`docs/issues/tb-park-reason-analysis/` changes.

## Failure model

Handled conditions:

- **FM1 — Incomplete sources:** a return to the human that left no protocol
  event (a stop-hook stop, a crash, a question asked in chat). The T3 thread
  sweep supplies it, or the report names the gap.
- **FM2 — Unreadable or empty sources:** the telemetry store holds no park
  events; the Warren pilot stores live on another host. The report says which
  source supplied what and what could not be read.
- **FM3 — Ambiguous verdicts:** a stop that fits two verdicts. The written
  test in interview Q7 decides, and the report gives the facts so a reader
  can reclassify.
- **FM4 — Categories that do not fit #225:** recorded as "does not fit" with
  the reason, not forced into a class.
- **FM5 — Small numbers:** causes with one or two instances are labelled as
  such; no rate is reported for them.

Outside the model: runs on other machines (aws-1, upcloud-1) and Warren runs
other than the two Stage B pilots. The report states this limit.

## Acceptance Criteria

- **AC1. Instance table.** `report.md` lists every instance in the
  population (design: every goal run in the run stores, the two Warren
  pilots, and each goal run found only in a T3 thread; FM1). An instance is
  a point where the run needed a human before it could reach or settle at
  its endpoint (design, Instance). The unit is the **blocker**: each
  distinct blocker that alone would have stopped the run is one instance.
  A stop with its resolving human answer is never two instances. A single
  stop whose question covers two independent blockers is two instances,
  sharing the stop's wait and its one human touch. An unanswered stop is
  still an instance. Pre-grant planning approvals and the endpoint merge
  instruction are not instances. Instances after the merge instruction or the merge are listed
  separately as post-endpoint. Each row gives the run (feature and run ID
  prefix, or Warren workflow), the T3 thread ID where one exists, the date,
  what stopped it (blocker text or a faithful summary), the cause, the #225
  `reasonClass` and cause-table row or "does not fit", the verdict (false
  block, false block (policy), genuine park, or crash/infrastructure) with
  the number of the interview Q7 rule that decided it, the wait, the
  evidence source, and a stop ID that names the stop and its resolving
  human or operator action (rows sharing a stop share the stop ID, and with
  it the wait and the touch). For Q7 rule 2, an answer "changed what the run did" when
  the human chose an option other than the one the agent recommended, or
  added instructions beyond the chosen option.
- **AC2. Cost and ranking.** Wait follows the design's Cost rule. It runs
  from the stop (`PARKED` event or T3 stop message) to the human event or
  message that resolves that stop, from store or T3 timestamps. An
  unanswered stop is measured to the analysis time and marked "open". A
  missing time gives "unknown". Causes are ranked by instance count, then
  runs affected, then total known wait. A wait shared by two instances of
  one stop counts once toward each distinct cause among them (once in a
  cause both belong to) and only once in the overall total. The ranking table gives, for each cause, its instances, runs,
  human touches (human or operator answers or actions resolving its
  instances; a shared answer counts once per cause), total known wait,
  count of unknown waits, verdicts, high-cost flag with its reason
  (host-side operator work, or 8 hours or more of known wait) and top-group
  membership. The top group is the first five causes plus every high-cost
  cause. A tie on all three keys is broken by more human touches, then by
  lower cause number, so exactly five causes rank first to fifth. Each top-group cause
  names an open issue that covers it or a new issue this run filed. Where a
  fix already shipped under a closed issue, the new issue tracks confirming
  it in live goal runs and cites the closed issue and merge commit.
- **AC3. Baseline.** The D2 cohort is the 20 most recent eligible runs of
  the population by start time (all of them if fewer than 20; at least 10).
  The report lists the cohort with start times (appendix), and for each
  cohort run which sources covered it. A run whose sources are incomplete
  (FM1, FM2) is marked. When one or more runs are marked (FM1, FM2), each cohort-level rate
  (overall, each verdict split, and each cause-removed rate) is given as a
  range. The low end counts only observed instances. The high end adds, to
  that row's numerator, every marked run not already counted in it, all
  marked runs together, as if each had one more unobserved pre-endpoint
  instance of the row's kind. It gives the rate
  of cohort runs that came back before their endpoint, overall and split by
  verdict (runs with ≥1 false block, ≥1 genuine park, ≥1
  crash/infrastructure), with numerators and denominators. It also gives
  instances per run and the rate without the leading cause. Post-endpoint
  instances are counted in a separate row.
- **AC4. #225 fit.** For every cause, the report gives the #225 class and
  cause-table row it maps to, or says it does not fit and what is missing
  (for example, no policy-file kind or host row for it).
- **AC5. Method and limits.** The report names each source, what it
  contributed, the population rules (interview Q4–Q5), the verdict test (Q7)
  and its limits (FM1–FM5, sample size, other hosts).
- **AC6. New issues.** Every top-group cause with no open covering issue
  has a new issue in `TrentBrown/gatereeve` citing its instances. The report
  links each one.
- **AC7. Docs only, linked and delivered.** The branch changes only files
  under `docs/issues/tb-park-reason-analysis/`. The #219 checklist line for
  this item links #229. The PR into `main` is open, ready, unmerged, on the
  candidate head, and closes #229.

**Endpoint, outside the rubric:** after acceptance the run publishes the
review summary, reaches `goal.terminal ready-pr` and posts a #219 status
comment with the headline numbers (the overall and split park rate, the top
causes and the new issue numbers). These steps follow acceptance, so no
boundary review can assess them.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 — Instance table is complete, faithful and classified by the test | The table holds one row per blocker under the AC1 rule for each of these: every `PARKED` event and every stop the human resolved before the endpoint in the goal runs' stores; every return found in the T3 sweep, including T3-only ones; and every operator step in the #213 Pilot A and B record that needed the human or operator. Each row has every AC1 field. Each verdict names its Q7 rule, and that rule is the first one in Q7 order that holds on the row's stated facts. Spot-checked rows match their source. Post-endpoint instances are in their own table. | One of the pass conditions is unmet, including: a store stop, T3-only return or pilot stop missing; a stop and its answer counted as two instances; two independent blockers of one stop merged into one; a pre-grant approval or merge instruction counted; a field missing; a verdict whose named rule does not hold, or where an earlier rule holds; or a row contradicting its source. | Run-store queries cited in the report; #213 `verification/stage-b-preflight.md`; T3 thread IDs |
| R2 | AC2 — Cost, ranking and issue mapping | Waits follow the Cost rule, including open, unknown and shared waits. The ranking table has every AC2 column, and every per-cause number (instances, runs affected, touches, total known wait, unknown-wait count, verdict counts) and high-cost flag recomputes from the instance table. Its order matches the stated keys, the top group follows the rule, ties broken as stated, and every top-group cause names an open issue that covers it or a new issue filed by this run (with the closed issue and merge commit when a fix shipped). | One of the pass conditions is unmet, including: a per-cause number that does not recompute from the instance table; a wait not following the rule; an unknown or open wait silently dropped; a shared wait double-counted in the overall total; a missing or wrong touch count or stop ID; a wrong high-cost flag; an order that contradicts the counts; a tie broken another way; or a top cause mapped to nothing, to only a closed issue, or to an issue that does not cover it. | Report ranking table against the instance table; `gh issue view` of each cited issue |
| R3 | AC3 — Baseline is computed as defined | The cohort follows the AC3 selection rule and is listed with start times and source coverage. The overall, split and cause-removed rates and the instances-per-run figure recompute from the instance table, with numerators and denominators shown, cohort-level ranges aggregated over all marked runs as AC3 requires, and post-endpoint instances separate. | One of the pass conditions is unmet, including: a cohort that breaks the selection rule; source coverage not shown; a missing or wrongly aggregated range; a missing instances-per-run figure; arithmetic that does not match the table; or a definition that differs from interview Q9. | Report baseline section and appendix A against the table and the run stores |
| R4 | AC4 — #225 fit is reported | Every cause in the ranking appears in the fit section, mapped to a #225 class and row or listed as not fitting with what is missing. | One of the pass conditions is unmet, including: a ranked cause absent from the fit section, or a cause forced into a class without comment. | Report fit section; #225 spec handback-cause table |
| R5 | AC5 — Method and limits | Sources, contributions, population rules, verdict test and limits are stated. | One of them is missing or contradicts the interview. | Report method section; interview.md |
| R6 | AC6 — New issues filed | Each top-group cause with no open covering issue has a filed issue that cites its instances, and the report links it. | One of the pass conditions is unmet, including: a missing issue, an issue without evidence, or an unlinked issue. | `gh issue view` of each new issue |
| R7 | AC7 — Docs only, linked and delivered | `git diff --name-only` against the feature base lists only this folder; the #219 checklist line links #229; the PR into `main` is open, ready, unmerged, on the candidate head, and closes #229. | One of the pass conditions is unmet, including: another file changed, the checklist line unlinked, or the PR in another state. | Verification checks on the diff, the #219 body and the PR state |

## Changes
