# Decisions - tb-park-reason-analysis

Permanent decision record, promoted from [scratchpad.md](scratchpad.md) at the
PR boundary.

All entries were made by the agent under the goal grant and are
reversible; the report keeps the facts needed to recount under the other
option.

## S1 — Count blockers, not stops

- **Decision:** a stop whose question covers two independent blockers is two
  instances that share one stop ID, wait and touch (spec AC1). This applies
  to G8 (I5, I6), G12 (I10, I11), G16 (I15, I16) and G15 (I17, I18).
- **Options:** one instance with a mixed verdict; two instances.
- **Why:** either blocker alone would have stopped the run, and in G15 and
  G16 their verdicts differ (policy-settleable against genuine). One
  instance would force one verdict and hide the other cause. A spec review
  (round 2) asked for one consistent rule.
- **Answered by:** agent
- **Reversibility:** high; merging them changes instance counts but no
  overall run-level rate.

## S2 — The #223 post-acceptance row: the UNAVAILABLE review is a false block, the amendment is genuine

- **Decision:** I11 (Codex UNAVAILABLE because the row needed
  post-acceptance evidence) is a false block under rule 3, a spec-authoring
  defect filed as #232. I12 (approving the amendment) is a genuine park
  under rule 2, because it changed the requirements.
- **Options:** classify both as false blocks, arguing that in-mandate
  amendments are not reserved for the human; or follow the pinned Q7 text.
- **Why:** an earlier draft called I12 a false block. Boundary review round
  3 pointed out that Q7 rule 2 names "a change to the mandate or
  requirements". An earlier rule that holds decides, so I12 is genuine. The
  report still notes that #232 would have avoided the amendment.
- **Answered by:** agent
- **Reversibility:** high; G12 is in both the false-block and genuine rows
  either way.

## S3 — Treat repository CI settings and secrets as genuine (I7–I9, I16)

- **Decision:** genuine park, even though the T3 sweep called the missing
  secret "crash/infra".
- **Why:** verdict rule 1 is for process, harness or host failures. A
  missing repository secret or a disabled Actions setting is configuration
  only the owner can change, which is rule 2.
- **Answered by:** agent
- **Reversibility:** high.

## S4 — Instances with no human action are not counted

- **Decision:** Stop-hook stall admissions during the run's own waits, G13's
  self-cleared version skew, and "Server shut down" cancellations while
  already parked (T3 re-delivered the answer) are listed, not counted.
- **Why:** design, Cost: an instance needs a recorded stop for the human or a
  human action. These had neither.
- **Answered by:** agent
- **Reversibility:** high.

## S5 — Evidence the report through a Verification receipt

- **Observation:** GateReeve strips the feature folder from the reviewed
  source as reserved workflow history (`assertSourceIsolation`). Boundary
  round 2 found no `report.md` in the candidate tree, and the Verification
  was reused from an earlier head because the stripped tree had not changed.
- **Decision:** keep `report.md` under the feature folder, as the goal grant
  asks. Add a Verification check that prints the head commit, the report's
  blob ID at that commit, and the report text. Reviewers then read the exact
  committed report from a receipt bound to the candidate head.
- **Options:** (a) move the report into the reviewed tree and amend the spec
  (AC1 and AC7 name the folder). That needs a sixth spec review, which is
  itself a round-6 hand-back. (b) The receipt, with no spec change.
- **Answered by:** agent
- **Reversibility:** high; the report can move later with a one-line pointer.

## S6 — Split Pilot A and decide its code-health stop by rule 3

- **Decision:** Pilot A has two instances. I19 is the code-health stop,
  which used up the allowance; Trent opted out and extended it. I20 is the
  operator reconnecting the controller after a context-guard refusal. I19
  is a false block under rule 3: #213 decision B18 records that admission
  should have refused the missing setup, and that gap is fixed (207098c7,
  4a5e87c3). The new cause C13 is added to #233.
- **Options:** keep one Pilot A row under rule 4; split it and use rule 4;
  split it and use rule 3.
- **Why:** boundary review round 3 found that the operator step was a
  separate blocker, and that rule 4 cannot be shown because the #213
  record does not say which option was recommended. Rule 3 comes earlier
  and holds on the record.
- **Answered by:** agent
- **Reversibility:** high.

## S7 — Reclassify I5 and I16, and add I25

- **Decision:**
  - I5 (confirming the #148 sequencing) is a false block under rule 3. The
    answer kept the planned scope; the reviewer lacked the sequencing
    record, a review-packet defect filed as #234.
  - I16 (accepting local CI over Codex's medium finding) is genuine under
    rule 5. Waiving a medium finding is not reserved under rule 2, and the
    #224 policy kinds cover accept-risk on lows only, so rule 4 does not
    hold.
  - G10's first park also asked a scope question that Trent settled as a
    human `amend`. It is added as I25 (cause C14, genuine under rule 2).
- **Options:** keep the earlier rule-2 labels; apply the rules as written.
- **Why:** boundary review round 4 showed the earlier labels named rules
  that do not hold on the rows' facts.
- **Answered by:** agent
- **Reversibility:** high.

## S8 — Post-endpoint loops, E13, and two more Pilot A operator steps

- **Decision:**
  - The post-merge Stop-hook loops count as instances only when a human
    acted. That is G13 (E8), where Trent interrupted the turn. The other
    seven are listed as non-instances.
  - E13 (the Playpen deployment scope decision) gets cause C15.
  - C11 and C12 get their own fit rows.
  - The complete #213 record shows two more Pilot A operator steps: the
    bootstrap descriptor remedy (I26) and the `gh` publication retry
    (I27). Both are added, and #233 now covers them.
- **Why:** boundary review round 5 showed that the earlier count broke the
  report's own instance rule, that one post-endpoint row had no cause, and
  that the pilot receipt was truncated.
- **Answered by:** agent
- **Reversibility:** high.

## S9 — Split the post-merge waivers on Warren PR #3, and widen discovery

- **Decision:** E14 (skip the release check) and E15 (waive the Codex FAIL
  settled under goal) are two instances, with separate asks and decisions.
  The discovery receipt also matches question-tool answers and goal-run
  branches, so G1 and G10, whose grants came through the question tool,
  appear in it.
- **Why:** boundary review round 6.
- **Answered by:** agent
- **Reversibility:** high.

