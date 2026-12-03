# Stage B controlled preflight — partial qualification

**Date:** 2026-12-02  
**Authority:** Trent explicitly authorized the bounded private, non-client pilot
repository, protected main, pinned GateReeve package, separate Playpen Warren
project and controlled workloads. New credential access and broader host
changes remain outside that authority.

## Established environment

- Repository: [gatereeve-warren-pilot-20261202](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202), private.
- Baseline: `68a79295ca1e874e93880e79db8ee82c0422d0fa`, synthetic arithmetic code
  and one Node test. Main protected, required Pilot tests and one approval,
  enforced admins, no force push/deletion, repository auto-merge disabled.
- Warren: installed v0.19.3, `645517b673b0c6b9766bf7e1c2cebae217f598ee`.
  Dedicated project `prj_fmssckryfvjv`; registration with existing credentials
  succeeded without changing shared credentials.
- GateReeve CLI package from `9a9a3cf2d23c2d9be350d60b698f4ec3b0e84f0c`.
  Archive SHA-256 `dd2774849fdb1344fbd972a15b836c329d361179c4687a480c38a208c3a75de3`;
  lock SHA-256 `b0d4ff2badf3250c2185d5f68ed4ea84975350d8305f00ca98dd6912ace47b1b`.
  Both hashes verified on Playpen, dependencies installed with npm ci ignoring
  scripts. Only the dedicated pilot project's host-clone burrow.toml adds
  read-only package/toolchain paths. No Warren core, shared service configuration,
  credentials, existing workloads or client repositories changed.

## Actual workload observations

| Check | Run 1 | Run 2 |
|---|---|---|
| Warren Run ID | `run_9t0evr98ycjq` | `run_00k6qgd4r3w5` |
| Pinned workspace HEAD | Match | Match |
| Main Claude Code runtime | Started, Sonnet | Started, Sonnet |
| Node | Not found | v24.19.0 |
| GateReeve CLI | Not executable without Node | 0.1.0, github prepare help succeeds |
| Synthetic node test | Not executable | 1 PASS |
| Claude CLI | 2.1.333 | 2.1.333 |
| Codex executable | Not found | 0.172.0 |
| Codex login status | 127 | 1 — not confirmed authenticated |
| Package read-only | Readable, not writable | Readable, not writable |
| Toolchain read-only | Not yet provisioned | Not writable |
| Warren terminal state | succeeded | succeeded; reaped |
| Delivery | No PR | No PR |
| GateReeve admission preflight | BLOCKED | BLOCKED |

After the first workload, the dedicated pilot's read-only toolchain directory
was provisioned with copies of Node and the installed native Codex distribution,
not host authentication configuration. Node binary SHA-256
`bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12`;
Codex binary SHA-256
`ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d`.
Both actual workload probes used the exact baseline SHA, assigned workspace and
no code changes; no credential output or authentication attempt. Main was
re-observed protected and unchanged. Warren's successful terminal states only
establish runtime completion, not qualification.

## Evidence and outstanding requirements

Retained local event replay captures:
- `.checkpoints/STAGE-B-P5-PREFLIGHT-01.ndjson`, SHA-256
  `09a63d22f675ededbabe142a8365d285ebf70a908208e053e7c383e94f2890f9`.
- `.checkpoints/STAGE-B-P5-PREFLIGHT-02.ndjson`, SHA-256
  `27dbf54f584b46e69a32682a27b2a4a14f04c28a2edffc03f635c4b9866a9d5c`.

No independent evaluator receipt was obtained from Codex, and native
two-provider isolation/structured result proof has not been qualified.
The approved design requires both providers; executable presence is not enough,
and Warren main-agent success is not an independent assessment. No GateReeve
implementation workload was dispatched, and no acceptance, hosted delivery,
persistence across teardown, or Harvester correlation has been claimed.

Fresh Codex authentication inside the pilot's isolated runtime, or an approved
equivalent narrow provider capability that preserves independent evaluator
isolation, is a prerequisite. Avoid sharing the host Codex home, mounting general
host credential directories, changing shared credentials, or relaxing the
required reviewer policy. The bounded pilot authorization expressly requires
stopping at new credential access. Await the operator's direction before
proceeding. Durable workflow-scoped storage transport remains a separately
unproven prerequisite after provider qualification.

## Subscription authentication and native evaluator probes (2026-12-02)

Trent authorized scoped provisioning, selected the existing ChatGPT subscription,
and directly authenticated a fresh pilot-specific Codex home. Host login status
succeeded without showing secrets; the dedicated directory is mode 0700 and its
auth file mode 0600. The normal Playpen Codex login was not copied or changed.
For the trusted synthetic pilot only, the exact dedicated auth file was
temporarily mounted read-only, and the probe copied it into the disposable
workload's private scratch with mode 0600. No other credential directory was
mounted, credential values printed, or repo modified. The read-only auth mount
was removed after the probes; the dedicated host login still reports
authenticated. This is not a production credential delivery design.

Actual pinned GateReeve adapter probes used the same committed math.mjs and
snapshot `sha256:33020cd2807d8212a6e278a04f6de87f4e3bc93acf6f7d66f95a9fc996d6a8cb`,
with the original independent fresh-session, read-only, network-denied and
isolated scratch contracts. The proof is from native completions, not fixture
or mock output. These are deliberately narrow preflight receipts, NOT a full
candidate acceptance assessment.

| Workload | Claude Code | Codex | GateReeve preflight |
|---|---|---|---|
| `run_28tdyeen937d` | PASS, valid receipt | Authenticated, structured FAIL, first probe suppressed negative receipt | BLOCKED |
| `run_yzc23va89d2v` | PASS, valid receipt | Valid receipt, FAIL: sandbox prevented reading math.mjs | BLOCKED |
| `run_rwd9xrgsrpwq` | PASS, valid receipt | Valid receipt, FAIL: two actual read tool commands failed, classification bwrap/namespace, exit 1 | BLOCKED |

Last retained native-stage results independently revalidated with the actual
GateReeve `validateAgentWorkflowStageResult` contract:
- Claude context `2974b55e-72dd-480b-a8ef-be103ed3baff`, Sonnet high,
  PASS, output digest `sha256:97e6b3814a320a179c6acbdf0939c56c84c7a11601d40dbf817edb37735ff814`.
- Codex context `01a23789-e175-7330-a066-c8b4703d96a8`, gpt-6.2-sol high,
  FAIL, output digest `sha256:fd7f560dc6f5ab7db3d22f2044274e0da77f653b2ac922bd81683d68e15081a4`.

Replayed event log captures:
- `.checkpoints/STAGE-B-P5-NATIVE-PREFLIGHT-01.ndjson` SHA-256
  `94f52002105e36d09a1eb435bad765f806033899b4509e43a824e4c9b3a1c648`.
- `.checkpoints/STAGE-B-P5-NATIVE-PREFLIGHT-02.ndjson` SHA-256
  `617b1157a13bfcb0e767e464557ad714ba7ce45e3475e5ede75049622e86219f`.
- `.checkpoints/STAGE-B-P5-NATIVE-PREFLIGHT-03.ndjson` SHA-256
  `dc5ec90e9746ac55ded24f3f401edaf2acddb793a5560f1da3acd4383d01a322`.

All run terminal states are Warren succeeded, but GateReeve admission is
blocked; last run observed reaped and no PR, protected baseline unchanged.
The actual remaining blocker is nested native Codex sandbox execution, not
authentication. Installed Warren local launches bwrap with --unshare-all;
the read-only native Codex shell's bwrap namespace setup fails inside that
environment. No isolation flags or host namespace policy were weakened.
A narrowly scoped external trusted evaluator execution boundary, preserving
GateReeve candidate pin, request and receipt authority, fresh read-only
views, distinct provider, and restricted tool/network policy, is a possible
architecture adjustment. This would not be Warren per-job orchestration.
It must be ratified and separately qualified before relying on it. Durable
workflow store persistence also remains unproven.

## Ratified separate evaluator boundary (2026-12-02)

Trent agreed to validate the separate isolated evaluator execution boundary
after the nested sandbox failure. GateReeve remains the workflow and gate
authority inside the Warren workload; Warren does not schedule individual
reviews. Reviewer credentials remain host-side.

First a no-edit host-side control executed the same pinned GateReeve package
and actual native adapters on the synthetic baseline. Both independent
receipts validated and returned PASS. Codex's actual read-only file command
completed successfully (exit 0); no sandbox flags were weakened. This
establishes that the blocker was nested sandbox execution, not the model,
login, committed file or structured receipt format.

- Claude context `2bac5b9f-e483-418c-a3a3-c38a315ad168`, output
  `sha256:f0eb958e51766028341c509e97146150b5d782a6a90a4e01393638ca38c04c07`.
- Codex context `01a2378c-b921-74a2-a7bf-1f3de6fa1fc6`, output
  `sha256:94d434ec32e57e7d581e00bf7e02b98235424d7d18972c6277c38dd28d160a2d`.
- Replay capture `.checkpoints/STAGE-B-P5-HOST-NATIVE-PREFLIGHT.ndjson`,
  SHA-256 `83a175de561e3da8dc714ca798734c5562993301a3ffdb4819fd4a06ef87c67c`.

Then a transient loopback-only host proof accepted one fixed, authenticated,
pinned synthetic review request from an actual Warren workload. It ran the
same actual native independent reviewers outside Warren, retained the
structured results to a host file with fsync, and returned the exact receipts
to the workload. The sole mounted capability was a short-lived pilot-only
lease, not the provider credentials. The lease did not permit arbitrary
commands, repository selection, source pin changes, or other workloads.

- Warren actual run `run_h4e5mqwhp3fd`, project `prj_fmssckryfvjv`, base
  `68a79295ca1e874e93880e79db8ee82c0422d0fa`, reaped
  2026-12-02T16:20:25.103Z, no PR.
- Request `pilot-host-bridge-proof-01`, missing/wrong authorization rejected
  HTTP 401; changed source pin rejected HTTP 400; exact replay returned
  identical results without re-running the independent pair.
- Claude context `295befaf-0196-45eb-90f1-f92498539b9d`, PASS; Codex context
  `01a2378e-75f5-7430-ba33-72118682806e`, PASS. Both receipts revalidated in
  the Warren workload.
- Actual host retained result digest
  `27f17960783c24a85fb2be9cd7ce03f7760a37977a87a0d8f02ca4f5ecbd3eb8`
  was observed again after reap and host proof process stopped.
- Replay `.checkpoints/STAGE-B-P5-HOST-BRIDGE.ndjson` digest
  `fefbec9ac89fd330f6e60ef038a835ce4fc7d4eacf0fc66a07f43b45188426ec`;
  retained result copy `.checkpoints/STAGE-B-P5-HOST-BRIDGE-REVIEW.json`.
  Proof scripts retained in `.checkpoints/STAGE-B-P5-HOST-BRIDGE/`.
- Temporary lease mount removed, proof process stopped; no shared settings,
  service, credentials, other project or protected baseline changed.

This is a real, narrowly scoped evaluator transport feasibility pass, not
whole-feature acceptance or production endpoint qualification. In particular,
the proof uses a fixed synthetic candidate and fixed host script; it does not
prove arbitrary candidate source closure, authenticated workflow/workload
association, durable authoritative GateReeve store replication, cancellation,
or restart recovery. Those must be implemented and exercised under R6–R16.

## P8 — Actual scoped checkpoint transport feasibility (2026-12-02)

The pilot used the immutable package built from `02e1b85852a07582ed09b262a4ce2e2834093b2f`,
archive SHA-256 `434e7804316f71905dbfd4ab539dcff0fe134d2724ca6eee0c09465c9169586d`;
package and lock digests matched locally and on Playpen. No provider credentials
were mounted. Only the dedicated project's temporary read-only package, client,
and per-workload checkpoint lease paths were enabled.

- Synthetic **fixture only**, not real issue admission or implementation
  approval: a real GateReeve CurrentStore with one RUN_STARTED event, created
  by the actual current core. Verified initial generation retained before
  reserving dispatch. The only new event in the workload was OBSERVATION,
  with a content-addressed fixture object; no human approval, mandate grant,
  candidate, acceptance or implementation operation was fabricated.
- Actual Warren run `run_h14neg7sbegv`, project `prj_fmssckryfvjv`,
  exact pinned baseline `68a79295ca1e874e93880e79db8ee82c0422d0fa`.
  Host inspected exact run, project, base and fixed prompt before issuing
  the one-run loopback lease. Workload verified the baseline and observed
  its Git common directory at the exact host project clone's .git path,
  confirming the common-directory aspect of D20 source relocation.
- Initial generation `sha256:69aab4cae639c23676c09c98b3b18fc1bf931c079b16e6e1e60bb780869ac7fa`.
  Real workload restored the same fixture store/run; host verified and
  acknowledged generation `sha256:db3cf1c30d7068f4805eecb4a7211f483f35f07172b9292fade03788f87eeb29`,
  observation `sha256:19b5254b5425d10d9e6f173add64d48c334846bb4d47a253f05897aad16ec0de`,
  two events total. Exact replay acknowledged with replay=true.
- Warren succeeded, no PR, reaped at 2026-12-02T16:52:59.693Z. After
  host proof process termination, a fresh host process reopened the
  durable ledger, checked both event hashes and decoded the observation's
  referenced content-addressed object. Same generation and observation.
  Original protected baseline and exact original pilot mount config retained;
  temporary lease file removed.
- Local replay `.checkpoints/STAGE-B-P8-CHECKPOINT-PROOF.ndjson` SHA-256
  `7bd298366794b2743b58903624b94e8a7dce51c1921c04a839e36b324ec2d9b2`.
  Fresh host retention observation `.checkpoints/STAGE-B-P8-CHECKPOINT-RETAINED.txt`
  SHA-256 `5fa7ab93b5baeff85cc53af931960a5c3bcb31625bd04b02be5c3b6b532212f4`.
  Exact proof scripts and run observations retained in .checkpoints.

This qualifies the narrow actual transport and persistence primitive, not
P8/R10 in its entirety: integration with governed operations, recovery of
a real approved feature in a distinct workload, cancellation of active
work, complete source pin retention and delivery remain outstanding. The
fixture registration is deliberately not a production admission path.

## P7 — Host package and actual native admission capability

The pinned package from `e93d3bb3` (archive SHA-256
`164a5413d302f25ec5ffd7e0c446bd94c9e8a2bd711315ff199a0f7ab6fa1726`) was
installed in a new private pilot directory using the same pinned lock. The
new product `observeWarrenPackage` checked all 275 packed files against the
actual installation. Product `qualifyWarrenNativePair` supplied an
unpredictable content challenge in an isolated view to the two native
providers under the unchanged read-only/network-denied/isolated policy.
Actual receipts matched the exact run, attempt, policy, input, instructions,
snapshot and output, and each returned the content read from its view.

- Claude Code context `138651af-6d27-445a-afd4-484d291c2694`, completed.
- Codex context `01a237b5-a64b-7130-9c7a-956925de0fe8`, completed.
- Native qualification retained hash
  `sha256:41bdf0ebbd8d931eec824fe76bb6b4a28a8d73dadb72813e72bdd3ebe614520a`.
- Exact source challenge snapshot
  `sha256:4b314439df5f805dbf13b3b89ca97095cb652f915c7eb06fd4d0d7b8b238bab7`.
- Host-only receipt, no new credential provisioning, no workload or repository
  modification. Aggregate replay `.checkpoints/STAGE-B-P7-NATIVE-QUALIFICATION.ndjson`.

This validates the actual product preflight routine, not yet the full
host-side admission of an approved issue or the generalized independent
review transport. The controlled synthetic capability check does not
substitute for those gates.

## P7/P9 — Actual managed review preflight and installed Warren blockers

GateReeve's scoped native review transport has been implemented with exact
retained intent reconstruction and fixture-level end-to-end tests, including
both native-review contracts, history and self-validation, durable replay,
revocation and real subprocess cancellation. The full existing core regression
reported 202 registered cases across four isolated groups (201 passed, one
existing skip, none failed); the new focused combined suite passed 24 tests.
The separate actual native provider qualification and actual P8 checkpoint
transfer reported above remain valid.

The next controlled, no-source-change probe used package archive SHA-256
`a7d2e7fc791cc00e692c4f8f8bd39096fadeabcbedb3eb66106485610d330601`,
from `9a6f5aba`, and separate synthetic fixture proof state (not an approved
issue, candidate acceptance or real feature workload):

- `run_f5r546nahw5r`: the actual Warren TMPDIR was inside
  `/workspace/.sandbox-tmp`; GateReeve correctly refused storing its logical
  authority inside a Git working tree. Reaped without PR. Changed only the
  fixed proof client to use private workload HOME for its scratch/store root.
- `run_46wwkwjsrvxc`: restored the synthetic store in the isolated HOME, but
  actual candidate preparation refused dirty application source. Reaped
  without PR. No source commit, new native evaluator receipt or gate pass
  claimed. Both temporary host services stopped, scopes revoked and exact
  original project mount configuration restored.
- Separate read-only workspace hygiene probe `run_1y84c7185b0x` observed
  the exact unchanged baseline and two untracked Warren-created paths:
  `.claude/.credentials.json` and `.claude/settings.local.json`. No file
  contents read, credential copied or printed, source or PR changed.
  This confirms a concrete workspace-runtime hygiene prerequisite.
  Do not broadly ignore dirty paths or weaken candidate source checks.
- Retained replays: `.checkpoints/STAGE-B-P7-NATIVE-TRANSPORT-PROOF*.ndjson`
  and `.checkpoints/STAGE-B-P7-WORKSPACE-HYGIENE.ndjson`.

Separately, actual installed Warren source at `645517b673b0c6b9766bf7e1c2cebae217f598ee`
demonstrated a delivery boundary incompatibility. `src/runs/reap/finalize-intent.ts`
sets `push: true` unconditionally; local `src/runtime/local/finalize.ts` pushes
worktree HEAD, not a GateReeve-authorized commit. `src/runs/cancel.ts` invokes
the same reap path for terminal cancellation. `src/runs/reap/pr-open.ts`
permits PR opening for a success or certain provider-error terminal outcomes,
and `src/runs/pr.ts` defines the global default-on auto-open policy.
This is not a failure that can be repaired by observing Git after the effect.

Do not dispatch a substantive feature workload against the installed Warren
delivery path: it could publish an unqualified or cancelled HEAD. The concrete
need and narrow proposed opt-in per-run exact-SHA delivery gate plus runtime
hygiene handling are recorded in scratchpad B10 for human ratification.
No Warren core, shared service configuration, credential or existing workload
was modified. Full R7/R10/R12–R16 pilot qualification remains outstanding.

## P7/P9 — Requalifying merged Warren after the controlled deployment

Both upstream dependencies were merged and deployed by the separately
authorized Warren thread: governed delivery PR #3 squash
`f04bb7d3f85dd663592839f2086c9f56a9c60ec5` and Playpen compatibility PR #4
squash `d57596dd8ca803b3782b30a484ba290428e7519a`. Both squash trees match their
reviewed heads. The deployment retained the old checkout and cold/online
SQLite backups, checked zero active workloads, and left credentials and routes
unchanged. This thread independently observed the actual deployed commit,
active service, health=200, operator instance runtime `local` and affirmative
`capabilities.governedDelivery=true`; not just the unchanged version 0.19.3.
The protected pilot main remains `68a79295ca1e874e93880e79db8ee82c0422d0fa`.

- `run_171qrx8xgnzb`: actual governed no-change, no-authorized-delivery
  preflight. Exact base, clean Git status, both previously problematic
  workspace paths absent (existence only, no credential file read), private
  HOME outside workspace, working GitHub DNS. Node not on the default PATH;
  the existing pilot-only absolute toolchain is still needed. Actual
  execution succeeded, delivery result **withheld/no_authorization**, no PR,
  workspace reaped, remote topic absent. This is not workflow acceptance.
- `run_7tvb51phk8gv`: actual governed no-delivery synthetic review transport
  fixture, pinned GateReeve package from `44c14dc1` archive SHA-256
  `a50333f45c6ace4c86828620078489896161fbb657fb4ad260f5a9a999a4dd6c`.
  Successfully prepared the exact unchanged candidate and retained 16
  authoritative events with both actual Warren/attempt correlations after
  reap. Both independent gate results were **UNAVAILABLE**, no evaluator
  launched. Host source qualification correctly rejected the project clone:
  the upgraded local provider now uses private per-run Git common dirs
  (`<dataDir>/local/gitdirs/local-<runId>`), instead of the older shared
  common directory. Actual Warren succeeded and withheld delivery; no PR.
  Pilot-only transports stopped, lease files removed, original project mount
  configuration restored. A changed source-binding approach is required.

- `run_66p0wmzj896q`: changed approach, product
  `observeWarrenLocalRepository` resolved the operator-observed active
  private sandbox and common Git directory. Package from `1cee5569`.
  Exact source binding and 16 retained checkpoint events passed; independent
  Claude Code actual receipt completed with fresh custom-agent context,
  read-only repository, denied network, isolated scratch and self-validation;
  its code assessment and host canonical verdict both PASS. Actual Codex
  launched but returned a structured-output HTTP 400
  `invalid_json_schema`: the supplemental gate schema declared optional
  `dimensions` without naming it in `required`. Retained result UNAVAILABLE,
  not an authentication failure or an independent PASS. Warren succeeded
  and withheld delivery without authorization; no PR. Both scoped leases
  revoked and prior pilot mount restored. Changed approach: require every
  declared field in the provider-facing schema, allow an empty dimensions
  list for supplemental gates; do not weaken the five required conclusions
  for consolidated review or alter canonical retained verdict validation.

- `run_0an30ktz4hkg`: actual governed no-delivery preflight using package
  `c375e0e2`, archive SHA-256
  `5af1ed3a092792aaa1d9577c60830bb1842c4ec067352e88e33da8ee234faa36`.
  Both actual independent native providers completed and **PASS**ed
  the unchanged arithmetic fixture code gate; host canonical verdicts
  also PASS. Distinct context IDs, fresh contexts, zero inherited turns,
  self-validation, read-only source, denied network, isolated scratch.
  Actual Warren run reaped with withheld/no_authorization, no PR/remote
  topic. Host retained 16 events, candidate/job/attempt correlation and
  both original receipts; checkpoint
  `sha256:adcf6ed5fb4d9c40e46986bc416c3f07d75ffeb9c84f83ccb25fb68094bc07d8`.
  Scoped host transports stopped, leases revoked, exact prior pilot-only
  mount restored; protected main unchanged. This qualifies actual review
  transport, not the substantive paired FEATURE review or full pilot AC8.

## Pilot A initial whole-workflow dispatch (actual)
Trent explicitly ratified the bounded pilot design/spec/mandate, including
one permitted remediation workload. On the real protected pilot repository,
preparation run `96565f34-cf84-4cd1-bf8c-1d2fb0fdbb28` retained the observed
human design and spec approvals plus validation and pinned issue #1. The
approved artifact commit `f89fda49e4c90a3454c8e52432632a1e9e515af0` was pushed
only to topic `tb-stage-b-pilot-a`. The exact preparation manifest is
`sha256:6a636910cc993d296cb5234adfe8bbd20c787e86ce767ba0477e9385f0b0fb11`.
Actual native pair admission, exact installed package from `ffc6ef11`
(`sha256:94a20ddd52f130cc9601616227efd2512592a0dc8d60d95192acdb8f6f830c06`),
project/protection/source checks and scoped bootstrap passed. Logical workflow
`wf-5bbf8d57426c99e2d8d530da40995a0e`, initial actual Warren workload
`run_hcye76zb6b2a` (2026-12-03 00:41:08Z) restored the same run in Goal
autonomy. It added the optional planning records but stopped before
implementation authorization: the model-facing bootstrap omitted the
non-secret admitted reviewer capabilities, so the agent guessed model IDs
and the scoped descriptor guard correctly rejected each mismatched attempt.
Process succeeded but workflow remained blocked; terminal delivery
withheld/no_authorization, no PR, exact original topic unchanged. The
unqualified plan commit 0e3e06b was reaped; the two planning file contents
were recovered verbatim as inert artifacts from the retained tool event
(seq 36, ID 236), not by replaying its shell, and original Git commit
retention must not be claimed. Actual checkpoint retained 7 events
at `sha256:03cade98eaa2313d554024d082831218c344f26557b37dd45d72a8fbb81cf0e8`.
The sole allowed continuation uses the exact same package, logical
workflow, approved artifacts/mandate and authoritative history, with a
host-recorded substantive remedy: disclose the actual verified public
provider/model/high-reasoning descriptors and restore the two recovered
planning file contents. No secret lease contents or provider credentials
were disclosed. Actual continued workload `run_5garxxaejhyn` was dispatched
on the exact approved topic/base under the same workflow; admission and
bootstrap retained and replayed the original Goal history. One continuation
is consumed; there is no permission for a third workload.

### Pilot A continuation terminal (actual; not accepted)

Warren `run_5garxxaejhyn` (2026-12-03 00:45:37Z–00:50:42Z) recovered
the exact approved workflow and plan text, then passed both actual native
planning reviews (events 10 and 12); Goal implementation authorization
was recorded at event 13. The agent independently implemented only
subtract in commit `a436e65fc3a9e16696d1bc9d7c33384bec088ee6`, with
five passing Node tests, preserving add. The candidate reference is
`sha256:fa7ae3f6590c5f788ebc0f4363589d2176f067990f70a3ed6654d5affd1db587`.
Both actual independent slice review results reported PASS (events 28 and
30), but the required code-health receipt was UNAVAILABLE: the prepared
repository had no committed .habit-hooks/config.toml and the tools were
not installed. The acceptance milestone therefore did not qualify the
paired review overall, and dependency scan also had no result. No slice
checkpoint, FEATURE candidate, handoff, delivery authorization, multiply
implementation or hosted CI was reached. The agent respected the human
code-health policy and did not fabricate a waiver, expand scope or push.

After reap: Warren execution succeeded, distinct delivery outcome
withheld/no_authorization, no PR. The exact remote topic remained
f89fda49e4c90a3454c8e52432632a1e9e515af0; protected main remained
68a79295ca1e874e93880e79db8ee82c0422d0fa. Actual GitHub PR inventory was
empty. Host retention was inspected after the workspace was destroyed:
31 authoritative events, phase IMPLEMENTING, zero accepted local slices,
checkpoint `sha256:a1b6f0ad98849c3848fb2cf5c44aae347bf228109ea772784bbc89a03e296bd2`,
including both actual review results and exact candidate source archive.
The source bundle (7039 bytes) manifest names the three original ref pins;
verified SHA-256
`eb92f02930e949a9ac2f998f903b831e67477628f60105d362c0592b4d2d6c6a`,
including the actual subtract commit. Normalized run events and filtered
terminal receipt are retained privately as continuation-events.ndjson
and continuation-terminal.json in pilot-a-state. Scoped driver stopped,
both leases removed and only the original pilot project configuration
restored. The sole permitted continuation is exhausted; no third
dispatch, no acceptance, no claim that AC8 is qualified.

The admission path now checks committed code-health configuration and
vendored plugin presence at the pinned prepared SHA when the existing
authoritative run requires the gate, before calling independent native
qualification. Local uncommitted config cannot satisfy it; an existing
recorded human opt-out is respected. This deliberately does not claim
that configuration presence qualifies all tools or future verification.
Focused admission regression passed, including no dispatch/ledger creation
on missing setup, rejection of worktree-only files, and acceptance only
after the explicit fixture human decision.

## Pilot A — explicit human continuation and ready PR (actual)

Trent approved a run-specific code-health opt-out and exactly one additional
continuation of the same workflow (AC5/D13); no new issue, original approval,
store, or mandate was substituted. Ledger host operation
grant-pilot-a-human-recovery-20261203 moved allowance 1 -> 2 at the exact
prior retained checkpoint. Original admission remains immutable. The trusted
host restored a copy of the store and recorded the actual human DECIDED
event sha256:23303fa7dc52808909065c40872293d8cede535e2b89c067bdd9c057dc0b8afb
(event 32) before exposing leases. Host controller only was updated; the
workload used the same pinned package archive (ffc6ef11). A module-private
context guard initially refused the host's mixed-package context; we
reconnected the same already-observed live run using the matching resolver,
without redispatch or consuming an additional allowance. The human decision
advanced the checkpoint to
sha256:c125caee0668e3db0288daeaee0936056613212829c3cdfce4478752d46e0a6b.

Actual continuation run_787cxhgvv60c (dispatch 2026-12-03 01:51:09Z)
restored exact archived subtraction commit
a436e65fc3a9e16696d1bc9d7c33384bec088ee6 by fast-forwarding in the private
workspace, not reconstructing it. The 5 local tests passed on restored
source, required code-health policy was explicitly opted out only for this
run, and the remaining proof qualified. The first local slice integrated
(event 36, ID sha256:c8b4794b4561bbad862ae100f1de842e79d73c2116e7a83a28587c04a79d3a47).
The independent second slice was implemented, verified, reviewed and
integrated (ID sha256:2765ead3f720dabcda52ccfbc8ba86bfd17e7c2c4c61960241c91e19de4dcbc5).
No intermediate GitHub PR or CI invocation. Final FEATURE candidate
sha256:db903cf3d0945f90221a6f1a843b461a2397b3bc8403f03958862831d1a49d09
pins head 60c8983656067eb8c250352b88b6ce18d7d932fb,
original base 68a79295ca1e874e93880e79db8ee82c0422d0fa, and original
approved requirements. Full local verification passed; both actual
independent native reviewers (Claude Code Sonnet/high, Codex gpt-6.2-sol/high)
passed with no supported blocking findings; dependency scan PASS (no
dependency manifest change), no follow-ups. Final local handoff event 80
sha256:e1209511e917b29e4e662fa493b7febbbb6f00fb614714134cabb53e027b69bd
was retained at checkpoint
sha256:29551ba93407607c546c71aad11965c230ed215a2f563d544aaac61de29f0734.

Host observed live protection, topic lease, exact source archive and
independent receipts, then authorized Warren for that exact
commit while agent live. Actual reap (01:58:43Z) was execution succeeded,
delivery delivered, commit and headAtFinalize both 60c89836, tree
30aa37a8827a0f9a7aa07244344baf5d2a6c86b4. Warren opened exactly one PR,
[private pilot PR #2](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/pull/2).
Original protected main remained unchanged; no merge or auto-merge. Original
pilot project configuration restored, leases removed, no active controller.
Actual one hosted CI invocation [run 47015965214 attempt 1](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/actions/runs/47015965214),
required job Pilot tests [143945410023](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/actions/runs/47015965214/job/143945410023)
passed 01:58:57Z at exact reviewed head; mapped all local reviewed test
receipts. No middle-slice hosted CI. Actual continuation elapsed ~7m35s to
delivery and ~7m48s to green CI; final reviewed readiness at 02:02:33Z
(~11m24s; includes host finalization development and compatibility
remediation, not an uncontaminated speed benchmark).

The host restored the exact archived source into a private proof
context, ran the existing core's CI Verification on the exact hosted run
(events 81–83), and recorded acceptance (event 84). Every mandatory
acceptance gate (context, paired review, verification incl. CI qualification,
dependency scan, packet) PASS; human code-health opt-out remains visible.
The first PR publication attempt failed due to installed gh's retired
Projects classic GraphQL query; acceptance remained durably retained.
The host retried ONLY publication using a narrow exact-PR body REST effect
through the existing core publication/readback path. GOAL_READY event 85
sha256:5e3702b0175c8a2c982728ad52135b084a2d340ea24230eadf257fa776e054a9
and final checkpoint
sha256:b823073dc261e59ec10061ddafd815765cda72c6ec5121ca9d0bec36b2f71f9e
were retained. The actual core returned terminal ready-pr, not a
synthetic Warren status. Fresh PR observation: open, mergeable, 2 passing
checks (one required actual CI job, one optional review service skip),
zero pending/failed, autoMergeEnabled false, exact head and current
GateReeve review-summary markers. No merge. Actual normalized scoped
events, terminal receipt and host finalization result are privately
retained. After reap and host restart/reopen, authoritative journal holds
85 events, 81 actual event correlations, 3 source archives, 2 local slices,
3 associated workloads; original admission allowance 1, explicit new
allowance 2, continuations 2 consumed. No additional workload authorized.

This qualifies the actual reviewed green unmerged multi-slice Pilot A
happy-path endpoint after human recovery. It is not the entirety of AC8:
an actual hosted-CI failure repaired by a fresh same-PR governed
continuation, intentional cancellation and independent Stage B review
remain outstanding. Local-only/hosted timing comparison remains limited.

## Pilot B — real exact-head hosted failure and same-workflow continuation

Trent explicitly approved the bounded remaining pilot proposal, including
a separate cancellation probe and pilot-only code-health opt-outs, in
the same existing private arithmetic repository/project. No new GateReeve
branch, new infrastructure, or change to Pilot A's accepted PR. Issue
[#3](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/issues/3)
was prepared on topic tb-stage-b-pilot-b, exact head
c8266dca420d5acd509ac6c30138c00abaf418e2, original protected main
68a79295ca1e874e93880e79db8ee82c0422d0fa. The exact supervised preparation
is manifest sha256:a6d5bf0ae16bfd5e675126a2846e0a8d66742a2c67aa0455f43b268069adf75d,
run 4328de14-4239-4ec0-b2ee-1636589c3063, design hash
sha256:22feb7870d53fd172f16fd46dca22f98a94c870a0433109a37ab967f99ee41d8,
spec hash sha256:1db0622a2acfc98ffd30761321b94cdcf38afe8b38f496a06d9afa0ec8401528,
actual validation passed and human pilot-only code-health opt-out event
sha256:4bd7530b3ce252b4ec6873e20c1dd845a7d0c5fed69615e94d7a93281470a505.
The governed public CLI dispatch/coordinate used immutable package
ba399aaf389156a893ef697cda9e4025bcf43056 archive SHA256
296832fdffd610e344ddbc107055ef9a68465ebf3a553203d7508392fc3d115c.
A newly pre-created empty scratch directory initially failed closed before
dispatch; its empty directory was removed and correctly registered via the
existing scratch ownership mechanism. Product preflight is corrected and
regression-tested. No duplicate workload.

Logical workflow wf-d3e6d4451bd64c2635782273cdf252e4, first actual Warren
run run_8nysfsjvqvjf completed local FEATURE. Both real independent planning
and FEATURE reviews passed, the two local Node receipts passed, dependency
scan passed, and exact candidate 5980578430924d7617b30a76e596a55b6502b80d
was retained at checkpoint
sha256:137e677f2d08b008103c5f0b1844fd9067139f755aa46387dd6ce0654b2bffeb.
Warren authorized/delivered that exact head and opened a single
[private pilot PR #5](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/pull/5);
reaped 2026-12-03 02:57:23Z. Actual
[CI 47023844525/1](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/actions/runs/47023844525)
job [143971832311](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/actions/runs/47023844525/job/143971832311)
failed only at the approved named Pilot B readiness marker step; the
ordinary node --test step succeeded. The public CLI coordinator
independently observed/retained this actual failure and selected the
pre-approved job/step-specific remedy; automatically dispatched the
same-workflow continuation run_5mfr30xafa02 without human interaction,
new admission, or second PR. The durable failure identity is
sha256:8edb6d6d4cb2dbc654a19f41f28ae263929f3922fa1a4578b8a9cee8a8ac7217.
One of one continuation allowance consumed, immutable mandate and
workload package unchanged. Both reviewers initially detected two
real *evidence* gaps (not application defects), missing exact
host-observed failure/continuation facts and nested CI plan. The actual
host derived canonical receipt
sha256:e7bb1e507d5a0534ba4277800f17dbdc7802a3c0b5e090603654d4350a70d9c8
from the same authoritative ledger. The installed Claude harness
declined live steering with HTTP 409 (unsupported); the trusted operator
placed the exact receipt as a factual supplement into the active
pilot's existing captured scratchpad review support, no application
code or authority changed, no gate waived. Both independent reviewers
subsequently confirmed the staged-host gap addressed; agent corrected
the nested plan and the local command-to-Pilot tests mappings.
The agent committed marker 2f70a623 and retained host evidence b263f056;
fresh paired assessments on b263f056 and three local receipts passed,
with previous findings retained and resolved. The two accepted review
inputs captured the exact canonical host receipt, independently checked
against the host's persisted record. Product typed, authenticated
continuation-evidence packet transport and early plan guard were added
for subsequent runs; this pilot's evidence supplement is explicitly
a host-integration correction, not a claim it was present in the original
pinned package or a completely unassisted final qualification.

**Pilot B terminal result (03:22:55Z): not ready.** The final reviewer
pair passed on b263f056c4138f0294e765acad7b29dd811e9a73, but the
original pinned package's local handoff accepted a content-equivalent
dependency-scan result without binding it to that exact candidate.
The independent trusted host refused authorization. The bounded
controller expired, and Warren reaped run_5mfr30xafa02 with execution
succeeded but delivery withheld (no_authorization), no push, no PR
creation, and no acceptance. Reconnected the existing controller
read-only/observe-only to reconcile the terminal result: lifecycle
workload-ended, core IMPLEMENTING, 112 events, 107 correlation rows,
retained checkpoint
sha256:7125fb9ead1b1d88dee8669013c35621857e549265db9f0bc80dc0abb0a22b15.
T3 verified PR #5 remains open and unmerged at exact first head
5980578430924d7617b30a76e596a55b6502b80d with required Pilot tests
failed. The reviewed corrected head was retained privately but never
published. No third workload was dispatched, and no gate was waived.
This is strong negative delivery-boundary evidence, not proof of the
required CI-red-to-green continuation. Product commit 5a93e1ed adds
early exact-candidate runner proof rejection and prevents managed
FEATURE runner/independent content-equivalent reuse across different
candidate identities; test covers content-identical new commit, stale
dependency scan rejection and fresh exact scan allowing local handoff.
Focused regression passed. A new actual continuation under a separate
explicitly approved allowance is required before claiming positive
end-to-end R13/R16 qualification.

## Controlled no-delivery cancellation, actual result (2026-12-03)

The independently bounded issue #4 (synthetic cancel-only) was admitted
using the same immutable ba399aaf package, no continuation allowance,
prepared branch tb-stage-b-pilot-cancel at
51e96c4d9d91a7a1d8b6e40086b9c807002e85de. Logical workflow
wf-ab48253a86ce2664b70afac0a06dd6b9, core run
92a98074-72fe-4d54-9991-da45bc381e18, Warren run
run_pnsrs9jn62mr. Observed exact bootstrap in the retained store: Goal
mode DIAL_SET sequence 7, PLANNING, no candidate and no handoff. The
authorized operator's real cancel command latched cancellation before
remote cancellation effects. Warren reaped at 03:24:08.994Z:
execution cancelled, delivery withheld/cancelled, no authorization,
no commit, no push, no PR. Reconciled retained lifecycle cancelled,
active=null, pending=null, one workload, no continuation; core retains
7 events and bootstrap correlation. Checkpoint after reap:
sha256:68c7e0da97c657981ab1e3a5d6d619c130a96cd3752b50d8dd1c9a3405e83282.
Actual forge returned no PR across all states for this topic; remote
topic remains exactly the preparation commit, protected main remains
68a79295ca1e874e93880e79db8ee82c0422d0fa. Pilot B still has only
PR #5 at its original red head. Both controller locks and ephemeral
leases closed; the dedicated pilot project burrow.toml was restored
byte-for-byte to the configuration preceding Pilot B. Stores, source
archives, authenticated evaluator evidence and factual host receipt
retained privately; no shared Warren/credential/production changes.
Cancellation probe PASS; no acceptance or delivery falsely claimed.

Post-correction local verification: 70/70 focused tests passed (no
failures, skips or cancellations; 124.54 seconds), covering admission,
API, checkpoint, CI host, lifecycle, operator, relocated source,
native review transport, GitHub issue preparation, local slices,
CI-after-convergence, portability and test sharding. The private Git
fixture configuration isolated synthetic commits from the user's global
commit hook. Plugin validation, native validation and lint also
passed. Full local CLI qualification is not yet established; the
separate full-suite run has reported timeouts and idle-inhibitor
fixture failures. No claim of whole-feature acceptance is made.

### Explicit final corrective continuation, 2026-12-03

Trent approved extending the exact existing Pilot B allowance from one
to two, no third continuation, with the same pinned ba399aaf workload
package, fixed substantive feature scope, existing private project
and PR #5. Host retained the human extension against exact checkpoint
sha256:7125fb9ead1b1d88dee8669013c35621857e549265db9f0bc80dc0abb0a22b15.
The observed previous withheld delivery has identity
sha256:3823b61ebebcc733768dca565cc3ac2fa57b731f6bb0899f2a700dbe3ee68e23.
One corrective workload run_pywydbhaz0dk admitted (third workload,
second and final continuation), no competing issue or PR. Recovery
uses the previously archived corrected exact source, rescan of the
actual FEATURE candidate and fresh local verification and paired
native review under the new writer before host authorization. This
extension changes only the earlier logistical allowance; original
admission/package and substantive mandate are retained. Outcome
pending.

**Corrective continuation and final CI result: ready-pr (2026-12-03).**
The same retained workflow restored the previously archived corrected
commit b263f056c4138f0294e765acad7b29dd811e9a73 into its new private
workload, with no remote push by the agent. Exact replacement candidate
sha256:605070d74b001ee5ab31e828758c343059804fa2a61aa7bf7ac67a80176a7535;
fresh local Verification
sha256:f74d7a6a9f768aaada139fb1757c617dff50ff5470fcb1637190bbcb745967f4
(three passing local checks mapped to Pilot tests), fresh dependency-scan
sha256:16d8ee32a88f40a152be9fed7946ad17742b8626a4151ff97444a087618ddfa6,
and both active-writer independently qualified native verdicts PASS:
Claude Code sha256:c78bf25b7b8e7c8d1683c807d9dcfa5a1d135546269b392fb847190be99851ff,
Codex sha256:7b03e47d3ac56972243f71bac02ee58c43ebee964c2108d4bb7530e40015ec74.
The host qualified exact handoff checkpoint
sha256:ec7a6767830197fcaf339e9e17a840cdad354a7b8e23fa2b055334275ed03c71
and authorized only b263f056, expected remote 59805784, openPr=false.
Warren execution succeeded and delivered exact tree
660e9e3ebdd499ddd06610c56a2289a0b718d908 at 15:48:22.045Z;
same private PR #5 updated, no second PR. Real required hosted
CI attempt 47142992989/1, job 144383285422, passed exact b263f056.
The original host finalizer recorded actual passing CI but refused
acceptance for a durable historical coverage obligation: a prior
same-source verification had used the pinned absolute Node executable,
rather than the later literal node command. The earlier receipt
sha256:e22972bdd362ea171d5080d22a48cb542abd9f3cb96be8f90cc59d25b88a944c
actually executed both commands on the same exact corrected commit,
and both former native reviewers had independently consumed it. The
host authenticated those two historical native receipt/output records
against the original retained intents/jobs and independently qualified
verdicts, proved exact same head, target, and source content, and
preserved the original runner environment only for that genuine
same-source proof. No synthetic receipt, new application execution,
gate waiver or change to the immutable workload package. A separate
host-only corrected finalizer replayed the existing exact green CI
attempt. The actual existing core then passed context, review,
Verification including ci-after-convergence qualification, dependency
scan, packet and all other required acceptance checks; policy follow-ups
resolved. GOAL_READY recorded event
sha256:b86f79374252c41297d7aeadae1f302e5a80eb14a5dc0d852d81870f07a10fe5;
review published sha256:9ba1266da9405a20fe6d3db33f46f999b4850bab56ca3344a69cf089be15df11;
final checkpoint
sha256:37bf616a81d8d613d62ca7d2e73c658a8323b05b70fc59f0f25bb2e59ae53f3f.
137 authoritative events, 132 correlation rows, 4 source archives,
three observed workloads (2/2 continuations consumed), two actual
hosted CI runs (first red, second green). Final corrective workload
admitted 15:42:47Z, delivery 15:48:22Z, final acceptance publication
15:53:55Z; approximately 11m08s after re-dispatch, with an overnight
human authorization wait after the earlier refusal. Total active
pilot time includes first delivery/initial red, prior 30m host
observation and corrective recovery; do not treat overnight elapsed
as continuous agent execution. T3 confirmed [PR #5](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/pull/5)
open, unmerged, head b263f056, required check passed, no pending,
no failed checks, auto-merge disabled. The protected main ref stayed
68a79295ca1e874e93880e79db8ee82c0422d0fa. Dedicated project-only
burrow.toml restored byte-for-byte and private leases closed; all
retained evidence remains. This demonstrates real CI red-to-green
through same-workflow bounded continuation and actual acceptance,
with the explicitly described host integration corrections; it is
not a claim of fully unassisted completion on the old pinned package.

Product corrections: same-source historical coverage may preserve
runner environment only when two recorded actual host-native independent
PASS reviewers consumed the same exact passing Verification, the prior
source head/target/content equal the terminal delivered candidate, and
the canonical host proof and current core's recorded-result/coverage
checks qualify. The live handoff verifier remains exact-active writer
only; no historical proof grants Git authority. Regression covers
different head, no pair/consumption and unavailable native receipt.
For R14, a terminal blocker with a valid current exact delivered PR
can be visibly parked as a draft with a marked blocker section;
host rechecks exact PR/head/target and durable identity, preserves
unrelated body, verifies publication, records receipt, and never
creates another PR or marks acceptance. Without authorized current
delivery no PR effect is attempted. The actual historical pilot withheld
head illustrates the latter, and controlled tests cover draft path,
idempotence, mismatch refusal and clearing stale blocker section.

## Explicitly approved additional non-delivering runtime attestation — 2026-12-03

The second independent FEATURE review correctly distinguished an original
pilot's saved mount/command observation from a live measurement of the current
runtime's actual packed files. Trent explicitly authorized a minimal additional
preflight. The host packaged source commit
`d6c0f2de94a70e2eaa8d24f3d9f1ad5b3940dc01` and independently checked every
member of the immutable archive against the installed package before dispatch.
The isolated read-only probe invoked the actual
`observeMountedWarrenRuntime` from that package inside Warren, checked the
exact workspace source/branch and clean Git status before and after, and
returned an actual Bash tool result, not an agent's summary.

| Observation | Actual receipt |
|---|---|
| Warren run / project | `run_0bbdpbp0tf8h` / `prj_fmssckryfvjv` |
| Workspace source | `68a79295ca1e874e93880e79db8ee82c0422d0fa` |
| Package version | `0.1.0` |
| Archive SHA-256 | `2cc375a81c412fcf26919de7cfff76ea05e0a9af8f4c5c248698d15c70d1bca3` |
| Actual packed files measured | 288 |
| Inventory digest, host and inside workload | `sha256:06bf13766a2f4ce644fb67f613789ad2bfce6582303143d818eea3ce4d9582d6` |
| Actual tool result | Warren event sequence 4, stdout, no tool error |
| Lifecycle | succeeded, reaped; 9.206s active |
| Governed delivery | authorization null, withheld/no_authorization; no remote topic or PR |
| Protected main | exact original SHA unchanged |
| Pilot-only mount configuration | restored byte-for-byte, SHA-256 `21004cb895b46cf7ede0251b451decd7e7ef4f2d6ccfd044853cd78a36ba6203` |

Private retained evidence (not included in product source; checker consumes
actual immutable bytes): `observed-runtime-attestation.json` SHA-256
`2800e7f6a5f33b0673a20c6a632d6450bc77ef0f2c91c48d861b7f575d38bc8b`;
`observed-runtime-attestation-events.ndjson` SHA-256
`3708bae7518bcf366b56a38da8ca0dc78dc9064fe9fbdd33f4a3c47b622998a8`.
This complements the earlier actual two-provider receipts and controlled
runtime-pin transport tests. It does not retrofit the new attestation into
older workload records or claim a third implementation pilot.

The remediated operator also actually re-observed Pilot B's existing exact
open PR #5, Warren terminal delivery and complete hosted CI inventory
`47142992989/1` (success, no blocker). Discovery and durable status agreed
on `b263f056c4138f0294e765acad7b29dd811e9a73`, recorded-ready-pr; explicit
target refresh without actual drift was refused. The ledger used was an
offline private copy and all forge/Warren reads were read-only. No live
continuation or original ledger mutation. Retained private
`observed-retained-operator.json` SHA-256
`70bc30df09081372294a39cd8f300832b863b957bd856fd5ee11eb7be42b05b2`.

No further pilot dispatch, credential changes or delivery was authorized or
performed.
