# Design - tb-park-rate-reducers

**Status:** draft

## Problem

Half of the analysed goal runs (9 of 18) came back to the human before a ready
PR (#229, report in `docs/issues/tb-park-reason-analysis/report.md`). Three of
the top causes are GateReeve behaviour this wave can change:

- **#230 (cause C1, 7 instances, 21.7 h of wait; C11 after the endpoint).**
  The round policy hands every review scope back to the human at round 6. In a
  goal run that is a `goal.park`, and every one was answered "Continue" with
  nothing added. Clearing the park by setting autonomy to supervised also
  dropped the implementation authorization, because the CLI has no
  `run.continue` command.
- **#232 (cause C6, 8.4 h).** A spec rubric row required evidence that exists
  only after acceptance (`review.publish` readback, `goal.terminal ready-pr`).
  No boundary review can see it, so a reviewer rated it UNAVAILABLE every
  round; UNAVAILABLE cannot be adjudicated, so the run parked.
- **#236.** `excluded()` in `evidence.js` treats every Markdown file under
  `docs/issues/<feature>/` as workflow history. A deliverable kept there (the
  #229 report) is invisible to reviewers, Verification is reused across heads
  that change only it, and the review round counter never advances, so the
  round-6 hand-back silently never applies (fails open).

## Intent

Remove these three causes without weakening any check: a goal run continues
while its reviews are converging and parks only when they are not; specs
cannot contain rows a boundary review can never evidence; and deliverables
in the feature folder are reviewed, verified and counted like any other
source.

## Chosen shape

### 1. Goal round continuation (#230)

`round-policy.js` gains a pure policy, `goal-round-continuation/1`:

- **Cap.** `GOAL_ROUND_CAP = 10`. Rounds 6 to 10 may continue without the
  human; round 11 and later need a human `review-rounds` decision, an `amend`
  or a `waive`, as round 6 does today. Grounding: interview Q3.
- **Open blocking count of one report.** Findings flagged `blocking` with a
  severity other than `low`, plus `present` dispositions of earlier findings
  of the scope that were flagged blocking with a severity other than `low`.
- **Round count.** Each provider's latest report in the round is its
  perspective (as in the round policy), whatever its outcome. Boundary
  scope: the round is complete when at least two distinct providers report
  and every provider's latest report is PASS or FAIL; its count is the sum
  over those latest reports. A later UNAVAILABLE same-revision re-review
  therefore makes the round incomplete; it never lowers the count. Planning
  scope: the latest review of the round; complete when it is PASS or FAIL. Rounds are matched
  by the scope's epoch, so a closed scope's rounds never count.
- **Rule.** Before round *r* (6 ≤ *r* ≤ 10) starts, compare round *r*−1 with
  the latest complete round before it:
  - round *r*−1 incomplete → `hand-back` ("no complete review of round
    *r*−1; re-review that revision before reviewing a changed source");
  - round *r*−1 count is 0 → `continue`;
  - no complete earlier round → `hand-back`;
  - count(*r*−1) < count(earlier) → `continue`;
  - otherwise → `hand-back` ("findings stopped going down: *a* → *b*");
  - *r* > 10 → `hand-back` ("cap reached").
- **When it runs.** At each entry path that starts a review of a new
  revision (`review.execute`, a selection-tagged `gate.execute` review, a
  planning review), before `assertRoundOpen`: when the run is at goal
  autonomy, the scope is open, the new round would be 6 or later, and no
  human `review-rounds` decision covers the scope. The evaluation is
  recorded as a `ROUND_CONTINUATION` event: `{reviewScope, epoch, round,
  revision, outcome, reason, policy: {id, cap, rule}, evidence: {compared:
  [{round, revision, complete, blocking}]}, autonomy: <goal dial event>}`.
  It is appended only when it differs from the latest evaluation recorded for
  that scope, epoch and round (the operation identity includes the evidence
  digest, so concurrent peers record one), and the latest evaluation of a
  round governs. A recoverable `hand-back` (round *r*−1 incomplete) is
  therefore re-assessed at the next attempt once a same-revision re-review
  has completed round *r*−1.
- **Projection and enforcement.** `ROUND_CONTINUATION` appends to the
  scope's `continuations`. `roundDecision(state, scope, round)` returns the
  latest human decision at round 6 or later (unchanged meaning: it covers
  every later round), or else the latest evaluation of exactly that round
  when it is `continue`, the run is at goal autonomy and the evaluation's
  `autonomy` is the current autonomy dial event. Any autonomy change voids
  every recorded `continue`. In a goal run, `assertRoundOpen` refuses to start
  round *r* ≥ 6 without a decision for round *r* (`scoped.round + 1`): a
  `hand-back` evaluation therefore uses no round. The refusal message depends
  on the reason. For an incomplete round *r*−1 it names the recovery: re-review
  the round *r*−1 revision (prepare that same candidate content again if the
  source moved) and retry; park only if its reviews stay incomplete. For
  "cap reached" and "findings stopped going down" it tells the goal run to
  park, with the recorded reason. `roundHandBack` checks the decision
  for the round under review. In other autonomies round 6 still starts
  without a decision and does not qualify, as today.
- **Human answer to a goal park.** A human `review-rounds` decision is also
  accepted when the scope is below round 6 but its latest evaluation is a
  `hand-back` for the next round; the decision row then records that round,
  so it covers round 6 onward as a human continue does today.
- **Unchanged.** Supervised, delegated and mandated runs; a human
  `review-rounds` decision; `refuseLateAdjudication` (adjudication and
  autonomous planning judgment stay refused from round 6); bands (rounds
  past 6 keep the rounds 4–5 band).
- **Status.** `status.rounds.scopes[]` gains `continuation` (the latest
  evaluation of the scope: round, outcome, reason, cap) and the advice names
  it.
- **Clearing a park.** New CLI subcommands `gatereeve run continue <file>`
  and `gatereeve run pause <file>` over the existing `run.continue` and
  `run.pause` operations. The goal skill and USER-GUIDE say to clear a park
  only with a human `run continue`, never by changing autonomy.

### 2. Post-acceptance rubric rows (#232)

`specificationRules` (planning.js) gains a rule. A rubric row that is not
marked `After merge:` fails when its Pass or Evidence field names this run's
post-acceptance state or a lifecycle phase: `goal.terminal`, `GOAL_READY`,
`REVIEW_PUBLISHED`; a readback of the review publication (`review.publish`,
`publish-review` or "publication" anywhere in the row's Pass and Evidence
fields together with "readback" or "read back" anywhere in them); `ready-pr`
together with a reference to this run's own status anywhere in those fields
("this run", "the run reaches/reports/ends/shows", "the run's status", "run
status", "status reports/shows", "this PR"); or the phrases "after acceptance", "post-acceptance", "once
acceptance", "after merge" (not the `After merge:` marker), "post-merge" or
"after the PR merges". No exemption applies (a field that also names tests
is still flagged). Operation and state names on their own (`review.publish`,
`ready-pr`, `merge.execute`) are not flagged, because features test them as
behaviour; `ready-pr` is flagged only with a self-reference, which no
behaviour-test row in the existing specs uses (interview Q9 has the scans). The problem text
names the row and the fix: keep only pre-acceptance evidence (PR open, ready,
unmerged, on the candidate head, closes the issue) and leave publication and
the goal endpoint outside the rubric, or mark the row `After merge:`.
`PLANNING_POLICY` becomes `planning-facts/3`, so a spec validated under an
earlier policy reports it as a warning (existing grandfathering). Guidance:
the spec-draft and spec-validate commands and the goal skill state the rule;
the goal skill and PROTOCOL.md state that an in-mandate amendment fixing such
a row is recorded under autonomous-evaluator authority without a park.

### 3. Feature-folder deliverables are source (#236)

`excluded(path, featureRelative)` in `evidence.js` changes only for paths in
the current feature's own folder: a Markdown file there is reserved only when
it is a workflow record (the lifecycle documents, `brief.md`,
`follow-ups.md`, the recognized reports plus `pattern-status.md` and
`learning-recommendations.md`, `.gatereeve-current/`, the artifact areas).
Every other Markdown file in the current feature folder is application
source. Other features' folders are unchanged (all Markdown reserved as
history). Consequences, all through the existing content identity:
reviewers see the file in the candidate diff, Verification applicability
changes with it, and a new revision counts a new round. The dirty-source
refusal names the path and says to commit the file as a deliverable or move
it out of the feature folder. PROTOCOL.md (Source and retained-record
classification) states the rule.

## Alternatives considered

- #230: a policy in the #225 policy file or the goal grant, with a
  configurable cap. Rejected for now: Trent decided the rule, and a constant
  recorded in every continuation keeps it auditable; a configurable cap can
  come with #231's grant policies.
- #230: "no new high finding" as the convergence test. Rejected: it does not
  detect findings that stop going down (interview Q4).
- #232: reclassify flagged rows as `After merge:` automatically. Rejected:
  silent. Flagging operation names with an exemption for fields that name
  tests. Rejected: the exemption admits a real readback requirement
  (interview Q9).
- #236: receipts only, refusing feature-folder-only candidates, or a declared
  deliverables list (interview Q10).

## Constraints

- No release files change (concurrent rc.40 release thread).
- Fail closed, then self-heal: an incomplete round hands back with the way to
  complete it; a pre-change candidate holding a deliverable fails its pinned
  manifest check and is prepared again.
- Human `review-rounds`, `amend` and `waive` keep their meaning in every
  autonomy.
- New protocol modules are listed in `plugin-src/contracts/workflow-inventory.json`;
  the desktop app's staged copy is regenerated.

## Open risks

- An older GateReeve reading a run with a `ROUND_CONTINUATION` event refuses
  it as unsupported (fails closed). A Warren host older than the workload's
  plugin would hit this; hosts are updated with each release.
- The #232 rule is lexical. A row that uses other words for post-acceptance
  evidence passes the lint; the independent planning review still assesses
  feasibility of evidence. A row that uses a flagged phrase in another sense
  is flagged and must be reworded.
- Agents that keep scratch Markdown notes in the feature folder must commit
  or move them before preparing a candidate.

## Changes
