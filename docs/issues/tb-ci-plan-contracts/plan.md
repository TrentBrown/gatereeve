# Plan - tb-ci-plan-contracts

**Feature:** `tb-ci-plan-contracts`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-06

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

One local FEATURE candidate on `tb-ci-plan-contracts`, one PR into `main`. The
code change is small and additive, so it lands in one commit after planning is
authorized, followed by local Verification, the paired boundary review, a single
push and the exact-head hosted CI Verification.

## Steps

- **P1.** Coverage classifier: `plannedCiCoverage` and the shared `addPlanned`
  plan parser in `ci-qualification.js`; record `ciCoverage` after
  `validationScope` in `execution.js`. **Advances:** R1, R2.
- **P2.** Assurance sentence in `validation-scope.js`. **Advances:** R3.
- **P3.** Evaluator instruction (both copies) and `REVIEW_CONTRACT_VERSION`
  `gatereeve-review/2026-12-c3`; update the version pin in
  `severity-calibration.test.js`. **Advances:** R4, R5.
- **P4.** PROTOCOL.md and `delivery-warren-managed.md` guidance.
  **Advances:** R6.
- **P5.** Tests in `cli/test/ci-plan-coverage.test.js`; regenerate the Desktop
  copy with `stage-protocol.mjs`; scope check script
  `evidence/scope-check.sh`. **Advances:** R1–R4, R7.

- **P6.** Endpoint (after acceptance, outside the rubric): open the PR with
  `Closes #226`, `Closes #227` and `Closes #228`, publish the review summary,
  comment the PR link on each of the three issues, and post a short status
  comment on #219. **Advances:** none (mandate deliverable).

## Verification

Local Verification (stable arguments, no SHAs), with
`validation.ciRequiredChecks` naming the Plugin CI jobs:

- plugin lint, validate and build (before any Python test);
- feature spec, issues and tracker lint;
- focused: `ci-plan-coverage`, `ci-after-convergence`, `current-local-slices`,
  `severity-calibration`;
- affected: `warren-ci-host`, `superseded-coverage`, `reviewer-contract`,
  Desktop `protocol-adapter` and `stage-protocol`;
- `evidence/scope-check.sh` (R7 file scope, printed in its stdout);
- code health.

Checks that no hosted job runs (feature lint, scope check) carry no `ciCheck`
and are rerun with identical arguments in the final `ci` Verification.

- **Final step:** Run full rubric evaluation and produce the completion report.
