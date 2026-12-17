# Delivery: hosted

Use this procedure only when `next` (or `status`) names it in
`delivery.procedure`: a standalone hosted `SLICE` (recorded
`sliceDelivery: hosted`) or a standalone final `FEATURE`. The boundary
requirements in `pr-boundary.md` apply first. `delivery.next` names the step
you are on and its exact commands (`delivery.next.repositories` lists them per
repository). The steps, in order:

1. **`requirements`.** Converge the paired review on local commits with local
   Verification, as `pr-boundary.md` requires.
2. **`push`.** After the pair qualifies, push the exact candidate head once.
   The named command also records the remote-tracking ref GateReeve reads to
   know the push happened. Pushing before convergence draws a warning, not a
   denial.
3. **`ci`.** Make sure each repository has an open PR (draft or ready for
   review; draft status is never a precondition): the named command opens
   one only when none is open. Then record the hosted CI run of every
   repository as one `ci` Verification for the exact heads; the runner-role
   CI check qualifies the converged reviews without a re-review. When the run
   requires code health, re-run the `code-health` check in that final `ci`
   Verification on the identical tree; a passing receipt for the same
   repository covers each consumed code-health receipt (PROTOCOL.md, Code
   health).
4. **`ci-failed`.** If hosted CI fails, check the review budget first. At the
   automatic limit, park for a human repair decision before editing even
   when the last review was clean. After resumption, follow the scope of
   that decision. A review beyond the automatic limit still requires
   separate approval. At exhaustion stop and hand back before repairs.
   When permitted, fix locally as a new candidate, run one
   paired delta round on the fix, then push and rerun CI. A failure you
   attribute to a flaky job may instead be rerun and recorded as a new `ci`
   Verification on the same head.
5. **`publish`.** Once acceptance evidence qualifies, run `review.publish` so
   each PR description carries the current independent review summary for the
   candidate head. Without `--number` it selects the single open PR whose head
   is the checked-out delivery branch. The operation returns the pinned local
   HTML explainer and any configured Mutineer advisory; lead with the
   explainer link for human or agent review. If generation fails, retry
   publication using the retained verification and review. Republish after
   any new review or candidate. For opted-in repositories, Mutineer runs
   against the pinned target only at this handoff; the local explainer and
   thread summary link to the detailed report retained in the acceptance
   packet. Offer pruning separately when a maintainer requests it.
6. **`authorize`, then `merge`.** Present the exact candidate and risks for
   human acceptance unless an applicable recorded standing acceptance grant
   already covers this work, or the run is delegated and the candidate is a
   fully passing `SLICE` PR into the integration branch (`delegation.apply`;
   PROTOCOL.md Delegated autonomy). When all required gates PASS,
   `authorization.apply` can record exact candidate acceptance with a
   standing grant's event hash. `merge.prepare` produces the action;
   `human.decide` records the actual authorization, or `authorization.apply`
   derives it from an explicitly permitted standing merge grant.
   Acceptance-only permission cannot merge. `merge.execute` rechecks gates,
   authority and the published summary before execution.
   - Slice PRs target the integration branch; the final PR runs from the
     integration branch into the release branch. A release-branch merge needs
     a per-PR human instruction ("merge #N") recorded as `authorize-merge`
     bound to that PR; the agent then runs `merge.execute`. Standing grants
     never cover the release branch.
   - If GitHub refuses an authorized merge under a hosting rule, report the
     `EXTERNAL_BLOCKER` to the human as an external blocker, not a gate
     failure, and retry `merge.execute` after it is resolved.
   - Deployment remains separately authorized.
7. **`next-slice` or `complete`.** After a slice is integrated, prepare the
   next candidate. After the feature is integrated, decide every follow-up
   (`follow-ups`) and pass the completion milestone.

## Goal runs

In a goal run the final `FEATURE` ends at step `ready`: a ready, unmerged PR
whose description carries the published summary, with acceptance qualified
and every follow-up decided. Apply the follow-up policy defaults (step
`follow-ups`) **before** publishing, so the published summary carries them.
An open high follow-up has no default: `next` reports step `park`.
Stop at `ready`; the release merge needs the human's per-PR instruction.

At a real blocker, keep an open PR (draft or ready) whose description lists
every blocker, record `goal.park`, and ask through the harness question tool.
While hosted CI or review bots are pending, wait with a PR watcher instead of
ending the turn.

Never merge with a shell `gh pr merge` or `gh api` merge call, or `git push`
to the integration or release branch.
