# Brief - tb-ci-plan-contracts

**Superseded:** the run was raised to full rigor on 2026-12-06 (interview Q6),
because the fix must change the review evaluator instruction, a review-contract
change. `design.md` and `spec.md` now govern scope, including the evaluator
instruction change and the `REVIEW_CONTRACT_VERSION` bump. This brief is kept
as the record of the light phase.

## Goal

Resolve #226, #227 and #228 (with closed duplicates #240 and #242). In the #224
run, boundary reviewers flagged five times that the planned hosted CI
(`validation.ciRequiredChecks`) had no job for the R15 Warren contract check or
the R19 Warren console check. Those checks need a sibling Warren checkout, so no
hosted job can run them.

GateReeve already enforces the alternative route. CI qualification
(`ci-after-convergence/1`, `ci-qualification.js`) fails any consumed local
receipt that is neither covered by a passing required CI job nor rerun as a
passing same-tree receipt in the final `ci` Verification. The defect is that
GateReeve does not show this guarantee to reviewers and tells them the opposite:

- the evaluator instruction says the hosted plan "must cover the approved scope"
  and that CI after convergence is qualified "mechanically against this plan",
  which leaves out the same-tree route;
- the recorded alternative Verification says only "Proposed by implementer", so a
  reviewer reads the final same-tree rerun as an unenforced proposal.

After this change:

1. A local alternative Verification that declares `ciRequiredChecks` records, in
   `runner.validation.ciCoverage`, how CI qualification will cover each receipt:
   by a planned hosted job (`hostedJob`) or by a required same-tree rerun in the
   final `ci` Verification (`sameTreeRerun`). Code-health receipts follow their
   own route (`code-health`). The classification uses the same rules as
   `qualifyCi`, so it never disagrees with qualification.
2. The recorded assurance of such a Verification says that qualification
   enforces the plan and the listed same-tree reruns, instead of only "Proposed
   by implementer". The evaluator instruction names the same route, and the
   review contract version moves on (see `design.md`).
3. PROTOCOL.md and the Warren-managed delivery guidance tell planners how to plan
   such checks: give them no `ciCheck`, keep their arguments stable, and rerun
   them in the final `ci` Verification.

None of the three issues was already resolved: #240 and #242 were closed as
duplicates of these three, so they settle nothing. The #224 feature's own plan
worked as designed (qualification enforced its final rerun), so no change to
that feature's CI plan is needed.

Issue handling at the unmerged-PR endpoint: the PR description says
`Closes #226`, `Closes #227` and `Closes #228`, so GitHub closes them only when a
human merges it. The run closes no issue itself. It comments on each issue with
the PR link and posts a short status comment on #219.

## Scope

In scope:

- `plugin-src/shared/resources/protocol/current/ci-qualification.js`: a pure
  classifier that shares the coverage rule with `qualifyCi`.
- `plugin-src/shared/resources/protocol/current/execution.js`: record
  `ciCoverage` on the runner validation of an alternative Verification (one
  call after `validationScope`), the evaluator instruction and the review
  contract version.
- `plugin-src/shared/resources/protocol/current/validation-scope.js`: an
  assurance text that names the enforced same-tree route.
- `plugin-src/shared/resources/PROTOCOL.md` and
  `plugin-src/shared/resources/commands/delivery-warren-managed.md`: the planning
  guidance.
- The staged Desktop protocol copy (`apps/desktop/resources/protocol/`),
  regenerated, never hand-edited.
- `runner.validation.ciCoverage` is an additive field of the runner record. No
  consumer validates runner records against a closed schema; `qualifyCi`,
  `core.js` and the Warren CI host read only the fields they already read, and
  qualification itself does not change. No operation input or output schema
  changes. The evaluator instruction and `REVIEW_CONTRACT_VERSION` change under
  full rigor (see the note at the top and `design.md`).
- Focused tests in `cli/test/`.

Out of scope:

- The review round policy, spec validation and the candidate revision (branch
  `tb-park-rate-reducers`).
- Grant and dispatch files (PR #246).
- The Warren sweep, coordinator, notify and CI-host code (`warren-ci-host.js`,
  branch `tb-live-run-unblock`). The Warren host already reports uncovered
  receipts that need a same-tree rerun.
- A hosted job for R15/R19. It cannot run without the sibling Warren checkout.
- Any change to what `qualifyCi` accepts or refuses.

## Failure model

Handled: a Verification with a declared plan, in any of the supported plan
shapes (list or per-alias object), including receipts with and without
`ciCheck`, code-health receipts, and receipts whose `ciCheck` names an unplanned
job. Outside the model: a hand-edited runner record, and plans or receipts that
`validationScope` already refuses.

## Findings log

- 2026-12-06: Read #226, #227, #228, #240 and #242. #240 and #242 were closed as
  duplicates of the three open issues, so they resolve nothing themselves.
- 2026-12-06: In PR #225's review, Claude accepted the plan because PROTOCOL.md
  makes qualification fail uncovered receipts. Codex kept raising F3/F10/N5
  because the evaluator instruction says the hosted plan must cover the approved
  scope. The fix belongs in GateReeve's CI-plan recording and the evaluator
  instruction, with guidance alongside, not in the #224 feature's plan.
- 2026-12-06: Brief review 1 (Codex) FAILed: F1 asked for a contract-version
  decision for the reviewer-facing change; F2 asked that issue handling match
  the unmerged-PR endpoint. The brief now bumps the review contract version and
  closes the issues only through the PR's `Closes` lines at merge.
- 2026-12-06: Brief review 2 (Codex) FAILed: bumping the review contract is a
  contract change that light rigor excludes. Answered by: agent. Options: raise
  rigor to full and change the instruction now; or stay light, keep the change
  additive (`ciCoverage` and assurance text) and defer the instruction wording
  to a follow-up issue. Chose to stay light, because Trent chose light rigor and
  the review contract is already being changed on `tb-park-rate-reducers`.
  Reversible: the follow-up issue keeps the instruction change open.
- 2026-12-06: Brief review 3 (Codex) FAILed: without the instruction change a
  stated root cause stays. The agent raised rigor to full (interview Q6); the
  design restores the instruction change and the contract version bump.
