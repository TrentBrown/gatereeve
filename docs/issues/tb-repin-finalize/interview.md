# Interview - tb-repin-finalize

**Feature start:** 2026-12-08
**Status:** closed 2026-12-08

Design record for #277 (part of #219): after `warren repin` moved a parked
Warren workflow from rc.42 to rc.46, host finalization's Verification refused
with "Current implementation authorization is required". This is a goal run.
Trent authorized it ("Fix #277 (Recommended)", full rigor), and the manager
thread relayed the hypothesis to confirm: the retained spec-validation proof
is bound to the old package's validator digests. The agent answered every
question below from #277, the code at `951cb1f7` (`main`, rc.46) and the
`v0.1.0-rc.42` tag.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and
**Reversibility:**.

## Context at interview start

- Branch `tb-repin-finalize` at `951cb1f7`, equal to `origin/main`.
- **The refusal.** `finalizeWarrenHost` (`warren-finalize.js`) restores the
  delivered run's checkpoint and runs `gate.execute` for the final
  Verification. `execution.js:1088` requires
  `core.check('implementation').allowed`.
- **The planning proof.** `check('implementation')` (`core.js`) asserts the
  run's retained spec-validation proof with `assertPlanningProof`
  (`planning.js`). A proof is current when its `binding` (policy plus the
  digests of `planning.js`, `contracts.js` and, since rc.44,
  `rubric-lifecycle.js`) equals the running validator's. #254 (merged in
  #263) added an in-memory refresh for a proof of an earlier *build*, but
  only within the same planning policy (#254 scratchpad, "Refresh only
  within the same planning policy"): "A policy change keeps needing
  `validate-spec`, which applies the grandfathering rules."
- **The versions.** `v0.1.0-rc.42` has `PLANNING_POLICY = 'planning-facts/2'`;
  rc.46 has `'planning-facts/3'` (the post-acceptance rubric rule of #230,
  #232 and #236).
- **The repin.** `repinWarrenPackage` (`warren-repin.js`) changes only the
  host lifecycle ledger: it appends a `packagePins` row (previous and new
  pins, inventory digests, retained checkpoint ID, human authority) and
  replaces the package verification. It never touches the run store.
- **Host checkpoint.** `retainWarrenHostFinalCheckpoint`
  (`warren-checkpoint.js`) accepts only `JOB_STARTED`, `JOB_OUTCOME_READY`,
  `JOB_FINISHED`, `FOLLOW_UP_DECIDED`, `MILESTONE`, `REVIEW_PUBLISHED`,
  `GOAL_READY` and a ledger-authorized `RESUMED` (#260) in the suffix that
  host finalization appends.

## Entries

### 1 — Is the hypothesis right?

**Question:** Is the refusal caused by the retained planning proof, and is it
the only implementation-authority input a repin invalidates?
**Answer:** Yes, with one correction. A full-rigor fixture run whose
retained proof is a real rc.42 proof (rc.42's own `validatePlanning` run on
the fixture spec) reports exactly
`["current trusted specification validator proof", "Planning validation is
stale or unavailable"]` from `check('implementation').missing` under the
rc.46 code, and nothing else. The correction: #263's refresh does run on
the host finalization path (it lives inside `assertPlanningProof`). It
refuses because rc.42 → rc.46 crosses the `planning-facts/2` →
`planning-facts/3` policy change, which the refresh excludes by design. The
other implementation inputs are document-bound: the commitment subject
(`CONTRACT`, feature ID, design and spec hashes; `CONTRACT` is
`gatereeve/current/8` in both tags), the interview pin, and the retained
decision and slice closures. None of them depends on the package.
**Answered by:** agent
**Options:** (a) accept the hypothesis as stated; (b) correct it to the
policy change, with the reproduction as evidence.
**Reversibility:** not a choice; a finding.
**Decision:** (b). A test reproduces it, and a Verification receipt prints
the missing list.

### 2 — Where is the proof refreshed?

**Question:** The repin, the planning-proof check, or host finalization?
**Answer:** Host finalization records a fresh specification validation.
- *The repin* changes only the host ledger. Writing a run event there would
  mean restoring the checkpoint, appending and retaining a new generation
  inside an operation that #254 keeps narrow ("Nothing here runs
  implicitly"). The repin host also has no restored feature home with the
  documents to validate.
- *A cross-policy refresh inside `assertPlanningProof`* would change the
  rule for every run, against #254's recorded decision. It would also
  compare facts that two parser versions may extract differently from the
  same bytes, and it leaves no record that the run moved to a new policy.
- *Host finalization* already restores the run under the new package,
  records ledger-derived events (#260's `RESUMED`) and publishes them in the
  host final checkpoint. It can run the ordinary `spec.validate` operation,
  which is exactly what #254 says a policy change needs.

An agent in a dispatched Warren workload can already run `validate-spec`
itself, so only host finalization lacks a path.
**Answered by:** agent
**Options:** (a) repin; (b) cross-policy in-memory refresh in
`assertPlanningProof`; (c) host finalization records `spec.validate`.
**Reversibility:** reversible; one finalization step and one checkpoint
rule.
**Decision:** (c).

### 3 — When does host finalization refresh?

**Question:** Which conditions must hold before host finalization records a
new specification validation?
**Answer:** All of these, checked on the restored run before the final
Verification:
- the host ledger records at least one repin (`packagePins`);
- the retained proof does not pass `assertPlanningProof` under the running
  validator (a current proof is never replaced);
- the run's recorded validation names the same `spec.md` and `design.md`
  hashes as the current documents in the restored feature home.
If any of them fails, nothing is recorded and finalization behaves as today.
A changed spec or design therefore still refuses.
**Answered by:** agent
**Options:** (a) these three conditions; (b) refresh whenever the proof is
stale, with or without a repin.
**Reversibility:** reversible.
**Decision:** (a). Without a repin, a stale proof means the host runs a
package the workflow was not pinned to, and that should stay a refusal.

### 4 — How is the repin authority recorded?

**Question:** `spec.validate` takes no authority input. How is the new
validation tied to the repin?
**Answer:** By its operation ID. Finalization runs `spec.validate` under
`repin-spec-validate-<tag>`, where the tag is taken from the latest
`packagePins` row's new inventory digest. The host final checkpoint accepts
a `SPEC_VALIDATED` in the suffix only under that exact ID, the same way #260
binds `RESUMED` to an answered park. The row itself holds the human
authority, checkpoint and package pins. The event payload keeps its existing
shape.
**Answered by:** agent
**Options:** (a) bind the operation ID to the repin row; (b) add an
`authority` field to `SPEC_VALIDATED`.
**Reversibility:** reversible.
**Decision:** (a). (b) changes an event shape every run projects.

### 5 — What does the host checkpoint verify?

**Question:** What makes a `SPEC_VALIDATED` from host finalization safe to
publish?
**Answer:** The checkpoint accepts at most one, and only when:
- its operation ID is the latest repin's (entry 4);
- its `spec` and `design` references equal the run's validation before the
  suffix (no new requirements);
- re-running the host's own validator on the retained spec bytes, with the
  grandfathering the run's earlier events give, reproduces the recorded
  proof's `guardId`, `binding`, `passed`, `exitCode`, `facts` and
  `grandfathered`, and it passed.
Anything else refuses with "Unapproved host finalization event:
SPEC_VALIDATED" and nothing is published.
**Answered by:** agent
**Options:** (a) these checks; (b) accept the event type with only the
operation ID check.
**Reversibility:** reversible.
**Decision:** (a). The checkpoint's rule is that the host may not fabricate
requirements or authority. (b) would accept a proof of other bytes.

### 6 — Which rules does the refreshed proof apply?

**Question:** rc.46's specification rules may fail a spec that rc.42
accepted. Should the refresh hold it to them?
**Answer:** No. `spec.validate` already grandfathers a spec whose exact
bytes were validated under an earlier policy (`grandfatheredSpecification`,
#143 spec AC5): the new rules become warnings. The refresh uses that
unchanged. A spec the current parser can't read at all still fails, and
finalization still refuses.
**Answered by:** agent
**Options:** (a) existing grandfathering; (b) hold the spec to the new
rules.
**Reversibility:** reversible.
**Decision:** (a). (b) would make every policy change strand every
repinned workflow, which is what a repin exists to avoid.

### 7 — How is it tested?

**Question:** How is the fix proven without Playpen?
**Answer:** By running the repin and then host finalization's own sequence
on a real delivered workflow (revised by entry 8). The fixture is #260's
delivered-workflow fixture at full rigor, with a verified host admission:
- the run's retained proof is a real rc.42 proof, stored as a test fixture
  generated by the `v0.1.0-rc.42` tag's `validatePlanning`;
- the real `repinWarrenPackage` moves the workflow from the admitted
  pre-stamping `0.1.0` to `0.1.0-rc.46`, and a Retry is answered on the
  delivered PR's park (the Pilot C path);
- then the steps `finalizeWarrenHost` runs, with its production functions:
  export the retained checkpoint generation, restore it into a fresh store,
  open the run there, record the pre-Verification events, run the
  exact-head CI Verification (`gate.execute`, `validation.kind: ci`) and
  publish the host final checkpoint.

The tests:
- *Reproduction:* with only the pre-#277 step (the Retry continuations),
  `check('implementation').missing` is exactly the two planning-proof
  entries, and the Verification refuses with "Current implementation
  authorization is required".
- *Fix:* the pre-Verification step records `SPEC_VALIDATED` under the
  repin operation, the implementation check is allowed, the Verification
  passes, the host final checkpoint publishes, and a repeat records
  nothing.
- *Fail-closed:* no refresh without a repin, with a current proof, or with
  a changed spec or design (still refused); the checkpoint refuses a
  `SPEC_VALIDATED` under another operation ID, with other documents, with an
  extra payload field, with a proof that doesn't reproduce, or a second one.
- *Wiring:* a source test checks that `finalizeWarrenHost` calls the
  pre-Verification step before its Verification and no longer calls the
  Retry step on its own.

A red-before-fix receipt runs the fix test on the merge base.
**Answered by:** agent
**Options:** (a) components only (design 1); (b) the repin plus
finalization's own sequence of production steps; (c) a `finalizeWarrenHost`
call end to end.
**Reversibility:** reversible.
**Decision:** (b), per entry 8.

### 8 — Design review 1

**Question:** Design review 1 (Codex) failed entry 7 with one high finding:
component tests and a source check don't reproduce the mandated sequence,
"repin a workflow to a newer package, then finalize". How does the design
answer?
**Answer:** Entry 7 now runs that sequence. The real repin changes the host
ledger. Then the real finalization steps run in `finalizeWarrenHost`'s
order on the retained checkpoint. The reproduction reads
`check('implementation').missing` and sees the Verification refuse; the fix
test sees it pass and the host checkpoint publish. Both tests run and pass on
the candidate source now. What stays a double is what `finalizeWarrenHost`
observes outside the run: the Warren run record, GitHub's PR and branch
protection, the hosted CI run, and the source restored from the Warren
source archive. These are the inputs of #260's tests too. A call of
`finalizeWarrenHost` itself (option c) needs a Warren API double, a GitHub
double and a retained source bundle. No existing test has these, and they
would test #260's and #212's code, not this change. The source test covers
the one line that calls the step.
**Answered by:** agent
**Options:** (a) keep entry 7; (b) run the repin and finalization's step
sequence for real; (c) build a full `finalizeWarrenHost` harness.
**Reversibility:** reversible.
**Decision:** (b).
