# Decision Scratchpad - tb-workflow-release-repin

**Feature start:** 2026-12-07

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-15 (`interview.md`).

## 2026-12-07 — Spec review 1 (Codex gpt-6.2-sol, FAIL)

The first spec review passed the mandate assessment and failed with three
blocking findings: S-01 (a design-only change is not tested to refuse the
proof refresh), S-02 (operator refusals without rubric coverage) and S-03
(only the CLI help was evidence for the command), plus a low S-04 (build
metadata). The spec now covers S-01 to S-03 in AC5, R2 and R5. The two
decisions below (numbered after the interview) record what the answers
needed.

### 16 — SemVer build metadata (review S-04, low)

**Question:** Should a version with build metadata (`1.2.3+build`) refuse?
**Answer:** No. It is valid SemVer 2.0.0. It parses, and its build metadata
is ignored in precedence as SemVer specifies, so two versions differing only
in build metadata have equal precedence and the re-pin refuses as not newer.
**Answered by:** agent
**Options:** (a) parse and ignore build metadata; (b) refuse it.
**Reversibility:** reversible.
**Decision:** (a). This refines entry 13.

### 17 — Testing the CLI command (review S-03)

**Question:** How is `gatereeve warren repin` tested without a real Warren
host configuration, archive and reviewer executables?
**Answer:** `warrenCommands` takes an optional `operator` loader (default:
the bundled `warren-operator.js`). The test passes a stand-in module whose
`openWarrenOperator` and `repinWarrenOperator` record their arguments, runs
the command through Commander, and checks the opening mode, the forwarded
arguments and the printed result. The operator itself is tested against a
real ledger, a real package archive and stand-in reviewer adapters.
**Answered by:** agent
**Options:** (a) injectable loader; (b) a full private host fixture through
the real CLI binary.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-07 — Spec review 2 (Codex gpt-6.2-sol, FAIL)

The second spec review passed the mandate assessment and failed with two
blocking findings, answered in the spec without a new decision:
- S-01 (invariants): AC1 and R1 now require the admission and every other
  lifecycle field (phase, blocker, park and continuation history,
  checkpoint, allowance, workloads, `verification.admissionId`) to be
  identical apart from `revision`, and the operation receipt to retain the
  grant and the resulting state. The design's "full input" is met by that
  receipt: the operation identity binds the grant only, so a retry with a
  fresh native qualification (new nonces) replays instead of being refused,
  and the verification is retained in the receipt's resulting state.
- S-02 (failed proofs): AC5 and R5 state that a failed proof refuses with a
  current binding as well as a stale one.

## 2026-12-07 — Spec review 3 (Codex gpt-6.2-sol, FAIL)

The third spec review passed the mandate assessment and failed with two
blocking findings and one low, answered in the spec without a new decision:
- S-01 (contradictory R5): R5's Fail column now names "a passed proof with a
  current binding refuses" instead of "a current proof refuses".
- S-02 (callers): R5 now requires run tests at each of the five callers
  (`approve-spec`, `authorize-implementation`, issue preparation, and the
  milestone check with its final input guard, also run by `milestone.pass`),
  for unchanged documents, a changed design and a changed spec.
- S-03 (low, committed snapshot exactness): R4 now requires a rewritten
  `issue-preparation.json` to refuse as not bound to the approvals. The
  approvals bind the record's fingerprint, and the committed blob must equal
  the captured bytes, so the comparison relaxation applies only to the live
  retrieval.

## 2026-12-07 — Spec review 4 (Codex gpt-6.2-sol, FAIL)

The fourth spec review passed the mandate assessment and failed with one
medium finding, S-01: the rubric's Fail columns listed examples rather than
every unmet Pass condition. Each Fail column now starts "One or more Pass
conditions are unmet", followed by the examples. No decision was needed.

## 2026-12-07 — Refresh only within the same planning policy

- **Question:** The first local Verification failed the existing core test
  "current planning proof rejects changed parser bindings": a proof whose
  binding names another policy was refreshed because its recorded facts
  still named the current policy. Should the refresh accept such a proof?
- **Answer:** No. The refresh now also requires the proof's
  `binding.policy` to equal the current policy, so only the validator
  build's file digests (`planning.js`, `contracts.js`,
  `rubric-lifecycle.js`) may differ. A policy change keeps needing
  `validate-spec`, which applies the grandfathering rules.
- **Answered by:** agent
- **Options:** (a) require the same binding policy; (b) compare only the
  facts.
- **Reversibility:** reversible.
- **Decision:** (a); a unit test covers a stale proof of another policy.

## 2026-12-07 — Boundary rounds 1 and 2

Round 1 (FAIL/FAIL) findings fixed in `71697a5f`: the `github prepare`
resume path (codex F-01), the exact snapshot shape (F-02), a re-pinned scope
without a runtime record (F-03), the CLI suite added to Verification (F-04),
and a behavioral red-before-fix for R3. R7 (F-05, claude RV-1) was met by
waiting for #261 and #262, then merging `main` (featureBaseSha `e804393a`)
and adding the merge-order receipt as a new check. Claude's low RV-2
(`issues.md` statuses) is left as is: `issues.md` is an approved planning
commitment, and changing it would need an amendment for a status-only edit.

Round 2 (codex FAIL, claude PASS) findings fixed: the end-to-end admission
test now re-pins through the real operator, refuses a real dispatch with
another package, and bootstraps the continuation on the newer package
(GR-01); an unreadable recorded snapshot refuses as a changed issue (GR-02);
exact SemVer numeral comparison beyond the safe-integer range (GR-03, low);
the guide names `warren status --json` fields for the grant (claude RV-01,
low). No new decision was needed.
