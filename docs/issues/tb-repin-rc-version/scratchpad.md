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

## 2026-12-08 — Boundary review round 1

Claude passed; Codex failed with codex/review-1 to review-4. All four are
fixed in the next candidate. One fix needed a decision.

### 13 — Which ignored files may the pack's source hold?

**Question:** `pack:release` must refuse ignored files (for example Python
caches under `plugin-src/`), because staging copies them into the package.
Which ignored paths are allowed?
**Answer:** Only `cli/node_modules/`, which `npm pack` never includes, and
`cli/resources/`, which the CLI's `prepack` removes and restages from
`plugin-src/` before packing. Every other ignored, untracked or changed file
under `cli/` or `plugin-src/` refuses.
**Answered by:** agent
**Options:** (a) refuse all ignored files except those two directories;
(b) refuse every ignored file, so hosts must delete `cli/node_modules/` and
`cli/resources/` first; (c) ignore ignored files (round 1's state).
**Reversibility:** reversible; one filter in `pack-release.js`.
**Decision:** (a). (b) adds a manual step without protecting anything that
ends up in the package; (c) is the defect Codex found.

## 2026-12-08 — Boundary review round 2

Claude passed with one low finding; Codex failed with one high finding. Both
name the same gap: the `cli/resources/` exemption assumed npm runs
`prepack`, which a host's npm configuration can disable.

### 14 — How does the pack make sure generated resources come from HEAD?

**Question:** `cli/resources/` is generated and ignored. If `prepack` does
not run, the pack ships stale or missing resources under the tag's name. How
is that prevented?
**Answer:** `pack:release` deletes an ignored `cli/resources/` before
packing, runs the plain pack with `--ignore-scripts=false` so `prepack`
restages it from `plugin-src/` whatever the host's npm configuration, and
refuses when a directory listed in the manifest's `files` contributes no
packed file.
**Answered by:** agent
**Options:** (a) delete, force the hook and require packed directories;
(b) run `npm run stage:protocol` explicitly before packing; (c) refuse any
ignored `cli/resources/`.
**Reversibility:** reversible; contained in `pack-release.js`.
**Decision:** (a). (b) hard-codes one package's script name into the
generic pack step; (c) adds a manual step without checking the restage.
