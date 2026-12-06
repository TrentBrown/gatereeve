# Decisions - tb-mode-selected-delivery-guidance

**Feature start:** 2026-12-04

Permanent record of decisions promoted from `scratchpad.md` and the agent
answers in `interview.md`. All are **Answered by: agent** in a goal run unless
noted; alternatives and reversibility are in the source entries.

## DEC-1 - Delivery guidance is selected by recorded state (interview D1, D2; human)

`pr-boundary.md` holds only the requirements every boundary shares; three
procedures (`delivery-local-slice.md`, `delivery-hosted.md`,
`delivery-warren-managed.md`) hold delivery. `status`/`next` report
`delivery`, chosen from the recorded slice policy, candidate scope and Warren
admission.

## DEC-2 - Managed mode is a recorded binding (D15, D20, D25)

`warren bootstrap` records `WARREN_ADMITTED` through `warren.bind`, accepted
only inside the admitted workload. Earlier runs are recognised from the
bootstrap's own Goal grant; their `workflowId` comes from the approval-bound
issue snapshot.

## DEC-3 - Progress model (D16, D21–D24, D26, S1, S6)

`next` derives its step from recorded events and local Git refs only. Hosted
push records the remote-tracking ref itself; a later recorded step supersedes
earlier ones; requirement steps follow the protocol's order. `review.publish`
records `REVIEW_PUBLISHED`; publication and merge preparation can select the
branch's single open PR.

## DEC-4 - Closed-PR delivery retired (D8, D9, D19, S2, S5)

`keepPullRequestsClosed: true` is refused, a retained `false` accepted;
recorded identities keep a fixed `false`; closed PRs are refused by
publication, preparation and the Python PR context.

## DEC-5 - Managed blockers and finalization (D10, S3, S4)

A managed workload records a blocker as `goal.park` without `pr` and ends
(spec Amendment 2, after #224); the bootstrap prompt is
unchanged; host finalization accepts the publication record.
