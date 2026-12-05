# Design - tb-self-healing-acceptance

**Status:** draft

P0 thread 1 of [#219](https://github.com/TrentBrown/gatereeve/issues/219):
[#212](https://github.com/TrentBrown/gatereeve/issues/212) (both parts),
[#214](https://github.com/TrentBrown/gatereeve/issues/214) (part 1, and part 2
narrowed) and [#216](https://github.com/TrentBrown/gatereeve/issues/216)
(option B). Interview: [interview.md](interview.md) Q1–Q12.

## Problem

The Stage B pilots of the Warren integration (#213) showed four places where
GateReeve stays stuck, or needs a human, after a purely mechanical change:

1. **R13 (#212).** After the host execution context changes (for example
   PATH), the Warren host's final CI Verification replays its retained PASS by
   operation ID. Acceptance then rejects that PASS as inapplicable, and every
   later attempt replays it again.
2. **R14 (#212).** Hosted sets are recorded under a content-hash operation ID.
   Green A → red B → green A on one head replays the first A, so the latest
   recorded set stays red B.
3. **#214 part 1.** A findings-scoped human waiver of `review` is matched only
   against newly raised blocking findings. Reviewers that re-report a
   retained blocking finding as a `present` disposition make the waiver
   unusable.
4. **#214 part 2.** After host drift, historical Verifications and the
   replacement coverage built on them are no longer applicable, so acceptance
   refuses ("uncovered prior behavior") even when a fresh exact-head
   Verification with green hosted CI covers the current scope.
5. **#216.** `warren extend` accepts a `codeHealthOptOut` flag that nothing
   applies; the only consumer, `recordWarrenCodeHealthOptOut`, has no
   production caller.

## Intent

Apply the #219 program rules: fail safe, then heal mechanically; fresh exact
proof replaces history; authority is decided before dispatch. Never weaken
independent review, exact-head CI qualification, source binding or merge
authority.

## Chosen shape

- **R13: applicability-aware final operation.**
  `warrenFinalVerificationOperation(store, events, base, applicable)` takes a
  predicate. A retained PASS that is still applicable (recorded environment
  and runtime equal the live ones) keeps its ID and replays. An inapplicable
  PASS advances to the next derived ID, which executes a fresh qualified
  Verification. `finalizeWarrenHost` supplies the predicate from
  `environment.js` (`executionEnvironment` + `environmentChanges`). Retained
  results are never removed.
- **R14: latest-set recording.** A shared `recordLatestHostedSet` helper
  records a hosted set only when it differs from the latest recorded set for
  that commit, with an operation ID keyed on the full normalised observation
  and its predecessor. Both the coordinator and finalize use it.
  `latestHostedSet` then reports A after A → B → A; history is `[A, B, A]`.
- **#214 part 1: retained findings in review waivers.** The boundary review
  member exposes the blocking findings it currently raises (new blocking
  findings plus `present` retained known blocking findings). A helper builds
  the waiver report from them, used by `checkObserved` and by milestone
  revalidation. `waiverFor` is unchanged: every blocking finding must be named.
- **#214 part 2: superseded historical coverage.** In `checkObserved`, when
  the accepted Verification is a current passing `ci` Verification on the
  exact candidate heads, covering exactly the candidate repositories, and
  `qualifyCi` passes for the current pair's consumed Verification (FEATURE or
  hosted-slice candidate with hosted CI), historical prior-behavior identities
  and historical replacement-coverage records are no longer required.
  `verificationCoverage` then requires only one thing from history: a check
  whose historical Verification is still applicable to the current source
  and FAILED keeps blocking until it is re-run or replaced, because that is
  current failure evidence on the same source, not a coverage record. (A
  still-applicable passing Verification already covers its own identities.)
  The identities no longer required are recorded on the verification outcome
  as `supersededCoverage`; no retained record is deleted.
- **#216: option B.** Admission already refuses dispatch when code-health is
  required and its setup is missing at the prepared commit, unless an opt-out
  was recorded (interview Q6). `extendContinuationAllowance` now refuses a
  `codeHealthOptOut` key with a specific error pointing at
  `gatereeve decide opt-out-code-health` before dispatch.
  `recordWarrenCodeHealthOptOut` and its test are removed.
- **Docs.** `PROTOCOL.md` (waivers, coverage) and `USER-GUIDE.md` (extend,
  Warren opt-out) describe the new behavior. The staged Desktop protocol copy
  is regenerated.

## Alternatives considered

- R13: put the live environment in the base ID (orphans an applicable PASS
  when the environment reverts); full `currentResult` predicate (fails for
  unrelated reasons).
- R14: revision-keyed IDs (double append within one pass); in-place rewrite
  (loses history).
- #214 part 2: reconciliation of old coverage (rejected by the human);
  exempting every historical identity, including a still-applicable FAILED
  check (would let a known current failure on the same source disappear
  behind a CI job that does not run that check).
- #216: option A, applying the flag from `extend` (unneeded because admission
  already enforces it; authority belongs before dispatch).

## Constraints

- Mandate constraints (interview Q5): don't merge; program rules; no
  weakening of independent review, exact-head CI qualification, source
  binding or merge authority.
- Every protocol change is mirrored in `apps/desktop/resources/protocol/`.
- New behavior has focused regression tests; affected suites rerun.

## Open risks

- #214 part 2 accepts fresh CI as the only proof of prior behavior after
  drift. Mitigation: the reviewers assessed the CI scope plan, `qualifyCi`
  must cover every consumed receipt, and a still-applicable failed check
  blocks.
- R13 could loop if the environment flips on every attempt. Each attempt is
  still a full Verification with retained results; no acceptance is granted
  without an applicable PASS.

## Changes
