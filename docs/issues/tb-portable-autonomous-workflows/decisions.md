# Decisions - tb-portable-autonomous-workflows

**Feature start:** 2026-12-01

Permanent record of decisions promoted from `scratchpad.md` during development.
Human-ratified design decisions D1–D19 are retained in
[`interview.md`](interview.md) and the approved [`design.md`](design.md).
Stage A durable implementation decisions (under the recorded human mandate; not new human approval):

## A1 — Local acceptance checkpoint does not perform a second Git merge

- **Answered by:** agent
- **Decision:** Persist `sliceDelivery` on STARTED, with absent legacy field
  meaning hosted. Default new runs to local. `slice.integrate` records a
  qualified current commit on the checked-out feature/integration branch;
  prior accepted head is the next local baseline. It does not move Git refs.
  Preserve the hosted merge/observe path; same-tree altered local SHA requires
  new exact qualification. Scope-specific CI deferral preserves the existing
  hosted/FEATURE instruction contract.
- **Options:** Reuse hosted integration action with a fake PR; add a second
  merge workflow; record an exact already-checked-out candidate checkpoint.
- **Reversibility:** New runs can explicitly select hosted. Retained mode and
  evidence cannot silently change. The checkpoint is immutable audit evidence.

## A2 — Optional reference operations are distinct from acceptance

- **Answered by:** agent
- **Decision:** Expose `slice.read`/CLI show; use an annotated tag per accepted
  checkpoint/repository, with collision verification and no force. Optional
  backup is expressly authorized, non-forced, exact accepted SHA to its own
  feature branch on the GitHub repository identified at checkpoint; do not
  push tags implicitly, release, development, protected or unrelated refs.
- **Options:** Amend commit messages (changes reviewed SHA); use ordinary
  feature pushes with no identity; immutable accepted receipt plus optional
  verified annotated tag and separately authorized backup.
- **Reversibility:** References are optional; existing accepted evidence
  remains even if a tag or backup is not created. Conflicts are refused.

## A3 — Real pilot exposed old reviewer CI instruction

- **Answered by:** agent
- **Observation:** Two native reviewers completed the first controlled local
  slice. Codex FAIL named the old explicit hosted-CI-plan instruction; Claude
  PASS recognized local deferral. Local acceptance correctly refused. The
  first pilot store is retained; this was not a provider or code-verification
  failure.
- **Decision:** Change only the evaluator instruction for core-pinned local
  SLICE and bind that policy into the packet/contract; preserve byte-identical
  hosted/FEATURE instructions. Retain/refuse the old result, rerun the
  controlled pilot and add a focused regression. Do not suppress evidence or
  weaken actual local test coverage.
- **Options:** Add a fabricated CI plan; waive the review; correct the scoped
  reviewer contract. Only the last is compatible with D5/D14.
- **Reversibility:** Hosted mode unchanged; local policy-specific evidence
  must be requalified if the instruction contract changes.

A3 verification: the fresh test-only pilot passed two actual native-provider slice checkpoints with both mandatory peer verdicts PASS, exact base/head chain, two tag receipts and no hosted CI. Retained evidence: [Stage A controlled native-provider pilot](verification/stage-a-native-pilot.md). The initial FAIL was retained.

## A4 — Fail closed on first backup and missing checkpoint evidence

The Stage A independent review identified a missing destination protection observation for a nonexistent remote branch and a resumption path that skipped retained checkpoint closure. Backup is optional and now requires an existing, observably unprotected feature branch; never attempt creation using backup credentials. This deliberately separates first-time remote branch establishment from qualified checkpoint backup. Resumption reads and closes the accepted receipt before reporting integration. Missing proof is an explicit needs-attention result. Both preserve D5/D14 and FM1; no new release or external authority.

The native pilot evidence remains in its original archived store; the Stage A runner now checks its content-addressed closure and exact Git pins and emits a bounded independent assessment record of the two actual providers, verification and tag receipts. It is not a second product acceptance or a new pilot run.

## A5 — Close checkpoint evidence on exact operation replay

The second independent review confirmed all six prior fixes and identified the generic operation-ID replay as another site of the missing-closure class. Re-close the accepted checkpoint receipt for both LOCAL_SLICE_INTEGRATED and LOCAL_SLICE_REFERENCE before replay returns historical success. No new side effect or fresh remote claim is made. Verify all three replay paths after loss of retained proof, plus the integration history projection; add the exact CLI, native/staged adapter and database suites to verification. This preserves retry semantics and FM1, without expanding authority or Stage B.

## B — Narrow post-reap code-health retention policy (round six)

**Human instruction:** Trent, 2026-12-03: "Yes, I approve. Let's proceed with that approach." This explicitly answered the proposed narrow amendment to retain the actual independently reviewed passing receipt from the identical candidate commit rather than execute project code on Warren's credentialed host after sandbox teardown. No further Warren workload was authorized.

**Rule:** Only the host's qualified, frozen exact delivered FEATURE handoff may supply a retained code-health reference. Both distinct host-native reviewers must have consumed the same original local Verification. The original core-built wrapper receipt must PASS and bind the exact candidate, repository, head, baseline, and current configuration approvals. Final Verification references these original retained bytes and labels the provenance as retained execution (not a new command or a CI job mapping); the core and durable host checkpoint validate the reference. Changed, missing, nonpassing or ambiguous proof blocks readiness. Ordinary workflows continue the existing rerun policy. All final hosted CI, independent review, dependency, authority and packet gates remain required; no opt-out, waiver, new host execution or release authority is introduced.

**Reason:** The default-on code-health gate was unreachable at the Warren host's final CI boundary despite actual passing same-head proof: the host is intentionally restricted to narrow safe file checks and must not execute candidate-owned sensors. Retention of the existing actual receipt fixes the dead end without a new sandbox workload or synthetic PASS.
