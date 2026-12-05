# Spec - tb-self-healing-acceptance

**Feature:** `tb-self-healing-acceptance`
**Created:** 2026-12-04

## Summary

GateReeve heals four mechanical acceptance dead ends found in the Warren
Stage B pilots, as scoped in #219 P0 thread 1: the Warren host re-runs final
Verification when the host execution context changed (#212 R13); the latest
recorded hosted check set follows A → B → A (#212 R14); findings-scoped review
waivers cover retained `present` findings (#214 part 1); fresh exact-head CI
proof supersedes inapplicable historical coverage (#214 part 2, narrowed);
and `warren extend` refuses a code-health opt-out, which is decided before
dispatch (#216 option B). The approved [design](design.md) controls scope.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Project additions: every
change to `plugin-src/shared/resources/protocol/current/` is mirrored in the
staged Desktop copy, and user-facing behavior changes are documented in
`plugin-src/shared/resources/PROTOCOL.md` or `USER-GUIDE.md`.

## Failure model

Handled conditions:

- **FM1 — Host drift at Warren finalization:** the same frozen candidate and
  the same passing hosted CI attempt, with a retained final Verification PASS
  recorded under a different host execution environment or runtime; or under
  the same one; or a retained non-passing or unresolved Verification.
- **FM2 — Recurring hosted check sets:** repeated observations of one
  delivered head that return identical sets, different sets, or an earlier
  set again after a different one, from the coordinator and finalize in the
  same pass or in later passes.
- **FM3 — Findings-scoped review waivers:** current paired reviews whose
  blocking findings are newly raised, retained as `present` dispositions, or
  both; waivers naming all, some or none of them; a missing or UNAVAILABLE
  reviewer.
- **FM4 — Historical coverage after drift:** prior Verifications that are no
  longer applicable (environment or runtime changed), still applicable and
  passing, or still applicable and failing; with a final Verification that is
  or is not a current passing exact-head `ci` Verification qualified by
  `qualifyCi` for exactly the candidate repositories.
- **FM5 — Code-health opt-out and extension grants:** `warren extend` grants
  with or without a `codeHealthOptOut` key, retained ledger grants that carry
  it, and admission with code-health required or opted out before dispatch.

Outside the model, the feature refuses with a specific reason and never
manufactures proof: earlier proof is never reused for a changed candidate or
a changed CI attempt (each gets fresh qualified proof instead), and
non-passing CI never qualifies; a waiver never covers an unnamed finding or a missing
reviewer; inapplicable history is never treated as current proof outside the
FM4 conditions; no opt-out is recorded without a human decision before
dispatch.

## Acceptance Criteria

- **AC1. Final Verification heals host drift (#212 R13).** Within FM1, when the
  retained final Verification PASS for the same candidate and hosted CI runs
  is no longer applicable because the recorded execution environment or
  runtime differs from the live host, Warren finalization executes a fresh
  qualified Verification under a distinct operation identity. An applicable
  PASS replays under its original identity without execution. All earlier
  results remain retained. Non-passing results keep the existing retry chain.
- **AC2. Latest hosted set follows recurrence (#212 R14).** Within FM2, green
  A → red B → green A on the same delivered head records A as the latest
  observed set (`latestHostedSet`), keeping the earlier A and B observations.
  Observing the current latest set again records nothing new, including the
  coordinator-then-finalize pair in one pass.
- **AC3. Review waivers cover retained findings (#214 part 1).** Within FM3, a
  findings-scoped `review` waiver resolves a FAIL whose blocking findings
  include retained `present` dispositions when it names each current blocking
  finding by its stable identity. It does not apply (within FM3) when any current blocking
  finding (new or retained) is unnamed, and never covers a missing or
  UNAVAILABLE reviewer. The milestone revalidation applies the same rule.
- **AC4. Fresh exact-head CI supersedes historical coverage (#214 part 2).**
  Within FM4, the superseding condition holds only when all of these hold: the
  candidate is a FEATURE or hosted-slice candidate in a repository with hosted
  CI; the accepted Verification is a current passing `ci` Verification whose
  runs are on the exact candidate heads for exactly the candidate
  repositories; and `qualifyCi` passes for the Verification the current
  converged review pair consumed (its reviewer-assessed CI scope is green and
  every receipt that pair consumed is covered). Then historical
  prior-behavior identities and historical replacement-coverage records are
  not required, and the outcome records them as `supersededCoverage`. A check
  whose historical Verification is still applicable to the current source and
  FAILED keeps blocking (current failure evidence, not a coverage record)
  until a later applicable Verification re-runs that check and passes or a
  qualified replacement covers it, as today.
  Without the superseding condition, coverage is computed exactly as before:
  applicable passing history and qualified replacements still cover, and only
  genuinely uncovered prior behavior refuses. No retained record is deleted.
- **AC5. Code-health opt-out decided before dispatch (#216 option B).** Within
  FM5, `warren extend` refuses a grant carrying `codeHealthOptOut` with an
  error naming `opt-out-code-health` before dispatch, and records nothing.
  Grants without it behave as before. A retained ledger grant that already
  carries the key keeps its bytes, is never applied (within FM5), and does
  not prevent a later valid extension. Admission still refuses dispatch when
  code-health is required and its setup is missing at the prepared commit,
  and admits after a recorded opt-out. `recordWarrenCodeHealthOptOut` is no
  longer exported or present.
- **AC6. Invariants and documentation.** Exact-head CI qualification, source
  binding, both independent reviews and merge authority are unchanged: the
  existing suites for CI qualification, waivers, boundary review, Warren
  lifecycle, finalization and admission pass at the final candidate head, and
  `PROTOCOL.md`, `USER-GUIDE.md` and the staged Desktop protocol copy match
  the new behavior.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 — Final Verification heals host drift | Changed environment or runtime on a retained PASS yields a new operation ID and a fresh executed PASS with the old result retained; unchanged context replays the same ID without execution; non-passing retry chain unchanged. | Inapplicable PASS replays, applicable PASS re-executes, history is lost, or a changed candidate/CI attempt reuses proof. | Unit test of the operation chooser with an applicability predicate; real-core Warren final CI test with a PATH change and an unchanged replay. |
| R2 | AC2 — Latest hosted set follows recurrence | After A, B, A on one head the ledger holds 3 sets and `latestHostedSet` is A; a repeated identical observation leaves the count unchanged, including when the coordinator records an observation and finalize then records the same observation in one pass through their production recording code. | Latest stays B, history is lost, identical repeats append, or finalize appends a duplicate after the coordinator. | Lifecycle test asserting `hostedSets` and `warrenRecordedStatus` across A → B → A and repeats; a test that records one observation through the coordinator path and then through the finalize path and asserts a single entry. |
| R3 | (within FM3) AC3 — Review waivers cover retained findings | A waiver naming every current blocking finding, including retained `present` ones, satisfies `review` at acceptance and revalidation; one that omits any current blocking finding, or faces a missing or UNAVAILABLE reviewer, does not. | Retained findings are ignored (waiver unusable or broadened), an unnamed finding is covered, or a findings-scoped waiver satisfies `review` while a reviewer is missing (no current result) or UNAVAILABLE. | Paired-review fixture tests with `present` dispositions: named-all, omitted, new-plus-retained, an UNAVAILABLE reviewer and a missing reviewer (no current result), each with a waiver naming every known finding, checked at acceptance and at milestone revalidation. |
| R4 | (within FM4) AC4 — Fresh exact-head CI supersedes historical coverage | With a drifted historical Verification (and its replacement coverage) and a qualifying exact-head CI Verification, acceptance has no coverage blocker and records `supersededCoverage`; with drifted history, each of these still blocks: wrong head, failing required job, a candidate repository without a run, a consumed receipt the CI scope does not cover, a local (non-`ci`) final Verification when no applicable Verification or qualified replacement otherwise covers the drifted identity, or a still-applicable failed prior check that no later applicable passing run or qualified replacement covers (a later applicable passing re-run of it does not block); without drift, existing applicable coverage and replacements still satisfy acceptance unchanged. | Historical coverage still blocks under the qualifying conditions, a listed negative case passes, or valid existing coverage stops sufficing. | Core acceptance tests with an environment change, hosted CI stubs and negative cases; existing coverage tests unchanged. |
| R5 | AC5 — Code-health opt-out decided before dispatch | `extend` with `codeHealthOptOut` fails with the specific error and records nothing; extend without it still works; a ledger whose retained grant carries the key still reads unchanged and accepts a later valid extension, and the run's code-health requirement stays unchanged (no opt-out recorded) afterwards; admission refuses missing setup and admits after a pre-dispatch opt-out; the unwired function is gone. | The flag is accepted or silently ignored, a retained grant carrying it changes code-health policy, admission dispatches without setup or opt-out, or the unwired path remains exported. | Lifecycle extend refusal test; retained-grant test asserting unchanged bytes, a later valid extension and an unchanged code-health requirement; existing admission test; source search. |
| R6 | (within FM1–FM5) AC6 — Invariants and documentation | Affected existing suites pass at the final head (local and hosted CI), docs describe the behavior, staged Desktop copy matches. | Any affected suite fails, docs contradict the behavior, or the copies differ. | Verification receipts, hosted CI run on the exact head, copy-match test, doc diff. |

## Changes
