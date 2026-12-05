# Interview - tb-self-healing-acceptance

**Feature start:** 2026-12-04
**Status:** active

Working design notes captured during the Grill Me interview. This file is the
primary design-phase artifact before `design.md` exists.

This is P0 thread 1 of the program tracked in
[#219](https://github.com/TrentBrown/gatereeve/issues/219). The scope
questions (Q1–Q5) were settled by Trent in the #219 P0 walkthrough on
2026-12-04 and restated in the goal grant for this run; they are recorded here
as human answers. The run has goal autonomy, so later questions are answered by
the agent and carry **Options:** and **Reversibility:**.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**.

## Q1 — Which parts of #212 are in scope?

- **Question:** #212 has two acceptance criteria (R13 final Verification after
  host drift, R14 recurring hosted check sets). Deliver one or both?
- **Answer:** "#212, both parts." R13: when retained final Verification is no
  longer applicable because the host environment changed, but the candidate
  and passing hosted CI attempt are the same, re-run qualified Verification
  automatically under a distinct operation identity; keep the historical
  results and test replay when nothing changed. R14: CI that goes green A →
  red B → green A on the same delivered head must record A as the latest
  observed set, keeping the earlier observations.
- **Answered by:** human (#219 walkthrough; goal grant)
- **Decision:** Both parts in scope.

## Q2 — #214 part 1: how far do findings-scoped waivers reach?

- **Question:** Should a findings-scoped human waiver resolve blocking
  findings that reviewers re-report as retained (`present`) dispositions?
- **Answer:** Yes: "findings-scoped human waivers must also resolve blocking
  findings that the reviewers re-report as retained (`present`), matched by
  stable finding identity and never broadened."
- **Answered by:** human (#219 walkthrough; goal grant)
- **Decision:** In scope, strictly by stable finding identity.

## Q3 — #214 part 2: reconcile historical coverage or replace it?

- **Question:** The issue proposes reconciling prior independently assessed
  replacement coverage against new equivalent checks. Build that?
- **Answer:** No. NARROWED: "complete fresh exact-head Verification covering
  the current scope, with green hosted CI, replaces historical
  replacement-coverage records. The history is kept for the record but isn't
  required. Don't build reconciliation of old coverage."
- **Answered by:** human (#219 walkthrough; goal grant)
- **Decision:** Fresh exact-head proof supersedes; no reconciliation.

## Q4 — #216: where is the code-health opt-out decided?

- **Question:** Apply `codeHealthOptOut` when `warren extend` carries it
  (option A), or reject it there and make it a pre-dispatch policy (option B)?
- **Answer:** Option B: "`gatereeve warren extend` rejects `codeHealthOptOut`
  in a grant with a clear error, and the code-health opt-out becomes a policy
  decided before dispatch. Remove the unwired path, or keep
  `recordWarrenCodeHealthOptOut` unexported." First verify in code that Warren
  admission refuses dispatch when code-health setup is missing unless an
  opt-out is already recorded; if not, fall back to option A and record which
  path was taken and why.
- **Answered by:** human (#219 walkthrough; goal grant)
- **Decision:** Option B, conditional on the admission check.

## Q5 — Program rules and invariants

- **Question:** Which rules bound the design?
- **Answer:** Fail safe, then fix yourself; escalate only for judgment. Fresh
  proof replaces history. Authority decisions happen before dispatch. None of
  the changes may weaken independent review, exact-head CI qualification,
  source binding or merge authority. Don't merge.
- **Answered by:** human (#219 program rules; goal grant)
- **Decision:** These are the fixed constraints of the mandate.

## Q6 — Does Warren admission already enforce code-health setup or a recorded opt-out?

- **Question:** Option B is safe only if admission refuses dispatch when
  code-health setup is missing and no opt-out is recorded. Does it?
- **Answer:** Yes. `warren-admission.js` reads the prepared run state; while
  `codeHealthRequired(state)` (the `code-health` optional gate is still on, so
  no opt-out is recorded) it requires the committed code-health configuration
  files at the exact prepared commit and otherwise refuses with "Required
  code-health setup missing at the prepared commit … complete approved setup
  before dispatch or record a human opt-out (subject …)". An opt-out recorded
  during preparation (`human.decide opt-out-code-health`) removes the gate
  before dispatch, so admission passes without the files.
- **Answered by:** agent
- **Options:** Option B (reject `codeHealthOptOut` in `extend`, opt-out only
  before dispatch); option A (apply the opt-out from `extend` before leases).
- **Reversibility:** Fully reversible; option A could be added later behind
  the same grant field.
- **Decision:** Take option B, as the human decided. The precondition holds.

## Q7 — R13: how does the final host Verification detect "no longer applicable"?

- **Question:** `warrenFinalVerificationOperation` returns the old operation ID
  for any retained PASS, so a PASS recorded under another host execution
  context replays forever while acceptance rejects it ("Recorded execution
  context changed"). What decides that a fresh run is needed?
- **Answer:** Give the operation chooser an applicability predicate that
  compares only the recorded execution environment and runtime of the retained
  PASS with the live ones (`environmentChanges` over `executionEnvironment`).
  An applicable PASS keeps its ID and replays; an inapplicable PASS advances
  the chain to the next derived ID (the same derivation already used after a
  non-passing result), which executes fresh. All earlier results stay in the
  journal. Same candidate, same CI runs and same checks are already part of the
  base ID, so a changed candidate or CI attempt still gets a different base.
- **Answered by:** agent
- **Options:** (a) put a live environment identity into the base operation ID;
  (b) applicability predicate in the chooser; (c) call the full
  `currentResult` qualification.
- **Reversibility:** Reversible; the change only selects which operation ID to
  run and never deletes or rewrites retained results.
- **Decision:** (b). (a) would orphan an applicable earlier PASS when the
  environment returns to its original value, and (c) can fail for unrelated
  reasons (a pending job) and mint needless new runs.

## Q8 — R14: how does a recurring hosted set become the latest?

- **Question:** Hosted sets are recorded with a pure content-hash operation ID,
  so green A → red B → green A replays the first A and the latest stays B.
- **Answer:** Record a hosted set only when it differs from the latest
  recorded set for the same commit, and key its operation ID on the
  observation and the identity of that predecessor. The second A then appends
  (`[A, B, A]`, history preserved), while observing the current set again (or
  the coordinator-then-finalize pair in one pass) stays idempotent. One shared
  helper serves both callers.
- **Answered by:** agent
- **Options:** key on the lifecycle revision; key on content plus predecessor;
  rewrite the latest entry in place.
- **Reversibility:** Reversible; ledger entries are append-only.
- **Decision:** Content plus predecessor. A revision key would double-append
  because the coordinator's own write bumps the revision before finalize, and
  in-place rewriting loses the earlier observations.

## Q9 — #214 part 1: which findings does a findings-scoped review waiver see?

- **Question:** `waiverFor` only examines `result.findings`; retained blocking
  findings that reviewers re-report as `present` dispositions are invisible,
  so a waiver naming them never applies (and a waiver naming only new
  findings could ignore them).
- **Answer:** For the review gate, the findings a waiver is matched against
  are each current member's newly raised blocking findings plus the known
  blocking findings its `present` dispositions retain, resolved to their
  original stable finding records. The waiver must still name every one of
  them, so it is never broadened, and UNAVAILABLE or missing reviewers still
  need a whole-gate waiver. Both the acceptance check and the
  milestone-revalidation path use the same helper.
- **Answered by:** agent
- **Options:** match dispositions by raw disposition ID only; resolve to the
  known finding records the boundary review already uses.
- **Reversibility:** Reversible; decision records are unchanged.
- **Decision:** Resolve through the boundary review's known findings, so the
  identity is the same one the reviewer and the human saw.

## Q10 — #214 part 2: exact conditions for "fresh proof replaces history"

- **Question:** When may historical prior-behavior and replacement coverage
  stop being required?
- **Answer:** Only when the accepted Verification is a current, passing `ci`
  Verification on the exact candidate heads, for exactly the candidate's
  repository set, that qualifies with `qualifyCi` (the reviewer-assessed CI
  scope, all required jobs green, every consumed receipt covered), on a
  non-local-slice candidate with hosted CI. Then historical prior-behavior
  identities and historical replacement-coverage records are not required
  (kept for the record only). The single exception is a check whose
  historical Verification is still applicable to the current source and
  FAILED: that is current failure evidence on the same source, not a coverage
  record, so it keeps blocking until it is re-run or replaced. A
  still-applicable passing Verification already covers its own identities.
  The identities no longer required are reported on the verification outcome
  as a new `supersededCoverage` record (not `waivedCoverage`), and nothing is
  deleted.
- **Options:** reconcile old coverage (rejected by the human); exempt every
  historical identity including still-applicable failures; exempt every
  historical coverage obligation except still-applicable failures.
- **Reversibility:** Reversible; policy-only change at acceptance, no stored
  record changes.
- **Decision:** Exempt every historical coverage obligation except
  still-applicable failures. Fresh proof replaces history; a known failure on
  the same source is not history, and ignoring it would weaken verification.

## Q11 — #216: rejection details

- **Question:** How does `extend` reject the flag, and what happens to
  retained grants that already carry it?
- **Answer:** `extendContinuationAllowance` refuses any grant with a
  `codeHealthOptOut` key with a specific error that says the opt-out must be
  recorded with `gatereeve decide opt-out-code-health` before
  `warren dispatch`. Retained ledger grants keep their bytes for the record.
  `recordWarrenCodeHealthOptOut` (no production caller) and its test are
  removed. The user guide says where the opt-out belongs.
- **Answered by:** agent
- **Options:** keep the function unexported; remove it.
- **Reversibility:** Reversible from Git history.
- **Decision:** Remove it; an unwired authority path is a liability.

## Q12 — Delivery shape

- **Question:** Slices or one feature candidate?
- **Answer:** One FEATURE candidate covering every rubric row, local
  Verification during review rounds, then the exact-head hosted CI run as the
  final Verification, delivered as one PR into `main`.
- **Answered by:** agent
- **Options:** per-issue slices; one feature candidate.
- **Reversibility:** Reversible.
- **Decision:** One feature candidate; the four changes are small and share
  the acceptance code paths.
