# Interview - tb-workflow-release-repin

**Feature start:** 2026-12-07
**Status:** closed 2026-12-07

Design record for #254 (part of #219): a parked Warren workflow cannot move to
a newer GateReeve package, and a redispatch after an upgrade needs a new human
approval although nothing the human approved changed. This is a goal run.
Trent approved it ("Agreed") in reply to the manager thread's recommendation,
and the manager relayed recommended answers to #254's three questions as a
starting direction to test here. The agent answered every question below from
#254, the code at `91cecdcf` (`main`) and #250's retained records.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and
**Reversibility:**.

## Context at interview start

- Branch `tb-workflow-release-repin` at `91cecdcf`, equal to `origin/main`.
- Two open PRs touch the same area and merge first: #255
  (`tb-coordinator-transient-retry`: `github-issues.js`,
  `validation-scope.js`, new `github-read.js`) and #260
  (`tb-finalize-resumed-retry`: `warren-finalize.js`,
  `warren-checkpoint.js`).
- **Package binding today.** `workflowAdmission` hashes the package pin
  `{version, digest}` into `admissionId`. `bindOperator`
  (`warren-operator.js:134`) refuses every operator action unless the host
  configuration's `package` equals `admission.package`. The ledger keeps the
  admission-time package inventory in `lifecycle.verification.package`; the
  controller sends it to the workload as `scope.runtime`; the workload's
  bootstrap (`warren-bootstrap.js:69`) requires `scope.runtime` to match
  `admission.package` and reports its mounted bytes through `runtimePin`;
  `recordRuntimePin` (`warren-lifecycle.js:432`) again compares with
  `admission.package`; delivery (`warren-delivery-host.js:32,143`) compares
  the mounted runtime with `lifecycle.verification.package`.
- **Issue snapshot today.** `github-issues.js:108-110` records
  `{stable, repository, title, body, state, updatedAt}` and hashes it as
  `snapshotId`. `inspectIssuePreparation` (`issue-preparation.js:69`)
  compares the whole recorded record with a fresh retrieval, and admission
  (`warren-admission.js:108-109`) compares the whole live manifest with the
  admitted one, so an `updatedAt` change refuses both.
- **Planning proof today.** `assertPlanningProof` (`planning.js:159`) passes
  only when the proof's `binding` (policy plus digests of `planning.js`,
  `contracts.js`, `rubric-lifecycle.js`) equals the running package's. It is
  called from `issue-preparation.js:27` and `core.js` (approve-spec,
  authorize-implementation, the final milestone guard and milestone checks).
  Every caller first checks that the validated spec and design hashes equal
  the current documents.

## Entries

### 1 — Re-pin, or document "cancel and dispatch again"?

**Question:** Should a host be able to re-pin a parked or ended workflow to a
newer package, or is cancel-and-redispatch the policy?
**Answer:** Re-pin. Cancel-and-redispatch throws away the workflow's retained
checkpoint, park history, continuation allowance and goal progress, and it
needs a new human design and spec approval (entry 8 removes only part of
that). A defect fixed in a later release (#247 in Pilot C) is the main reason
to move a parked workflow, so the fix must be reachable without losing the
run. The move stays explicit and human-authorized, which keeps the
admission's fail-closed package pin meaningful.
**Answered by:** agent
**Options:** (a) explicit host re-pin operation; (b) document
cancel-and-redispatch only; (c) let `bindOperator` accept any newer package
automatically.
**Reversibility:** reversible; a new ledger operation and CLI command, no
format change to existing records.
**Decision:** (a). (c) is refused because the mandate says re-pinning never
happens implicitly.

### 2 — Where does the re-pinned package live?

**Question:** `admissionId` hashes the package. Should a re-pin rewrite the
admission?
**Answer:** No. The admission is immutable: its `admissionId` is bound into
the run store (`warren.bind`), the checkpoint leases and every ledger
operation. A re-pin is a new ledger operation that records the new package
in the lifecycle state, next to the admission, and replaces the current
package verification (`lifecycle.verification.package`, and the native
reviewer qualification, entry 5). The ledger keeps the full history in
`lifecycle.packagePins` (previous pin, new pin, previous inventory digest,
human authority, checkpoint, time of the operation) and in the operation
receipt. One pure function, `effectivePackage(admission, lifecycle)`, returns
the latest re-pinned `{version, digest}` or the admission's.
**Answered by:** agent
**Options:** (a) new lifecycle field plus replaced current verification;
(b) a new admission with a new `admissionId`; (c) a separate table.
**Reversibility:** reversible before any re-pin is recorded on a real host;
after that, the recorded state must stay readable.
**Decision:** (a). (b) would orphan the run store's binding and the
workflow ID mapping; (c) adds a schema change for no gain.

### 3 — Which checks use the effective package?

**Question:** Which comparisons switch from `admission.package` to the
effective package?
**Answer:** All checks that compare the running or mounted package:
`bindOperator`, `recordRuntimePin` and the workload bootstrap's
`scope.runtime` check. Delivery and the controller already read
`lifecycle.verification.package`, which the re-pin replaces. Dispatch
(`admitAndDispatchWarren`) keeps comparing the admission itself: dispatch is
initial only, and a replay with a different package is still refused.
**Answered by:** agent
**Options:** (a) all runtime-package comparisons; (b) only `bindOperator`.
**Reversibility:** reversible.
**Decision:** (a). With (b), the operator would accept the new package but
the workload's runtime pin would refuse it.

### 4 — What does the re-pin require?

**Question:** What must a re-pin bind, and when is it allowed?
**Answer:** A private grant file with exactly `authority` (human-confirmed),
`checkpointId`, `previous` and `package`. `previous` must equal the current
effective pin, `package` must equal the host configuration's pin and differ
from `previous`, and `checkpointId` must equal the retained checkpoint. The
workflow must not be cancelled, must have no active or pending workload, must
have had at least one workload, and must be in phase `workload-ended` or
`parked`. Before writing, the operator observes the installed package against
its archive (the same `observeWarrenPackage` admission uses) and records that
inventory. Same operation ID with the same grant is a replay; with a
different grant it is refused.
**Answered by:** agent
**Options:** allowed phases (a) ended or parked only; (b) also admitted
without a workload; (c) also cancelled.
**Reversibility:** reversible; the allowed set can widen later.
**Decision:** (a), matching #254's question. A cancelled workflow is resumed
first with `warren resume`; a never-dispatched one is dispatched with a new
preparation.

### 5 — Is the native reviewer qualification repeated?

**Question:** Admission also qualifies both native reviewers. Does a re-pin
repeat it?
**Answer:** Yes. The reviewer adapters are code in the package, so a new
package needs a new proof that both providers still run with high reasoning
in isolated contexts. The new qualification must name the same provider
models as the current one, so a re-pin cannot quietly change the reviewer
pair. The new receipts replace `lifecycle.verification.native`.
**Answered by:** agent
**Options:** (a) re-qualify and require the same models; (b) keep the
admission-time qualification; (c) re-qualify and accept new models.
**Reversibility:** reversible.
**Decision:** (a).

### 6 — Does the workload trust the host's re-pin?

**Question:** How does the workload bootstrap learn the new pin?
**Answer:** The controller adds the effective pin to the bootstrap scope it
already serves to the workload (`scope.packagePin`, only when re-pinned).
The bootstrap requires `scope.runtime` to match `scope.packagePin` when
present, otherwise `admission.package`, and still checks the mounted bytes
against the inventory (`observeMountedWarrenRuntime`, unchanged). The host is
already the workload's authority for the admission and scope over its
authenticated lease; this adds no new trust.
**Answered by:** agent
**Options:** (a) scope field; (b) a new transport route.
**Reversibility:** reversible.
**Decision:** (a).

### 7 — Correcting #250's D13

**Question:** Where is #250's D13 recorded, and how is it corrected?
**Answer:** In `docs/issues/tb-live-run-unblock/interview.md` (D13) and
`design.md` (Constraints, "must resume on rc.41 without a migration"). Both
get a dated correction note that names #254, states that the claim was wrong
(`bindOperator` and the bootstrap refuse a newer package) and points to
`gatereeve warren repin`. The original text stays, as the record is
historical. The USER-GUIDE Warren section documents the re-pin.
**Answered by:** agent
**Options:** (a) correction notes; (b) rewrite the entries.
**Reversibility:** reversible.
**Decision:** (a).

### 8 — Issue snapshot `updatedAt`

**Question:** Should the snapshot identity leave out `updatedAt`?
**Answer:** Compare content, not the record. A fresh retrieval matches the
recorded snapshot when `stable`, `repository`, `title`, `body` and `state`
are equal; `updatedAt` is ignored. The retrieval still records `updatedAt`
(it says when the snapshot was taken), and `snapshotId` is unchanged, so
existing preparations keep their identity. `inspectIssuePreparation` then
builds the manifest from the recorded snapshot, not the live one, so the
manifest and `preparationId` stay the same and admission's exact comparison
(`warren-admission.js:108-109`) holds without changing. A title, body or
state change still refuses with the existing message. No change to
`github-issues.js` is needed, which keeps clear of #255.
**Answered by:** agent
**Options:** (a) content comparison in `issue-preparation.js`; (b) drop
`updatedAt` from the snapshot in `github-issues.js`; (c) ignore only
comment-caused changes (needs a timeline read).
**Reversibility:** reversible.
**Decision:** (a). (b) changes every existing `snapshotId` and touches the
file #255 changes; (c) costs an API read and still misses label edits, which
the snapshot does not record either.

### 9 — Refreshing a stale planning proof

**Question:** Should a stale planning-proof binding refresh automatically
when the docs are unchanged, and how?
**Answer:** Yes, in memory, inside `assertPlanningProof`. When the binding
differs, re-run the current validator on the exact validated spec bytes,
with the proof's own `grandfathered` flag. The proof stays valid only if the
bytes are the ones the proof validated (`facts.source` equals their digest),
the re-run passes, and it derives the identical facts (same policy, criteria,
acceptance and warnings). Otherwise it refuses with the existing message, so
a validator or policy change that alters the result still needs
`validate-spec`. Callers already refuse when the spec or design hash
differs from the validated one; that stays. Every caller passes the
validated spec bytes. Nothing new is written, so read-only callers stay
read-only.
**Answered by:** agent
**Options:** (a) in-memory re-validation in `assertPlanningProof` for every
caller; (b) only for issue preparation and admission; (c) write a new
`SPEC_VALIDATED` event automatically.
**Reversibility:** reversible.
**Decision:** (a). The same staleness stops an in-flight run's milestones
after a plugin upgrade, for the same non-reason. (c) would write from read
paths and change the preparation manifest's validation reference.

### 10 — Drop or split anything?

**Question:** Should any of the three parts be dropped or split out?
**Answer:** No. Each part is small and independent, and #254 needs all
three for warren#21's use across releases. They share no code.
**Answered by:** agent
**Options:** (a) one PR; (b) split the re-pin into its own PR.
**Reversibility:** n/a.
**Decision:** (a).

### 11 — Module placement and size

**Question:** Where does the new code go?
**Answer:** A new module `warren-repin.js` holds `effectivePackage` and the
ledger operation (it uses the ledger's existing public `change`), so
`warren-lifecycle.js` and `warren-operator.js` only gain small call-site
edits. The operator function `repinWarrenOperator` sits in
`warren-operator.js` next to `extendWarrenOperator`, and the CLI gains
`gatereeve warren repin`. The new module is listed in
`plugin-src/contracts/workflow-inventory.json` and stays under 200 lines.
**Answered by:** agent
**Options:** (a) new module; (b) add to `warren-lifecycle.js`.
**Reversibility:** reversible.
**Decision:** (a).

### 12 — Pilot C

**Question:** Does this run re-pin the parked Pilot C workflow?
**Answer:** No. The mandate forbids touching Pilot C and any Playpen or
remote host. Tests use local ledgers and stand-in clients.
**Answered by:** agent
**Options:** n/a.
**Reversibility:** n/a.
**Decision:** Local tests only.

## Design review 1 (Codex gpt-6.2-sol, FAIL)

The first independent design review failed with three findings. Entries
13-15 answer them.

### 13 — Downgrades (review D-01, high)

**Question:** The design let a re-pin move to any different package. The
mandate says "newer". Should a re-pin refuse an older or equal version?
**Answer:** Yes. The grant's `package.version` must be strictly newer than
`previous.version` under Semantic Versioning 2.0.0 precedence (numeric
`major.minor.patch`, then pre-release identifiers: a release is newer than
its pre-releases, numeric identifiers compare numerically, `rc.42` is newer
than `rc.40`). A version that does not parse refuses. A rollback stays a
cancel-and-redispatch, which needs the full human approvals.
**Answered by:** agent
**Options:** (a) strictly newer under SemVer precedence; (b) any different
package with human authority.
**Reversibility:** reversible; a later human decision can widen it.
**Decision:** (a). This supersedes entry 4's open downgrade note.

### 14 — Warning-only validator changes (review D-02, medium)

**Question:** Should a release that only rewords a validator warning still
force `validate-spec`?
**Answer:** No. Warnings are diagnostics; nothing downstream gates on them.
The refreshed proof must match the recorded one in the substantive facts:
`policy`, `source`, `acceptance` and `criteria` (every criterion with its
pass, fail and evidence text). `warnings` may differ. A change in any of the
four still refuses, as does a fresh validation that fails.
**Answered by:** agent
**Options:** (a) compare substantive facts only; (b) compare all facts.
**Reversibility:** reversible.
**Decision:** (a). This supersedes entry 9's "identical facts (… warnings)".

### 15 — Delivery constraints in the design (review D-03, medium)

**Question:** Should the design restate the mandate's delivery constraints?
**Answer:** Yes. The design's Constraints section lists them: the PR opens
before boundary review round 1; Verification check arguments stay identical
across rounds; after #255 and #260 merge, `main` is merged in (they change
neighbouring code) and `featureBaseSha` is set to the new merge base; the
work stops at a ready, unmerged PR.
**Answered by:** agent
**Options:** n/a.
**Reversibility:** n/a.
**Decision:** Added to the design.

## Design review 2 (Codex gpt-6.2-sol, FAIL)

The second review repeated D-01 to D-03 because the design edits for entries
13-15 had not been applied (a scripted text replacement failed before the
review started). The design now carries entries 13-15: the strictly-newer
SemVer rule in Chosen shape §1, the substantive-facts comparison in §3, the
delivery constraints under Constraints, and the revised Open risks. No new
decision was needed.
