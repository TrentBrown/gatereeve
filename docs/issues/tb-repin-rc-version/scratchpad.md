# Decision Scratchpad - tb-repin-rc-version

**Feature start:** 2026-12-08

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-10 (`interview.md`).

## 2026-12-08 — Spec reviews 1-5 (Codex gpt-6.2-sol)

Reviews 1-4 failed on coverage gaps, review 5 passed with no findings. The
spec answers changed two design-level points, recorded here.

### 11 — The pre-stamping exception is limited to `0.1.0` (spec review 2)

**Question:** Design item 3 let any pre-stamping plain `X.Y.Z` move to a
stamped RC of the same base. A pre-stamping *stable* `X.Y.Z` would then move
to a lower SemVer version. How is that closed?
**Answer:** The exception applies only to a previous version of exactly
`0.1.0`. `0.1.0` is the only base version released before stamping, and only
as RCs: the repository has 32 `v0.1.0-rc.N` tags and no stable tag. Every
other pre-stamping move needs plain SemVer. A Verification receipt lists the
tags.
**Answered by:** agent
**Options:** (a) restrict the exception to `0.1.0`; (b) keep the plain
`X.Y.Z` rule and accept the risk; (c) read the tag list at repin time.
**Reversibility:** reversible; a constant in `warren-repin.js`.
**Decision:** (a). (c) needs git on the host and a fetched tag list, which
the operator does not have.

### 12 — No `main` merges into this branch (spec review 2)

**Question:** The mandate keeps Verification check arguments stable, and the
protocol's code-health check takes `--base <featureBaseSha>`, which a `main`
merge changes. How does the run keep it stable?
**Answer:** The run never merges `main` into the branch. If `main` moves, the
candidate's target is re-pinned to the new `main` tip instead. The process
receipt compares check identities exactly, with no normalization.
**Answered by:** agent
**Options:** (a) no merges, re-pin the target; (b) normalize the
code-health base in the receipt.
**Reversibility:** reversible.
**Decision:** (a). Review 2 found (b) an unauthorized exception to the
mandate's constraint.
