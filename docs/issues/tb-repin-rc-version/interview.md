# Interview - tb-repin-rc-version

**Feature start:** 2026-12-08
**Status:** closed 2026-12-08

Design record for #269 (part of #219): `warren repin` refuses every
RC-to-RC move because the packed CLI version is always `0.1.0`. This is a
goal run. Trent authorized it ("fix #269, full"), and the manager thread
relayed a recommended direction to test here: stamp the RC pre-release into
the packed version at release time, or fall back to an explicit release
identity in repin and record why. The agent answered every question below
from #269, the code at `98ed4680` (`main`) and the release scripts.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and
**Reversibility:**.

## Context at interview start

- Branch `tb-repin-rc-version` at `98ed4680`, equal to `origin/main`.
- **Repin today.** `readRepinGrant` (`warren-repin.js:54`) requires
  `newerVersion(grant.package.version, grant.previous.version)` under
  SemVer 2.0.0 precedence. `repinWarrenOperator` (`warren-operator.js:342`)
  requires the grant's `package` to equal the host configuration's
  `package`, and `observeWarrenPackage` (`warren-admission.js:73`) requires
  the installed `package.json` `version` to equal that pin and the archive
  digest to match.
- **Versions today.** RELEASING.md requires one base version (`0.1.0`) in
  `cli/package.json`, `apps/desktop/package.json` and every plugin manifest.
  The conductor preflight (`release-conductor.yml`) checks that, and the
  RC number lives only in the tag (`v0.1.0-rc.N`). The release artifacts are
  already stamped from the tag: `compose.js` `setManifestVersion` writes the
  tag's version into each plugin manifest (installed plugins live under
  `0.1.0-rc.39/`), and the Desktop DMG is `GateReeve-0.1.0-rc.N-...`. The
  CLI npm package is not a conductor artifact: a Warren host operator runs
  `npm pack` in `cli/` at the release commit, so its packed version is the
  source's `0.1.0`.
- **The live case.** The parked Pilot C workflow on Playpen is pinned to
  rc.42's pack, `{version: "0.1.0", digest: sha256:1dd9210e...}`. Under
  SemVer, `0.1.0` ranks *above* every `0.1.0-rc.N`, so a stamped
  `0.1.0-rc.46` would still be refused as a rollback.

## Entries

### 1 — Stamp the packed version, or compare a release identity in repin?

**Question:** Should the fix stamp the RC into the packed CLI version, or add
a separate release identity that repin compares?
**Answer:** Stamp. Repin and admission trust a package version only because
`observeWarrenPackage` reads it from the installed `package.json` and checks
the archive digest. A stamped version is therefore verified against the
installed bytes. A separate release field in the host configuration's
`package` pin would be an operator claim that nothing checks, because the
unstamped archive does not carry the RC anywhere. Stamping also makes every
other version comparison (the host package pin, status output, `npm ls`)
show the real release.
**Answered by:** agent
**Options:** (a) stamp `0.1.0-rc.N` into the packed `package.json`;
(b) add `release` to the host `package` pin and compare it in repin;
(c) both.
**Reversibility:** reversible; packing is a build step, and existing pins
keep working (entry 5).
**Decision:** (a). (b) is unverifiable and changes the pin shape that the
admission hashes; (c) adds (b)'s cost for no gain.

### 2 — Where does the stamp happen?

**Question:** The CLI pack is not a conductor artifact. Should the release
conductor build and publish a stamped CLI tarball, or should the pack step
used by hosts stamp it?
**Answer:** A pack command in `cli/` that stamps the version from the release
tag and refuses unless the tag points at the checked-out commit. That is
"release time" for the CLI: the tag is the release identity the conductor
created, and the host already packs at that commit. Publishing a CLI tarball
from the conductor would change the sealed publication plan, its integrity
manifest and the protected `release-publication` surfaces. That is a
separate change, and nothing in #269 needs it.
**Answered by:** agent
**Options:** (a) `npm run pack:release --prefix cli -- <tag> <destination>`
that stamps and verifies; (b) a new conductor artifact; (c) document a
manual `npm version` edit before `npm pack`.
**Reversibility:** reversible; a new script and a documentation change.
**Decision:** (a). (b) is left for a follow-up issue if hosts should
download the CLI instead of packing it. (c) leaves the identity to hand
edits, which is the failure #269 reports.

### 3 — Does the "one base version" rule change?

**Question:** RELEASING.md requires one base version across the CLI, Desktop
and plugins. Does that rule change, and do Desktop and the plugins need
anything?
**Answer:** The source rule stays: every source manifest carries the base
version, and the tag adds the RC. What changes is the documented artifact
rule. Every artifact built for a release carries the tag's full version.
The plugins (`compose.js`) and Desktop already do. The CLI pack was the one
artifact that did not, so it is the only thing that changes. RELEASING.md
gets a short section saying so and naming the pack command.
**Answered by:** agent
**Options:** (a) keep the source rule, document the artifact rule and stamp
the CLI pack; (b) put the RC into every source manifest in each release PR.
**Reversibility:** reversible; documentation plus entry 2's script.
**Decision:** (a). (b) would break the conductor preflight, which compares
source versions with the tag's base version, and would need a version PR
per RC.

### 4 — How does the pack command stay fail-closed?

**Question:** What must the pack command check so a stamped version can't
name the wrong release?
**Answer:** It refuses unless all of the following hold:
- the tag parses with the release tag parser (`parseReleaseTag`);
- the tag's base version equals `cli/package.json`'s version;
- the tag resolves to the checked-out `HEAD` commit;
- `git status` shows no change under `cli/` or `plugin-src/` (the pack
  stages protocol resources from `plugin-src/`).
It packs normally first (running `prepack`), then repacks with
`package.json`'s `version` changed and one added file,
`resources/package-release.json` (`{schemaVersion, tag, version,
sourceCommit}`). It then compares the two archives and refuses unless the
stamped file list is the plain list plus that record, every other file is
byte-identical and `package.json` differs only in `version`. It prints the stamped version,
the archive path and its `sha256:` digest, which is the host pin.
**Answered by:** agent
**Options:** (a) all four checks plus the archive comparison; (b) stamp
without checks.
**Reversibility:** reversible.
**Decision:** (a).

### 5 — How does the rc.42 pin (version `0.1.0`) move to the first stamped release?

**Question:** Under SemVer `0.1.0` ranks above `0.1.0-rc.46`, so a stamped
release looks like a rollback from every existing pin. How does the live
Pilot C workflow move?
**Answer:** By what the packages' own verified file inventories show, not by
the version string alone. The ledger retains the previous package's full
inventory (`lifecycle.verification.package.fileDigests`; the workload
bootstrap requires it), and the repin observes the new package's inventory.
Two paths in those inventories classify a package:
- `scripts/pack-release.js` is in every package built from source that has
  the stamping command (this change onwards). Releases are always cut from
  current `main` and the file is never removed, so a package without it was
  built from a release that predates every package with it.
- `resources/package-release.json` is written only by `pack:release`. It
  names the tag, version and source commit, and `observeWarrenPackage`
  refuses a package whose record disagrees with its `package.json` version.
So a pre-stamping previous package (no `scripts/pack-release.js`, like
rc.42's) moves to any stamped package: the stamped one is built from later
source. No human declaration is needed.
**Answered by:** agent
**Options:** (a) classify by the retained and observed inventories;
(b) a human-declared `previousRelease` in the grant; (c) treat any plain
`X.Y.Z` as below every `X.Y.Z-rc.N`; (d) a built-in table of known
unstamped digests; (e) cancel and dispatch again.
**Reversibility:** reversible; no record format changes, and the marker
paths are new files.
**Decision:** (a). (b) was design 1's choice; design review 1 found it can't
be verified and so weakens the mandated fail-closed refusal (entry 10).
(c) inverts SemVer for real stable releases. (d) can't be complete: hosts
pack their own archives, so digests differ per host. (e) is what #254
exists to avoid.

### 6 — What are the repin ordering rules?

**Question:** Which moves are accepted, given the classification in entry 5?
**Answer:**
- The new package must be stamped (it has `resources/package-release.json`).
  An unstamped package can't be ordered, because an unstamped `0.1.0` may
  come from any release.
- From a stamped previous package: the new version must be strictly newer
  by SemVer. An older RC and the same RC with another digest are refused.
- From a pre-stamping previous package (no `scripts/pack-release.js`): the
  move is accepted when the previous version is a plain `X.Y.Z` and the new
  version's `X.Y.Z` is not lower. The live rc.42 pin is this case.
- From an unstamped package of stamping-era source (has
  `scripts/pack-release.js`, no release record): refused. Its release can't
  be known; cancel and dispatch again, and pack hosts with `pack:release`.
`readRepinGrant` refuses an obvious rollback before any observation (the
version is neither newer nor a possible pre-stamping move). The final check
runs in `repinWarrenPackage`, which has both inventories.
**Answered by:** agent
**Options:** (a) these rules; (b) plain SemVer plus a declared release.
**Reversibility:** reversible.
**Decision:** (a).

### 7 — Can a stamped version be trusted?

**Question:** The version in a stamped package comes from `pack:release`.
What stops a wrong RC label?
**Answer:** `pack:release` refuses unless the tag points at `HEAD` and the
tree under `cli/` and `plugin-src/` is clean (entry 4), and it records the
tag, version and source commit in `resources/package-release.json`.
`observeWarrenPackage` refuses a package whose release record is malformed
or names another version than its `package.json`. The archive digest binds
the whole package, and the human grant names that digest. A hand-edited
label would still need a matching record inside the pinned archive, and the
record names the source commit, so the operator can check it.
**Answered by:** agent
**Options:** (a) the pack checks plus the release record checked on every
observation; (b) trust the version string alone.
**Reversibility:** reversible.
**Decision:** (a).

### 8 — Which copies and documents change?

**Question:** Which places carry the change?
**Answer:**
- `plugin-src/shared/resources/protocol/current/warren-repin.js` and its
  committed Desktop copy `apps/desktop/resources/protocol/current/`;
- `observeWarrenPackage` in `warren-admission.js` (checks the release
  record) and its Desktop copy;
- a new `cli/scripts/pack-release.js` and a `pack:release` npm script;
- RELEASING.md (artifact versions and the CLI pack);
- USER-GUIDE.md (the repin paragraph: stamped packages and the ordering
  rules);
- tests: `cli/test/warren-repin.test.js` and a new
  `cli/test/pack-release.test.js`.
The hard-coded `gatereeve --version` string (`cli/src/index.js`) is out of
scope; it does not take part in any comparison.
**Answered by:** agent
**Options:** (a) the list above; (b) also make `--version` read the
package version.
**Reversibility:** reversible.
**Decision:** (a).

### 9 — What do the tests prove?

**Question:** Which tests prove the issue's requirements?
**Answer:**
- A repin between two stamped packages with the same base version and
  different RCs (`0.1.0-rc.45` to `0.1.0-rc.46`) succeeds.
- An older stamped RC (`rc.45` after `rc.46`) is refused and leaves the
  ledger unchanged.
- A pre-stamping `0.1.0` pin (no `scripts/pack-release.js`, the rc.42
  case) moves to a stamped `0.1.0-rc.46`.
- Refused: an unstamped new package; a previous unstamped package of
  stamping-era source; a pre-stamping move to a lower base version.
- `observeWarrenPackage` refuses a malformed or mismatched release record.
- The pack command stamps the version, adds the release record and keeps
  every other packed byte,
  and refuses a tag that is not on `HEAD`, a base version mismatch and a
  dirty tree.
**Answered by:** agent
**Options:** (a) these tests; (b) only unit tests of `newerVersion`.
**Reversibility:** reversible.
**Decision:** (a).

### 10 — Design review 1

**Question:** Design review 1 (Codex) failed design 1: the human-declared
`previousRelease` can't be verified, so a wrong declaration could accept a
rollback, and its predicates didn't enforce the same-base boundary the
design described. How does the design answer?
**Answer:** It drops the declaration. Entries 5-7 now order packages by
their verified inventories and a release record written by `pack:release`,
so the rc.42 move needs no unverifiable input, and both findings no longer
apply. Design 1's entries 4 and 8 also gain the release record.
**Answered by:** agent
**Options:** (a) inventory-based classification; (b) keep the declaration
and accept the risk.
**Reversibility:** reversible.
**Decision:** (a).
