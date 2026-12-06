# Interview - tb-ci-plan-contracts

**Feature start:** 2026-12-06
**Status:** concluded 2026-12-06

Working design notes for #226, #227 and #228, follow-ups of the #224
handback-channel run in the Warren autonomy program
([#219](https://github.com/TrentBrown/gatereeve/issues/219)). The run started
light under Trent's goal grant and was raised to full rigor by the agent after
three brief reviews (see Q6). Q1 restates the grant, so it is a human answer.
Every later question was answered by the agent from the issues, the #225 review
record and the code; those entries carry **Options:** and **Reversibility:**.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**.

## Q1 — What is in scope?

- **Question:** Which issues does this run resolve, and where does it end?
- **Answer:** "Resolve TrentBrown/gatereeve #226, #227 and #228 … Related
  issues #240 and #242 were closed; read their resolutions first … Decide
  whether the fix belongs in the feature's CI plan, the planning guidance, or
  GateReeve's CI-plan validation, so that future multi-repo features don't
  repeat the gap. Close any issue that turns out to be already resolved, with
  evidence." The endpoint is a ready, unmerged PR. Avoid the areas of
  `tb-park-rate-reducers` (round policy, spec validation, candidate revision),
  PR #246 (grant and dispatch files) and `tb-live-run-unblock` (Warren sweep,
  coordinator and notify code). "When done: comment on each issue with the PR
  link, and post a short status comment on #219."
- **Answered by:** human (goal grant relayed by the coordinating thread,
  2026-12-06)
- **Decision:** One feature and one PR into `main` for the three issues. At the
  end, comment the PR link on each issue and post a status comment on #219.

## Q2 — Is any issue already resolved?

- **Question:** Do #240 or #242, or anything merged since, already resolve
  #226, #227 or #228?
- **Answer:** No. #240 and #242 were closed as duplicates of these three ("they
  already track the hosted CI job for the R15 Warren contract check and the R19
  console check"), so their resolution points back here. Nothing on `main`
  changes the CI-plan recording or the evaluator instruction since #225.
- **Answered by:** agent
- **Options:** close some issues as already resolved; or treat all three as
  open.
- **Reversibility:** reversible; the issues close only when the PR merges.
- **Decision:** All three stay open until the PR merges (`Closes` lines).

## Q3 — Where does the gap actually lie?

- **Question:** Did the #224 feature lack a required check, or did GateReeve
  misreport a check it already enforces?
- **Answer:** GateReeve already enforces it. `qualifyCi`
  (`ci-after-convergence/1`) fails any consumed local receipt that neither a
  passing required CI job nor a passing same-tree receipt in the final `ci`
  Verification covers. R15 and R19 had no `ciCheck`, so the final `ci`
  Verification had to rerun them, and PR #225 merged only after that
  qualification passed. In #225's review, Claude accepted the plan for exactly
  this reason (it cited PROTOCOL.md), while Codex raised F3/F10/N5 in rounds 4,
  5, 6 and 9. Two things misled it:
  - the hosted evaluator instruction says the plan "must cover the approved
    scope" and that CI after convergence is "qualified mechanically against
    this plan", and never mentions the same-tree route;
  - the recorded alternative Verification says only "Proposed by implementer",
    so the final rerun looks like an unenforced proposal.
- **Answered by:** agent
- **Options:** (a) change the #224 feature's CI plan; (b) planning guidance
  only; (c) GateReeve's CI-plan recording and evaluator instruction, with
  guidance alongside.
- **Reversibility:** reversible; additive record field and wording.
- **Decision:** (c). The #224 plan was right. A hosted job for R15/R19 is
  impossible without the sibling Warren checkout, and guidance alone leaves
  reviewers following an instruction that contradicts qualification.

## Q4 — Should validation refuse a plan that omits such checks?

- **Question:** Should `validationScope` refuse a Verification whose plan does
  not name a hosted job for every receipt?
- **Answer:** No. Checks that no hosted job can run are legitimate, and
  qualification already refuses them at the end unless they are rerun on the
  identical tree. Refusing earlier would forbid valid plans. Instead, record
  the route of every receipt, so the plan and its enforcement are visible
  during the rounds.
- **Answered by:** agent
- **Options:** refuse at recording; warn; record the derived coverage.
- **Reversibility:** reversible.
- **Decision:** Record `runner.validation.ciCoverage`, derived by the same
  rules as `qualifyCi`. No new refusal.

## Q5 — What does a receipt whose `ciCheck` names an unplanned job get?

- **Question:** A receipt can name a `ciCheck` that is not in the plan. Which
  route does it get?
- **Answer:** Qualification covers it only if the final run requires and passes
  that job, or a same-tree receipt reruns it. Listing it under `sameTreeRerun`
  would tell reviewers a rerun is required when a hosted job may cover it
  (design review 2, Codex F2). It gets its own route, `unplannedJob`, naming
  the job, so a reviewer sees that the plan omits a hosted job.
- **Answered by:** agent
- **Options:** `hostedJob`; `sameTreeRerun`; a third route.
- **Reversibility:** reversible.
- **Decision:** a separate `unplannedJob` route that names the job.

## Q6 — Light or full, and does the review contract change?

- **Question:** The evaluator instruction is part of the review contract
  fingerprint. Can a light run change it, and is the version bumped?
- **Answer:** Three independent brief reviews (Codex) settled it. Review 2:
  bumping the contract is a contract change light rigor excludes. Review 3:
  leaving the instruction unchanged leaves a stated root cause in place. The
  protocol's answer to work that needs a contract change is to raise rigor,
  which keeps the mandate. Within a full run, the instruction changes and
  `REVIEW_CONTRACT_VERSION` moves from `gatereeve-review/2026-11-c2` to
  `gatereeve-review/2026-12-c3`. `retainedContractQualifies` then keeps a
  review retained under c2 qualifying on resume, so runs in flight when this
  ships do not lose converged reviews.
  Raising rigor stays within the mandate. The mandate's first constraint
  ("Light rigor, goal autonomy; settle design questions without asking Trent;
  park only for a genuine judgment call") names the rigor the run started at.
  PROTOCOL.md (Run dials) makes raising rigor open to either actor, and
  (Dual boundary review) says "A light tripwire raises rigor and refreshes full
  planning within the retained mandate". Full rigor adds design, spec and
  planning reviews; it grants no authority the light run lacked, and it keeps
  every constraint (unmerged PR endpoint, the coordination areas, the issue
  comments). Asking Trent would not be a genuine judgment call: the choice is
  between a stricter process that resolves the goal and a light run that
  cannot.
- **Answered by:** agent
- **Options:** stay light without the instruction change; stay light and settle
  the FAILs by judgment; raise to full and change the instruction with a
  version bump.
- **Reversibility:** reversible before merge; after release the version stays
  (later releases move on to newer versions).
- **Decision:** Raised to full (DIAL_SET, actor agent). Instruction changes;
  version moves to `gatereeve-review/2026-12-c3`.

## Q7 — Does this collide with the coordinating threads?

- **Question:** Do the changed files overlap the areas the grant says to avoid?
- **Answer:** Partly. `execution.js` also holds the round policy wiring that
  `tb-park-rate-reducers` may touch, and that branch could also change the
  review contract version. The edit here is two copies of one sentence, the
  version constant and one call after `validationScope`. No Warren sweep,
  coordinator, notify or CI-host file changes. No grant or dispatch file
  changes.
- **Answered by:** agent
- **Options:** avoid `execution.js` entirely (the instruction cannot change);
  keep the edit minimal and record the overlap.
- **Reversibility:** reversible; a later merge resolves a one-line conflict.
- **Decision:** Minimal edit, recorded in the scratchpad and the PR. If both
  branches bump the version, the later merge takes the newer name.

## Q8 — Warren-managed workloads

- **Question:** Do Warren-managed FEATURE workloads need a code change?
- **Answer:** No. The Warren host computes its own uncovered receipts. It
  reruns only file-existence checks of candidate files on the identical tree
  and blocks final readiness on any other uncovered receipt. That code is in
  the area `tb-live-run-unblock` is changing. The managed delivery guidance
  gains one note that `ciCoverage.sameTreeRerun` lists those receipts, and that
  a check needing a sibling checkout does not fit a managed workload.
- **Answered by:** agent
- **Options:** change `warren-ci-host.js`; guidance only.
- **Reversibility:** reversible.
- **Decision:** Guidance only.
