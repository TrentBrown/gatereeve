# Plan - tb-self-healing-acceptance

**Feature:** `tb-self-healing-acceptance`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-04

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

Four independent, small protocol changes in
`plugin-src/shared/resources/protocol/current/`, each with a focused
regression test first, then docs and the staged Desktop copy. One FEATURE
candidate; local Verification of the focused and affected suites during
review rounds; the exact-head hosted CI run as final Verification.

## Steps

- **P1.** #212 first part: add an applicability predicate to
  `warrenFinalVerificationOperation` (`warren-finalize.js`) and supply it from
  `finalizeWarrenHost` using `executionEnvironment`/`environmentChanges`.
  Extend the chooser unit test (`warren-ci-host.test.js`) and the real-core
  Warren final CI test (`current-code-health.test.js`) with a PATH change and
  an unchanged replay. **Advances:** R1, R6.
- **P2.** #212 second part: add a shared latest-set recording helper (lifecycle or
  operator) keyed on the normalised observation and its predecessor; use it
  from the coordinator (`warren-operator.js`) and finalize
  (`warren-finalize.js`). Add an A → B → A lifecycle test asserting
  `hostedSets` and `latestHostedSet`, and a coordinator-then-finalize test
  of one observation asserting a single entry. **Advances:** R2, R6.
- **P3.** #214 part 1: expose each boundary member's current blocking
  findings (new plus retained `present`) and build the review waiver report
  from them in `checkObserved` and milestone revalidation (`core.js`). Add
  waiver tests with `present` dispositions, including an UNAVAILABLE and a
  missing reviewer, at acceptance and revalidation. **Advances:** R3, R6.
- **P4.** #214 part 2: in `checkObserved`, qualify the accepted exact-head
  `ci` Verification and pass the superseding condition to
  `verificationCoverage`, which then skips identities whose historical
  Verification is inapplicable; record `supersededCoverage`. Add positive and
  negative acceptance tests. **Advances:** R4, R6.
- **P5.** #216: refuse `codeHealthOptOut` in `extendContinuationAllowance`
  with a specific error; remove `recordWarrenCodeHealthOptOut`, its import and
  test; add the refusal test and a retained-grant preservation test.
  **Advances:** R5, R6.
- **P6.** Docs (`PROTOCOL.md`, `USER-GUIDE.md`), regenerate the staged
  Desktop protocol copy, run focused and affected suites. **Advances:** R6.

- **P7.** Delivery and reporting: push, open the PR into `main` (ready,
  unmerged), record the exact-head hosted CI run as final Verification,
  qualify acceptance, decide follow-ups, publish the review summary, then
  comment on #219 with the PR link and head SHA and on #212, #214 and #216
  with the scope actually delivered. **Advances:** R6.

## Verification

- Focused: the new and changed tests per step.
- Affected: `warren-ci-host`, `warren-lifecycle`, `warren-checkpoint`,
  `warren-admission`, `warren-operator`, `current-code-health`,
  `ci-after-convergence`, `current-waivers`, `current-boundary-review`,
  `workflow-robustness`, `current-delivery`, `current-measurement` (copy
  match), plugin lint.
- **Final step:** hosted CI on the exact head as the final Verification, then
  full rubric evaluation and the completion report.
