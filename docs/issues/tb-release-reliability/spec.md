# Spec - tb-release-reliability

**Feature:** `tb-release-reliability`
**Created:** 2026-12-08

## Summary

Three release-tooling fixes (#265, #271, #272), as designed in `design.md`
(approved 2026-12-08; interview entries 1-9):

- Developer ID signing retries a transient timestamp-service or network
  failure in place, with a bound;
- a trust failure that provably happened before notarization submission is
  recorded as restartable, and conductor `resume` restarts the trust phase
  under the same tag; everything after a possible submission stays
  fail-closed;
- primary finalization builds the stamped CLI tarball with `pack:release`,
  seals its digest into the publication plan and publishes it as a GitHub
  release asset;
- `gatereeve --version` reports the CLI package's own version.

Design review 1's low finding D-001 (evidence from earlier run attempts) is
answered by AC2 and AC3: only a first run attempt can be pre-submission, and
a restart is refused once any earlier state in the chain records a
`TRUST_PHASE_FAILED`.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Project-specific items:

- New files stay within the code-health limit (at most 200 lines each).
- The conductor state schema (`release-conductor-state.js`: failure keys,
  stages, conditions, next actions) and its Desktop copies are unchanged.
- Earlier coordinated release records (without a CLI package) still verify,
  and their publication plans render byte-identical.
- No real release is run; nothing in this PR dispatches a workflow.

## Failure model

Handled conditions:
- A Release Conductor run whose `prepare-trust` phase fails, in a first run
  attempt, at any point before the step "Notarize, staple, and assess the
  exact DMG" starts. This includes a failure before `desktop-trust` starts
  (rc.41) and a signing failure inside it (rc.43).
- A Developer ID signing call that fails with a transient Apple
  timestamp-service or network error and later succeeds within the retry
  bound.
- A primary finalization run on the pinned source commit of a canonical RC
  or stable tag, with Node.js and npm.

Outside the model, the conductor detects and keeps today's fail-closed
behaviour, never a silent best effort:
- Any trust failure after the notarize step started, was cancelled or
  can't be proven not to have started (a missing job, a job that ran steps
  without that step name, an unreadable jobs listing), a later run attempt,
  or a `recover-trust` failure: today's `TRUST_PHASE_FAILED`
  classification and recovery apply.
- A restart request on a chain that already recorded `TRUST_PHASE_FAILED`.
- A signing failure that is not transient, or that outlasts the retry
  bound: the phase fails (and AC2 applies).
- A CLI package whose version or release record doesn't match the release:
  finalization refuses.

## Acceptance Criteria

- **AC1. Signing retry.** In `package-macos.mjs`, when a Developer ID
  signing identity is given, the packager run (with `osxSign`) and the DMG
  `codesign --timestamp` call are each retried when the error's message,
  stdout, stderr or `cause` chain contains "The timestamp service is not
  available" or a network-failure text ("network connection was lost",
  "Internet connection appears to be offline", "request timed out", "Could
  not connect to the server", "hostname could not be found"), matched
  case-insensitively. There are at most 3 attempts per call, with waits of
  30 s then 90 s, and each retry is logged with the attempt number and
  error. Every other error, the third failure, and every failure of unsigned
  (ad hoc) packaging are thrown unchanged without retry. Before every retry
  the attempt's outputs are rebuilt from scratch: a packager retry first
  removes the application output directory, and a DMG signing retry first
  deletes the DMG and recreates it from the signed application, so no retry
  reuses a partly written output. `notarize-macos.mjs` is unchanged.
- **AC2. Pre-submission classification.** A new script
  `cli/scripts/classify-trust-failure.js` reads a jobs listing (the
  `jobs` array of GitHub's run-attempt jobs API), the failing phase
  (`prepare` or `recover`), the run attempt and the run's artifact names. It
  prints `code` and `retryable`, and returns `TRUST_PRESUBMISSION_FAILED`,
  `retryable: true` only when all of these hold:
  - the phase is `prepare`;
  - the run attempt is `1`;
  - exactly one job is named `prepare-trust / desktop-trust`;
  - that job either has no steps or has exactly one step named "Notarize,
    staple, and assess the exact DMG", and that step's conclusion is
    `skipped`.

  Otherwise it returns `TRUST_PHASE_FAILED`, with `retryable` set by
  today's rule. That rule is `true` only when the run retained
  `coordinated-desktop-trusted` and, for the `prepare` phase, also
  `coordinated-plugin-candidate`. Unreadable or malformed input is never
  pre-submission. A contract test shows the workflow step name equals the
  script's constant.
- **AC3. Conductor routing.**
  - `record-failure` reads the current attempt's jobs
    (`/actions/runs/<id>/attempts/<attempt>/jobs`) and uses AC2 for trust
    failures. A failed or unreadable jobs request doesn't stop the step:
    the classifier then gets no listing and returns `TRUST_PHASE_FAILED`
    with today's retryable rule, and the failure is recorded. For `TRUST_PRESUBMISSION_FAILED`, its message says nothing
    reached Apple's notary and that `resume` restarts the trust phase under
    the same tag.
  - When `prepare-trust` ran in that run, the failure's evidence records
    `preparationArtifact: coordinated-plugin-candidate` and
    `preparationRunId` set to that run.
  - `discover` outputs `failure_code` and `trust_restart`. `trust_restart` is
    `true` only when the latest state is a failed TRUST_PENDING with
    `TRUST_PRESUBMISSION_FAILED` and no state in the chain has a
    `TRUST_PHASE_FAILED` failure. AC2's script computes it from the
    discovered chain.
  - On resume, `prepare-trust` runs when the TRUST_PENDING state is not
    failed, or when `trust_restart` is `true`. A restart uses the chain's
    pinned source commit (the discovered `source_commit`, which
    `resolve-source` requires to equal the checkout and to be an ancestor
    of `main`), never a newer `main`, and its `desktop-trust` job keeps the
    protected `release-trust` environment, so it needs a new human
    approval.
  - `recover-trust` runs only for a retryable `TRUST_PHASE_FAILED`.
  - Nothing else in the conductor changes, and the state schema is
    unchanged.
- **AC4. Conductor-built CLI tarball.**
  - `coordinated-release-finalize.yml` creates a local tag (never pushed) at
    the pinned source in its checkout, runs `npm run pack:release --prefix
    cli -- <tag> <dir>` and passes the archive to `plugin release
    finalize-hosted --cli-package <path>`.
  - `prepareCoordinatedRelease` (and `finalizeHostedPublicationV2`) accept
    an optional CLI package. They refuse it unless its `package/package.json`
    `version` equals the release version and its
    `package/resources/package-release.json` is exactly `{schemaVersion: 1,
    tag, version, sourceCommit}` for the release tag, version and source
    commit.
  - The package is copied to `cli/<filename>` in the packet and recorded as
    `candidates.cli: {path, filename, bytes, sha256, version}`.
    `assertCoordinatedReleaseV1` accepts `candidates.cli` absent or exactly
    that shape, with `path` equal to `cli/<filename>`, a `.tgz` filename and
    `version` equal to the release version.
  - When `candidates.cli` is present, the plan shows its SHA-256 and lists
    the CLI package among the GitHub release assets. When it is absent, the
    plan text is byte-identical to today's.
  - Packet verification checks the package file's bytes and digest.
  - The Desktop prerelease surface uploads the package and its exact-asset
    check includes it.
  - `SHA256SUMS` is unchanged: it holds only the Desktop DMG line, also
    when a CLI package is present.
- **AC5. Version.** `gatereeve --version` prints the `version` of the CLI's
  own `package.json`: `0.1.0` in a source checkout, and the stamped version
  (for example `0.1.0-rc.46`) in a package built by `pack:release`.
- **AC6. Documentation.** In RELEASING.md:
  - "Failure and recovery" describes the bounded signing retry, the
    `TRUST_PRESUBMISSION_FAILED` restart through `resume` under the same
    tag, and that a failure after notarization may have started (failure model) keeps
    today's recovery;
  - "Release versions and the CLI pack" says the conductor builds the
    stamped CLI tarball with `pack:release`, seals its SHA-256 in the
    publication plan and publishes it as a release asset that hosts can
    download and check, and keeps hand packing as a fallback.
- **AC7. Delivery.** The work is delivered as one PR from
  `tb-release-reliability` into `main` that closes #265, #271 and #272.
  - The branch starts from `origin/main`: the run's recorded feature base
    is the `origin/main` commit observed at run start, and it is an
    ancestor of the PR head.
  - The PR is opened before the first boundary review.
  - Verification check identities are stable across rounds. A check's
    identity is its repository, command and complete argument list, with no
    normalization. Every identity recorded in an earlier Verification
    appears unchanged in every later one.
  - The run does not merge `main` into the branch: no merge commit exists
    between the recorded feature base and the head, and the configured
    `featureBaseSha` still equals the one recorded at run start. A moved
    `main` is taken by re-pinning the candidate's target.
  - The PR is not merged by this run.

## Rubric

| ID | Criterion | Pass | Fail | Evidence |
| --- | --- | --- | --- | --- |
| R1 | AC1 — Signing retry | Tests with an injected runner and sleep show: a DMG `codesign` that fails once with "The timestamp service is not available." then succeeds is called twice, with a 30 s wait and a logged retry whose line names the attempt number and the error text; a packager run that fails once with that text in its `cause` then succeeds is called twice; each listed network text retries; the timestamp text retries when it appears only in the error's `stdout`, only in its `stderr`, only in a nested `cause`, and in different letter case; three transient failures throw the third error after waits of 30 s and 90 s; a non-transient error (for example "no identity found") is thrown after one call; ad hoc packaging (no signing identity) does not retry; the reset callback runs before every retry and never before the first attempt; and a source-level test of `package-macos.mjs` shows the packager reset removes the application output directory and the DMG reset deletes and recreates the DMG before signing. `notarize-macos.mjs` is unchanged against the merge base. | At least one Pass condition is not met. For example: a non-transient error retries, a fourth attempt happens, a retry reuses an output without its reset, or notarization changed. | Focused tests and a diff receipt in the Verification. |
| R2 | AC2 — Classifier | Fixture tests show `TRUST_PRESUBMISSION_FAILED` / `retryable: true` for: the rc.43 shape (build step `failure`, notarize step `skipped`), the rc.41 shape (`desktop-trust` concluded `skipped` with no steps), and a rejected deployment (`desktop-trust` failed with no steps). They show `TRUST_PHASE_FAILED` with today's `retryable` rule for: notarize step `failure`, `cancelled` or `success`; the notarize step missing from a job that ran steps; two notarize steps; no `desktop-trust` job; two such jobs; run attempt 2; the `recover` phase; and a malformed listing. The retryable rule is shown for both artifact cases in each phase. A contract test shows the workflow's notarize step name equals the script's constant. | At least one Pass condition is not met. For example: a missing step or a later attempt is classified pre-submission. | Focused tests on the candidate. |
| R3 | AC3 — Routing | Contract tests on `release-conductor.yml` show: `record-failure` calls the classifier with the attempt jobs endpoint, the phase, `GITHUB_RUN_ATTEMPT` and artifact names, and records the AC3 message and both `preparationArtifact: coordinated-plugin-candidate` and `preparationRunId` evidence when `prepare-trust` ran; `discover` outputs `failure_code` and `trust_restart`; `prepare-trust`'s condition admits a resumed TRUST_PENDING only when not failed or `trust_restart == 'true'`; `recover-trust`'s condition requires `failure_code == 'TRUST_PHASE_FAILED'` and retryable; a step test runs the `record-failure` classify step's shell script taken from the workflow (its `${{ }}` expressions replaced by fixture values, a stub `gh` first on `PATH` and a temporary `GITHUB_OUTPUT`) and shows: with the rc.43 jobs listing it writes `code=TRUST_PRESUBMISSION_FAILED` and `retryable=true`; with a notarize step that ran it writes `TRUST_PHASE_FAILED` and today's retryable value; and when the stub's jobs request exits non-zero, the step still exits 0 and writes `TRUST_PHASE_FAILED` with today's retryable value; a routing test evaluates the workflow's own `prepare-trust` and `recover-trust` `if:` expressions (read from the file and evaluated by a small evaluator in the test supporting `needs.*` lookups, string literals, `==`, `!=`, `&&`, `\|\|`, parentheses and `always()`) for resume from TRUST_PENDING and shows: a restart-eligible pre-submission failure runs `prepare-trust` and not `recover-trust`; a not-failed state runs `prepare-trust`; a retryable `TRUST_PHASE_FAILED` runs only `recover-trust`; a non-retryable `TRUST_PHASE_FAILED` and a pre-submission failure with `trust_restart` false run neither; `prepare-trust` passes `tag: ${{ inputs.tag }}` (the dispatched, unchanged tag) and `source_commit` only from `start-preflight` or `discover` (the chain's pinned commit); the prepare workflow's `resolve-source` still requires `HEAD` to equal that commit and the commit to be an ancestor of `origin/main`; and `desktop-trust` still declares `environment: name: release-trust` and the first-attempt guard. Tests of the chain rule show `trust_restart` is true for a chain whose latest state is a failed TRUST_PENDING with `TRUST_PRESUBMISSION_FAILED` and no earlier `TRUST_PHASE_FAILED`, and false for an earlier `TRUST_PHASE_FAILED`, a latest failure of another code, a non-failed state and another stage. A state-module test shows a failed TRUST_PENDING with the new code, followed by another such failure and then TRUSTED, is a valid chain. A Verification receipt shows `release-conductor-state.js` and its Desktop copy are unchanged against the merge base. A red-before-fix receipt shows the rc.43 classification test failing on the merge base and passing on HEAD. | At least one Pass condition is not met. For example: a restart is possible after `TRUST_PHASE_FAILED`, a restart can build a source other than the pinned commit or skip the `release-trust` approval, recovery runs for a pre-submission failure, or the state schema changed. | Contract and focused tests and receipts in the Verification. |
| R4 | AC4 — CLI tarball | Tests show: `prepareCoordinatedRelease` with a stamped CLI package (built in the test with the expected `package.json` and release record) records `candidates.cli` with the archive's bytes and SHA-256 and copies it to `cli/<filename>`; the plan shows that SHA-256 and names the CLI package as an asset; `SHA256SUMS` is exactly the one Desktop DMG line with or without a CLI package; packet verification refuses a changed package file; a package with another version, a missing record, a record naming another tag, version or commit, or an extra record key is refused; a record without `candidates.cli` renders the same plan text as before (compared to a fixed expected text) and verifies; `assertCoordinatedReleaseV1` refuses a malformed `candidates.cli`; the Desktop prerelease adapter uploads the CLI package and refuses a release whose CLI asset digest differs; hosted finalization (`finalizeHostedPublicationV2`) carries the package into the sealed packet and `verifyHostedPublicationPacket` passes; a command-level test runs `plugin release finalize-hosted` with `--cli-package` on the hosted-publication test fixture and shows the sealed packet's record and plan include the package. Contract tests show the finalize workflow checks out `inputs.source_commit`, requires `HEAD` to equal it before packing, creates the local tag at that commit (`git tag <tag> <source commit>`), runs `pack:release` and passes `--cli-package`, and does not push. A Verification receipt runs the finalize pack step's commands (local tag, `pack:release`) in a temporary clone of HEAD and the CLI package check used by `prepareCoordinatedRelease` on the resulting archive, which passes. | At least one Pass condition is not met. For example: a mismatched package is accepted, an earlier plan's bytes change, `SHA256SUMS` gains a line, or the tag is pushed. | Focused and contract tests and the pack receipt in the Verification. |
| R5 | AC5 — Version | A test shows `createProgram()`'s version equals `cli/package.json`'s version, and a Verification receipt packs the real CLI with `pack:release` under a temporary tag in a throwaway clone and shows the installed package's `gatereeve --version` prints the stamped version. | At least one Pass condition is not met. For example: a hard-coded version remains. | Focused test and the version receipt in the Verification. |
| R6 | AC6 — Documents | A Verification receipt prints both RELEASING.md sections from HEAD and passes only when each AC6 statement is present: the bounded signing retry, the `TRUST_PRESUBMISSION_FAILED` restart through `resume` under the same tag, recovery unchanged once notarization may have started, the conductor building the tarball with `pack:release`, its SHA-256 in the publication plan, its publication as a release asset, and hand packing as a fallback. | At least one Pass condition is not met. For example: a statement is missing. | Document receipt in the Verification. |
| R7 | AC7 — Delivery (boundary part) | A Verification check reads the PR with `gh pr view` and passes only when it is open, ready, unmerged, from `tb-release-reliability` into `main`, on the candidate head, and closes #265, #271 and #272; and a process receipt reads the run's events and shows: the run's recorded feature base is `refs/remotes/origin/main` at run start and an ancestor of HEAD; the PR's creation time is before the first boundary review (or none is recorded yet); and every check identity (repository, command and complete argument list, compared exactly) of each earlier Verification, including the running one, appears unchanged in every later Verification; and `git rev-list --merges <featureBaseSha>..HEAD` is empty and the configured `featureBaseSha` equals the one recorded at run start. | At least one Pass condition is not met. For example: the PR is draft, merged, from another branch, on another head, doesn't close an issue, was opened after round 1, a check's arguments changed, or `main` was merged into the branch. | PR-state and process receipts in the Verification. |

## Changes

- `apps/desktop/scripts/package-macos.mjs` (and a small retry helper module).
- `cli/scripts/classify-trust-failure.js` (new).
- `.github/workflows/release-conductor.yml`,
  `.github/workflows/coordinated-release-finalize.yml`.
- `cli/src/plugin/coordinated-release.js`,
  `cli/src/plugin/coordinated-publication.js`,
  `cli/src/plugin/hosted-publication-v2.js`, `cli/src/commands/release.js`.
- `cli/src/index.js`.
- `RELEASING.md`.
- Tests under `cli/test/` and `apps/desktop/test/`; evidence scripts under
  `docs/issues/tb-release-reliability/evidence/`.
