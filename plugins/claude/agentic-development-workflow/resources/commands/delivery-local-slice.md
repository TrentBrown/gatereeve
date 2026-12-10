# Delivery: local slice

Use this procedure only when `next` (or `status`) names it in
`delivery.procedure`: a `SLICE` candidate under recorded
`sliceDelivery: local` (the default for new runs), inside or outside a
Warren-managed workload. The boundary requirements in `pr-boundary.md` apply
first.

1. Meet the boundary requirements on local commits. Assess local Verification
   independently; code-health receipts are required in each round when the
   run requires code health. Hosted CI is deferred to the final `FEATURE`, not
   required or asserted for this slice.
2. Record the exact accepted checkpoint with `slice.integrate` for the current
   candidate hash (`delivery.next` gives the command). It needs current
   mandatory proof, including eligible recorded autonomous review
   adjudication but not a waiver in place of verification, and either
   candidate-specific human acceptance or current unattended authority
   (delegated, mandated or goal), which re-observes release protection.
3. Inspect the retained receipt with `slice.read`. Optionally annotate the
   accepted commit with `slice.tag`. `slice.backup` pushes the exact accepted
   commit to its own existing, observably unprotected feature branch, and
   only with an explicit human authorization (never inside a Warren-managed
   workload, where the host owns Git delivery).
4. Start the next slice from the accepted checkpoint (`delivery.next` step
   `next-slice`). The final `FEATURE` follows the procedure `next` names for
   it.

Do not push (the only push is a `slice.backup` the human explicitly
authorized), do not open, publish or merge an intermediate PR, do not record
hosted CI, and do not run `review.publish` or `merge.prepare` for a local
slice. `slice.integrate` is the
protected local boundary; neither a ref nor a tag substitutes for GateReeve's
retained acceptance receipt.
