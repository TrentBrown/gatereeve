# Spec - tb-dependency-scan-gate

**Feature:** `tb-dependency-scan-gate`
**Created:** 2026-11-27

## Summary

Closes #150 wave 5 item 3. GateReeve gains a required `dependency-scan` gate
at acceptance. It runs `vulnicide deps gate --json` on the base and head of
each touched npm manifest and fails on a high or critical vulnerability the
branch introduced. Controlling input: `design.md` (approved
sha256:30d3ed72...).

## Definition of Done

The global Definition of Done in the software development workflow applies.

## Acceptance Criteria

- **AC1. Required, waivable gate.** In full and light runs started after this
  release, acceptance is blocked until `dependency-scan` has a current PASS
  or a human waiver. A run started before the release gains no new blocker.
  The executed check identity is
  `{repository, command: "vulnicide", args: ["deps","gate","--json"]}` for
  every scanned input set. A FAIL can be waived per finding by a human
  findings-scoped waiver. An UNAVAILABLE needs a whole-gate waiver. Waiving
  this gate never waives `verification`. Goal, standing and delegated
  acceptance refuse a FAIL or UNAVAILABLE, so a goal run parks.
- **AC2. When it applies.** With no touched dependency manifest of a
  recognized ecosystem (npm or the non-npm manifests in AC5), the gate is
  PASS with `applicability: "no-dependency-change"` and vulnicide is not
  invoked. A branch touching only non-npm manifests is UNAVAILABLE (AC5),
  never `no-dependency-change`. A changed `package.json` with no dependency fields and no
  lockfile, or with identical dependency fields and an unchanged lockfile,
  doesn't count as touched. A base `.gatereeve/dependency-scan.json` with
  `scanner: "none"` gives PASS with `declined-by-repository` and its reason.
  The same file added or changed only on the branch has no effect. A
  malformed declaration, or a non-default value without a reason, gives
  UNAVAILABLE.
- **AC3. What is sent to vulnicide.** For each touched npm manifest, one
  vulnicide call scans the pinned base and the exact head: one target per
  side, or a head target only for a manifest new on the branch. The request
  is valid schemaVersion 1: every field present, absolute directories, a
  bare lockfile name, the base `.snyk` as `policyPath`, the head `.snyk` as
  `annotatePolicyPath`, `includeDev` from the declaration (default true),
  and `remoteRepoUrl` from the repository remote. Scratch directories hold
  only the manifest, lockfile and base `.snyk`, never the head `.snyk`. The
  repository checkout is unchanged after the gate runs.
- **AC4. The verdict.** A high or critical head finding whose
  `(vulnId, package)` is absent from the base scan of the same manifest makes
  the gate FAIL and is listed as introduced. A finding present on both sides,
  or an introduced low or medium one, doesn't. Base high and critical
  findings are listed as pre-existing, still present or fixed, and never
  block. An introduced finding with a head `.snyk` ignore still FAILs and is
  shown as suppressed on this branch with its reason.
- **AC5. Honest unavailability.** The gate is UNAVAILABLE, with a reason
  shown, when vulnicide is missing or older than 1.3.0, exits nonzero
  (including exit 2), returns an unknown schemaVersion, or reports any
  target unavailable (each vulnicide reason is surfaced). It is also
  UNAVAILABLE when a touched `package.json` declares dependencies with no
  lockfile at head, or a recognized non-npm manifest is touched. Introduced
  npm findings from the same run are still listed. None of these crashes or
  silently passes.
- **AC6. Reuse and quota record.** A result is reused when every input in
  the design's reuse key, plus the head `.snyk` (so suppression annotations
  stay current), is byte-identical and the earlier scan ran under 24 hours
  ago. The reused result names the scan and time it reused and records
  `testsConsumed: 0`. A changed input, a vulnicide or Snyk version change, an
  age of 24 hours or more, or `forceRescan: true` from either actor causes a
  fresh scan. Every fresh result records `testsConsumed` and each target's
  `isPrivate`.
- **AC7. What people see.** The gate result and the `review.publish` PR
  summary show the outcome, applicability or declaration, scan time, reuse,
  tests consumed, introduced findings (branch suppressions marked),
  pre-existing findings and unsupported manifests. A FAIL names the next
  step: `vulnicide deps build` and `vulnicide deps explain` on the manifest
  directory, then remediate-vuln, then rerun. Workflow guidance tells agents
  to scan with vulnicide after changing a manifest or lockfile. Packaged
  copies match `plugin-src/` and the CLI test suite passes.
- **AC8. Live check, before merge.** With the real vulnicide at `d32d4cd` and
  Snyk authenticated on the verifying host, the gate on a fixture branch
  that adds a known-vulnerable npm package FAILs with that finding, and the
  same branch without it PASSes. A scan of a GateReeve manifest records the
  observed `isPrivate` and whether the Snyk Usage counter moved. If the
  public exemption doesn't hold, a follow-up issue is filed and linked from
  #150.

## Failure model

Handled conditions, each giving UNAVAILABLE with its reason shown (AC5):
vulnicide missing or older than 1.3.0; vulnicide exit 2 (malformed request)
or another nonzero exit; output that isn't a valid schemaVersion 1 response;
a target reported unavailable with one of vulnicide's reasons
(`not-installed`, `not-authenticated`, `quota-exceeded`, `network`,
`unsupported`, `scanner-error`); a runner timeout; a malformed repository
declaration; a touched `package.json` with dependencies and no lockfile; a
touched recognized non-npm manifest.

Outside these, the gate detects and refuses: an unexpected error while
preparing inputs or reading the result gives UNAVAILABLE with the error
named, never PASS. A dirty checkout before or after the scan fails as the
existing runner checks do today.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 required and waivable | Tests show acceptance blocked without PASS/waiver in full and light, no blocker for an older run, fixed identity across differing inputs, per-finding waiver clears FAIL, whole-gate waiver needed for UNAVAILABLE, verification still required, goal run parks | One or more listed behaviours missing | New `cli/test/current-dependency-scan.test.js`, `current-waivers`, `current-goal` cases |
| R2 | AC2 applicability | Tests cover no-change PASS with no vulnicide call, a non-npm-only change giving UNAVAILABLE, both "doesn't count" cases, base `none` PASS, branch-only declaration ignored, malformed and reasonless declarations UNAVAILABLE | A listed case misclassified, or vulnicide called on no change | `current-dependency-scan.test.js` |
| R3 | AC3 request and clean tree | Stub vulnicide captures the request and test asserts targets, fields, absolute paths, policy paths, `includeDev`, scratch contents without head `.snyk`, unchanged checkout | A request field wrong or missing, head `.snyk` in scratch, or checkout touched | `current-dependency-scan.test.js` with stub |
| R4 | AC4 verdict | Tests cover introduced high/critical FAIL, both-sides PASS, introduced medium PASS, pre-existing present and fixed listed, branch ignore FAIL marked suppressed | A listed verdict or listing wrong | `current-dependency-scan.test.js` |
| R5 | AC5 unavailability | One test per Failure model cause (missing, old version, exit 2, other nonzero, runner timeout, unknown schema, malformed schemaVersion 1 output, each target reason, malformed declaration, no lockfile, non-npm manifest, an input-preparation error, a result-reading error) gives UNAVAILABLE with reason; mixed case still lists introduced findings | A listed cause passes, crashes or loses its reason (see Failure model) | `current-dependency-scan.test.js` |
| R6 | AC6 reuse | Tests cover reuse within 24 h with reference and `testsConsumed: 0`, and fresh scan on each invalidating change (including a head-`.snyk`-only change), age limit and `forceRescan`; fresh results carry `testsConsumed` and `isPrivate` | Stale or mismatched reuse, or a missing record | `current-dependency-scan.test.js` |
| R7 | AC7 reporting, guidance, parity | Tests assert gate result and PR summary contents and FAIL next steps; guidance text present; parity test and `npm test --prefix cli` pass | A listed item missing, copy drift or failing suite | Tests, guidance diff, CI |
| R8 | AC8 live check | Completion report records the real-vulnicide FAIL and PASS runs, observed `isPrivate` and Usage counter, and a linked follow-up if not exempt | Not run, or results not recorded | Completion report with command output |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.

### 2026-11-28 - Live-check Usage counter (human-approved)

The live-check criterion and its rubric row ask for "whether the Snyk Usage
counter moved". The counter can't be observed on the verifying account. The
CLI's Snyk login sees one organization, which Snyk reports as non-personal
and inside a group, and the login is refused the group's details. Trent
can't open the Usage page, and the free-plan API has no usage endpoint.
Trent approved recording the counter as unobservable (2026-11-28, "Go with
option 2").

The rubric row's Usage counter requirement is met by recording it as
unobservable, with that reason, plus this substitute evidence: the gate's
own `testsConsumed` per scan and the GateReeve-manifest probe's
`isPrivate: true` with `testsConsumed: 1`, which shows the scan is not
exempt. The open quota question stays on #175. Every other part of the live
check is unchanged.
