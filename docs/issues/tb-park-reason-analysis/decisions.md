# Decisions - tb-park-reason-analysis

Permanent decision record, promoted from [scratchpad.md](scratchpad.md) at the
PR boundary.

All four entries were made by the agent under the goal grant and are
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

## S2 — Classify the #223 post-acceptance-row amendment parks (I11, I12) as false blocks

- **Decision:** false block (spec-authoring defect), not a genuine park.
- **Options:** genuine (requirements change, verdict rule 2); false block
  (rule 3).
- **Why:** rule 2 covers decisions the protocol reserves for the human, and
  answers that changed what the run did (spec AC1: a non-recommended option
  or added instructions). An in-mandate amendment can be recorded by the
  autonomous evaluator (PROTOCOL.md, Mandated autonomy), so this one was not
  reserved. Trent chose the recommended amendment with no additions. Rule 3
  then holds: the row was a spec-authoring defect.
- **Answered by:** agent
- **Reversibility:** high; reclassifying moves G12 from the false-block row to
  the genuine row and leaves the overall rate unchanged.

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
