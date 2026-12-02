# Decision Scratchpad - tb-portable-autonomous-workflows

**Feature start:** 2026-12-01

Working record for decisions made during this feature's lifetime. Append entries
across delivery branches and sessions; triage at every applicable review
boundary. Each entry records **Answered by:** `human | agent`; agent entries
also record alternatives and **Reversibility:**. Do not use this file to infer
approval or grant authority. Ratified design decisions D1–D19 remain in
[`interview.md`](interview.md) and [`design.md`](design.md).

Stage A is under the human-granted `mandated` authority. The following is implementation decision evidence, not a new authority or specification amendment.

## Coordination — Harvester #32 (Stage B, deferred)

- **Answered by:** agent (informational coordination passed from the originating
  thread at Trent’s request; no new decision or authority).
- **Dependency:** https://github.com/TrentBrown/harvester/issues/32 — Correlate
  Warren run IDs with GateReeve workflows, jobs and attempts.
- P8/R10/R15 and D7/D16 already require durable correlation and retained source/
  evidence. Reconcile the versioned association, retries/continuations, exact
  candidate SHA and execution/gate/delivery outcome distinctions at the Stage B
  boundary; do not implement Harvester work or change the approved spec/plan
  during Stage A. Flag discovered discrepancies to Trent.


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
