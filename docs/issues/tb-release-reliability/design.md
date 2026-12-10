# Design - tb-release-reliability

**Status:** draft

Synthesized from `interview.md` (entries 1-9, all answered by the agent
under Trent's goal grant). Issues: #265, #271, #272. Program: #219.

## Problem

- **#265.** A transient Apple timestamp-service failure while signing the
  Desktop app (rc.43) ends the trust phase with a non-retryable
  `TRUST_PHASE_FAILED`. Resume has no continuation from it, so the RC number
  is burned although nothing reached Apple. Any other failure before
  notarization (rc.41's CI-ordering failure) hits the same dead end.
- **#271.** Warren hosts pack the operator CLI tarball by hand with
  `pack:release`. The conductor neither builds nor publishes it, so hosts
  can't fetch a verified tarball.
- **#272.** `gatereeve --version` prints a hard-coded `0.1.0`.

## Intent

- A short timestamp-service or network blip during signing is retried in
  place and doesn't fail the phase.
- A trust failure that provably happened before notarization submission is
  recorded as restartable, and `resume` restarts the trust phase under the
  same tag and pinned source. A transient outage never consumes a release
  number.
- Once anything may have reached Apple's notary, behaviour is unchanged and
  fail-closed: bounded recovery from retained evidence, or investigation.
- The conductor builds the stamped CLI tarball with `pack:release`, seals its
  digest into the publication plan and publishes it as a release asset.
- `gatereeve --version` reports the installed package's version.

## Chosen shape

1. **Signing retry** (`apps/desktop/scripts/package-macos.mjs`). Developer ID
   signing (the `@electron/packager` run with `osxSign`, and the DMG
   `codesign --timestamp`) is wrapped in a bounded retry: at most 3 attempts,
   waits of 30 s then 90 s, each retry logged. Only errors whose message,
   stdout, stderr or cause chain says the timestamp service is unavailable or
   shows a network failure qualify. A retry rebuilds the scratch outputs.
   Unsigned (ad-hoc) packaging and every other error are unchanged.
   `notarytool` is never retried in place.
2. **Pre-submission classifier** (`cli/scripts/classify-trust-failure.js`).
   Input: the failed run's jobs listing (`gh api .../runs/<id>/jobs`) and its
   artifact names; output: `code` and `retryable`. It returns
   `TRUST_PRESUBMISSION_FAILED` / `retryable: true` only for a
   `prepare-trust` failure whose `prepare-trust / desktop-trust` job either
   started no step or has the step "Notarize, staple, and assess the exact
   DMG" concluded `skipped`. Otherwise it returns `TRUST_PHASE_FAILED` with
   today's artifact rule. A missing job, a step that ran, was cancelled or
   isn't found by name in a job that ran steps, or an unreadable listing is
   not pre-submission (fail-closed). A recover-trust failure is never
   pre-submission.
3. **Conductor routing** (`release-conductor.yml`).
   - `record-failure` calls the classifier for trust failures. Its message
     names the restart for the new code, and its evidence records
     `preparationRunId` and `preparationArtifact` when `prepare-trust` ran
     in this run.
   - `discover` also outputs `failure_code`.
   - `prepare-trust` runs on resume when TRUST_PENDING is not failed, or
     when its failure is `TRUST_PRESUBMISSION_FAILED`.
   - `recover-trust` runs only for a retryable `TRUST_PHASE_FAILED`.

   The state schema (failure keys, stages, `nextAction`) is unchanged. A
   failed TRUST_PENDING state followed by TRUSTED is already a legal passage.
4. **Conductor-built CLI tarball.**
   - `coordinated-release-finalize.yml` creates a local, never-pushed tag at
     the pinned source in its checkout, then runs `npm run pack:release
     --prefix cli -- <tag> <dir>` and passes the tarball to
     `finalize-hosted --cli-package`.
   - `prepareCoordinatedRelease` / `finalizeHostedPublicationV2` accept the
     package. They refuse unless its `package.json` version equals the
     release version and its `resources/package-release.json` names the
     tag, version and source commit. They copy it to `cli/<filename>` and
     record `candidates.cli: {path, filename, bytes, sha256, version}`.
   - The schema accepts the field absent (all earlier records) or exactly
     that shape.
   - The plan adds "CLI package SHA-256" and names the CLI package among the
     GitHub release assets, but only when `candidates.cli` exists. Earlier
     records render byte-identical plans and keep verifying.
   - Packet verification checks the tarball's bytes and digest.
   - The Desktop prerelease surface uploads it, and the exact-asset check
     includes it.
   - `SHA256SUMS` is unchanged.
5. **`--version`** (`cli/src/index.js`) reads `version` from the CLI's own
   `package.json`.
6. **Docs.** RELEASING.md covers the signing retry and the pre-submission
   restart in "Failure and recovery". The CLI pack section says the
   conductor publishes the stamped tarball (its digest is in the plan and
   GitHub's asset digest) and keeps hand packing as the fallback.
7. **Tests.**
   - Signing-retry unit tests with an injected runner: a timestamp error
     retries, then succeeds; the budget is exhausted; other errors don't
     retry; nothing retries when signing is ad hoc.
   - Classifier fixture tests: the rc.43 shape, the rc.41 shape, notarize
     ran, notarize cancelled, a renamed step, a missing job, recover-trust.
   - Workflow contract tests for the routing, the classifier call, the pinned
     step name, the finalize pack step and `--cli-package`.
   - Coordinated-release and hosted-publication tests: a record with a CLI
     package seals, verifies and lists the asset; a mismatched package is
     refused; an earlier record's plan is unchanged.
   - A `--version` test against a stamped package.

## Alternatives considered

- **Retry only, or restart only** (interview 1): retry alone still burns the
  RC in a longer outage; restart alone turns every blip into a second human
  approval.
- **Retrying `notarytool submit`** (interview 2): a network error can hide a
  real submission; the existing uncertain-submission recovery is the safe
  path.
- **Marker artifact or `notarization-attempt.json` as proof**
  (interview 3): the attempt file doesn't exist when the build step fails,
  and a marker adds an upload that can itself fail. GitHub's step record
  exists in both cases.
- **A new failure key or stage** (interview 4): changes the state schema,
  its digests and the Desktop observer copies, for no extra safety.
- **Building the CLI tarball in the trust phase** (interview 6): adds work to
  the Apple-credentialed job and the trusted lifecycle; finalization already
  seals the plan.
- **Adding the CLI to `SHA256SUMS`** (interview 7): the Cask tooling reads
  that file.

## Out of scope

- Running a release, or touching the rc.46 release in progress.
- Dispatch and run-state code (thread A) and review publishing or the
  code-health path (thread D).
- Changing how Warren hosts install or repin (they can now fetch the
  published tarball; the operator procedure is unchanged otherwise).

## Risks

- **GitHub's jobs API shape.** The classifier depends on job and step names
  and conclusions. It fails closed on anything unexpected, and a contract
  test pins the step name.
- **Untested on real Apple outages.** The retry and restart can't be
  exercised against Apple without a release. Unit and contract tests cover
  the logic, and the first real release proves the wiring
  (RELEASING.md's post-merge operational acceptance).
- **Finalization pack failures.** If `pack:release` refuses at finalization,
  primary finalization fails with `PRIMARY_FINALIZATION_FAILED` (retryable)
  after trust. No Apple evidence is lost; the fix is a source change and a
  new RC, as today for any finalization defect.
