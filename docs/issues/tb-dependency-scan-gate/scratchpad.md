# Scratchpad - tb-dependency-scan-gate

## 2026-11-27 - vulnicide PR #2 behaviour to carry into spec.md

Source: TrentBrown/vulnicide PR #2 (head b1284c4), as reported by its
implementing thread. These are contract details within schemaVersion 1 / C1.
They are not design changes.

- Minimum supported vulnicide is **1.3.0**. An older or missing vulnicide is
  UNAVAILABLE. Reuse is keyed on `vulnicide --version`.
- The core must always send `includeDev` (a boolean) and all three of
  `policyPath`, `annotatePolicyPath`, `remoteRepoUrl` (a string or null).
  A missing field is malformed: exit 2 with empty stdout, which is
  UNAVAILABLE. Policy paths must be absolute paths to existing files.
- Target `dir` must be absolute. The lockfile is a bare name
  (package-lock.json / npm-shrinkwrap.json / yarn.lock / pnpm-lock.yaml).
- Snyk reads any `.snyk` inside `dir` even when `policyPath` is null, so the
  scratch directories must never contain the head `.snyk`. Only the base
  `.snyk` may be placed there; prefer passing it via `policyPath` and
  keeping dirs to package.json + lockfile.
- Per-target timeout defaults to 600 s (`--timeout` overrides). The check
  args are fixed, so the core doesn't pass `--timeout`; the runner's own
  timeout must exceed the number of targets x 600 s, or the core must accept
  the default.
- `testsConsumed` is 1 only on snyk exit 0 or 1, and 0 otherwise (including
  timeouts). `isPrivate` may be null. License issues are excluded.
- `dev` = `includeDev` and every path's top-level dependency is dev-only.
  `direct` = some path of length 2.

## 2026-11-27 - vulnicide 1.3.0 merged

TrentBrown/vulnicide PR #2 was merged on Trent's instruction ("Merge PR
number 2") as squash commit d32d4cddf51996c5666d2950c89f4540d455933b. It is
on main with no tag and nothing published to npm. Install for end-to-end
verification:
`npm install -g git+https://github.com/TrentBrown/vulnicide.git#d32d4cddf51996c5666d2950c89f4540d455933b`.
Behaviour is as recorded in the entry above. The protocol tests still use a
stub `vulnicide`, and only the empirical exemption check and the end-to-end
check need the real one.

## 2026-11-27 - Gate is required via a STARTED marker; fixtures run it (agent decision, mandated)

- **Choice:** the cutover "required only for runs started after the release"
  is implemented as a new STARTED field (`introducedGates`); absence means a
  legacy run, matching the `roundPolicy` precedent. Existing tests that reach
  acceptance run `gate.execute ["dependency-scan"]` (a no-dependency-change
  PASS, no vulnicide call) rather than the core treating no-change as
  automatically satisfied.
- **Why:** keeps the design's "runs through gate.execute" and receipt-based
  proof; the alternative (core-satisfied) is less churn but departs from the
  approved shape.
- **Reversible:** yes, before merge.
- **Auth note:** Snyk on this Mac is authenticated with `snyk auth` (config
  file under HOME), so the runner environment needs HOME (already
  inherited); `SNYK_TOKEN` is inherited only when set.

## 2026-11-27 - Planning review round 1 findings (agent decision, mandated)

- **F1 (spec AC2 vs AC5):** a branch touching only non-npm manifests matched
  both "no-dependency-change PASS" and "unsupported UNAVAILABLE". AC2 now
  says no touched manifest of any recognized ecosystem; non-npm-only is
  UNAVAILABLE. Matches design "What gets scanned" items 3-4.
- **F2 (reuse vs Snyk upgrade):** the plan had no way to see the current
  Snyk version before reuse. Verified on this Mac that vulnicide 1.3.0
  answers a zero-target `deps gate` request with
  `{"tool":{"version":"1.3.0"},"scanner":{"name":"snyk","version":"1.1305.2"},"targets":[]}`
  and exit 0, consuming no test. The gate probes with that request before
  deciding reuse. This is stricter than the design's "scanner.version from
  the last run" and keeps the core from running snyk itself.
- **Reversible:** yes.

## 2026-11-27 - Planning review round 2 findings (agent decision, mandated)

- **F1 (stale suppression on reuse):** branch-ignore annotations come from
  vulnicide reading the head `.snyk`, so they can't be refreshed without a
  scan. The reuse key now also includes the head `.snyk` blob. Stricter than
  the design's key; costs a rescan only when the branch edits `.snyk`.
- **F2 (failure-model evidence):** R5 now lists every Failure model cause,
  including runner timeout, malformed schemaVersion 1 output, malformed
  declaration, and input-preparation and result-reading errors.

## 2026-11-27 - I-1..I-3 implementation choices (agent decision, mandated)

- **Reuse re-decides from retained responses.** A fresh scan keeps its
  validated vulnicide responses in the runner record (`scans`). A reuse
  re-runs `decide` on them against the current plan, so a reused result
  can't carry stale plan-level facts such as unsupported manifests. Only a
  complete fresh scan (PASS or FAIL, no unavailable item, all receipts exit 0)
  can be a reuse source. `reusedFrom` always names that original scan, never
  another reuse. `remoteRepoUrl` is also in the reuse key (it can change
  `isPrivate`), which is stricter than the design.
- **Outdated vulnicide.** Versions older than 1.3.0 have no `deps gate`. If
  the zero-target probe exits nonzero, the gate runs `vulnicide --version`
  only to name the old version in the reason. That call is a diagnostic. It
  is not a check receipt, and its args never reach a receipt identity.
- **Base without a lockfile.** If the base `package.json` has no lockfile,
  the base reads as empty, so every head high or critical finding counts as
  introduced. This is stricter, not weaker.
- **Base unavailable.** If either side of a manifest is unavailable, nothing
  in that manifest is called introduced or fixed. Other manifests still list
  theirs.
- **Multi-repository declarations.** `declined-by-repository` applies only
  when every repository in scope declines. Otherwise each declined
  repository is skipped and listed in `declarations`.
- **Not required yet (P3).** `inspect` obligations, the resume
  `refreshRequired` list and the adapter's default obligations now go
  through the same `introduced` check as `enabled()`. Without that, P3 would
  already list `dependency-scan` as an obligation. STARTED still doesn't
  record `introducedGates`, so nothing is required until P4.
- **Test clock.** `core.runtime.dependencyScanClock` (test-only, like
  `runtime.vulnicide`) drives the 24 h window in tests.
- **Reversible:** yes.

## 2026-11-27 - I-4 required at acceptance (agent decision, mandated)

- **Cutover.** `start()` records
  `introducedGates: GATES.filter(g => g.introduced).map(g => g.id)` in
  STARTED. A STARTED without the field is a legacy run, and
  `dependency-scan` isn't required of it. `run.resume-current` keeps the old
  STARTED. A replacement or recovered run goes through `start()` and gets the
  marker.
- **Fixtures.** Every test path that reaches acceptance now runs
  `gate.execute ["dependency-scan"]`, which records a no-dependency-change
  PASS with no vulnicide call. This covers the `gates()` and `prepared()`
  helpers, `reviewAll` and each `['packet']` site. Core-role gates
  (`packet`, `context`) are evaluated live at check time, so the scan only
  has to exist for the current candidate.
- **No 24 h expiry at acceptance** (coordinator-confirmed). A PASS stays
  current for its exact candidate content. The 24 h window governs only
  reuse, as in the design.
- **Known limitation: SNYK_TOKEN identity** (coordinator-confirmed, kept as
  is). When `SNYK_TOKEN` is set it becomes part of the runner environment
  identity (an HMAC, never the value). Rotating or unsetting it makes an
  earlier dependency-scan result stale at acceptance ("Execution environment
  changed"), and the gate has to be rerun. `snyk auth` config under HOME
  doesn't have this problem, except that HOME itself is part of the
  identity, as it is for every runner gate.

## 2026-11-27 - I-5/I-6 reporting and docs choices (agent decision, mandated)

- **One compact record everywhere.** `compactDependencyScan` builds the
  record that the acceptance outcome row, the MILESTONE row, a waiver's
  `observed` and both published summaries carry. It has no reuse key, object
  ids or scratch paths. The PR summary and the explainer render the same lines
  (`dependencyScanLines`), so the two can't drift apart.
- **When the PR section appears.** It appears whenever the run requires the
  gate, and says "not run on this candidate head" when no current result
  exists, or when a result exists even for a legacy run. A legacy run with no
  result publishes no section, so its republished summary is byte-identical.
  A new or changed scan result changes the section, so `review.publish` has to
  be rerun before merge authorization, which is the existing
  republish-on-change behaviour.
- **Metrics without a schema change.** Three event rows per dependency-scan
  result reuse the existing `count` and `strategy` fields:
  `dependency-scan-tests`, `dependency-scan-targets` and
  `dependency-scan-private-targets`, with strategy `fresh`, `reused` or
  `not-applicable`. Only counts are projected; no manifests and no findings
  text. Introduced findings also appear as ordinary `finding` rows by id, as
  every result's findings already do.
- **Next-step commands.** These are checked against the installed vulnicide
  1.3.0. `--target <path>` is a global vulnicide option, and its own help
  shows `vulnicide deps build --target ../app`. The text names the directory
  relative to the repository root and says so.

## 2026-11-28 - AC8 live check (P7) results

Real vulnicide 1.3.0 (`d32d4cd`), Snyk CLI 1.1305.2, authenticated on Trent's
Mac, run through `gate.execute ["dependency-scan"]` on a fixture repository
(temporary test file, not committed). Base: `ms@2.1.3` with a real lockfile.

- **FAIL branch** adds `lodash@4.17.20`: outcome FAIL, 2 introduced highs
  (`SNYK-JS-LODASH-1040724`, `SNYK-JS-LODASH-15869625`), 2 tests consumed.
  Result: `evidence/live-fail-result.json`.
- **PASS branch** adds `is-number@7.0.0`: outcome PASS, 0 introduced,
  2 tests consumed. Result: `evidence/live-pass-result.json`. A first control
  using `lodash@4.17.21` FAILed correctly: 4.17.21 has a current high
  (`SNYK-JS-LODASH-15869625`).
- **Public exemption:** a direct vulnicide request for GateReeve's
  `cli/package.json` + lockfile with
  `remoteRepoUrl: https://github.com/TrentBrown/gatereeve.git` reported
  `isPrivate: true`, `testsConsumed: 1`. The exemption does not hold from the
  remote URL alone. The Usage counter isn't readable from the CLI, so it was
  not observed directly. Trent can't open the Usage page either: the CLI
  login's only organization is non-personal, inside a group whose details the
  login is refused. Recorded as unobservable by a human-approved spec
  amendment (spec Changes, 2026-11-28). Follow-up filed: #175 (likely needs `snyk monitor`
  registration, part of wave 5 item 2).
- Incidental: GateReeve `cli/` has a pre-existing high
  (`SNYK-JS-CSSOM-19964070`); it would be reported as pre-existing, not
  blocking, on branches that touch that manifest.
- Rerun on 2026-11-28 with a retained runner, fixtures and raw outputs:
  `evidence/live-check/` (see the round 3 fixes entry).
- Live Snyk tests consumed in total: 7 (two FAIL, two first-control, two
  PASS, one exemption probe).

## 2026-11-27 - Boundary review round 1 fixes (agent decision, mandated)

- **codex/review-01, declaration types.** Only an absent field takes its
  default. An explicit `null`, or any wrong type, for `scanner`,
  `devDependencies` or `reason` is malformed, which makes the gate
  UNAVAILABLE. **Unknown keys: rejected**, not ignored. A misspelt field such
  as `devDependecies` would otherwise fall back to the default silently, and
  the base-read declaration exists to stop the scan being narrowed by accident.
- **codex/review-02, response contract.** `validateResponse` now pins every v1
  field. Checked against vulnicide 1.3.0's `src/commands/gate.js`:
  - `testsConsumed` must be 0 or 1. vulnicide can report 1 on an unavailable
    `scanner-error` target, so that is allowed.
  - `status` is an enum; `isPrivate` is a boolean or null.
  - `unavailable` is null on an ok target. On an unavailable target it must be
    `{reason, detail}` with a known reason, and `findings` must be empty.
  - Each finding has typed `vulnId`, `package`, `version`, `severity` (enum,
    so null is rejected), `dev`, `direct`, `title`, `cvss`, `fixedIn`, `paths`
    and `upgradeAdvice`, plus a `branchIgnore` that is null or
    `{reason, expires, path}`.
  - Targets must match the request keys one to one.
  - `scanner.version` may be null: vulnicide writes null when Snyk can't
    start, and its targets then report `not-installed`. Rejecting that would
    have hidden the real reason.
  - Fields the contract doesn't define are ignored, never interpreted. A
    breaking change needs a new schemaVersion.
- **codex/review-08, base without a lockfile.** It is still compared as an
  empty base. The record now says `newOnBranch: false` and
  `baseUnscannable: "no-lockfile"` (or `"not-regular-file"`), and the
  summaries add "base had no lockfile; head findings compared with an empty
  base". The reuse key is unchanged.
- **codex/review-04/06, tests.** A CLI test shows `--force-rescan` reaches the
  core as top-level `forceRescan` while the configuration stays the fixed
  built-in one. End-to-end reuse tests force a fresh scan, each after a
  single change: the head `package.json` dependency fields, a new base whose
  lockfile differs, the base `.snyk`, the base declaration's
  `devDependencies`, and the remote URL.
- **claude-code/RV-1/2.** The suites that came in with the main merge
  (`sweep-records`, `self-validation`) and the acceptance-reaching suites
  pass unchanged. The desktop suite (`npm test --prefix apps/desktop`, after
  `npm ci --prefix apps/desktop` as CI does) passes.

## 2026-11-27 - Boundary review round 2 fixes (agent decision, mandated)

- **codex/review-09.** An ok target must have `testsConsumed: 1`, because ok
  means snyk exited 0 or 1. An unavailable target may have 0 or 1, since
  vulnicide reports 1 for an unparsable `scanner-error` result. I also
  rejected two other combinations the contract rules out:
  - a repeated `(vulnId, package, version)` finding, since the contract gives
    one finding per triple;
  - `dev: true` when the request had `includeDev: false`, since `dev` is
    `includeDev` AND dev-only paths.

  Findings on an unavailable target were already rejected. I didn't require
  `isPrivate: null` on unavailable targets. Such a target already makes the
  gate UNAVAILABLE, and rejecting it would only swap vulnicide's real reason
  for "malformed-response".
- **codex/review-06.** Both requested single-input cases force a fresh scan:
  only the base `package.json` bytes, and only the declaration `reason` with
  `includeDev` unchanged. The base `package.json` oid and the whole
  declaration are reuse-key inputs, so there is no design question.
- **codex/review-05, idle-inhibitor.** Run alone on this Mac with a 900 s
  limit, all its cases finish in about 3 s: 7 pass and 2 Linux-only cases
  skip. The test process then never exits and is killed at 900 s (exit
  124). That makes it a hang after completion, consistent with a handle left
  open. This branch doesn't change that test or `local-agent-adapters.js`.
  It stays out of the local suite command; CI on Linux is the evidence for it.

## 2026-11-28 - Boundary review round 3 fixes (agent decision, mandated)

Round 3 (after merging origin/main at `257be006`): Claude PASS with three
lows; Codex UNAVAILABLE (missing evidence for R8 and the #150 mandate
constraint) with one low.

- **R8 evidence (Codex).** The live check is now a retained, rerunnable
  runner: `evidence/live-check/live-check.test.js` with its fixtures in
  `evidence/live-check/fixtures/`. It is opt-in, outside `npm test`. It was
  rerun on 2026-11-28 against the real vulnicide 1.3.0 and Snyk 1.1305.2:
  FAIL branch 2 introduced lodash highs, PASS branch 0, 2 tests each. Its
  output is in `evidence/live-check/out/`: the test runner log
  (`live-check.tap.txt`), each gate result,
  and every retained artifact, including the raw vulnicide requests and
  responses. Temporary paths and the home directory are redacted.
- **Exemption probe (Codex).** `evidence/live-check/probe-gatereeve.mjs`
  scans GateReeve's `cli/` manifest at a commit, with the GitHub remote URL.
  Its output, `out/gatereeve-probe.json`, records `isPrivate: true`,
  `testsConsumed: 1`. The Usage counter is unobservable (spec Changes,
  2026-11-28).
- **Issue records (Codex).** `evidence/issues/issue-150.json` and
  `issue-175.json` are `gh issue view` snapshots, taken after the #150 wave 5
  item 3 line was updated for round 4.
- **codex/dependency-scan-supervisor-status.** Exit 0 no longer counts as
  success on its own: a runner result whose outcome isn't PASS, or which has
  a termination (for example "scratch finalization failed"), is UNAVAILABLE
  `vulnicide-failed`. Regression case added to the R5 cause table.
- **claude-code/RV-3.** A branch suppression now records the versions it
  covers (`suppressedOnBranch.versions`). Where a path-scoped ignore covers
  only some versions, the label says "(2.0.0 only)". Still blocking. Test
  added in R4.
- **claude-code/RV-1.** The CI plan now includes the Desktop runtime jobs
  (Ubuntu 22.04/24.04 and macOS), because the staged desktop protocol copies
  changed.
- **claude-code/RV-2.** No change: the idle-inhibitor exclusion is stated in
  the validation scope, and hosted Ubuntu acceptance runs that suite.
- **Local note.** Verification 6 failed one check only because the ignored
  `cli/resources` copy was stale after the main merge. The full suite's
  pretest restaged it. Verification 7, with the same checks, passed.

## 2026-11-28 - Boundary review round 4 fixes (agent decision, mandated)

Round 4: Claude PASS with one low; Codex UNAVAILABLE (missing evidence) with
a blocking medium and a low.

- **codex/review-01, live-check receipt.** The live-check suite now runs as
  its own verification check:
  `/usr/bin/env GIT_CONFIG_GLOBAL=/dev/null LIVE_CHECK_OUT=none <node> --test
  docs/issues/tb-dependency-scan-gate/evidence/live-check/live-check.test.js`.
  With `LIVE_CHECK_OUT=none` the runner makes the same assertions but writes
  nothing, so the candidate tree stays clean. It uses the real vulnicide and
  Snyk and consumes 4 Snyk tests per verification.
- **codex/review-02.** No change. This is the same idle-inhibitor exclusion
  as before, and hosted Ubuntu acceptance covers it.
- **claude-code/RV-4.** The log does exist: `out/live-check.tap.txt` is
  committed, and it holds the spec-reporter output despite the name. The
  round 3 note now names the file.
- **origin/main merge (`12caffaf`, #176 follow-up records).**
  - core.js: `start()` keeps both `followUps: 1` and `introducedGates`.
    `status()` keeps main's follow-up summary, and its obligations use
    `requiredGate`, which already excludes supplemental gates.
  - publication.js: the PR summary gets the dependency-scan section, then
    the follow-ups section.
  - `cli/test/helpers/round-fixture.js` `revise()` runs the gate before its
    verification, as the other fixtures do; follow-ups R1 needed it once the
    gate was required.
  - Pre-existing dependency-scan findings are not fed into follow-up records
    in this PR. That would change the approved behaviour; it is a candidate
    follow-up.
- **Test-environment flake (pre-existing, not this branch).** In
  verifications 8 and 9 the full suite hung in `performance.test.js`, test
  "wrapper forwards termination and preserves terminal signal". The wrapped
  child (`node -e "console.log('ready');setInterval(...)"`) outlived its
  wrapper, was reparented to init, and held the test's stdout pipe open, so
  `close` never fired. That suite has `--test-timeout=0`. Verification 9 was
  unblocked by killing that orphan, which failed that one test.
  Verification 10, with the same checks, passed in 30 minutes. Alone, the
  file passes in 3 s. Neither the test nor `performance/run.js` changed on
  this branch.
