# Pr Boundary

Read `<plugin-root>/resources/PROTOCOL.md` for the current operation/input contract.

Prepare a pinned candidate from clean application source and current approved
requirements. Declare readiness explicitly; this launches no evaluator. Choose
the order of focused checks and independent reviews. `review` consumes actual
Verification and assesses code, every criterion, CI/local alternative scope,
project rules, material decisions and all relevant findings in each of two fresh provider contexts.
Use review.select and review.execute for the required pair; request additional review only when risk or uncertainty warrants it.
Context, packet and retention are checked automatically at their milestone.
Run `gate.execute ["dependency-scan"]` on each prepared candidate before
acceptance; it fails only on high or critical npm vulnerabilities the branch
introduced. After changing a manifest or lockfile, scan the working tree with
vulnicide (`vulnicide deps build --target <dir>`,
`vulnicide deps explain --target <dir>`) and fix with the remediate-vuln skill
before moving on. The gate needs vulnicide 1.3.0 or later and an authenticated
Snyk CLI. A repository's base-branch `.gatereeve/dependency-scan.json` may decline
it or exclude dev dependencies, with a reason.
Reuse qualifying proof or request targeted independent delta review covering
changed code and interactions. Preserve original failures and supported findings.
Run review rounds on local commits: each round consumes local Verification with
receipts on the candidate tree for the focused tests of every changed area and
every affected suite. Follow the round policy (PROTOCOL.md): from round 4 only
high findings and medium regressions of the previous fix block, and at round 6
stop for the human (continue, amend, waive or split; a goal run records
`goal.park`). Include a `purpose: "code-health"` check in each round's
Verification for either delivery mode when the recorded run requires it; the
core runs the wrapper (PROTOCOL.md, Code health). FAIL or UNAVAILABLE keeps
the round from qualifying until fixed, approved or waived by the authorized
human. For hosted SLICE or final FEATURE, also include it in the final `ci`
Verification. For a `SLICE` under recorded `sliceDelivery: local` (the default
for new runs), independently assess local verification and then record the
exact accepted checkpoint with `slice.integrate`. Do not create an intermediate
PR or assert hosted CI. Use `slice.read` for the retained receipt; optionally
`slice.tag` or `slice.backup` with the applicable authority. Proceed to the next
slice from the accepted checkpoint; the hosted-only publication and merge steps
below do not apply. A hosted slice or final FEATURE retains
hosted delivery: after the pair qualifies, push once, open or update the PR, and
record the hosted CI run as a `ci` Verification for the exact head; the
runner-role CI check qualifies the converged reviews without a re-review. If
hosted CI fails, fix locally, run one paired delta round on the fix, then rerun
CI. Pushing before convergence draws a warning, not a denial.
Pattern review is optional. Request its gate explicitly when active rules need a
dedicated assessment. Validate packet reference closure. `milestone.check/pass` acceptance enforces required proof or
scoped exceptions. The local SLICE checkpoint needs qualifying mandatory proof
and candidate-specific human acceptance or applicable recorded unattended
authority; it is not a hosted merge. For hosted delivery in both rigors, run
`review.publish` for the PR so its
description carries the current independent review summary for the candidate
head before presenting it. Once acceptance evidence qualifies, the operation
returns the pinned local HTML explainer and any configured Mutineer advisory.
Lead with the explainer link for human or agent review. If generation fails,
retry publication using the retained verification and review. Republish after
any new review or candidate. A closed PR may display its previous head. In that
case, GateReeve qualifies the pushed source branch and returns the local packet.
Publish the hosted summary when GitHub observes the reviewed head within the
authorized merge window. For opted-in repositories, Mutineer runs against
the pinned target only at this handoff. The local explainer and thread summary
link to the detailed Mutineer report retained in the acceptance packet. The
GitHub PR description carries the independent review summary and evidence
identifiers. Offer pruning separately when a maintainer requests it.
For hosted delivery, present the exact candidate and risks for human acceptance unless an applicable recorded
standing acceptance grant already covers this work, or the run is delegated and
the candidate is a fully passing `SLICE` PR into the integration branch
(`delegation.apply`; PROTOCOL.md Delegated autonomy). A light run's tripwire hits
stop for the human under supervision.
Use `delivery.resume` to advance eligible steps under existing authority and reconnect work.
When all required gates PASS, `authorization.apply` can also be used with that grant's event
hash to record exact candidate acceptance. A standing grant never waives a gate.
Use configured PR closure policy; only reopen inside an explicitly authorized
protected merge. `merge.prepare` produces the action; `human.decide` records the
actual authorization, or `authorization.apply` derives the exact action from an
explicitly permitted standing merge grant. Acceptance-only permission cannot
merge. `merge.execute` rechecks gates, authority and the published summary before
execution. Slice PRs target the integration branch; the final PR runs from the
integration branch into the release branch. A release-branch merge needs a per-PR
human instruction ("merge #N") recorded as `authorize-merge` bound to that PR;
the agent then runs `merge.execute`. Standing grants never cover the release
branch. If GitHub refuses an authorized merge under a hosting rule, report the
`EXTERNAL_BLOCKER` to the human as an external blocker, not a gate failure, and
retry `merge.execute` after it is resolved. Deployment remains separately authorized. Open
PRs are default, draft or ready for review (draft status is never a
precondition); closed PRs require explicit repository configuration. The round
policy is the only remediation-round limit; no evidence-commit requirement applies.

Autonomous authority may qualify eligible residual risk separately from original review outcomes. It is mandate-bound, never substitutes for a missing reviewer or mandatory verification, and never authorizes the final release merge.
