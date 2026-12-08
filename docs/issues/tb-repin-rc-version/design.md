# Design - tb-repin-rc-version

**Status:** draft

Synthesized from `interview.md` (entries 1-10, all answered by the agent
under Trent's goal grant; entry 10 answers design review 1). Issue: #269. Program: #219.

## Problem

`warren repin` (#254) moves a parked or ended Warren workflow only to a
package whose version is newer by SemVer. The CLI's packed version is always
the source's base version, `0.1.0`, because the RC number exists only in the
release tag. Every RC-to-RC re-pin is therefore refused as a rollback. The
live case is the parked Pilot C workflow on Playpen, pinned to rc.42's pack
`{version: "0.1.0", digest: sha256:1dd9210e...}`.

## Intent

- A host packs a release's CLI with the tag's full version (for example
  `0.1.0-rc.46`), so SemVer ordering works in repin, the host package pin
  and any other version comparison.
- A re-pin between two such packages with the same base version and
  different RCs succeeds; an older RC, or the same release with another
  digest, is still refused.
- An existing unstamped pin (`0.1.0`, built before stamping existed) can
  move to the first stamped release, proven by the packages' verified
  inventories, with no unverifiable input.

## Chosen shape

1. **Stamped CLI pack.** A new `cli/scripts/pack-release.js`, run as
   `npm run pack:release --prefix cli -- <tag> <destination>`:
   - refuses unless the tag parses (`parseReleaseTag`), its base version
     equals `cli/package.json`'s version, it resolves to `HEAD`, and `git
     status` shows no change under `cli/` or `plugin-src/`;
   - runs a normal `npm pack` (which stages protocol resources), extracts it,
     sets only `package.json` `version` to the tag's version, adds
     `resources/package-release.json` (`{schemaVersion: 1, tag, version,
     sourceCommit}`) and packs again with scripts disabled;
   - refuses unless the stamped file list is the plain list plus the
     release record, every other file is byte-identical and `package.json`
     differs only in `version`;
   - prints the stamped version, archive path and `sha256:` digest (the host
     `package` pin).
2. **Release record check.** `observeWarrenPackage` refuses a package whose
   `resources/package-release.json` is malformed or names another version
   than its `package.json`. Packages without the record are observed as
   before.
3. **Repin ordering by verified inventory.** Two paths classify a package:
   `scripts/pack-release.js` (built from source that has the stamping
   command) and `resources/package-release.json` (stamped). The previous
   package's inventory is the retained `lifecycle.verification.package`; the
   new one is the fresh observation. `repinWarrenPackage` accepts only:
   - a stamped new package (an unstamped one can't be ordered);
   - from a stamped previous package, a strictly newer SemVer version;
   - from a pre-stamping previous package (no `scripts/pack-release.js`), a
     move when the previous version is a plain `X.Y.Z` and the new version's
     `X.Y.Z` is not lower (the rc.42 case);
   and refuses an unstamped previous package of stamping-era source.
   `readRepinGrant` refuses an obvious rollback before any observation.
   Desktop's copies of `warren-repin.js` and `warren-admission.js` change
   identically.
4. **Release documentation.** RELEASING.md keeps the one-base-version source
   rule and adds the artifact rule: every artifact built for a release
   carries the tag's full version. Plugins (`compose.js`) and Desktop
   already do; the CLI pack now does through `pack:release`, which Warren
   hosts use instead of plain `npm pack`. `scripts/pack-release.js` must
   not be removed or renamed, since repin relies on its presence. The
   conductor is unchanged.
5. **User guide.** The repin paragraph explains stamped packages, the pack
   command and the ordering rules, including the one-time move from a
   pre-stamping pin.
6. **Tests.** Stamped RC-to-RC success; older-RC and same-release refusal
   with the ledger unchanged; pre-stamping rc.42-style pin to a stamped RC;
   each refusal in item 3; the release record check; the pack command's
   stamping and its refusals.

## Alternatives considered

- **Explicit release field in the host `package` pin** (interview 1): an
  unverified operator claim, since the unstamped archive carries no RC, and
  it changes the pin shape that the admission hashes. Rejected.
- **Conductor-published CLI tarball** (interview 2): changes the sealed
  publication plan and protected surfaces; not needed for #269. Left as a
  possible follow-up.
- **RC in every source manifest** (interview 3): breaks the conductor
  preflight and needs a version PR per RC. Rejected.
- **Human-declared `previousRelease`** (design 1, interview 10): not
  verifiable, so a wrong declaration could accept a rollback. Rejected.
- **Rank plain `X.Y.Z` below its RCs, or a table of known digests**
  (interview 5): the first inverts SemVer for real stable releases, the
  second can't be complete because hosts pack their own archives. Rejected.

## Constraints

- Repin stays fail-closed: a rollback, or the same release with a different
  digest, is refused; nothing re-pins implicitly.
- No change to the admission, the host `package` pin shape, the ledger
  schema or the release conductor. A package without a release record is
  observed exactly as before.
- Stop at a ready, unmerged PR: no merge, release, deploy, Playpen or
  remote-host change, and the parked Pilot C workflow is not touched.
- New files stay under the code-health line limits.

## Open risks

- The pre-stamping rule relies on `scripts/pack-release.js` never being
  removed or renamed, and on releases being cut from current `main` (the
  conductor enforces that). A test pins the path, and RELEASING.md says so.
- A workflow admitted with an unstamped package of stamping-era source
  can't be re-pinned and needs cancel-and-dispatch. RELEASING.md and the
  user guide name `pack:release` as the host's pack step.

## Changes
