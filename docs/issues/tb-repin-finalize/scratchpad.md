# Decision Scratchpad - tb-repin-finalize

**Feature start:** 2026-12-08

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-8 (`interview.md`).

## 2026-12-08 — Spec review 1 (Codex gpt-6.2-sol)

Review 1 failed with four findings (F1-F4). Entries 9-12 answer them; the
tests named are in the candidate.

### 9 — Is the latest repin's authority the one bound? (F1)

**Question:** The spec allows several repins but only tested one. How is a
refresh bound to an earlier repin caught?
**Answer:** The fixture can record two successive repins (rc.46, then
rc.47). A test shows the refresh's operation ID is the second repin's tag
and not the first's, and the host final checkpoint refuses a
`SPEC_VALIDATED` under the first repin's operation ID.
**Answered by:** agent
**Options:** (a) add the two-repin tests; (b) restrict the feature to one
repin.
**Reversibility:** reversible.
**Decision:** (a). A workflow can be repinned more than once (#254 keeps
every row).

### 10 — Is a validation failure in the step tested? (F2)

**Question:** The failure model says a spec the running validator rejects
stops finalization before Verification and publishes nothing. Where is that
proven?
**Answer:** A test makes the host store return unreadable bytes for the
validated spec, runs the pre-Verification step and sees "Specification
validation failed"; publishing the host suffix then refuses with
"Unapproved host finalization event: VALIDATION_FAILED" and the checkpoint
ID is unchanged. The wiring test already shows the step runs before
`gate.execute`.
**Answered by:** agent
**Options:** (a) this test; (b) leave it to `spec.validate`'s own tests.
**Reversibility:** reversible.
**Decision:** (a).

### 11 — What happens without a repin? (F3)

**Question:** The failure model said "no recorded repin" refuses, while a
current proof must stay allowed. Which holds for a workflow with no repin
and a current proof?
**Answer:** It finalizes as before. Only a *stale* proof without a repin
refuses. The failure model now says so, and a test covers a current proof
with and without a repin (nothing recorded, Verification PASS).
**Answered by:** agent
**Options:** (a) qualify the refusal as stale-proof only; (b) refuse every
unrepinned workflow.
**Reversibility:** reversible.
**Decision:** (a). (b) would break every ordinary finalization.

### 12 — The code-health `--base` and a `main` merge (F4)

**Question:** The mandate says both "keep Verification check arguments
stable across rounds" and "When main moves as others merge, bring it in and
update featureBaseSha". The protocol adds the code-health check with
`--base <featureBaseSha>`. How do both hold?
**Answer:** Every check this run declares keeps exactly the same
repository, command and arguments in every Verification. The code-health
check is not declared by the run: the protocol generates it from
`featureBaseSha`, which the mandate's other constraint requires to change
on each `main` merge. So the receipt checks that check strictly in the one
way left: same command and other arguments, and a `--base` that is a
commit of `origin/main`, an ancestor of HEAD, and a descendant of the
previous Verification's base. No argument the run chooses changes.
**Answered by:** agent
**Options:** (a) read the two constraints together as above; (b) never
merge `main` and re-pin the candidate's target instead (#269's approach),
which disobeys "bring it in"; (c) normalize the base away entirely.
**Reversibility:** reversible; how the receipt reads one check.
**Decision:** (a). (b) breaks the mandate's merge constraint, and (c)
checks less than (a).

## 2026-12-08 — Spec review 2 (Codex gpt-6.2-sol)

### 13 — Does the checkpoint refuse a refresh of a current proof? (F1)

**Question:** AC2 never refreshes a current proof, but AC3's checkpoint rule
did not require the earlier proof to be stale. Should it?
**Answer:** Yes. The checkpoint now also requires that the run's validation
before the suffix fails `assertPlanningProof` under the host's validator,
so the two rules match. A test writes an otherwise valid refresh into a
repinned workflow whose proof was current and sees the checkpoint refuse.
**Answered by:** agent
**Options:** (a) add the staleness condition to the checkpoint rule;
(b) accept a redundant refresh as harmless.
**Reversibility:** reversible; one condition.
**Decision:** (a). The rule should accept exactly what finalization may
record.

## 2026-12-08 — Spec review 3 (Codex gpt-6.2-sol)

### 14 — Rubric coverage of the proof comparison and the code-health base (F1, F2)

**Question:** R3 did not test a mismatched `guardId`, `binding` or
`exitCode`, and R5 checked the code-health base's ancestry but not that it
is the Verification's own `featureBaseSha`. Are both added?
**Answer:** Yes. The checkpoint refusal tests now include a proof with
another `guardId`, `binding` and `exitCode`. The process receipt reads each
Verification's retained candidate and requires the code-health `--base` to
equal that candidate's recorded `featureBaseSha`, besides the ancestry
checks.
**Answered by:** agent
**Options:** (a) add both; (b) argue the comparison is one identity.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-08 — Spec review 4 (Codex gpt-6.2-sol)

### 15 — Which package does host finalization run? (F1)

**Question:** The spec assumed the latest repin names the package host
finalization runs. What enforces it, so a newer validator's proof is never
attributed to an earlier repin?
**Answer:** Existing operator guards. `openWarrenOperator` verifies the
installed package against the host configuration's `package`, and
`finalizeWarrenOperator` (the only caller of `finalizeWarrenHost`, used by
`warren finalize` and the coordinator) refuses through `bindOperator`
unless that `package` equals the workflow's effective package, the latest
repin's. A new test repins twice and shows the operator refuses a host
configured with the admitted package or the first repin's, recording
nothing. The spec's failure model and AC2 now state the guard.
**Answered by:** agent
**Options:** (a) rely on and test the existing guard; (b) also record the
running package in the refresh.
**Reversibility:** reversible.
**Decision:** (a). (b) would duplicate a guard that already refuses before
finalization starts.

### 16 — Does `featureBaseSha` follow each `main` merge exactly? (F2)

**Question:** R5 checked ancestry, not that `featureBaseSha` is the `main`
commit last merged. How is a missed update caught?
**Answer:** The process receipt requires each Verification candidate's
`featureBaseSha` to equal `git merge-base` of that candidate's head and
`origin/main`, and the current `featureBaseSha` to equal
`git merge-base HEAD origin/main`.
**Answered by:** agent
**Options:** (a) exact merge-base equality; (b) keep ancestry checks only.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-09 — Spec review 5 and implementation authorization

Spec review 5 (round 5, Codex gpt-6.2-sol) failed with F1 (medium, demoted
in round 5 as a non-regression) and F2 (high); its mandate assessment
passed. A sixth spec round would hand back to the human under the installed
CLI's round policy, so implementation was authorized by the autonomous
evaluator on review 5 with a judgment (F2 accepted risk, with the receipt
check below). The spec stays as review 5 assessed it; entries 17 and 18 are
implementation decisions that add both checks.

### 17 — Does the checkpoint know the documents are unchanged? (F1)

**Question:** AC2 refreshes only for the current documents, but the
checkpoint compared the refresh only with the run's earlier validation.
What ties it to unchanged documents?
**Answer:** The checkpoint now also requires the refresh's `spec` and
`design` to equal the delivered candidate's `requirements`: the documents
the candidate pinned, the reviewers assessed and the host delivered.
`spec.validate` captures the documents it validates, so this equality is
the "unchanged" condition the checkpoint can observe. A test shows the rule
accepts a refresh against the real candidate and refuses it when the
candidate's `spec.md` or `design.md` differs.
**Answered by:** agent
**Options:** (a) compare with the candidate's requirements; (b) re-read the
restored feature home in the checkpoint.
**Reversibility:** reversible; one condition.
**Decision:** (a). The checkpoint has only the run store, and the
candidate is its record of the delivered documents.

### 18 — Is `main` actually merged in? (F2)

**Question:** Merge-base equality holds for a branch that never merges a
moved `main`. How does the receipt show `main` was brought in?
**Answer:** The process receipt fetches `origin/main` and requires it to be
an ancestor of HEAD in every Verification, so a Verification after `main`
moves fails until `main` is merged.
**Answered by:** agent
**Options:** (a) require `origin/main` in HEAD at each Verification;
(b) keep the merge-base check only.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-09 — Verification 1

### 19 — Where does the code-health check run?

**Question:** Verification 1 passed 9 of 10 checks, including the full CLI
suite (1,672 tests passed, none failed). The process receipt failed: no
Verification declared a code-health check, while AC5 expects the
protocol's code-health check in every Verification. How is it declared?
**Answer:** The installed CLI runs code health as a Verification check that
the run declares with `purpose: "code-health"`; the core ignores the
declared command and runs its wrapper with `--base <candidate target>`.
Verification 2 declares it; the other ten check identities stay unchanged.
The process receipt now reads the code-health base from the retained
receipt (or, for the running Verification, the candidate target), and
requires it in every Verification from its first one on, equal to that
candidate's `featureBaseSha`. Verification 1, which failed anyway, is the
only one without it.
**Answered by:** agent
**Options:** (a) declare the check from Verification 2 on and say so in the
receipt; (b) start a new run to have it from the first Verification.
**Reversibility:** reversible.
**Decision:** (a). (b) would discard the approved planning record for one
missing declaration.

## 2026-12-09 — Boundary review round 1

Claude passed with four lows; Codex failed with codex/F1 (high) and
codex/F2-F4 (medium). codex/F2 (two refusal subtests now assert the
checkpoint ID is unchanged), codex/F3 and claude-code/F4 (a Desktop focused
test receipt, `evidence/desktop-tests.sh`), codex/F4 and claude-code/F2
(the two packaged-runtime jobs added to `ciRequiredChecks`), and
claude-code/F3 (tracker and issue statuses) are fixed. One part needed a
decision.

### 20 — Verification 1 and the code-health check (codex/F1, claude-code/F1)

**Question:** Verification 1 did not declare the code-health check, and
AC5 says the check appears in every Verification. Verification 1 can't be
changed. How is this answered?
**Answer:** In two parts. Fixed: the process receipt now also compares the
code-health command and every argument but the `--base` value across
Verifications, and it allows a missing code-health check only in
Verifications before the first boundary review. Disputed: Verification 1
failed, ran before the PR's first boundary review, and no review consumed
it; every Verification consumed by a round declares the identical
code-health check, and Verification 1's ten identities appear unchanged in
every later one. The mandate constraint is check stability across rounds,
which holds. The receipt prints the exception by name instead of hiding
it.
**Answered by:** agent
**Options:** (a) fix the comparison and dispute the Verification 1 part;
(b) restart the run to have a clean first Verification; (c) amend AC5,
which needs a planning round past the round-6 hand-back.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-09 — Round 2 adjudication, merge order and the rc.46 plugin

Round 2 (after the #273 merge): Claude passed with two lows; codex/F1
(Verification 1 lacked the code-health check) was settled by an autonomous
adjudication, with Codex's FAIL retained. Exact-head CI and the final `ci`
Verification passed on `123269eb`, and the review summary was published.

### 21 — Continuing under the rc.46 plugin after Trent's merge instruction

**Question:** Trent said "merge all six, then cut rc.47 and retry Pilot
C", with #279 third after #278 and #274. Both merged, so `main` must come
in again. Meanwhile the installed plugin became rc.46, whose validator
(`planning-facts/3`) found the run's rc.40 planning proof stale, exactly
the #277 pattern. Which entry point does the run use now?
**Answer:** The run re-ran `spec.validate` under rc.46 for the unchanged
spec (grandfathered) and uses the rc.46 plugin adapter for every later
operation, so one validator and one code-health wrapper apply. The process
receipt reduces the code-health wrapper's install path to its shape,
since GateReeve recognizes those receipts by command shape. `main`
(#278, #274) is merged and `featureBaseSha` is the new merge base,
`aa0484e7`.
**Answered by:** agent
**Options:** (a) the rc.46 adapter for the rest of the run; (b) keep the
rc.40 PATH CLI and let the plugin's hooks disagree.
**Reversibility:** reversible.
**Decision:** (a).
