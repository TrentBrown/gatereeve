# Delivery: Warren-managed

Use this procedure only when `next` (or `status`) names it in
`delivery.procedure`: a candidate in a run whose Warren admission is recorded
(`delivery.basis.managed`). The host owns Git delivery. The boundary
requirements in `pr-boundary.md` apply first.

Run every GateReeve command with the command prefix the workload bootstrap
gave you; it carries the lease environment the managed operations need. If the
host's coordinator is being replaced, a command can wait up to 15 minutes for
the new one before it returns; let it finish rather than retrying it in
parallel.

1. **Slices.** A `SLICE` under local slice delivery follows
   `delivery-local-slice.md` (`slice.integrate`; no push and no backup). A
   `SLICE` under hosted slice delivery is unsupported in a managed workload:
   `delivery.mode` is `unsupported`. Deliver the whole `FEATURE` instead.
2. **Converge locally.** For the whole single-repository `FEATURE` candidate,
   meet the boundary requirements with local Verification, including the
   code-health check in each round when the run requires it. Prepare an
   assessed hosted CI plan in the Verification configuration
   (`validation.ciRequiredChecks` names the actual hosted jobs; set
   `checks[i].ciCheck` where a hosted job covers that receipt). The recorded
   `validation.ciCoverage` sorts every receipt: `hostedJob` (a planned job
   covers it), `unplannedJob` (its `ciCheck` names a job the plan omits),
   `sameTreeRerun` (no hosted job covers it) and `codeHealth` (covered by its
   own retained-receipt rule). The host requires only the planned jobs, so it
   covers any other receipt, `unplannedJob` rows included, only through a
   planned job or, for a file-existence check (`test -f <path>`) of a candidate
   file, a rerun on the identical tree. Any other uncovered receipt blocks final
   readiness: add an `unplannedJob` row's job to the plan, and note that a
   check that needs a sibling checkout does not fit a managed workload. After every candidate replacement, rerun each required runner
   gate (including `dependency-scan`) on the exact new candidate. Both independent reviews
   assess the final local Verification.
3. **Hand off.** When `delivery.next` names step `handoff`, run
   `warren handoff --cwd <workspace>`. It records the qualified local
   handoff; it does not push, open a PR or claim acceptance.
4. **Wait for the host.** Then run the `await-delivery` command
   `delivery.next` names, with the event and commit the handoff returned.
   End the agent only after that acknowledgement.

The host pushes the exact reviewed commit, opens or updates the PR, runs
hosted CI and builds the final Verification. That Verification references the
original passing local code-health receipt for the exact candidate (PROTOCOL.md,
Code health); you do not re-run code health in a hosted `ci` Verification. The
host also publishes the review summary.

List the test methods you used in your final report; the host writes the PR.

Never push, open, update or merge a PR, run `review.publish`,
`merge.prepare` or `merge.execute`, or call `slice.backup`. Do not alter the
package, leases, credentials or other repositories.

**Follow-ups.** The host applies the follow-up policy defaults during
finalization. An open high follow-up has no default: `next` reports step
`park` before the handoff.

**Blockers.** When you cannot continue, record `goal.park` without `pr`
(blockers, evidence and a structured question; PROTOCOL.md, Park record) so the
host can ask the human, then end without claiming delivery or acceptance. Do
not open a PR to park behind; the host reads the question back from the
checkpoint.

Outside the workload (an operator reading the run), `delivery.next` names
step `host`: delivery belongs to the admitted workload and its host; inspect
it with `gatereeve warren status <workflowId>`.
