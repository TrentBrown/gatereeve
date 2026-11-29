# Interview - tb-dependency-scan-gate

**Feature start:** 2026-11-27
**Status:** complete (2026-11-27)

Design input: tracking issue #150, wave 5, item 3 (mandatory GateReeve
dependency-scan check). The #150 text is a starting point, not settled scope.
Run: `tb-dependency-scan-gate-start-2`, rigor full (human-chosen), autonomy
supervised.

## D1 - Who scans and who decides

**Question:** Should the gate call Snyk's `snyk` CLI directly, go through the
`vuln` CLI (TrentBrown/snyk), or run a pluggable scanner command? Once the
timeline was clarified (detection and remediation both happen during
implementation, before the PR; the baseline scan at run start only records
what the base already has), the question became where the comparison with
the base and the high/critical blocking decision live: (A) vuln does both and
GateReeve reads an exit code; (B) GateReeve calls snyk directly and vuln is
only for remediation; (C) split.
**Answer:** "Let's choose C."
**Answered by:** human
**Decision:** Split. `vuln` is the one tool that talks to Snyk, for both
detection and remediation. It gains the scanning pieces the gate needs:
per-manifest scans, no `node_modules` requirement, output outside the working
tree, and a normalized, versioned (`schemaVersion`) findings JSON that
distinguishes UNAVAILABLE from findings. GateReeve core owns the baseline,
the base-to-head comparison, the high/critical blocking rule, follow-ups,
UNAVAILABLE and waivers, and exact-head proof. The scanner backend (Snyk
today; a local tool such as OSV-Scanner later, per Brad's concern about
sending data to a remote service) is swapped inside vuln, not in GateReeve.
Consequence: GateReeve depends on vuln at runtime, so TrentBrown/snyk is
expected to go public, after an audit for client references.
Rationale recorded: an exit-code-only check cannot tell "Snyk unavailable"
from "introduced critical" (`execution.js:449-475`), which would break the
UNAVAILABLE-plus-waiver path (#145); the policy also has to stay inside the
protocol to be reviewable.

## M1 - How the work is managed (meta/tooling, not feature design)

**Question:** Should this thread manage both the vuln-repo and GateReeve
changes, or should the coordinator thread take the vuln work at the top
level? Also, when should the vuln repo be audited for client references?
**Answer:** "Yes, tell coordinator" (to the proposal below).
**Answered by:** human
**Decision:** This thread owns the design for both repositories, because the
normalized findings JSON couples them. At planning, delivery splits: a
TrentBrown/snyk PR (its own thread, worktree and GateReeve run) and the
GateReeve gate PR. The coordinator tracks both in #150 wave 5, and launches
the vuln implementation thread only after design approval. A read-only audit
of TrentBrown/snyk for client or company references, covering full history
(all commits, branches, tags, PR and issue text, fixtures), runs now through
the coordinator, before any visibility change. History rewrites or a fresh
public repository remain Trent's decision. The coordinator was messaged
2026-11-27.

## D2 - What "introduced" means

**Question:** How does the gate decide the branch introduced a high/critical
vulnerability: (a) dependency-based, (b) rescan the base and head together at
acceptance, or (c) head scan minus the run-start baseline scan?
**Answer:** "(a) Dependency-based (Recommended)"
**Answered by:** human
**Decision:** A head finding blocks only when it is high or critical, its
vulnerable package@version is absent from that manifest's resolved
dependencies at the pinned candidate base, and its vuln id is new for that
package (moving from one vulnerable version to another with the same vuln id
is not a regression). GateReeve decides this from the base/head lockfile
difference, with no extra Snyk test. Severity escalations and newly published
vulnerabilities in dependencies already on the base are the base's problem
and go to follow-ups. Rejected: (c) blames the branch for CVEs published
between run start and acceptance; (b) doubles the test cost.

## D3 - Findings already on the base (#148 not started)

**Question:** #148 (follow-up records) has no design or branch yet. Should
this item (a) wait for #148, (b) report base findings now and let #148 turn
them into follow-ups later, or (c) build a scan-only follow-up record?
**Answer:** "(b) Report now (Recommended)"
**Answered by:** human
**Decision:** The base scan is retained as proof. Its high and critical
findings are listed as "pre-existing" in the gate result and in the PR review
summary, and no decision is required on them. Low and medium base findings
stay only in the retained scan. When #148 lands, it converts the pre-existing
high/critical findings into follow-up records, deduplicated per repository by
manifest + vuln id + package@version, so repeated runs on the same base don't
refile them. This item does not block on #148. Noted for #148: base findings
belong to the repository, not the run.

## D4 - When the gate scans

**Question:** Keep #150's baseline sweep of every base manifest at run start,
or scan only the manifests the candidate touches?
**Answer:** "Touched-only (Recommended)"
**Answered by:** human
**Decision:** Mandatory proof is at acceptance: scan the manifests the
candidate touches (manifest or lockfile changed between pinned base and
head), at the exact candidate head and at the pinned base, in the same
execution. That's 2 x the touched manifests in Snyk tests. A candidate that
touches no manifest or lockfile costs zero tests: the check records "not
applicable", with the reason, and makes no Snyk call. During implementation,
the agent should rescan the touched manifests at head after changing a
manifest or lockfile; this is guidance, not a protocol gate. No run-start
sweep. This departs from #150's wording on purpose: under D2, untouched
manifests cannot introduce anything, and a full sweep every run would exhaust
the free plan. Pre-existing problems in untouched manifests are a
repository-health concern for a possible later scheduled sweep (a candidate
#150 item), not this gate.

## D5 - How the gate is registered

**Question:** Should the scan be its own mandatory gate, or a core-required
check inside the existing `verification` gate?
**Answer:** "Own gate (Recommended)"
**Answered by:** human
**Decision:** A new mandatory, waivable runner gate (working name
`dependency-scan`) in `GATES` (`contracts.js`), due at acceptance. Outcomes:
not applicable (no manifest or lockfile touched), PASS (with a pre-existing
list per D3), FAIL (introduced findings listed), UNAVAILABLE (scanner down,
over quota, unauthenticated or not installed). Waiving it doesn't waive
verification, so an UNAVAILABLE scan can't excuse the tests or skip
verification's identity-coverage rule (`core.js:1143`). The check's command
and args are fixed (roughly `vuln deps gate --json`). The core derives the
manifest list and the base and head from the pinned candidate and passes
them as input, never as args, so the check identity stays stable across
rounds and the agent cannot narrow the scan.

## D6 - Rigor applicability

**Question:** Does the gate apply to light runs as well as full runs?
**Answer:** "Both rigors (Recommended)"
**Answered by:** human
**Decision:** Mandatory at acceptance in both full and light runs. It costs
nothing when no manifest or lockfile is touched. Rejected alternatives: a
tripwire that raises light runs to full, and full runs only.

## D7 - Ecosystems at first

**Question:** Which ecosystems does the gate support at first?
**Answer:** "npm family only (Recommended)"
**Answered by:** human
**Decision:** Supported: `package.json` paired with `package-lock.json`,
`npm-shrinkwrap.json`, `yarn.lock` or `pnpm-lock.yaml`. Other dependency
manifests (Maven, Gradle, pip, Poetry, Go, Cargo, Gemfile and similar) are
recognized. If the candidate touches one, the gate is UNAVAILABLE for that
manifest (waivable), never a silent PASS. A touched `package.json` with no
lockfile is UNAVAILABLE as well, because the resolved versions are unknown.

## D2a - Amendment to D2's mechanism (follows D4)

**Question:** D4 already scans the touched manifests at base and head in the
same execution. Should D2's "introduced" be computed from those two scans
instead of GateReeve parsing lockfiles?
**Answer:** "Yes, compare scans (Recommended)"
**Answered by:** human
**Decision:** Supersedes D2's mechanism; D2's meaning stands. A finding is
introduced when a high or critical (vuln id, package) appears in the head
scan of a touched manifest and is absent from the same-execution base scan of
that manifest (a manifest new on the branch has an empty base). Newly
published CVEs, upgrades that stay inside the same vuln id, and new paths to
a version already present appear in both scans and are not introduced.
GateReeve parses no lockfiles, and adding ecosystems is mostly vuln/Snyk
work. If the base half of the scan fails, the gate is UNAVAILABLE.

## D8 - Suppressions added on the branch

**Question:** A branch can add a `.snyk` ignore for a vulnerability it
introduces. Whose `.snyk` policy decides the verdict: (a) the base's, (b) the
head's with disclosure, or (c) the head's?
**Answer:** "(a) Base policy (Recommended)"
**Answered by:** human
**Decision:** Both the base and head scans use the pinned base's `.snyk`
policy, as tripwire rules are read from the base (`tripwires.js:7-10`). An
ignore added on the branch doesn't change the verdict. The finding still
FAILs, and the gate result shows it as suppressed on the branch, with the
ignore's reason. Shipping it needs a human findings-scoped waiver (#145)
naming that finding. Once merged, the ignore is part of the base and later
runs honour it. This implies an introduced FAIL is waivable only per finding,
and an UNAVAILABLE only by a whole-gate waiver. Under existing rules,
standing, delegated and goal acceptance need a PASS, so a goal run parks on
either.

## D9 - Repository opt-out from sending data to Snyk

**Question:** Some private client repositories may not be allowed to send
their dependency list to Snyk. How does a repository opt out: (a) no opt-out,
per-run waivers; (b) a repository declaration read from the pinned base;
(c) a repository scanner choice now?
**Answer:** "(b) Base-read declaration"
**Answered by:** human
**Decision:** A repository may declare, in a file read from the pinned base
(working name `.gatereeve/dependency-scan.json`), `{"scanner": "none",
"reason": ...}`. The gate then records NOT_APPLICABLE with "scanning declined
by repository policy" and the reason, shown in every PR review summary.
Because it's read from the base, a branch can't opt itself out, and changing
the declaration is a visible change on the integration branch. The field is
named `scanner`, so it can later grow into a scanner choice (for example a
local OSV backend through vuln) without a migration. Only `snyk` (the
default when no file exists) and `none` are valid now. This is a deliberate,
recorded exception to "no configuration weakens a mandatory gate".

## D10 - Free-plan quota

**Question:** How does the gate protect the shared Snyk free-plan allowance:
(a) no local budget, (b) a local monthly budget, (c) no local budget plus
public-repository exemption?
**Answer:** "(c) No budget + public (Recommended)"
**Answered by:** human
**Decision:** No local budget. A quota refusal from Snyk is reported by vuln
as unavailable, so the gate is UNAVAILABLE with the waiver path, as for an
outage. Every gate result records the number of Snyk tests it consumed,
which GateReeve metrics show over time. Public repositories (GateReeve
itself) get registered for the exemption (`snyk monitor` plus the Git remote
URL in the Snyk UI) as a one-time setup under fleet provisioning (#150 wave 5
item 2). This item's verification plan checks empirically that the exemption
holds for the gate's scans: the `isPrivate` field and the Usage counter.
Carried risk: the gate scans manifest copies in a scratch directory, so vuln
passes `--remote-repo-url` from the git remote, and the docs don't say
whether that alone keeps the scan public.

## D11 - Reusing a scan across review rounds

**Question:** When can an earlier scan be reused instead of rescanning a new
candidate head: by identical content within 24 hours, within 7 days, or never
(always rescan)? Pros and cons were discussed: the real cost is quota, not
time (a few seconds to tens of seconds per manifest), and rounds burn quota
in bursts of hours.
**Answer:** "I'm inclined to go with your recommendation here. Does it make
sense to have an override for the 24-hour period that forces a rescan? If
so, let's do that."
**Answered by:** human
**Decision:** A scan is reused when every input is byte-identical (the
touched manifest and lockfile blob ids at base and head, the base `.snyk`,
the D9 repository declaration, and the vuln and scanner versions) and it ran
under 24 hours ago. The window is a fixed protocol constant, not
configurable. A force-rescan override exists: an execution input (not a
check arg, so check identity is unaffected) that skips reuse and scans
fresh. It only makes the gate stricter, so the agent or the human may use it
without recorded authority. The gate result and the PR review summary always
show when the scan ran and whether it was reused.

## D12 - Dev dependencies

**Question:** Should the gate scan `devDependencies` (Snyk skips them by
default)? Trent asked about option (a) plus a command-line override to
exclude them. The agent pushed back: exclusion weakens the gate, letting
the agent narrow its own scan (against D5) and changing what the check
measures between rounds.
**Answer:** "Repo declaration (Recommended)"
**Answered by:** human
**Decision:** Scans include dev dependencies (`--dev`; no extra tests), and
an introduced high or critical in a dev dependency blocks like a production
one. There is no per-run override. A repository can exclude dev dependencies
only through the D9 base-read declaration (`"devDependencies": false` with a
reason, shown in every PR review summary). Individual findings are handled
by human findings-scoped waivers (D8).

## Closing summary

**Answered by:** human ("Done, write design")

**Solid:** D1-D12 above. In short: split responsibilities (vuln scans,
GateReeve decides); a separate mandatory `dependency-scan` gate at acceptance
in both rigors; only touched manifests are scanned, at base and head in one
execution; "introduced" is a high/critical (vuln id, package) absent from the
base scan; pre-existing high/critical findings are reported, and #148 later
turns them into follow-ups; the base `.snyk` and the base repository
declaration decide; npm family first; dev dependencies included; no local
quota budget; reuse of identical scans within 24 hours, with a force-rescan.

**Shaky, to settle from the code in design.md (flagged there for review):**
how a touched `package.json` without a sibling lockfile is handled (GateReeve's
own nested `package.json` files declare no dependencies and have no
lockfile); whether `--remote-repo-url` keeps scratch-directory scans public;
the exact vuln JSON contract and its unavailable reasons; where the
base and head file copies live so the working tree stays clean.

**Unresolved, outside this item:** the full-history audit of TrentBrown/snyk
before it goes public (coordinator); fleet provisioning (#150 wave 5 item 2);
#148 follow-up records; a possible scheduled full-repository sweep.
