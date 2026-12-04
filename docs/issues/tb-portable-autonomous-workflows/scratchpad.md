# Decision Scratchpad - tb-portable-autonomous-workflows

**Feature start:** 2026-12-01

Working record for decisions made during this feature's lifetime. Append entries
across delivery branches and sessions; triage at every applicable review
boundary. Each entry records **Answered by:** `human | agent`; agent entries
also record alternatives and **Reversibility:**. Do not use this file to infer
approval or grant authority. Ratified design decisions D1–D19 remain in
[`interview.md`](interview.md) and [`design.md`](design.md).

Stage A is under the human-granted `mandated` authority. The following is implementation decision evidence, not a new authority or specification amendment.

## Coordination — Harvester #32 (Stage B, deferred)

- **Answered by:** agent (informational coordination passed from the originating
  thread at Trent’s request; no new decision or authority).
- **Dependency:** https://github.com/TrentBrown/harvester/issues/32 — Correlate
  Warren run IDs with GateReeve workflows, jobs and attempts.
- P8/R10/R15 and D7/D16 already require durable correlation and retained source/
  evidence. Reconcile the versioned association, retries/continuations, exact
  candidate SHA and execution/gate/delivery outcome distinctions at the Stage B
  boundary; do not implement Harvester work or change the approved spec/plan
  during Stage A. Flag discovered discrepancies to Trent.


## A1 — Local acceptance checkpoint does not perform a second Git merge

- **Answered by:** agent
- **Decision:** Persist `sliceDelivery` on STARTED, with absent legacy field
  meaning hosted. Default new runs to local. `slice.integrate` records a
  qualified current commit on the checked-out feature/integration branch;
  prior accepted head is the next local baseline. It does not move Git refs.
  Preserve the hosted merge/observe path; same-tree altered local SHA requires
  new exact qualification. Scope-specific CI deferral preserves the existing
  hosted/FEATURE instruction contract.
- **Options:** Reuse hosted integration action with a fake PR; add a second
  merge workflow; record an exact already-checked-out candidate checkpoint.
- **Reversibility:** New runs can explicitly select hosted. Retained mode and
  evidence cannot silently change. The checkpoint is immutable audit evidence.

## A2 — Optional reference operations are distinct from acceptance

- **Answered by:** agent
- **Decision:** Expose `slice.read`/CLI show; use an annotated tag per accepted
  checkpoint/repository, with collision verification and no force. Optional
  backup is expressly authorized, non-forced, exact accepted SHA to its own
  feature branch on the GitHub repository identified at checkpoint; do not
  push tags implicitly, release, development, protected or unrelated refs.
- **Options:** Amend commit messages (changes reviewed SHA); use ordinary
  feature pushes with no identity; immutable accepted receipt plus optional
  verified annotated tag and separately authorized backup.
- **Reversibility:** References are optional; existing accepted evidence
  remains even if a tag or backup is not created. Conflicts are refused.

## A3 — Real pilot exposed old reviewer CI instruction

- **Answered by:** agent
- **Observation:** Two native reviewers completed the first controlled local
  slice. Codex FAIL named the old explicit hosted-CI-plan instruction; Claude
  PASS recognized local deferral. Local acceptance correctly refused. The
  first pilot store is retained; this was not a provider or code-verification
  failure.
- **Decision:** Change only the evaluator instruction for core-pinned local
  SLICE and bind that policy into the packet/contract; preserve byte-identical
  hosted/FEATURE instructions. Retain/refuse the old result, rerun the
  controlled pilot and add a focused regression. Do not suppress evidence or
  weaken actual local test coverage.
- **Options:** Add a fabricated CI plan; waive the review; correct the scoped
  reviewer contract. Only the last is compatible with D5/D14.
- **Reversibility:** Hosted mode unchanged; local policy-specific evidence
  must be requalified if the instruction contract changes.

## B1 — Separate the Stage B delivery branch

- **Answered by:** agent.
- **Decision:** Stage A #205 reached exact-head hosted acceptance with no
  merge. Preserve that PR and immutable head; start the conventional sequential
  feature branch `tb-portable-autonomous-workflows-02-warren-integration` from
  `5fcbd45e` for Stage B, retaining the same authoritative feature/run. Stage B
  authority is the explicitly observed human grant after Stage A acceptance.
- **Options:** Change the accepted PR, require an additional human merge, or
  use a dependent topic branch. The latter preserves the accepted boundary
  without implying a release merge.
- **Reversibility:** Branch is local; no published Stage A changes.

## B2 — Preparation needs actual separately retained spec approval

- **Answered by:** agent.
- **Decision:** Add a narrowly scoped, human-only `approve-spec` decision after
  existing `spec.validate`, binding the exact design and spec and optional
  preparation issue snapshot. It does not grant implementation authority.
  Existing human implementation authorization may bind prepared requirements,
  but a preparation cannot reuse decisions made before the issue was linked.
  The GitHub CLI uses the existing supervised planning path and reports a
  manifest of observed objects/events rather than reconstructing authority
  from committed files. Optional plan/issues do not block spec approval.
- **Options:** Require plan/issues early, infer approval from prose, or record
  an explicit spec approval in the existing store. The latter preserves D1/D3.
- **Reversibility:** Additive decision; ordinary non-tracker runs keep existing
  semantics. Manifest does not grant dispatch, an eventual admission must
  independently verify the store and exact Git refs.

## B3 — Actual local Warren runtime persistence/credential feasibility

- **Answered by:** agent (read-only inspection; not a new design grant).
- **Observation:** Playpen's installed Warren v0.19.3 at
  `645517b673b0c6b9766bf7e1c2cebae217f598ee` supports exact baseCommit,
  targetBranch and existingBranch continuation. The local profile offers
  configured read-only paths, private writable HOME/workspace and network
  selection; it does not offer a generic per-workflow durable writable mount.
  Teardown removes HOME/workspace; the observe-only lifecycle bus cannot
  guarantee pre-reap state persistence. Local runtime intentionally removes
  its server API token/URL from agent env. Codex host binary presence is not
  proof of an independent authenticated reviewer inside that sandbox.
- **Decision:** Establish a supported run-scoped durable storage handoff and
  direct dual-provider receipt qualification in a controlled pilot before
  implementing admission/delivery dependent on those capabilities. Do not
  expose broad server credentials or weaken isolation, and do not invent a
  Warren core change before demonstrated need.
- **Options:** Scoped durable endpoint or mount with integrity/acknowledgment,
  unsafe writable host access, best-effort post-reap observation. Only the
  scoped verified option conforms to D7/D9 and R7/R10. A host change or new
  credential grant needs applicable authorization.
- **Reversibility:** Read-only evidence; no changes to Warren or any live
  test project yet. Pending explicit pilot authority in T3 conversation.

## Coordination follow-through — Harvester #32

R10/R15 and D13 remain aligned with [Harvester #32](https://github.com/TrentBrown/harvester/issues/32).
Stage B must preserve a versioned Warren instance/run to GateReeve store/workflow
association, with job/attempt/event/candidate identities and distinct execution,
gate and delivery outcomes. This is a contract dependency only, not a change to
Harvester or a license to infer authority from telemetry.

## B4 — Controlled P5 probe distinguishes runtime from gate qualification

- **Answered by:** agent.
- **Observation:** Trent authorized the dedicated controlled pilot. Private
  protected test repo and separate Warren project registered successfully
  with existing credentials. Two actual no-edit workloads demonstrate that
  the exact GateReeve package and copied pilot-only Node/Codex toolchain can
  be mounted read-only and execute the synthetic test. Codex login status
  is nonzero in the isolated workload. No independent pair receipt.
- **Decision:** Treat this as an admission blocker, not a successful
  preflight, even though Warren reports succeeded. Preserve existing
  isolation and stop at the credential boundary specified by Trent.
  See [controlled preflight evidence](verification/stage-b-preflight.md).
- **Options:** Use a supported narrow approved Codex credential provision;
  expose general host credentials or fall back to a second same-provider
  review (both rejected). No assumption of credential availability.
- **Reversibility:** Only the dedicated pilot environment was changed.
  Both completed runs yielded no PR, baseline remains protected/unmodified.

## B5 — Authentication is solved; nested evaluator isolation blocks admission

- **Answered by:** agent.
- **Observation:** Independently authenticated pilot-specific Codex login.
  Exact read-only credential mount used only for trusted synthetic probes and
  then removed. Both actual native adapters returned validated distinct
  context receipts on the same source pin. Claude PASS, Codex FAIL because
  the native read commands failed with bwrap/namespace errors inside Warren.
  No credential values recorded, no shared host setting change.
- **Decision:** Do not waive the negative result or turn off native
  sandboxing. This proves a concrete compatibility issue in the approved
  inside-workload evaluator arrangement. Record the evidence and seek a
  ratified narrow evaluator isolation design that retains the same contracts
  rather than grant broader privilege.
- **Options:** Compatible independent isolated execution boundary with
  host-held credentials; changing outer/inner sandbox permissions or treating
  structured FAIL as a pass (rejected). No Warren job-level dispatcher.
- **Reversibility:** Credential mount removed, host dedicated login retained.
  Workloads reaped; no product source/PR change.

## B6 — Ratified single-workload methodology with separate native evaluator execution

- **Answered by:** human (Trent: “Yes, I agree. Let's proceed with that approach.”)
- **Decision:** Preserve the one Warren workload for complete GateReeve workflow
  control, but permit a narrow trusted isolated evaluator execution boundary on
  the host when the runtime cannot safely nest native reviewer sandboxing.
  GateReeve owns all evaluator requests, candidate and evidence qualification,
  and remediation; the boundary is not a Warren scheduler or generic job API.
  Keep provider credentials outside the implementation sandbox.
- **Evidence:** [Controlled preflight](verification/stage-b-preflight.md):
  actual distinct native pair PASS in host-side control; actual Warren
  loopback-only fixed source request, two independent PASS receipts validated
  in workload, bad credential/pin denied, identical replay, exact evidence
  retained after reap. This proves feasibility, not the full product contract.
- **Alternatives:** Relax inner/outer sandbox (rejected); externally dispatch
  workflow jobs (Option B remains rejected); narrowly scoped isolated
  evaluator transport using existing native contracts (selected).
- **Reversibility:** Control proof transient, removed mount and stopped process;
  no Warren core change. Product implementation must qualify scoped authority,
  source closure, durable store and recovery; no admission before that.

## B7 — Independently qualified D20 amendment and continuation allowance

- **Answered by:** agent under the existing fixed Stage B mandate; D20 direction
  was human-ratified, actual revised bytes were independently assessed.
- **Decision:** Retain the finite operator-admitted continuation-workload
  allowance (not a cap on productive local review/remediation), count distinct
  admitted continuation runs, never count replay twice, and park on exhaustion
  or non-remediable/repeated no-progress failure. This addresses a blocking
  independent planning finding on bounded continuation. The D20 transport
  denial, source, receipt and replay requirements are explicit rubric work.
- **Evidence:** First independent spec review event
  `sha256:73c7408cbe5660727d71d25bec92591d05a343bac465878b75e5a5b69ff86140`
  FAIL; revised subject
  `sha256:272ee729da675fe0829862e24e36b95aacd4292e9bf2b96882c9bd9b73a74b83`,
  independent review
  `sha256:35016a663cd744129b3b7dc13203e93ae56a1befad2aa6dcf2f3ef0d635a06c4`
  PASS, mandate assessment PASS. Governing amendment and implementation
  authority event `sha256:3dbbe1a79ba41f16e1d7f5454ace3cdef9db6f32a155bbb854dc0c2ca148985b`;
  actual prior approved artifact revisions retained. This is qualification
  of the revised plan, not implementation acceptance.
- **Low follow-ups:** Explicitly cancel/revoke active host evaluator work,
  distinguish substantive retained progress from bookkeeping/heartbeat
  events, preserve validated approval provenance in the run store rather than
  interpreting static document headers as authority. Apply to implementation
  and verification; do not independently claim these checks PASS.

## B8 — Separate durable host lifecycle and authoritative workflow state

- **Answered by:** agent within approved Stage B mandate.
- **Decision:** Host lifecycle SQLite retains workflow admission, immutable
  dispatch intent, active-writer association, finite allowance, cancellation
  and versioned correlation; it cannot confer GateReeve acceptance. Transport
  the existing authoritative SQLite store by coherent backup and verified
  content-addressed closure into an immutable generation, preserving original
  origin, event prefix, private runner comparison material and required retained
  artifacts. Publish by compare-and-swap only for the current authorized writer.
  Do not reconstruct authority from telemetry. A lost dispatch response must
  reconcile actual run identity without a second POST.
- **Evidence:** 20 focused tests passed (lifecycle, API, checkpoint, source,
  GitHub preparation and package parity); plugin lint and validation passed.
  A read-only export/restore of the actual local governing run separately
  verified 175 events, 325 objects and 21 attachments. Host-side relocated
  source test verifies exact retained Git refs and file closure in a separate
  same-common-directory worktree without altering ordinary candidate checks.
- **Boundary:** These are building blocks, not whole-workload qualification.
  Verify actual Warren mount/path identity, connect scoped host transport to
  verified admission and governed runtime, and demonstrate reap/restart and
  exact delivery. Do not infer a rubric pass from local tests.

## B9 — Native reviewer transport uses retained intent, not a remote prompt

- **Answered by:** agent under approved D20 and Stage B mandate.
- **Decision:** GateReeve's actual boundary and planning review preparation
  retain an immutable request intent tied to the baseline, job/attempt,
  exact provider/model, mandate and request digest; the active workload
  can ask only for that intent. The host rebuilds the existing review packet,
  schema, source/evidence view and self-validation launch from the verified
  retained journal and actual project Git common directory. Native adapter
  receipt qualification remains unchanged; provider credentials stay on the
  host, and no arbitrary command, host path, prompt or MCP launch is accepted
  over the transport. Durable begin/result records reconcile exact replay and
  uncertain attempts; revoke the active lease and cancel its native process
  on lifecycle cancellation.
- **Evidence:** Scoped native bridge fixture integration covers exact
  request reconstruction, retained history, self-validation context,
  provider receipts, wrong authorization/digest denial, exact replay and
  active cancellation. Actual native subprocess abort regression passes.
  Prepared workflow bootstrap separately verifies exact approved Git artifacts,
  original run/approval identity and live protected target before activating
  the original human-admitted Goal mandate. Actual product native preflight
  and P8 checkpoint feasibility are documented in verification/stage-b-preflight.md.
- **Boundary:** Full end-to-end real feature delivery is not yet qualified;
  secure source-view transport is intentionally separate from host Git
  authority and release-policy observation.

## B10 — Concrete Warren finalization delivery blocker (unratified)

- **Discovered by:** agent through installed Warren v0.19.3 source inspection.
- **Evidence:** `src/runs/reap/finalize-intent.ts` constructs `push: true`
  unconditionally; `src/runtime/local/finalize.ts` pushes `HEAD:<branch>`
  with the host-minted forge credential. `src/runs/cancel.ts` calls the same
  reap path for a terminal cancellation. `src/runs/reap/pr-open.ts` allows
  auto-open for succeeded runs and some provider-error runs, after the branch
  has already been pushed. `src/runs/pr.ts` resolves a global default-on
  auto-open policy, not a per-dispatch exact GateReeve candidate permission.
- **Impact:** A workload can terminate or be cancelled before any retained
  GateReeve delivery authorization, and the installed host still attempts
  push. Observing or correcting that afterward cannot satisfy AC5's cancellation
  or AC6's reviewed exact-commit precondition. The controller cannot veto a
  reap-time push via the current observer/HTTP surfaces. A global config
  change would impact unrelated workloads and is outside the approved pilot.
- **Recommendation (requires Trent's decision):** add a narrowly scoped,
  opt-in Warren run delivery gate with exact candidate/target authorization,
  default-deny until qualified/cancelled, preserve normal Warren behavior.
  Study and implement only in a separate Warren branch if authorized; no
  deployment onto the shared Playpen service without separate permission.
  Do not dispatch substantive controlled feature workloads until the delivery
  guarantee exists. No Warren code/config change was made.

## B11 — Ratified generic Warren prerequisite, separate repository

- **Answered by:** Trent, 2026-12-02.
- **Decision:** Proceed with the two narrow Warren-side prerequisites as
  reusable capabilities, not GateReeve-specific changes: opt-in governed Git
  delivery with explicit exact-candidate authorization; separation of runtime
  credential/configuration material from application source. Keep ordinary
  Warren behavior compatible.
- **Authority boundary:** Separate Warren branch/worktree; no shared Playpen
  deployment or configuration modification, no credential exposure, no
  autonomous merge. GateReeve remains the owner of Stage B workflow
  qualification and controlled pilot. A separate T3 laptop thread was
  established using Claude Opus 5.5, high effort, to implement and qualify the
  Warren contract and report the exact interface and evidence. The integration
  thread will reconcile that contract before a real substantive workload.

## B12 — Merge independently qualified Stage A while Warren work proceeds

[ ] **Promote**

- **Answered by:** human (Trent: "Yes, I authorize the merge. Let's proceed with that approach.")
- **Trigger:** Independently qualified Stage A can ship without the separate
  Warren delivery/workspace prerequisite.
- **Decision:** Merge only PR #205's exact reviewed head, retain its Git
  ancestry, and merge the observed main into the Stage B topic (never the
  reverse). Do not merge or deploy Stage B. Confidence HIGH; blast radius is
  Stage A delivery and the dependent Stage B baseline.
- **Evidence:** See [Stage A merge observation](verification/stage-a-review.md#stage-a-release-branch-merge-2026-12-02).
  Main merge `fbc76f513349ed672684d929056301053d51d11d`; dependent topic merge
  `5495de31527adced53de6ba78128957797f923c0`. Historical acceptance and
  publication remain retained. The current Stage B governing run is not the
  Stage A review candidate; no synthetic Stage B acceptance/merge event was
  recorded.

## B13 — Consume Warren's governed-delivery contract, pending upstream qualification

[ ] **Promote**

- **Answered by:** agent, within ratified B11/Stage B scope.
- **Trigger:** Separate Warren implementation report, on independently
  reviewed local head `4edaca6a8d426f3d849e37900a5dd92510c52284`,
  [Warren PR #3](https://github.com/TrentBrown/warren/pull/3) (open, unmerged).
- **Decision:** GateReeve will use Warren's generic opt-in governed delivery
  mode, not the historical standard reap. Submit an exact commit, topic
  branch, explicit PR choice and observed remote lease while the agent is
  live. Use the same target branch plus exact base commit for a continuation,
  not `existingBranch`, which the governed contract rejects. Preserve
  delivery outcomes and drift evidence distinctly from workflow acceptance.
- **Evidence:** The Warren worktree at the reported exact head contains
  `docs/design/governed-delivery.md` and its typed API/authorization/receipt
  contract. The separate agent reported both independent reviews PASS and
  8,062 local tests passing, but hosted Actions are not yet enabled on the
  fork and the PR is not merged. GateReeve-side unit tests cover opt-in
  dispatch, exact authorization/revocation, explicit remote leases, replay
  identity, and terminal delivery observations.
- **Safety boundary:** No substantive dispatch can be admitted until the
  active deployed runtime is positively verified to implement governed
  delivery. An older server must not silently accept an unknown request
  field and push HEAD. Asked the Warren thread for a read-only capability
  discovery contract or exact installed-build verification path. Do not
  infer capability from a version string alone or test it by dispatching a
  run. Shared Playpen deployment requires separate human authorization;
  the local upstream report does not confer it or satisfy the real pilot.

### B13 follow-up — fail closed before any governed dispatch

Warren confirmed that both the installed old build and the reviewed branch
report version 0.19.3; its current read-only route-existence observation is
not an affirmative runtime capability field. GateReeve now requires a
positive operator `GET /instance` `capabilities.governedDelivery === true`
both during admission and immediately before dispatch, and checks the
created-run mode before continuing. A missing/false field (even the same
version) refuses the POST; no fallback to a write probe. The proposed
upstream read-only capability projection is pending Trent's approval in
the Warren thread; no deployment or dispatch until the qualified installed
build actually supplies the evidence. Seven focused admission/API tests
passed.

### B13 ratification — affirmative capability discovery

**Answered by:** Trent: "Yes, I approve that approach. Please proceed."
The separate Warren thread has authority to add and qualify the narrow
read-only capability advertisement on the operator instance surface,
reflecting the actual boot-resolved runtime. GateReeve's existing fail-closed
client requirement remains unchanged. This approval does not include
Warren PR merge, shared Playpen deployment, or substantive pilot dispatch.

### B13 upstream qualification update

Warren PR #3 now advertises the approved read-only runtime capability at
`d9db490a526b816ee4f19c277dc9326912446d5c`. The independent upstream agent
reported 12/12 local gates, 8,080 tests and paired boundary review PASS,
and the exact instance implementation/tests were inspected. The operator
projection returns the boot-resolved provider's affirmative boolean; the
spectator projection omits it. The installed version string is unchanged.
This satisfies the interface dependency in source, **not deployed runtime
qualification**: hosted CI remains blocked by disabled Actions on the fork;
the PR is unmerged and Playpen is unchanged. No real pilot dispatch is
authorized against the old runtime.

The unchanged Stage B planning inputs were revalidated using the installed
GateReeve rc.38 adapter (the former rc.36 installation is gone):
`sha256:3a85783f7f9c3d0cda9317c7b9a370a4415aa9d074ae52dccae52f582a75654b`.
The implementation milestone check returned allowed with no missing
requirements. This is a validation refresh, not amended scope or authority.

## B14 — Bind the retained local handoff to actual host-native review proof

[ ] **Promote**

- **Answered by:** agent, within D20/P9 and the Stage B mandate.
- **Trigger:** A workload-owned journal's completed gate and
  `WARREN_DELIVERY_READY` projection alone must not grant the host Git effect.
- **Decision:** Apply the same canonical verdict contract on the host against
  its independently reconstructed frozen packet, retain that qualification
  privately alongside the native receipt/output, and require matching
  canonical verdict content for a completed job of the current candidate.
  Locate the native receipt via the retained historical workload association,
  not a caller path or the current run's name. No change to the normal
  workload review response or malformed-verdict repair.
- **Host proof:** Require the latest authoritative generation and active
  writer; current full-rigor FEATURE handoff under the admitted Goal
  mandate, exact retained Git source/target/base and protection observation;
  all required core/runner evidence present; distinct qualified Codex and
  Claude Code native results assessed against the exact local Verification;
  any residual-risk adjudication retained for that pair and grant. An
  intervening journal event, pending job, candidate change/cancellation,
  missing prior qualification, incompatible receipt, or source mismatch
  blocks the proof. This proof alone performs no push, PR creation,
  acceptance, or authorization. Live protection/remote lease and controlled
  host authorization/exit and final CI reconciliation remain P9 work.
- **Evidence:** Local actual SQLite/checkpoint, Git and scoped HTTP
  transports using fixture native adapter responses, committed substantive
  candidate and paired core boundary review: positive exact-handoff proof;
  wrong candidate/gate, altered host verdict, wrong source alias, intervening
  job and cancel rejected. All 20 Warren focused regression tests passed;
  CLI and Desktop protocol staging and plugin inventory lint passed.
  This is not the real two-provider protected repository pilot.

## B15 — Private per-run Git source binding on upgraded Warren

[ ] **Promote**

- **Answered by:** agent, within D20/P9 and the approved Stage B mandate.
- **Trigger:** The authorized deployed Warren build now uses a private Git
  directory per local run. The first real managed review probe retained
  candidate evidence but refused to reconstruct review source against the
  shared project clone; neither evaluator launched. See Stage B preflight.
- **Decision:** Resolve the actual host source only from the trusted configured
  local runtime root and operator-observed active Warren run/sandbox
  association. Require exact project, branch/target, real paths, private Git
  common dir and normalized remote before passing the repository to the
  existing exact relocated-source proof. Do not accept a workload-selected
  path, weaken source checks, or grant access to another run's Git directory.
  Retention of source objects/refs through reap and cross-workload historical
  review still needs explicit actual qualification.
- **Delivery race:** Persist an exact host-qualified delivery intent before
  the operator authorization; freeze checkpoint mutation at that generation.
  The acknowledgement must bind the live associated Warren run and exact
  authorization; cancellation suppresses acknowledgement. Terminal delivery
  is a separate observation, not acceptance. The remote lease is the pinned
  preparation head or last successfully delivered head, and a continuation
  cannot request a second PR. The live host coordinator and workload exit
  handshake remain P9 work.

### B15 follow-up — retain source before reap and bind live authorization

The actual two-provider scoped transport now passes after correcting the
strict supplemental provider schema (see Stage B preflight). On the upgraded
private-Gitdir runtime, retaining SQLite alone is insufficient. The host
retains a self-contained, exact-ref Git bundle under the private logical
workflow/candidate identity before acknowledging any actual admitted
candidate checkpoint. It verifies all three pins, no external bundle
prerequisites and digest; ordinary source checks are unchanged. An exact
bundle manifest rides in the authoritative checkpoint metadata. The live
host authorization routine observes the exact run, project, release branch
protection/base, remote topic lease and complete topic PR inventory,
checks ancestry and the retained source archive, then freezes and reserves
the exact handoff. A dropped authorization response leaves a durable
pending intent; reconciliation reads Warren's result, never reposts it.
The workload only obtains a scoped acknowledgement. Terminal delivery
remains separately observed, not acceptance. The initial and continuation
workload source restore and final host PR/CI qualification are still needed
before substantive pilot delivery. Twenty-six scoped regression tests
passed (including host source archive and exact delivery receipt tests).

### B16 — Restore the original source and workspace policy, not a guessed alias

The new Warren runtime reaps the original private Gitdirs, so previous
candidate refs must be restored into the next observed private Gitdir from
their exact host archive. The old journal/ref identity is unchanged; only
a scoped, host-proven pin binding (original common directory, exact
commit/ref/path/format, new common directory and archive digest) qualifies
historical source checks. Ordinary T3/non-Warren source identity stays strict.
The host controller verifies the stable admitted repository, exact release
protection/base/topic lease, project exclusivity and capability before one
whole-workflow dispatch; lost responses are reconciled, not blindly reposted.
It provisions only scoped checkpoint/review leases, uses the host source
archive and corrected normalized workspace policy, and waits for the actual
local handoff then independently observes/authorizes the pin. GateReeve's
local ignored workspace configuration is not part of the prepared Git tree,
so actual admission retains its normalized single-repository configuration
and bootstrap reconstructs it only when missing; a conflicting configuration
is rejected. The pilot preparation CLI also now handles the actual
unconfigured legacy root's empty branch fields by observing origin HEAD
before starting the isolated feature worktree. No change to user Git
protection, no synthetic pilot approval, and no new delivery effect.

### B17 — Discover admitted evaluator capabilities without disclosing leases
The first actual issue workload correctly stopped at independent planning
qualification: its fixed prompt omitted the public model descriptors from
the host's verified provider receipts. For the one authorized remediation,
the operator disclosed only the provider/model/high-reasoning triples from
the same host adapters, preserving the pinned package and mandate. Exact
planning file text was retained from the first workload's normalized event,
not the unqualified Git commit; recovery supplied those files read-only.
For subsequent product dispatches, derive public descriptors from the
verified native admission receipts; include the retained continuation
remedy in the fixed host bootstrap. Do not reveal review lease tokens or
license credential material. Both model identities remain required.

### B18 — Admission must identify known human-only code-health blockers

Pilot A's sole continuation passed independent planning and raw paired
slice review and implemented subtraction, but existing code-health
policy correctly blocked slice integration, and no delivery occurred.
A missing committed code-health configuration/required vendored plugin
is detectable from the immutable preparation commit before dispatch.
Reject it during admission if the authoritative run requires code health;
respect only the existing recorded human opt-out, never an issue field or
agent waiver. This is a necessary prerequisite, not proof of sensor/tool
availability or future code-health success. Do not turn a pilot preflight
failure into a blanket production opt-out or silently grant extra
continuations. The exact candidate bundle, review evidence and terminal
receipts survived reap with zero accepted slices. The final hosted-CI
qualification and publication path and remaining required pilot cases
are still open.

### B19 — Human reauthorization extends the same retained workflow
AC5/D13 explicitly allow a new observed human grant to extend the finite
continuation allowance. Trent authorized one additional continuation of
Pilot A and a pilot-only code-health opt-out, not another pilot. The host
ledger retains the immutable original admission and append-only explicit
grant, bound to the exact existing allowance and checkpoint. No active,
ambiguous, cancelled, differently blocked or stale grant can reopen work;
operation replay cannot add capacity. Before exposing workload leases the
trusted host records the authorized code-health decision through the
existing core against a verified copy of the retained store and atomically
publishes the extended journal through the current writer/generation CAS.
No agent impersonates the human; every other gate and original mandate
remain in force. The immutable original workload package remains pinned.

### B20 — Final qualification after reap uses the existing core

Warren delivery freezes the local qualified FEATURE candidate, not final
acceptance. On the actual Pilot A, the trusted host verified reaped delivery,
exact open PR, protected target and observed hosted attempt; mapped the
independently assessed CI plan. It reconstructed exact source from retained
bundles under a private host pathname. A host-only nonserialized relocation
capability accepts only those exact archived candidates and preserves
repository policy; only runner inputs transitively consumed by the frozen
qualified local handoff keep the original workload environment observation.
Fresh CI verification still checks its own current host environment
and the existing core's CI coverage/receipt contract. Host checkpoint
publication is CAS-guarded, terminal-delivery-bound, immutable-prefix
retention of CI/acceptance/ready events, not a new workflow or authority
from telemetry. The real core recorded acceptance and published the
current review summary; the installed old gh failed on retired Projects
classic, so the host uses only a narrow exact-PR REST body patch through
the existing publication/readback contract. No broader GitHub write or
merge authority. Pilot A reached actual ready-pr; failed-CI remediation
and cancellation cases remain.

### B21 — Operator lifecycle and CI continuation are distinct from dispatch

The same Stage B branch now exposes explicit prepared-issue dispatch,
read-only status, bounded coordination, exact observed CI continuation,
finalization and cancellation. Host config and grant are private canonical
files; the operator token and model homes are never mounted. No competing
controller/automatic stale-lock deletion. Cancellation latches first, then
reconciles the exact active or ambiguous pending dispatch without another
POST. CI continuation must bind the retained actual completed failing
attempt and a concrete, independently reassessed change; it cannot deliver
the same unchanged head or a second PR. The first automatic remedy policy
is deliberately narrow (exact workflow, failed job and failed step under
observed human authority); unknown failures remain blocked rather than
requesting a generic fixer. Lifecycle status reports durable recorded
readiness separately from fresh live acceptance. Pilot A's qualified PR
is preserved as evidence; another synthetic issue/topic in the same test
repository and existing Warren project exercises the separate failure
condition without creating another GateReeve branch or environment.

### B22 — Host default follow-ups preserve existing policy

The post-delivery host now invokes the existing followup.decide operation
for applicable policy defaults, using a same-repository issue transport
that accepts only the existing deduplication marker and exact issue
search/create shape. It records the original policy-default decision in
the same retained journal and PR backlink. High findings without a
default or unavailable evidence remain blockers. Scoped fixture tests
prove duplicate retry reuse and rejection of other-repository or
unmarked issue effects. No arbitrary issue or merge access is granted
to a workload.

### B23 — Hosted remediation evidence is a trusted review input

Pilot B's actual first reviewed head was delivered, its named hosted
marker step failed, and the CLI automatically dispatched its sole
authorized continuation. Both independent reviewers correctly refused
a marker-present candidate without the host failure/association record
and the explicit nested required CI plan. The live pinned package had no
typed host evidence packet field. The host supplied the exact canonical
observed receipt as a factual review-support supplement; no code or gate
was altered. The new product retrieves non-secret exact continuation
evidence from the authenticated writer-scoped checkpoint transport,
binds it into the prepared review input and packet, and has the trusted
host verify it against the ledger before native evaluation. A FEATURE
with hosted CI cannot launch managed verification without the explicitly
nested reviewed job plan. Reconstructed post-reap source retains exact
captured lifecycle support even if not committed; contradictory support
or unrecognized paths fail closed. A narrow same-tree replay supports an
actual tracked-file existence receipt via the fixed system test executable
and no application code, shell, network or arbitrary host path; other
uncovered proofs remain blocked. No weakening of core CI qualification.

### B24 — Validate refreshed release-target ancestry before delivery

An independently reviewed refreshed target may differ from the immutable
original feature base. Host delivery re-observes current protected target,
requires inclusion in the exact reviewed head and actual Git ancestry of
both the original and prior delivered target, rejects development-sink
direction, and retains the original and refreshed SHA binding. Target
rewrites, unintegrated target, or unavailable source remain blockers.
Initial admission still refuses pre-dispatch target drift. Review and
final hosted CI bind the refreshed exact candidate; original feature
identity and mandate remain unchanged.

### B25 — Actual pilot qualification and preserved historical coverage

The last expressly authorized Pilot B continuation reused the same immutable
old package and protected topic/PR #5. Actual CI 47023844525/1 failed at the
staged readiness marker on 59805784; the first automatic continuation was
withheld (exact-candidate stale dependency scan) despite paired PASS. The
one additional human-approved workload run_pywydbhaz0dk restored archived
b263f056, fresh exact verification and dependency scan, and independently
qualified a new Codex + Claude Code pair. Host delivery updated that same PR
and actual CI 47142992989/1 passed. The finalizer initially refused uncovered
prior behavior; the former pair had actually assessed the same exact-head
absolute Node command. Product host-only correction authenticates both
historical native verdicts against the host record, requires identical
head/target/content and common consumed passing Verification, and preserves
only that old runner environment for ordinary core qualification. No proof
waiver or new workload. Actual GOAL_READY b86f7937, final checkpoint 37bf616a,
137 core events, 132 correlation rows, 4 source archives. Pilot A actual
ready-pr #2 (two accepted local slices, both reviewers, CI 47015965214/1);
actual cancel run_pnsrs9jn62mr left protected target and topic unchanged, no PR.
All private pilot runs ended, no merge, pilot-only project configuration
restored. Retained actual audit export (private, no raw provider trace in
product PR), digest sha256:4bd9f547931e65576daf8cce61c90e743c12195fb31cd961a837d688e82455af;
local Verification independently checks canonical event chain, retained
object SHA/length, native receipts and output digests, reviewed exact-head
handoff, hosted CI qualification, workflow acceptance, same-PR identity and
cancellation. No external evaluator or acceptance authority created by export.
See verification/stage-b-preflight.md for full chronology, corrections/caveats.

### B26 — Blocked draft handback and exact verification fixture

If a meaningful and already authorized exact delivery is blocked, the trusted
coordinator may mark only that exact PR as draft and insert a bounded marked
blocker section, preserving unrelated description, verifying current source
and lifecycle before/after, and retaining an observation receipt. No new PR,
push, ready or merge. If there is no current exact authorized delivery,
report failure without fabricating another PR. Clear the old marked section
only during actual qualified final acceptance. The real private pilot withheld
the unqualified head, and the draft path's controlled tests cover scope,
idempotence and mismatch refusal. Local exact Stage B tests, native protocol
resource projections, Python and plugin checks passed. One combined verification
run exposed a fixture deadline during cancellation replay under concurrent
source checkpoint/reconstruction; the fixture now allows 30s rather than 5s
to reach its deliberately blocked evaluator. No runtime deadline/policy changed.
Full laptop CLI/desktop suites showed pre-existing platform limitations in
Linux-only process-descendant fixture and macOS watcher timing; hosted
Linux/container and Desktop contract/runtime/package checks are planned and
mandatory before feature acceptance.

### B27 — Round-one independent review: real recovery and exact CI inventory

Both independent FEATURE reviewers found substantive product-path gaps after
the real pilots. Added explicit same-workflow warren continue for a
reconciled ended undelivered workload, exact finite human extend, ordinary
fast-forward continue-target, definitive HTTP 400/verified absence
reconciliation, and explicit dead-controller stale-lease recovery without
deleting retained evidence or killing processes. Recurrence uses a stable
failed-job/step failure class and semantic retained progress rather than
distinct CI attempt/head identity; exact observed failure remains bound.
A target advance after delivery no longer silently dead-ends: observe the
old exact delivered PR and live protection, verify GitHub ancestry, retain
the target-drift fact and consume a bounded same-workflow continuation.
Non-forward or development-sink refresh remains blocked. Full exact-head
hosted inventory includes Actions runs, check runs and commit statuses;
required jobs can span workflows, unrelated red or pending checks prevent
readiness, and finalization freshly reobserves before acceptance/publication.
No additional PR or merge is permitted. The durable status includes the
last delivered PR and blocker, and a failed continuation can mark the
previous authorized exact delivered PR as draft without implying the newer
withheld candidate arrived. A timeout/unavailable check handback records
unmet gates; no prior authorized delivery means no PR write.

R7: host records the actual pinned archive member digests and workload
bootstrap rechecks the package root, toolchain and every packed file
against that authenticated inventory, retaining the scoped actual
runtime pin before any current delivery. Existing Pilot A/B package
digests and actual mounted-path bootstrap event identities were recovered
from the host (A event 417, B event 984, cancellation 963; version 0.1.0).
Original pilots predate the new per-file runtime attestation; this is
explicitly controlled-test qualification of the new guard, not a claim
it already ran in the old pinned package.

R16: actual archived local Stage A slice ready-to-integration times
67.635s and 65.351s, zero hosted runs; actual hosted Stage A SLICE PR #205
CI 46830853324 attempts 1 and 2, 13 required jobs, observed job span
1726s, ready-to-acceptance 8758.355s including review/retry/authorization.
Pilot A observed total active Warren time 876.896s, two local slices
3849.774s (including recovery/human wait) and 153.107s, zero hosted
slice runs, one final hosted run, first start to ready 4884.363s.
Pilot B total active Warren time 2115.341s across three workloads,
two final hosted runs (one red, one green), first start to ready
46871.376s including overnight human authorization pause.
Cancellation active 16.3s, zero CI. This is an observational comparison
across distinct workload scopes, not a controlled causal speedup claim.
The private exact receipt checks emit these times, CI counts, runtime
mount events and digests separately from human elapsed time. No new
live workload or credential mutation.

### B28 — Concurrent SQLite sidecar disappearance, no relaxation of safety

The expanded actual 62-suite verification observed 594 passing tests, 14
platform skips and one failing concurrent linked-worktree store case:
"Unsafe workflow database sidecar". The exact case passed immediately
in isolation. SQLite may remove a just-closed WAL/SHM concurrently with
lstat on this host. The zero-link regular inode case now requires bounded
re-observation of the named sidecar (gone or safe new regular single-link
file); never opens a stale inode. Symlinks, nonfiles and multiple links still
refuse; repeated disappearance reports a retryable concurrent update and
writes nothing. This directly addresses the R10 concurrent durability test,
not a waiver or unrelated dependency policy change.

### Stage B second independent review — remediation and remaining qualification

Both independent reviewers rejected `15958cd4` (paired event
`sha256:2e30703b4c3cf9eeb5b2ab9a84dde195524b1fccbce9a19a0d050201deced154`).
Supported gaps: missing replacement/changed-module test suites, no live
runtime per-file attestation, stale explicit CI attempt, conflicting pending
remedy, and a pre-Goal startup interruption that cannot bootstrap. The
continuation now requalifies only the exact original approved preparation
when the Goal dial has not yet been written; unchanged retained checkpoint
manifests require no publication across writers. Explicit pending replay
must bind the original remedy and failure kind, and explicit CI continuation
checks the complete current inventory before reservation. New fixtures cover
pre/post-Goal recovery, ambiguous response/conflicting retry, durable
handback/status, and stale/pending/wrong-head CI. Fifteen focused tests PASS.

The original dependency scan FAIL on unchanged protected-main development
tooling is preserved. Trent approved a findings-scoped waiver for the four
named findings only; decision event
`sha256:8ce5fd257eb71a241046e046a3a8c553e954e5dcf7414145839875a4fb082820`.
Separate remediation remains necessary; no policy or manifest changed.
Trent also explicitly authorized one minimal non-delivering runtime
attestation preflight on the existing isolated pilot project ("I authorize
another pre-flight. Proceed when ready."). No new feature, PR, continuation,
provider credential or shared infrastructure is authorized. Prior pilot
workflows and source pins must remain intact.

### Stage B third independent review and focused remediation

Paired review on `26d4e5c1` returned FAIL, event
`sha256:4f26f873bcaa3502ed365ead2f3945fead961a143cca71157e0602876c436b9c`.
Both confirmed earlier fixes and live runtime proof. The coordinator reused
a previously exhausted reservation ID when the human later extended the
allowance. Bind automatic target and CI reservation identity to the finite
current allowance (unchanged for ambiguous replay, distinct after an exact
human grant). Real lifecycle-ledger tests exercise both positive dispatch
paths after an extension, exact prior PR draft/handback after a withheld
continuation, blocked unavailable/pending CI, an unrelated failure, full
inventory re-observation and finalization only on qualifying CI. They use
controlled external adapters, not mocked ledger transitions. Focused 32/32
tests passed; clean-checkout/hierarchical help and small-fixes 9/9 passed.
The previously macOS-incompatible native process-runner suite was run in
the local Linux Docker container (image `sha256:01248b15f11c3dd5fc71a4385a2891401ecf74ea960dd61fa39e801c5ea863dc`,
network none, read-only checkout, no credentials): 15 passed, four live
systemd-inhibitor cases skipped because the container has no real system
lock, zero failed. Full hosted Linux coverage is still required.
No new Warren workload/host change; live runtime attestation at
`d6c0f2de` exercises the unchanged runtime measurement mechanism, while
the later changes are only host orchestration, tests and documentation.

Current exact preceding Verification 13/13 PASS
`sha256:b22a6c521905f6276c64339ca3feb71843f7832dbf7b3d3492d7104b92283841`
(685 CLI passed / 14 skipped, macOS package 14 passed).
The four actual protected-main dev-tooling findings remain unchanged,
waiver event `sha256:90c693051c432d93fd108352349bb7c4f6786ec4853d94b9d4e2bdf634161271`
on that candidate; all other independent review, verification and hosted
CI requirements remain mandatory.

### Stage B fourth independent review — precise automatic-CI recovery

Review pair on `0356e017`: Claude PASS; Codex FAIL (R13, R14), event
`sha256:28dd42a57edbed5e270d2e3da32e66d9eb2c26d8e03041a54595a8a55140c0c0`.
Both confirmed the preceding allowance-extension, coverage and runtime
findings resolved. Actual gaps: a partial match of several failing jobs or
steps could trigger the narrow pre-approved automatic remedy, and a later
stale/unavailable CI observation could escape without durable handback.
Require one exactly matching failed job and one failed step, no other
unapproved failed job/step/check/status, exact check-run ID (not name),
and revalidate the complete current failure policy before automatic reserve.
If the inventory changes, reobserve within the bounded window; if unavailable,
retain exact blocker and previous authorized PR draft. A lost dispatch
response names the actual pending request and does not redispatch (also fixes
Claude's low pending-status observation for CI and target paths).
Direct real-ledger regression tests exercise the multiple failed jobs/steps,
same-name different ID, new unrelated late failure, rerun-to-green,
late observation outage, and ambiguous CI/target POST cases. The two
additional adjacent UI/hosted-check suites also passed: 64 total focused
tests PASS. No new Warren workloads.

Prior exact full Verification `sha256:62704d1d19cd2744e9c8a90c48e8224b3a163c9a62c7097554686d53651e8ec4`
was 14/14 receipts PASS (699 CLI, 14 desktop package, 15 Linux process tests,
zero failures). Same unchanged-main four-finding waiver retained on the
prior head `sha256:d7f896460bf5c2dea652d58a153fee1c410d4b0b139640320a35bd311605f530`.
No change to dependencies or review policy.

### Stage B round-six cancellation remediation

Trent authorized round six following independent review event
`sha256:901540dfa37566e4ea2bd00d3b8c7f3b3c74ddf55aab42062fda3704178b81d0`.
The real operator/API now durably distinguishes an explicitly unsent
reservation from the one submission claimed immediately before POST.
Cancellation clears only an explicitly unsent reservation; claimed or
legacy ambiguous submissions remain for exact reconciliation. Concurrent
same-request reservation replay does not send another POST. A response
associated after the cancellation latch triggers immediate revocation and
cancellation; coordinate also reconciles a cancelled pending/active
identity rather than just returning cancelled. Exact ledger/API regressions
cover cancellation during capability observation, reserve-before-POST,
response-after-cancellation and concurrent same-request dispatch.
48 focused tests PASS, zero failures. No actual Warren workload dispatched.

The other high finding (required code-health finalization) remains open.
Existing code-health design calls for a same-tree wrapper rerun in final
Verification. The host finalizer currently admits only safe file checks;
arbitrary project sensor execution on the credentialed operator host is not
authorized. An exact independently reviewed retained code-health receipt
would require an explicit narrow policy decision to reuse it across the
Warren delivery/CI boundary, rather than falsely label it a rerun. A true
isolated post-reap rerun needs a qualified executor/toolchain. Do not bypass
or opt out of code health, and do not run another Warren workload.

### Stage B round-six default code-health remediation (approved)

Trent explicitly approved the proposed narrow policy amendment: "Yes, I
approve. Let's proceed with that approach." The decision is recorded in
decisions.md, the earlier code-health AC5 documentation is amended narrowly,
and ordinary same-tree rerun semantics stay intact.

The Warren host finalizer now derives a retained-code-health descriptor only
from the exact qualified local FEATURE handoff and both reviews' identical
consumption of the original PASS Verification. It checks the actual wrapper
receipt, exact evaluated source, baseline, approval list and PASS stdout.
The final hosted Verification carries an explicit reference to that retained
proof, not a copied or synthesized execution receipt; core currentResult,
CI qualification, authoritative final checkpoint closure and provenance
bind the original execution. No project code runs on the host. Unmapped
untrusted checks remain refused; no CI mapping based on a code-health job
name. All hosted CI checks remain mandatory. The controlled positive fixture
runs the real wrapper with fixture sensors, paired controlled reviewers and
actual core final Verification; verifies no final host commands and outcome
PASS for code health plus CI qualification. It also refuses changed candidate,
changed approvals, failed handoff, and mismatched host reference. No new
Warren workload, provider or shared host change.

Both high findings from the fifth-round extended review are now addressed
in source, pending full exact-candidate verification and independent review.

### Stage B round-six review: bounded regression remediation

Actual pair on 9bd8abdb, event
`sha256:5b9ec4e36a9b4b677e580139c07e30faa9ad1643f3d9823023f57b4b03b7beb5`:
Claude PASS, Codex FAIL on three medium regression findings. Both confirmed
both previous HIGH findings fixed. The authorized round-six human
continuation is retained as event
`sha256:92aaf48c9ab6f088ab3ce09656a30b248ccd1f0cdc37f984245549b50dfe0e17`.

- An explicitly known-unsent reservation now recovers the *same* request
  after capability/source recovery, without consuming allowance until
  observed dispatch. Atomic submit claim still permits only one POST;
  claimed or legacy ambiguity stays observe-only. Explicit human cancel
  and resume creates a new automatic-request epoch, without making a
  discarded reservation look sent.
- An historical GOAL_READY record cannot veto a new exact durable observed
  handback. Current draft/body refresh requires the actual latest stopped
  run/checkpoint/blockers, preserves historical readiness, and never
  implies a newer withheld head was delivered. Recurring A/B/A handbacks
  update the retained status and draft rather than stale operation replay.
- The actual retained-code-health core fixture now additionally publishes
  the real content-addressed final Verification into a real immutable
  host checkpoint through the actual governed-delivery lifecycle ledger;
  a mismatched retained reference is rejected without advancing authority.
  Actual controlled fixture; no new live pilot or host command.

55 focused Warren tests passed before the final recurring handback test,
which separately passed; the complete extended code-health checkpoint
fixture passed including negative publication. Full exact verification and
fresh paired review still required.

### Stage B round-seven review: exact-trigger and readiness recovery

On b3c0c88d, the actual native pair
(`sha256:dd4f11692b09ba0fa4322483a6ce533a83273c00768921e2a82748e034048719`)
confirmed the prior three repairs. Claude PASS; Codex FAIL identified three
narrower medium regressions. A reserved, known-unsent delivered continuation
now reobserves the full current CI inventory or protected target before
claiming submission. Superseded intents are recorded and discarded without
consuming allowance, and pending observations remain unsent. Both automatic
and explicit recovery use the exact original trigger.

Finalization clears its scoped blocked body even when an earlier body patch
succeeded but draft conversion or readback failed before a complete receipt.
A ready handback clear binds the exact current ledger revision and handback,
not just the historical core readiness event. Recurring handbacks clear
independently, and a stale clear cannot erase a newer generation. No hosted
PR or Warren pilot was modified in these regressions; controlled fixtures
exercise the real lifecycle ledger and scoped PR editor.

### Stage B round-eight review: cross-trigger and finalization recovery

The actual independent round-eight pair on 2e5bdce3
(`sha256:cc34a7713d7eef3216da58b27adb448b86c2016ee192fbbad48600a5d41a8ec9`)
confirmed the three preceding fixes, with both reviewers FAIL on two medium
cross-path gaps and Codex three other medium findings. Trent authorized the
current remediation then requested a pause after **the next paired review**
if blocking findings remain, for a human disposition decision; do not start
another remediation round automatically in that case.

- Known-unsent CI recovery first observes the exact delivered PR and protected
  target. Advance supersedes the obsolete CI trigger, without consuming an
  allowance. The normal target refresh path independently requalifies the
  newly observed trigger. Controller checks the target again before sending.
- Persist explicit versus automatic trigger mode on new CI reservations.
  Explicit selections retain their original named failed attempt even with
  unrelated red inventory; automatic and legacy unknown modes remain strict.
  A later explicit retry cannot downgrade the automatic mode.
- Finalization always checks the exact scoped PR marker; an absent marker
  results in no write. This covers a partial previous body update followed by
  a continuation that cleared the old handback.
- Parked delivered work still reobserves CI; qualified green CI needs no
  allowance or external dispatch. Only existing core-ready finalization
  clears the exact current park latch, blocked-draft and handback.
- The same exact completed nonpassing final Verification operation can be
  retried under a new identity bound to its retained outcome event. A passing
  or unresolved operation keeps its original identity. The controlled actual
  core fixture now retains a genuine UNAVAILABLE hosted Verification in an
  immutable host checkpoint, recovers the selected retry identity from that
  checkpoint, observes CI successfully and publishes the genuine PASS in a
  later checkpoint without erasing the UNAVAILABLE result.

No live workloads, external pilot changes or merge. Full exact-candidate
verification and the next native pair remain required.
