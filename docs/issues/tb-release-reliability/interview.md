# Interview - tb-release-reliability

**Feature start:** 2026-12-08
**Status:** closed 2026-12-08

Design record for #265, #271 and #272 (all part of #219). This is a goal
run. Trent authorized it ("start A through E"; this is thread B), and the
manager thread relayed the run shape: full rigor, goal autonomy, a ready
unmerged PR, no real release and no change to the rc.46 release in progress.
The agent answered every question below from the three issues, RELEASING.md
and the code at `ab71b210` (`main`).

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and
**Reversibility:**.

## Context at interview start

- Branch `tb-release-reliability` at `ab71b210`, equal to `origin/main`.
- **Trust phase today.** `release-conductor.yml` calls
  `coordinated-release-prepare.yml` (`prepare-trust`). Its `desktop-trust`
  job (protected `release-trust` environment) builds and signs the DMG in the
  step "Build the Developer ID-signed universal DMG" (`package-macos.mjs`,
  where `@electron/packager`'s `osxSign` and a final `codesign --timestamp`
  both call Apple's timestamp service). Only the next-but-one step,
  "Notarize, staple, and assess the exact DMG" (`notarize-macos.mjs`), runs
  `notarytool submit`. The retained bundle `coordinated-desktop-trusted` is
  uploaded with `if: always()` but `if-no-files-found: error`, and its
  directory is created only after the build step.
- **Failure classification today.** `record-failure` records
  `TRUST_PHASE_FAILED` with `retryable: true` only when the run retained
  `coordinated-desktop-trusted` (and, for `prepare-trust`,
  `coordinated-plugin-candidate`). On resume, `prepare-trust` runs only when
  the TRUST_PENDING state is not failed, and `recover-trust` only when the
  failure is retryable. A non-retryable TRUST_PENDING failure therefore has
  no continuation, and the RC number is burned.
- **The two burned RCs.** rc.43: `codesign` on `Squirrel.framework` failed
  with "The timestamp service is not available." inside the build step, so no
  trusted bundle existed and the failure was recorded `retryable: false`.
  rc.41: the conductor started before CI had passed, so the source-acceptance
  reuse in `plugin-candidate` failed before `desktop-trust` started; it hit
  the same dead end.
- **CLI pack today.** `pack:release` (#270) stamps the tag's version and a
  release record into the CLI npm package, but it refuses unless the tag
  exists and points at `HEAD`. The conductor creates the tag only in the
  primary publication's `tag` surface. Warren hosts pack by hand.
- **Version today.** `cli/src/index.js` calls `.version('0.1.0')`.

## Entries

### 1 — Retry in place, restart under the same tag, or both?

**Question:** #265 offers two remedies: retry transient codesign/notary
network errors with bounded backoff while nothing has reached Apple, or give
a pre-submission trust failure a recorded resume or restart under the same
tag. Which?
**Answer:** Both, each where it is safe. A bounded in-step retry absorbs a
short timestamp-service blip without a human resume. A longer outage, or any
other failure before notarization (such as rc.41's CI-ordering failure), still
fails the phase, so it also needs a recorded way to restart the trust phase
under the same tag. Without the restart, an outage longer than the retry
budget still burns the RC.
**Answered by:** agent
**Options:** retry only (a longer outage still burns the RC); restart only
(every blip needs a human resume and a second trust approval); both.
**Reversibility:** reversible; each part is independent and can be removed
alone.
**Decision:** Both: an in-step retry for transient timestamp errors during
signing, and a recorded pre-submission restart.

### 2 — What exactly may the in-step retry repeat?

**Question:** Which operations may be retried, and on which errors?
**Answer:** Only Developer ID signing in `package-macos.mjs`: the
`@electron/packager` run (whose `osxSign` signed `Squirrel.framework` in
rc.43) and the DMG `codesign --timestamp`. Signing sends Apple only a hash
to timestamp; it submits nothing for notarization, and its outputs are
scratch files that the retry rebuilds. Errors qualify only when their text
says the timestamp service is unavailable or shows a network failure
(connection lost or offline, timed out, cannot connect, host not found).
`notarytool submit` is not retried in place: a network error there may hide
a submission that reached Apple, and the existing uncertain-submission
recovery already handles that case. Polling after a submission is likewise
left to the existing bounded recovery. So no notary call is retried
pre-submission because none exists before `submit`.
**Answered by:** agent
**Options:** retry all of `package-macos.mjs`; retry signing only; also
retry `notarytool submit`.
**Reversibility:** reversible.
**Decision:** Retry signing only, on timestamp-service and network error
text, at most 3 attempts with 30 s then 90 s waits. Every retry is logged.

### 3 — How does the conductor prove nothing reached Apple?

**Question:** What evidence makes a trust failure "pre-submission"?
**Answer:** GitHub's own record of the failed run. `record-failure` reads the
run's jobs (`actions: read` is already granted) and finds the
`prepare-trust / desktop-trust` job. The failure is pre-submission only when
that job never started a step, or when its step "Notarize, staple, and
assess the exact DMG" exists and concluded `skipped`. Anything else is not
pre-submission: the step ran, was cancelled, or can't be found by name in a
job that ran steps, or the jobs listing can't be read. In those cases the
existing classification applies. The rule fails closed. A contract test pins
the step name in the workflow to the classifier's constant, so renaming the
step can't silently widen the rule. The classifier is a small script with
fixture tests rather than inline shell.
**Answered by:** agent
**Options:** jobs API step conclusions; a marker artifact written only when
the notarize step was skipped; the retained `notarization-attempt.json`
state (absent when the build step fails, as in rc.43).
**Reversibility:** reversible.
**Decision:** Jobs API step conclusions, fail-closed, in a tested script.

### 4 — How is the restart recorded and routed?

**Question:** How does the state chain record a pre-submission failure, and
what does resume do with it?
**Answer:** `record-failure` records the TRUST_PENDING failure with a new
code, `TRUST_PRESUBMISSION_FAILED`, `retryable: true`. The failure object
keeps its exact keys (`code`, `message`, `retryable`), so the state schema,
digests, Desktop observer and older chains are unchanged. On resume, the
conductor routes on the code: `prepare-trust` runs when the TRUST_PENDING
state is not failed or its failure is `TRUST_PRESUBMISSION_FAILED`;
`recover-trust` runs only for a retryable `TRUST_PHASE_FAILED`. The restart
is a fresh preparation under the same tag and pinned source: it re-checks the
source, rebuilds the Plugin candidate and needs a new `release-trust`
approval. The failure record also carries
`preparationRunId` (the run that just failed), so a later post-submission
failure in a restarted run points `recover-trust` at the right run.
**Answered by:** agent
**Options:** new failure code; a new failure key such as `restartable`
(changes the state schema and Desktop copies); a new stage.
**Reversibility:** reversible; older chains never contain the new code.
**Decision:** New code `TRUST_PRESUBMISSION_FAILED`, routed by the
conductor; the failure message names the restart.

### 5 — Is a repeated restart bounded?

**Question:** Should restarts be capped?
**Answer:** Each restart is a human-dispatched `resume` that also needs a
human approval of the protected `release-trust` deployment, so a loop can't
run unattended. A hard cap would bring back the burned RC this issue
removes. The retry inside each attempt is bounded (entry 2).
**Answered by:** agent
**Options:** cap restarts; no cap (human-paced).
**Reversibility:** reversible.
**Decision:** No cap; each restart is human-dispatched and human-approved.

### 6 — Where does the conductor build the CLI tarball?

**Question:** #271 asks the conductor to build the operator CLI tarball with
`pack:release` and publish it. In which phase?
**Answer:** In primary finalization (`coordinated-release-finalize.yml`).
Finalization is automatic and holds no credentials, and it seals the
publication plan, so the tarball's digest enters the plan that the human
approves. `pack:release` requires the tag to point at `HEAD`, and the real
tag doesn't exist yet at finalization. The job therefore creates a local,
never-pushed tag at the pinned source commit in its own checkout. That
satisfies `pack:release` without changing it, and the published tag later
points at the same commit, so the stamped record's `sourceCommit` matches.
**Answered by:** agent
**Options:** trust phase (adds work to the Apple-credentialed job and the
trusted lifecycle); finalization; publication (unsealed).
**Reversibility:** reversible.
**Decision:** Build in finalization with a local tag; pass the tarball to
`finalize-hosted`.

### 7 — How does the tarball enter the plan and the release?

**Question:** What does the sealed record hold, and how is it published?
**Answer:** `prepareCoordinatedRelease` takes an optional CLI package path,
extracts it to scratch and refuses unless its `package.json` version and
`resources/package-release.json` match the tag, version and source commit.
It copies the tarball into the packet as `cli/<filename>` and records
`candidates.cli: {path, filename, bytes, sha256, version}`. The plan gains a
"CLI package SHA-256" line and names the CLI package among the release
assets. The Desktop prerelease surface uploads it with the DMG and
`SHA256SUMS`, and the existing exact-asset check covers it. Records without
`candidates.cli` (every earlier release) render byte-identical plans and
still verify. `finalize-hosted` in the conductor always passes the tarball.
`SHA256SUMS` stays the Desktop checksum file, since the Cask tooling reads
it; the CLI digest is in the sealed plan, the record and GitHub's asset
digest.
**Answered by:** agent
**Options:** add the CLI line to `SHA256SUMS`; keep it Desktop-only.
**Reversibility:** reversible.
**Decision:** Optional `candidates.cli`, a plan line and a release asset;
`SHA256SUMS` unchanged.

### 8 — Where does `--version` read from?

**Question:** #272: what should `gatereeve --version` report?
**Answer:** The `version` of the CLI's own `package.json`, read relative to
`src/index.js`. In a stamped package that is the full release version (for
example `0.1.0-rc.46`); in a source checkout it is the base version.
**Answered by:** agent
**Options:** package.json version; the release record's version (absent in
source checkouts).
**Reversibility:** reversible.
**Decision:** Read `package.json`.

### 9 — Documentation

**Question:** What documentation changes?
**Answer:** RELEASING.md: the failure-and-recovery section explains the
pre-submission restart and the signing retry; the CLI pack section says the
conductor now publishes the stamped tarball as a release asset with its
digest in the plan, and how a host downloads and checks it. Hand packing
stays documented as the fallback.
**Answered by:** agent
**Options:** RELEASING.md only; also the user guide.
**Reversibility:** reversible.
**Decision:** RELEASING.md.
