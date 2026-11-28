# Design - tb-dependency-scan-gate

**Status:** approved (gate passed 2026-11-27; re-approved after the vulnicide rewrite)

Source: tracking issue #150, wave 5, item 3. The decisions are recorded in
`interview.md` (D1-D12, D2a, M1). Items marked **[agent-derived]** were
settled from the code after the interview. They are flagged here for review
at the design gate.

## Problem

GateReeve accepts changes without checking the dependencies they bring in.
A branch can add or upgrade an npm package with a known high or critical
vulnerability, and nothing in the protocol notices. The new dependency then
runs on the hosts where agents work, in CI and in production.

The obvious fix, running `snyk test --all-projects` on every change, doesn't
work here. Snyk counts one Open Source test per manifest. The free plan
allows about 200 such tests a month, shared across every private repository.
Snyk also can't separate "this branch introduced it" from "the base already
had it", or from "a CVE was published yesterday". A plain exit-code check
can't tell "Snyk is down" from "you introduced a critical".

## Intent

- Block acceptance only on **high or critical vulnerabilities the branch
  introduced**, in both full and light runs.
- Be honest when scanning isn't possible: the result is UNAVAILABLE, with
  the #145 waiver path, never a silent PASS.
- Stay inside the free plan. A change that touches no dependency manifest
  costs zero Snyk tests.
- Keep every judgement inside the protocol, where reviewers and the core can
  see it, and make sure a branch can't weaken the gate for itself.
- Keep one vulnerability tool, `vulnicide`, for detection and remediation, with a
  replaceable scanner backend (Snyk now; a local tool later, for the concern
  about sending data to a remote service).

Out of scope: fleet provisioning (#150 wave 5 item 2), Snyk Code (item 4),
#148's follow-up records, and a scheduled sweep of the whole repository.

## Chosen shape

### Two repositories, one contract (D1, M1)

- **vulnicide ([TrentBrown/vulnicide](https://github.com/TrentBrown/vulnicide),
  bin `vulnicide`)** provides the scanning mode for the gate:
  `vulnicide deps gate --json`, shipped in vulnicide 1.3.0 (merged as
  `d32d4cd`). It reads a request on stdin, scans each target
  with Snyk (`snyk test --json --dev --file=<lockfile>` plus `--policy-path`),
  and writes a normalized findings document to stdout. It never writes inside
  a repository checkout, needs no `node_modules`, and reports unavailability
  as data. It is the only component that knows about Snyk.
- **GateReeve core** decides:
  - which manifests count as touched, and the base and head inputs to scan;
  - the comparison between base and head, and the blocking rule;
  - reuse, the outcome, waivers, and what the PR summary shows.

  It never parses Snyk JSON and never runs `snyk` itself.
- The two are coupled only by the versioned contract below. They ship as two
  PRs, each in its own thread, coordinated in #150. The vulnicide side is
  done (TrentBrown/vulnicide PR #2). This thread builds only the GateReeve
  side. GateReeve doesn't depend on TrentBrown/snyk.

### The `dependency-scan` gate (D5, D6)

- A new entry in `GATES` (`contracts.js`) with role `runner`, due at
  `acceptance`, `waivable: true`, mandatory (not supplemental or optional).
  It is required by full and light runs alike, including light-run
  acceptance.
- It runs through `gate.execute` with `gates: ["dependency-scan"]` on a
  prepared candidate, alone in that call (one runner gate per call, as
  today). Optional input: `{"forceRescan": true}` (D11).
- The outcomes reuse the existing values, so no new outcome type is needed:
  - **PASS**: nothing introduced. It may carry
    `applicability: "no-dependency-change" | "declined-by-repository"`,
    which counts as satisfied and is shown as not applicable.
  - **FAIL**: at least one introduced high or critical finding.
  - **UNAVAILABLE**: any part of the required scan could not be done, or the
    tool is missing, unauthenticated, over quota or failed. Any introduced
    findings it did produce are still listed.

  **[agent-derived]**
- The check identity is fixed:
  `{repository, command: "vulnicide", args: ["deps", "gate", "--json"]}`.
  Manifests, SHAs and paths travel only in the stdin request. They are never
  in the args.

### What gets scanned (D4, D7, D9, D12)

1. **Repository declaration, read from the pinned base.** The file is
   `.gatereeve/dependency-scan.json`: `{"scanner": "snyk" | "none",
   "devDependencies": true | false, "reason": "..."}`. If the file is absent,
   the defaults are `snyk` and `true`. `reason` is required whenever a value
   is non-default. `scanner: "none"` gives PASS with `declined-by-repository`
   and the reason. A malformed file gives UNAVAILABLE. The file is read from
   the base, like `.gatereeve/tripwires.json`, so a branch can't opt itself
   out.
2. **Touched npm manifests.** These come from the candidate's base and head
   file lists, the same comparison `evaluateTripwires` uses. A manifest
   directory counts as touched when its `package.json` or its lockfile
   changed. The lockfile is a sibling `package-lock.json`,
   `npm-shrinkwrap.json`, `yarn.lock` or `pnpm-lock.yaml`. Deleted manifests
   are not scanned.
   - **[agent-derived] Dependency-free `package.json`.** If only the
     `package.json` changed, the directory has no lockfile at base or head,
     and neither version declares any dependency field (`dependencies`,
     `devDependencies`, `optionalDependencies`, `peerDependencies`,
     `overrides`, `resolutions`, `workspaces`), then it is not a dependency
     manifest and doesn't count. GateReeve's own nested `package.json` files
     (`{"type":"module"}`, `engines` only) are this case.
   - **[agent-derived] Unchanged dependencies.** A changed `package.json`
     whose dependency fields are identical at base and head, with its
     lockfile unchanged, doesn't count either.
   - **Dependencies but no lockfile.** A `package.json` that declares
     dependencies but has no lockfile at head makes the gate UNAVAILABLE.
     Resolved versions are unknown (D7).
3. **Recognized but unsupported manifests.** Touched `pom.xml`,
   `build.gradle*`, `requirements*.txt`, `pyproject.toml`, `poetry.lock`,
   `Pipfile*`, `go.mod`, `Cargo.toml`/`Cargo.lock`, `Gemfile*` and similar
   make the gate UNAVAILABLE for that manifest. The npm manifests are still
   scanned, so any FAIL still shows.
4. **Nothing touched.** PASS with `no-dependency-change`, and no Snyk call.
5. **Scope for each touched npm manifest.** The pinned base version and the
   exact head version are scanned in the same execution, two tests per
   manifest. A manifest that is new on the branch has an empty base and
   costs one test. `--dev` is used unless the declaration says otherwise.

### Inputs and the clean tree **[agent-derived]**

- The core writes each target's `package.json`, its lockfile and the **base**
  `.snyk` into a run-owned scratch directory (STORAGE.md helpers), taken from
  git objects at the pinned SHAs, one directory per side and manifest. The
  repository checkout is never written to, so the existing clean-checkout
  checks before and after stay true.
- The stdin request carries the target directories, the base policy file,
  `includeDev`, `remoteRepoUrl` (from the repository remote, for the
  public-repository exemption) and the head `.snyk` (for annotating branch
  suppressions, below).

### Deciding (D2, D2a, D3, D8)

- **Introduced**: a head finding with severity `high` or `critical` whose
  `(vulnId, package)` is absent from the base findings of the same manifest.
  New CVEs, upgrades that stay inside the same vuln id, and new paths to a
  version already present show up on both sides, so none of them is
  introduced.
- **Policy**: both sides are scanned under the **base** `.snyk`. If the head
  `.snyk` ignores an introduced finding, the finding still FAILs and is shown
  as "suppressed on this branch: <reason>". Shipping it needs a human
  findings-scoped waiver naming that finding (#145). Once it is merged, the
  ignore is part of the base.
- **Pre-existing**: base high and critical findings in the touched
  manifests. They are listed as still present or as fixed by the branch.
  They never block, and they need no decision. Low and medium findings stay
  in the retained result only. When #148 lands, it converts still-present
  pre-existing findings into follow-ups, deduplicated per repository by
  manifest, vuln id and package@version.
- **Waivers**: a FAIL is waivable per finding. An UNAVAILABLE needs a
  whole-gate waiver (findings-scoped waivers can't cover UNAVAILABLE, as
  today). Waiving this gate never waives `verification`. Standing,
  delegated and goal acceptance need a real PASS, so a goal run parks on a
  FAIL or an UNAVAILABLE.

### Reuse (D11)

- A prior result is reused when all of these are byte-identical: each
  target's manifest and lockfile blob ids at base and head, the base `.snyk`,
  the declaration, `includeDev`, and the vulnicide and scanner versions. It must
  also have run under **24 hours** ago, a fixed protocol constant. The reused
  result records which scan it reused and that scan's time.
  `forceRescan: true` skips reuse. It only ever makes the gate stricter, so
  either actor may use it.
- **[agent-derived]** The vulnicide and Snyk versions are read before reuse is
  decided (`vulnicide --version`; the response's `scanner.version` from the last
  run), so an upgraded tool invalidates reuse.

### Quota (D10)

- There is no local budget. vulnicide reports a Snyk quota refusal as
  `unavailable: quota-exceeded`, so the gate is UNAVAILABLE with the waiver
  path.
- Every result records `testsConsumed` (0 when reused) and, for each target,
  `isPrivate`. Metrics surface them.
- Public repositories (GateReeve) are registered for the exemption under
  item 2. This item's verification includes an empirical check that the
  gate's scans of scratch directories report `isPrivate: false` and don't
  move the Usage counter.

### The vulnicide contract (schemaVersion 1) **[agent-derived detail]**

The minimum supported version is vulnicide 1.3.0.

Request (stdin):

```json
{"schemaVersion":1,"includeDev":true,"policyPath":"<base .snyk or null>",
 "annotatePolicyPath":"<head .snyk or null>","remoteRepoUrl":"<url or null>",
 "targets":[{"key":"<manifest path>#base","dir":"<scratch dir>","lockfile":"package-lock.json"}]}
```

Every request field is required. `includeDev` is a boolean, and the policy
paths and `remoteRepoUrl` are a string or `null`. Policy paths and target
directories are absolute, and `lockfile` is a bare file name.

Response (stdout). The exit code is 0 whenever a response was written. A
malformed request exits 2 with an empty stdout, and any other nonzero exit
means vulnicide itself failed. The core treats both as UNAVAILABLE.

```json
{"schemaVersion":1,"tool":{"name":"vulnicide","version":"x"},"scanner":{"name":"snyk","version":"x"},
 "targets":[{"key":"...","status":"ok|unavailable",
   "unavailable":{"reason":"not-installed|not-authenticated|quota-exceeded|network|unsupported|scanner-error","detail":"..."},
   "testsConsumed":1,"isPrivate":true,
   "findings":[{"vulnId":"SNYK-JS-...","package":"lodash","version":"4.17.20","severity":"high",
     "dev":false,"direct":true,"title":"...","cvss":7.4,"fixedIn":["4.17.21"],
     "paths":[["app@1.0.0","lodash@4.17.20"]],"upgradeAdvice":[],"branchIgnore":null}]}]}
```

- An unknown `schemaVersion` in either direction is UNAVAILABLE. vulnicide
  marks every target unavailable with `unsupported`.
- `detail` is written by vulnicide and never carries raw Snyk text.
- `testsConsumed` is 1 when snyk exits 0 or 1, and 0 otherwise. `isPrivate`
  may be `null`.
- There is one finding per (vulnId, package, version). `branchIgnore` is
  `null` or `{reason, expires, path}`.
- The response carries no tokens, org IDs or absolute host paths beyond the
  scratch directories. `SNYK_TOKEN` comes from the environment only, and is
  never recorded in args or receipts.
- `findings` use the same fields as `deps explain` packets, so remediate-vuln
  can work on them directly.

### What people see

- The gate result and the `review.publish` PR summary show:
  - the outcome, plus applicability or declaration when relevant;
  - when the scan ran, whether it was reused, and tests consumed;
  - introduced findings, with branch suppressions marked;
  - pre-existing findings (present or fixed);
  - unsupported manifests.
- A FAIL tells the agent what to do next. Run `vulnicide deps build` and
  `vulnicide deps explain` on the affected manifest directory, then
  remediate-vuln on the matching `D-###` packet, then rerun the gate.
- Guidance during implementation (skills and WORKFLOW.md, not a protocol
  gate): after changing a manifest or lockfile, the agent scans the working
  tree with vulnicide and fixes before moving on, so acceptance holds no
  surprises.

## Alternatives considered

- **Who decides.** vulnicide alone, deciding by exit code: rejected, because it
  loses UNAVAILABLE and puts the policy outside the protocol. GateReeve
  calling `snyk` directly: viable, but it means two tools, and a scanner
  swap would mean a GateReeve change (D1).
- **"Introduced" from a lockfile diff** (the D2 mechanism, replaced by D2a):
  it needs per-ecosystem lockfile parsing in the core. A diff against a scan
  taken at run start: rejected, because it blames the branch for newly
  published CVEs.
- **Base-finding handling.** Waiting for #148, or a scan-only follow-up
  record: rejected (D3).
- **A sweep of every base manifest at run start**, as #150 has it: rejected,
  because untouched manifests can't introduce anything and the sweep would
  exhaust the quota (D4).
- **Folding the scan into `verification`**: rejected, because a waiver of an
  unavailable scan would also excuse the tests (D5).
- **Skipping light runs, or a tripwire to full rigor**: rejected (D6).
- **The head `.snyk` decides**, with or without disclosure: rejected (D8).
- **No opt-out, or a scanner choice now**: rejected in favour of a
  base-read declaration that can grow into a scanner choice later (D9).
- **A local monthly budget**: rejected (D10).
- **Always rescan, or a 7-day window**: rejected (D11).
- **A per-run flag to exclude dev dependencies**: rejected, because it
  narrows the gate (D12).
- **A new `NOT_APPLICABLE` outcome**: rejected in favour of PASS with
  `applicability`, so the existing outcome handling, waivers and metrics
  stay as they are. **[agent-derived]**

## Constraints

- Contract `gatereeve/current/8`. The gate is added without replaying or
  converting old runs. Runs started before this ships are reported under
  the normal resume rules. **[agent-derived] Proposed:** the gate becomes
  required for runs started after the release that adds it. A run already in
  progress doesn't gain a new blocker mid-flight.
- Check identity stability (stable args, no SHAs), clean checkout before and
  after, and proof only from runner receipts, never from implementer
  claims.
- Free-plan quota, shared across private repositories and hosts.
- The public GateReeve repository depends on vulnicide at runtime. A missing or
  older vulnicide is reported as UNAVAILABLE, never as a crash.
- No client names, hostnames or org IDs in either repository.
- Plugin source lives in `plugin-src/`. The packaged copies (`apps/desktop`,
  the bundles) are regenerated by the existing build. They are not
  hand-edited.

## Open risks

- **Public-repo exemption for scratch-directory scans.** It's unknown
  whether `--remote-repo-url` alone keeps them public (D10). If not,
  GateReeve's own scans count against the private quota until a fix is
  found. It is decided empirically during verification.
- **Whether manifests without findings count as a test.** The docs are
  ambiguous. The design assumes they count (the worst case).
- **Snyk output drift.** Changes to Snyk's JSON are absorbed in vulnicide behind
  `schemaVersion`. The core is insulated, but vulnicide needs fixture refreshes.
- **npm workspaces and monorepos.** A child `package.json` resolved by a
  root lockfile isn't handled in v1: it is UNAVAILABLE when it declares
  dependencies and has no sibling lockfile. None of the current repositories
  needs it. It may surface in client repositories.
- **Quota exhaustion mid-month** turns into UNAVAILABLE waivers until the
  reset. This is accepted (D10) and visible in metrics.
- **#148 timing.** Pre-existing findings are only reported until #148
  lands. The dedup key is fixed here so #148 can adopt it.
- **Cross-repository sequencing.** The GateReeve PR can't pass its own
  end-to-end verification until a vulnicide release with `deps gate` is
  installed. The protocol tests use a stub `vulnicide`, as the vulnicide smoke tests
  use a stub `snyk`.

## History

- 2026-11-27: first approved naming the CLI `vuln` in TrentBrown/snyk. Trent
  then moved it to the new public repository TrentBrown/vulnicide ("Approve
  rename"), and this text was rewritten to say vulnicide throughout. The
  contract and behaviour didn't change.
