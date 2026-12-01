# Decision Scratchpad - tb-code-health-step

**Feature start:** 2026-11-27

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S1 — Integration branch

- **Answered by:** agent (mandated autonomy, 2026-11-27)
- **Decision:** `integrationBranch: tb-code-health-step`, `releaseBranch: main`, `featureBaseSha: a9ce8b78…`. Slice PRs come from `tb-code-health-step-NN-<desc>` branches into `tb-code-health-step`. The final PR runs `tb-code-health-step` → `main` and needs Trent's per-PR merge instruction.
- **Alternatives:** integration equal to release (`main`), which would make every slice PR wait for a per-PR human merge.
- **Reversibility:** high; local workspace config only, set before the first slice.
- **Why:** this matches earlier features (`tb-convergence-and-retirement`, `tb-lightweight-mode`).

## S2 — Design refinements C1.1–C1.5

- **Answered by:** agent (mandated autonomy)
- **Decision:** see `design.md` `## Changes` C1. Covers the core-built command, neutralized suppressions (revised after planning review F1), a scope-keyed base cache (F2), rule-ID smell names with a vendored plugin, the base overlay with an explicit file list, and per-run opt-out.
- **Alternatives:** per item, in `design.md`.
- **Reversibility:** medium; these are mechanism choices and the intent is unchanged.

## S3 — `.cjs` parse failures resolved

- **Answered by:** agent (mandated autonomy)
- **Decision:** the spike's three `.cjs` parse errors came from the spike tsconfig not including `.cjs` ("not found by the project service"). Including `**/*.cjs` fixes them (re-run verified). The init tsconfig template covers `.js`, `.mjs`, `.cjs`, `.ts` and `.tsx`; recorded in spec AC6 and R9.
- **Alternatives:** excluding `.cjs` from the scan (loses coverage); `allowDefaultProject` globs (slower, and capped by typescript-eslint).
- **Reversibility:** high.

## S4 — Slice 1 delivery: round 6 continue and 13 rounds

- **Answered by:** human (Trent, "Proceed") for the round 6 hand-back; agent for the remaining rounds (mandated autonomy, 2026-11-28)
- **Decision:** slice 1 continued past round 6 under the narrowed band and converged at round 13 (Codex PASS, Claude PASS). The rounds after 6 closed edge cases: cache identity for package-local and custom analysers, governed `tsconfig*.json` names, custom plugins' declared tools (asked of Habit Hooks), malformed sensor output (empty smell, `..` and absolute paths, content-keyed issues), and a sensor timeout test. The fixes are in commits 811dcdea through f23909a2. Merged as PR #179 (integration c64f15bf).
- **Alternatives:** split the slice at round 6; waive the remaining findings.
- **Reversibility:** n/a (delivered).

## S5 — Base cache keyed by the wrapper's own source

- **Answered by:** agent (mandated autonomy)
- **Decision:** the tool identity carries `wrapperSource`, a hash of every `.js` file in `code-health/`, so a change to normalization or comparison retires earlier cached baselines without a manual `WRAPPER_VERSION` bump (round 12 codex/F23). Plugins GateReeve cannot fully describe (no sensor table, or a vendored sensor outside it) never reuse a cached base (round 8 F16, CH-R9-01).
- **Alternatives:** manual version bumps (missed twice in review), or no cache.
- **Reversibility:** high.

## S6 — A probe file's parse error is UNAVAILABLE

- **Answered by:** agent (mandated autonomy)
- **Decision:** the round 2 exemption for a probe file's own parse error was removed in round 10 (codex/F21), because design §3 and AC2 make any parse error UNAVAILABLE. A repository with an unparseable file in a language the change doesn't touch is now UNAVAILABLE until the file is fixed or a human waives code health. The message says the file was probed.
- **Alternatives:** keep the exemption through a spec amendment; choose another probe file.
- **Reversibility:** high; an amendment could restore the exemption.

## S7 — Host libuv abort and `UV_USE_IO_URING=0`

- **Answered by:** agent (mandated autonomy)
- **Decision:** `current-core.test.js` (and sometimes `current-delivery-targets`, `current-delegation`) intermittently die with SIGABRT. Two core dumps show `abort()` in libuv `uv__epoll_ctl_flush` (linux.c:1304) with io_uring rings mapped. The same SIGABRT appears on hosted CI, including `main` runs 46036502197 and 46041899403 from before this feature. Local Verification sets `UV_USE_IO_URING=0`, which cut the local failure rate from 3 of 3 to roughly 1 in 6 (libuv's epoll-batching ring stays on), and retries once. Review runs only after a passing Verification, so a crash does not spend a round. Hosted CI reruns the failed job.
- **Alternatives:** `sudo sysctl kernel.io_uring_disabled=2` on the host (needs Trent); a Node/libuv upgrade; fixing the abort upstream.
- **Reversibility:** high; test-environment only.
- **Follow-up:** worth its own issue: the abort is pre-existing and affects `main`.

## S8 — Init writes the full preset; dot-paths and minified files are out of scope

- **Answered by:** agent (mandated autonomy, 2026-11-28)
- **Decision:** `code-health init --preset moderate` writes every starting file (all four plugins, JS/TS and Python scan globs, ESLint, `tsconfig.json`, Ruff and the S110 sensor) whatever the repository already tracks, an empty repository included, because AC6/R9 require it and files added later must be covered (S2 round 1, R9-INIT-1 and CH-S2-01). Each language's sensors keep their own `files` globs, so Ruff never parses JavaScript. Detected languages only shape the report. The scan excludes dot-files, dot-directories and `*.min.js` (`!**/.*`, `!**/.*/**`, `!**/*.min.js`), because TypeScript's `include` wildcards skip them, and a scanned file outside the TypeScript program is a parse error that blocks the check (CH-S2-02, CH-S3-01).
- **Alternatives:** per-language init (the round 1 behaviour, which leaves later files unchecked); listing dot-paths explicitly in the `tsconfig.json` `include` (keeps CI and config scripts in scope, but `**/.*` patterns are fragile across TypeScript versions and pull in unrelated tool configs).
- **Consequence:** a JavaScript-only project also needs `ruff` and `deptry` for the configured python plugin, or the check is UNAVAILABLE. Init's follow-up message and the doctor name the installs.
- **Reversibility:** high; the scope is governed configuration a project can widen with an approval.

## S9 — How the core models the code-health requirement

- **Answered by:** agent (mandated autonomy, 2026-11-28)
- **Decision:**
  - `code-health` is an optional runner gate that runs started under policy `code-health/1` carry by default. Only a human decision removes it, either at `run.start` or with `opt-out-code-health`, bound to a run-derived subject so an opt-out can't be replayed into another run.
  - The core builds the wrapper command itself and ignores the agent's command, args and `ciCheck`.
  - The receipt is excluded from the tests' Verification outcome, so a code-health FAIL is judged by its own requirement, which a human can waive per candidate, rather than failing the test evidence.
  - Every candidate repository needs its own passing receipt (S3-1).
  - Receipts are recognized by command shape, not by an installation's absolute path, so the CLI, the plugin and the desktop app accept each other's receipts (S3-3).
  - Code-health receipts are not durable command-coverage obligations, because their command carries the recorded approvals (CH-S3R1-02).
  - In CI qualification, a consumed code-health receipt is covered by a passing same-repository code-health receipt on the identical tree, or excused by the human code-health waiver (S3-2, AC5).
  - A Verification whose code-health receipt didn't pass is never reused (CH-S3R1-03).
- **Alternatives:** make code-health a required core gate (no human opt-out path within the existing gate model); count the receipt in the Verification outcome (a waived code-health regression would then also need a Verification waiver); key receipts by the exact absolute wrapper path (breaks consumers in other installations).
- **Reversibility:** medium; the contract is in PROTOCOL.md.

## S10 — R12 is assessed whole in S4

- **Answered by:** agent (mandated autonomy, 2026-11-28)
- **Decision:** R12 covers docs and mirrors for the whole feature, including the AC9 `USER-GUIDE.md` section and the workflow-doctor skill. Both describe the S4 doctor (`gatereeve code-health doctor`, `workflow-doctor --repository`), so S3 can't satisfy R12 by itself. The S3 candidate selects R5–R8. S3's PROTOCOL.md, pr-boundary, CLI-help, metrics and desktop-mirror changes are reviewed as part of the S3 diff, and R12 is assessed in full at S4, which already selects it.
- **Alternatives:** move the guide into S3 (documents a command S3 doesn't ship); amend the spec to split R12.
- **Reversibility:** high.

## S11 — Fixing the libuv SIGABRT is in scope

- **Answered by:** human (Trent, 2026-11-28: "I'd like to try to fix this as part of this feature work so it's behind us")
- **Decision:** the intermittent `current-core` SIGABRT (S7) is fixed within this feature as its own slice, `tb-code-health-step-05-libuv-abort`. The work runs in a separate T3 thread and comes back through the normal slice review. No host-level workarounds (no `kernel.io_uring_disabled`): they would be needed on every Linux machine. Upstream libuv treats the abort as intentional when an application closes a descriptor libuv still owns (libuv #5129), so the fix is expected in GateReeve code or tests, or an upstream Node report if the cause is in Node core.
- **Reversibility:** n/a.

## S12 — The libuv abort's trigger: fdinfo reads; scratch cleanup stops running lsof on Linux

- **Answered by:** agent (slice 5 investigation, 2026-11-28)
- **Decision:** the SIGABRT in S7 is a libuv bug. Batched io_uring `EPOLL_CTL` ops are punted to io-wq when the loop's epoll mutex is held, `io_uring_enter` returns before they complete, and libuv later aborts on a late failed completion (`docs/libuv-abort.md`). Reading `/proc/PID/fdinfo/<epoll fd>` holds that mutex, and lsof reads every descriptor's fdinfo. Scratch cleanup ran `lsof -nP -F0fDin` system-wide on every scratch finish. On Linux, `linuxOpenFiles` now reads `/proc` links, stat targets and `maps` itself (the same inventory, never fdinfo). macOS keeps lsof. A pure-Node reproduction aborts in seconds. `UV_USE_IO_URING=0` has no effect on it, so the S7 workaround does not address the cause.
- **Alternatives:** retry crashed shards (hides the abort); `kernel.io_uring_disabled=2` (host-level, excluded by Trent); keeping lsof without fdinfo (lsof has no such option).
- **Consequence:** GateReeve no longer aborts unrelated Node processes of the same user during cleanup. The libuv bug remains reachable by other fdinfo readers; an upstream report is drafted, not filed.
- **Reversibility:** high.

## S13 — The libuv fix ships inside slice 4, under a spec amendment

- **Answered by:** agent (mandated autonomy, 2026-11-28)
- **Decision:** the slice 5 commits (S12) are delivered as part of S4 (`tb-code-health-step-04-doctor-dogfood`, rebased onto them) instead of as their own slice, and the spec gains AC10/R13 for them through an in-mandate amendment (C1). The first attempt to amend failed because `planning.review` is refused while the run is `INTEGRATED` (between slices). It is accepted again once a candidate puts the run back in `IMPLEMENTING`. An `amend` under mandated autonomy is recorded with `autonomous-evaluator` authority and does not hand the run back (only delegated autonomy does), contrary to this entry's first version. S11's "own slice" choice is superseded. S7's `UV_USE_IO_URING=0` workaround is dropped from S4's checks.
- **Alternatives:** ship the fix under R12 alone (round 1 S4-SCOPE-1: scope without an amendment); a separate S5 slice (needs a second candidate in parallel with S4).
- **Reversibility:** high.

## S14 — Trent approved GateReeve's code-health configuration

- **Answered by:** human (Trent, 2026-11-28, "Approve it", answering whether he approves the dogfood configuration at subject `sha256:1cf3eeea15f2d022b04512694acdfcd07f5949bd25b9507061382ec37c6647fe`)
- **Decision:** the governed files added by the dogfood (`.habit-hooks/config.toml`, the vendored `gatereeve` plugin's config, guides and `ruff-s110` sensor, `eslint.config.mjs`, `ruff.toml`, `tsconfig.json`) are approved at that exact subject. This run started before `code-health/1`, and the installed adapter predates the `approve-code-health-config` kind, so the approval is recorded here and passed to the dogfood check as `--approved`. Any later edit to those files needs a new approval.
- **Reversibility:** high; a later edit invalidates it.

## S15 — How GateReeve dogfoods its own code health

- **Answered by:** agent (mandated autonomy, 2026-11-28)
- **Decision:**
  - The analysers are a root `package.json` with devDependencies only (`private`, `type: module`) rather than additions to `cli/package.json`. The analysers must resolve from the repository root, where the root `eslint.config.mjs` and `tsconfig.json` live, and the CLI package ships to users, so its dependencies stay runtime-only.
  - When the head adds a root `package.json` that the merge base lacks, the base worktree gets the head's copy (`rootManifest`). Tools such as knip refuse to run without one, so the first setup would otherwise make the base run fail and the comparison UNAVAILABLE. An existing base entry, a dangling symlink included, is never touched (S4-MANIFEST-1).
  - `workflow-doctor --repository` delegates its code-health checks to `code-health doctor --json` instead of re-implementing them in Python, so the doctor and the wrapper resolve tools and plugins the same way (S4-DOCTOR-1/2).
  - The dogfood check runs with `--base origin/main`, the feature's integration diff that AC8 names, as well as against the integration branch.
- **Alternatives:** `cli/package.json` devDependencies (plan P10's fallback; puts analysers in the shipped package); a Python doctor with its own lookup (diverges from the wrapper, as round 1 found).
- **Reversibility:** medium; the root package is governed by nothing but convention, and the doctor delegation is internal.


## S16 — Trent approved the amendment and the revised dogfood configuration

- **Answered by:** human (Trent, 2026-11-28: "Approve the amendment" for design C2 and spec C1; "Approve the config" for subject `sha256:988b6539feae814d272f458736a8274285b418c5f36e39ee6c8bc733aae445b2`)
- **Decision:** the scratch-cleanup abort fix is in this feature by design C2 and spec C1 (AC10/R13), recorded as a human `amend`; the planning reviewer had found the fix outside the approved code-health mandate. The dogfood configuration with the preset's dot-path, minified and package-folder exclusions (S4-DOGFOOD-2) is approved at the new subject, which replaces S14's. The subject is the same against `main` and against the integration branch.
- **Reversibility:** high.

## S17 — Main sync and the run-store ignore rule

- **Answered by:** agent (mandated autonomy, 2026-11-29), and Trent for the store ("I do not want to add the telemetry objects to the codebase")
- **Decision:**
  - `main` moved on while the feature was in progress (dependency-scan gate, follow-ups, review progress). It is merged into the feature through slice `tb-code-health-step-05-main-sync`. The conflicts are resolved by keeping both sides: the gate list carries both `code-health` (optional, opt-out) and `dependency-scan` (introduced), run state carries both `codeHealth` and `introducedGates`, `status` reports both, and the PR summary shows both sections.
  - The sync slice reviews the conflict resolution only. Main's own changes (the dependency-scan gate, follow-ups, review progress) were reviewed and merged on `main` (#176, #177, #182), and files such as `follow-ups.js`, `dependency-scan.js` and the dependency-scan live-check suite are byte-identical to `main`. Findings in them are `main`'s, to be raised there, not fixed in this feature. The sync candidate selects R5 and R7 (run state, status and the PR summary); R12 is assessed whole at the feature review.
  - The code-health opt-out line precedes the dependency-scan section in the PR summary, so it never reads as part of it (CH-S5R1-01).
  - The SIGABRT that hit one sync Verification came from another checkout's tests (`tb-run-store-relocation`), which still run system-wide `lsof`; this feature's code no longer does. Other branches stop triggering it once they include this fix.
  - The run store under `.gatereeve-current/` is never committed. Slice 4 untracked the planning-era objects and adopted main's existing rule (issue #147): only each run folder's `.gitignore` is tracked (CH-S4R4-01).
- **Alternatives:** rebase the feature onto main (rewrites merged slice history); leave the store tracked (Trent declined).
- **Reversibility:** high.

## S18 — Second main sync: run-store relocation and rc.36

- **Answered by:** agent (mandated autonomy, 2026-12-01; Trent: "go")
- **Decision:**
  - `main` gained the run-store relocation (#187) and the rc.36 release after #186 was prepared, so #186 conflicted. `main` is merged into the feature through slice `tb-code-health-step-06-main-sync`, as in S17.
  - The `current-core` test fixture keeps `main`'s store `reopen` and `area` accessors and this feature's code-health opt-out on `run.start`. The desktop protocol projection is regenerated from the merged source, not hand-merged.
  - The rc.36 plugin changed the planning parser and contracts that the spec-validation proof is bound to, so `spec.validate` was re-run on the unchanged spec and design. Its first write moved this run's store from `docs/issues/tb-code-health-step/.gatereeve-current/` to the per-user run-store root, which is the out-of-project telemetry location Trent asked for (S17).
  - As in S17, the sync slice reviews the conflict resolution only; `main`'s own changes were reviewed on `main` (#187).
  - The sync slice's code-health check compares against `origin/main`. Against the integration branch, the merge counts everything `main` brought in as new: round 1 reported 34 findings, all in files identical to `main` (`run-store-lifecycle.js`, `run-stores.js`, `store.js` and others from #187). That is a limitation of a merge-base comparison for sync merges, recorded as a follow-up; the feature PR (#186) compares against `main` anyway.
- **Reversibility:** high.
