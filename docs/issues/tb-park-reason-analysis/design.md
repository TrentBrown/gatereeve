# Design - tb-park-reason-analysis

**Status:** draft

P1 item "Why goal runs come back" of
[#219](https://github.com/TrentBrown/gatereeve/issues/219). Interview:
[interview.md](interview.md) Q1–Q10.

## Problem

Goal autonomy promises that a run never asks the human and ends at a ready,
unmerged PR. In practice goal threads keep returning to Trent. Nobody knows
which causes dominate. #224 D2 sets park-rate targets but no baseline exists,
and the #225 park record has a reason-class scheme that has not been tested
against real stops.

## Intent

Produce an evidence-based ranking of why goal runs come back, so the next
fixes target the most common and most costly causes. Measure the D2 baseline.
Check the #225 categories against real stops. Change no code.

## Chosen shape

- **Population (Q4):** every goal-autonomy run evidenced by any source: the
  local run stores (16), Warren Stage B Pilots A and B from the #213 record
  (2), and any goal run found only in a T3 thread, including one that crashed
  at start. The only exclusion is a run still in progress at analysis time
  with no stop so far. Mandated runs are counted in an appendix only.
- **Instance (Q5):** any point where a run needed a human before it could
  reach or settle at its endpoint. Sources: `PARKED`, `RESUMED`, human
  `DECIDED` and `DECISION_PENDING` events in the run stores; stop-hook stops,
  crashes and chat interventions from the T3 threads; operator actions in the
  #213 record. Post-merge stuck runs count separately. A human merge
  instruction after `ready-pr` is the designed endpoint, not an instance.
- **Labels (Q2, Q7):** each instance gets a cause (a short, specific
  category), a #225 `reasonClass` and cause-table row (or "does not fit"),
  and a verdict (false block, false block (policy), genuine park, or crash or
  infrastructure), using the written test in Q7.
- **Cost (Q8):** wait from the stop to the human's answer, human touches, and
  a flag for host-side operator work. The stop time is the `PARKED` event,
  or the T3 message where the run stopped. The answer time is the human
  event or message that **resolves that stop**: the `RESUMED` or human
  `DECIDED` event recording the answer, or the human message giving the
  decision the run then acted on. A human reply that only asks for more
  context does not end the wait. A stop never answered is measured to the
  analysis time and marked "open"; it is an instance like any other. An
  instance needs evidence that the run needed a human: a recorded stop
  (`PARKED`, or a T3 message where the run stopped for the human) whether
  answered or not, or a human event or message that unblocked it. Where
  that evidence exists but a time is not recorded, the wait is "unknown":
  it counts as an instance (and, if answered, a human touch), adds nothing
  to total wait, and the ranking table shows how many of a cause's
  instances have unknown wait. The 8-hour
  high-cost threshold uses known waits only.
- **Ranking:** causes ordered by instance count, then by runs affected, then
  by total wait. The **top group** is the first five causes in that order,
  plus any other cause flagged high cost: it needed host-side operator work,
  or its total wait is 8 hours or more. A high-cost cause is shown with its
  flag in the ranking table, so infrequent but expensive causes stay visible.
  Every top-group cause ends with an open issue: one that already covers
  it (named), or a new issue filed by this run. When the cause's fix already
  shipped under a closed issue, the new issue tracks confirming the fix in
  live goal runs and cites the closed issue and merge commit (interview
  Q10).
- **Baseline (Q9):** the cohort is the 20 most recent eligible goal runs by
  start time (all of them if fewer than 20 are eligible, which must still be
  at least 10). The rate is the share of the cohort that came back before
  its endpoint, split by verdict, plus instances per run. The report lists
  the cohort with start times.
- **Telemetry finding (Q6):** the harvested metrics store cannot count parks
  today; the report says so and points at gatereeve-telemetry#32.

## Outputs

- `report.md` in this folder: method, instance table, category ranking,
  baseline, #225 fit notes, issue mapping, limits.
- An issue for this item, linked from the #219 checklist.
- New issues for uncovered top causes.
- The lifecycle docs for this run, a ready unmerged PR, and a #219 status
  comment.

The extraction scripts are throwaway (session scratch). The report quotes
the queries' results and names the stores, so a reader can rerun them.

## Alternatives rejected

- **Count only `PARKED` events.** Misses the costliest returns: questions
  asked through a parent thread, stops with no protocol event, and post-merge
  stuck runs.
- **Use the telemetry projection.** It holds no park events and is dominated
  by test fixtures.
- **Commit the extraction script.** The grant says docs only, and the scripts
  read private local stores. The report documents the method instead.

## Risks

- **Classification bias:** the analyst is a GateReeve agent judging
  GateReeve. Mitigation: a written test (Q7), and facts given per instance so
  that a reader can reclassify.
- **Small sample:** 18 runs. Ranks among causes with one or two instances are
  not meaningful; the report says so.
- **Wait time reflects Trent's sleep:** overnight runs inflate waits. Ranking
  leans on frequency (Q8).

## Changes

None yet.
