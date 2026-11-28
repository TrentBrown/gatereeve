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
