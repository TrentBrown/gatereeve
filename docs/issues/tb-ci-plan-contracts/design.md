# Design - tb-ci-plan-contracts

**Status:** draft

## Problem

#226, #227 and #228 (with closed duplicates #240 and #242) are one review
finding that recurred in rounds 4, 5, 6 and 9 of the #224 run (PR #225). The
finding: the planned hosted CI (`validation.ciRequiredChecks`) has no job for
the R15 Warren contract check or the R19 Warren console check, so CI qualification
"against ciRequiredChecks alone" could pass while the Warren sibling drifts, and
"the final same-tree rerun is only a proposal in runner.validation".

The checks were in fact enforced. `qualifyCi` (`ci-after-convergence/1`) fails
any consumed local receipt that neither a passing required CI job nor a passing
same-tree receipt in the final `ci` Verification covers. R15 and R19 had no
`ciCheck`. The #224 run's final `ci` Verification (operation
`tb-park-handback-channel-verify-ci-6`, hosted run 47569879476 on the exact head
`4dbbb7a`, 12 required jobs) carried passing same-tree receipts for both
`warren-contract-check.sh` and `warren-console-check.sh`. The feature's plan was
correct.

GateReeve itself caused the repeated finding:

1. The hosted evaluator instruction says the plan "must cover the approved
   scope" and that CI after convergence is "qualified mechanically against this
   plan", and never mentions the same-tree route that qualification accepts.
2. A local alternative Verification records only the plan and "Proposed by
   implementer". Nothing a reviewer reads says which receipts the final `ci`
   Verification must rerun, or that qualification enforces it.

The Claude reviewer accepted the plan by citing PROTOCOL.md; the Codex reviewer
followed the instruction and reported the gap each round. The next multi-repo
feature with a check that needs a sibling checkout would meet the same finding.

## Intent

A reviewer of a local Verification sees, for every receipt, how CI
qualification will cover it after convergence, and the evaluator instruction
agrees with what qualification actually enforces. Planners have guidance for
checks no hosted job can run. Qualification itself does not change.

## Chosen shape

1. **Recorded coverage (`ci-qualification.js`, `execution.js`).** A pure
   `plannedCiCoverage(receipts, plan, aliases)` classifies each receipt of a
   local alternative Verification that declares `ciRequiredChecks`, using the
   same plan parsing as `qualifyCi` (one shared `addPlanned` helper):
   - `hostedJob`: the receipt's check (`ciCheck`, else its purpose) is a planned
     job of its repository;
   - `unplannedJob`: the receipt's `ciCheck` names a job the plan omits. It is
     covered only when the final run requires and passes that job, or by a
     same-tree rerun; the row names the job so a reviewer sees the too-narrow
     plan;
   - `sameTreeRerun`: any other non-code-health receipt (no `ciCheck` and no
     planned job); the final `ci` Verification must rerun it on the identical
     tree;
   - `codeHealth`: code-health receipts, which follow their own coverage rules.

   The runner stores it as `runner.validation.ciCoverage` with the policy
   `ci-after-convergence/1` and the rule text. It is computed once, right after
   `validationScope`, and only for an alternative Verification with a plan. A
   `ci` Verification and a plan-less alternative are unchanged.
2. **Assurance (`validation-scope.js`).** An alternative Verification with a
   plan adds one sentence to its assurance: qualification after convergence
   enforces the plan, and `ciCoverage` names the receipts a hosted job covers
   and the ones the final `ci` Verification must rerun on the identical tree.
3. **Evaluator instruction (`execution.js`).** The hosted and FEATURE
   instruction (both copies of the sentence) keeps "an absent or too narrow plan
   is an evidence finding" for checks a hosted job can run, and adds that
   `ciCoverage` sorts each receipt into the four routes above, describing each,
   and that qualification fails any receipt left uncovered; a check no hosted job can run (for example a
   cross-repository contract check that needs a sibling checkout) under
   `sameTreeRerun` is not a plan gap, and the reviewer assesses the check
   itself. The local SLICE instruction is unchanged.
4. **Contract version.** `REVIEW_CONTRACT_VERSION` moves from
   `gatereeve-review/2026-11-c2` to `gatereeve-review/2026-12-c3`, so a review
   retained under c2 keeps its recorded qualification on resume
   (`retainedContractQualifies`).
5. **Guidance.** PROTOCOL.md (CI after review convergence) documents
   `ciCoverage` and how to plan a check no hosted job can run: no `ciCheck`,
   stable arguments, a rerun in the final `ci` Verification. The Warren-managed
   delivery guidance notes that the host reruns only file-existence checks of
   candidate files, so a check that needs a sibling checkout does not fit a
   managed workload.
6. **Desktop copy.** The staged Desktop protocol copy is regenerated with
   `apps/desktop/scripts/stage-protocol.mjs`.

## Alternatives considered

- **Change the #224 feature's CI plan.** No hosted job can run R15/R19 without
  the sibling Warren checkout, and the plan already worked.
- **Guidance only.** Reviewers would still follow an instruction that
  contradicts qualification.
- **Refuse plans that leave receipts to same-tree reruns.** That forbids valid
  plans; qualification already refuses an uncovered receipt at the end.
- **Light run without the instruction change.** Rejected by the third brief
  review: the instruction is a root cause (interview Q6).

## Constraints

- Coordination: no change to the round policy, spec validation or candidate
  revision (`tb-park-rate-reducers`), grant or dispatch files (PR #246), or the
  Warren sweep, coordinator, notify or CI-host code (`tb-live-run-unblock`). The
  `execution.js` edit is limited to the instruction sentence, the version
  constant and one call.
- `qualifyCi` keeps its exact behavior; the shared `addPlanned` helper is a
  refactor with the same semantics.
- New files stay under 200 lines; changed files add no code-health findings.

## Open risks

- `tb-park-rate-reducers` may also change the review contract version or the
  instruction text. A later merge resolves it by taking the newer version name
  and both edits.
- Reviewers may still over-read the plan. The instruction now names the
  enforced route and points at the recorded `ciCoverage`, which is the most
  GateReeve can show without changing qualification.

## Changes

- 2026-12-06, design review 2 (Codex F2): an unplanned `ciCheck` gets its own
  `unplannedJob` route instead of `sameTreeRerun`, because qualification also
  covers it through a required, passing hosted job.
