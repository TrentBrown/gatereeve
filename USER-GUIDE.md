# Using the Agentic Development Workflow

This guide explains how to use the Agentic Software Development Workflow after
it has been installed and verified. If installation is not complete, begin with
[`INSTALL.md`](INSTALL.md) and do not continue until `workflow-doctor` reports
that your agent is ready.

> **Optional visual orientation:** The
> [`workflow site`](workflow-site/index.html) presents the philosophy, workflow
> layers, gates, artifacts, and nested feedback loops as an interactive visual
> model. It is useful background, but it is not a prerequisite for following
> this guide. The site is available in the source repository; an offline plugin
> bundle may contain only this operational guide.

## The shortest useful introduction

The workflow gives a coding agent a disciplined path from an idea to reviewed,
verified, pull-request-ready work. The agent does most of the mechanical work.
Your job is to supply intent, answer design questions, approve important
decisions, monitor progress, and intervene when judgment or authority is
required.

For a non-trivial feature, start a fresh agent session in the repository or
workspace and say:

> Use the software development workflow for `<feature description>`. Begin
> with Grill Me and ask one question at a time.

The agent should interview you before writing a design. It will then move
through explicit design, specification, planning, implementation, and review
boundaries. You remain **human on the loop**: monitoring and steering the work
without becoming the manual intermediary for every command, log, or test.

For newly initialized features, the plugin also creates a pinned workflow model
and append-only event journal. These records let GateReeve reject an illegal or
stale passage mechanically instead of relying only on an agent's description
of what happened. Existing in-flight feature folders without these files are
reported as legacy and may finish under the earlier artifact-driven process.

## See where the workflow is

The plugin supplies authoritative state directly to its skills and at session
start. If the optional Commander.js CLI is installed, the same information is
available to you and to automation:

```bash
gatereeve status
gatereeve snapshot
gatereeve next
gatereeve graph
gatereeve history
```

`status` is the quick operational view: feature state, active slice, active
boundary attempt, suspension and authorization state, blockers, and next
actions. `snapshot` returns the complete compact observational contract used by
the plugin, CLI, and graphical observers; `gatereeve read artifact <id>`,
`read events`, `read attempt <id>`, and `read model` lazily retrieve its larger
details. `next` distinguishes commands that are ready now, merely available in
principle pending fresh facts, or blocked by named prerequisites.
`graph` emits a Mermaid view of the current position; `graph --model` shows the
complete feature, slice, change, and PR-gate topology. `history` reads the
durable journal. Add `--json` for the stable machine-readable result envelope.

Hooks and CI can use `gatereeve check governed`, `check not-blocked`,
`check implementation-authorized`, or `check boundary-ready`. Ordinary queries
still exit successfully when they report a blocker or stale evidence; `check`
exits nonzero when the requested assertion is false.

The CLI does not run agents, schedule work, stage or commit files, or provide a
generic `advance` or force passage. Its `feature`, `slice`, `boundary`, `gate`,
and `change` families name the specific decision being recorded. Agents use
the plugin-local adapter, so absence of the PATH command does not weaken these
rules.

## Your first feature

### 1. Start in the right workspace

Open Codex or Claude Code in the directory that contains the code you want to
change. Start a fresh session so the installed workflow activation hook is
present.

Give the agent:

- the problem or outcome you want;
- the external task or issue number, when one exists;
- the repositories or systems likely to be involved; and
- any important constraints already known.

A useful opening prompt is:

> Use the software development workflow for issue 1234, “add a customer export
> endpoint.” This affects the API and web client. Begin with Grill Me and ask
> one question at a time.

You do not need to name every workflow skill. The workflow entry point should
load the appropriate procedures as the work advances.

### 2. Complete the design interview

During Grill Me, the agent explores intent, scope, behavior, constraints,
failure modes, and rejected alternatives. Answer one question at a time. Ask
for clarification when a choice or tradeoff is unclear.

The agent maintains `interview.md` as the live record. This protects important
context from session interruption and gives the later design, specification,
and plan access to the actual reasoning behind your answers.

### 3. Approve the design

After the interview, the agent synthesizes `design.md`. Review it for the
problem being solved, chosen approach, boundaries, risks, and important
alternatives.

The workflow cannot move into specification until you explicitly approve the
design. Approval can be simple:

> I approve the design. Proceed to the specification.

If the design is wrong or incomplete, correct it now. This is the least
expensive point at which to change direction.

### 4. Review the specification and plan

The agent turns the approved design into observable acceptance criteria and a
binary verification rubric in `spec.md`. It validates that specification
before producing `plan.md`, `issues.md`, and `tracker.md`.

Look for outcomes rather than implementation trivia:

- Can every acceptance criterion be observed or tested?
- Does the rubric make `PASS` and `FAIL` unambiguous?
- Does the plan cover the complete behavior without expanding the approved
  scope?
- Are tests and integration points represented?

When these documents look right, authorize implementation.

### 5. Stay human on the loop during implementation

The agent should execute the plan autonomously, run the code, inspect relevant
logs and data, and maintain the feature record. You should monitor progress and
steer when the agent encounters product judgment, missing authority, an
unexpected scope expansion, or a consequential tradeoff.

Whenever possible, give the agent direct access to the information and tools it
needs. For example, let it run tests, inspect application logs, query a safe
development database, use Git and GitHub CLI, or exercise a web interface with
Playwright. Avoid repeatedly copying information between the agent and a source
it could inspect itself.

Important implementation decisions are captured in `scratchpad.md`. At a slice or PR
boundary, you decide which of them deserve promotion to the durable
`decisions.md` record.

### 6. Run the governed slice or PR boundary

When a coherent, reviewable slice is ready, say:

> Run the workflow boundary for this slice and prepare its checkpoint for review.

A boundary qualifies a candidate; it does not necessarily open a pull request. The agent reconciles the
feature documents, verifies the intended code, evaluates the applicable
rubric, obtains two complete independent reviews from different model providers,
explains the change, reconciles material decisions and assembles the evidence
into the retained workflow store (and, when hosted delivery applies, the
open PR (draft or ready); the boundary never needs a draft PR). Both reviewers assess code, requirements, validation, scope
and findings. Initial reviews normally run in parallel; subsequent work addresses
their findings and refreshes affected proof. Extra Judge or Pattern Review
sessions remain available when useful.

The agent chooses available reviewer models at runtime, preferring capable daily
drivers at high effort and honoring your instructions. No model-selection
configuration is required, and the implementing thread keeps your chosen model.

Run `gatereeve review discover codex --json` on the review host to see which
executable, version, models and reasoning levels GateReeve finds.
`gatereeve review discover claude-code --json` reports the launcher and version
only. If a planning review reports `unsupported-model`, check the installation
and account before retrying. GateReeve lists proven pre-inference rejections
separately in `status.rounds`. They leave the design unchanged and supply no
approval. A parked goal stays parked until you authorize continuation.

Autonomy defaults to **supervised**. **Delegated** allows independently approved
planning and qualifying slice delivery, with human handback for scope amendments
or unresolved material disagreement. **Mandated** (formerly called autonomous)
requires your explicit grant for that run and retains your original goal and
constraints. It can amend its
approach within that mandate, document eligible residual risks and stop iterating
when further rounds add little value. Both reviews and actual mandatory checks
remain required; native failures stay visible. Every final release merge still
needs your instruction for that PR.

**Goal** is the highest level. It has mandated authority, but the agent does
not ask you questions. Grant it with the `goal` skill ("goal mode: ..."), either
when you start, or after you have led the interview yourself. The agent then:

- answers its own questions and records each one as an `Answered by: agent`
  entry, which both reviewers assess and the PR lists under "Decisions made
  for you";
- keeps going through the harness's native `/goal` or GateReeve's Stop hook;
- may use the test methods it needs, and lists them on the PR (in a
  Warren-managed workload, in its final report; the host writes the PR).

Before granting, the skill checks that the repository is set up for what
acceptance needs, and reports every gap to you while you are still there.
It does the same for each sibling repository a goal run launches work in:

    node <plugin-root>/resources/protocol/grant-check.js --cwd /path/to/repo

The check exits 1 for a **blocking** gap:
- no committed code-health setup (`.habit-hooks/config.toml` and
  `.habit-hooks/gatereeve/config.toml`) and no opt-out;
- GitHub Actions disabled;
- no committed workflow that runs on pull requests, or none that GitHub
  lists as active;
- the Actions setting or the workflow states can't be read.

A missing referenced secret, or a disabled pull-request workflow while another
one stays active, is reported without blocking. Each gap names its remedy and
the answers that settle it in the grant: fix the setup first, opt out of code
health (the report includes the `run.start` fragment and a host policy file
snippet), or, for a standalone run only, accept local CI in the mandate
constraints.

It ends in one of two states:
- **Ready:** a ready, unmerged final PR. In a Warren-managed workload the agent
  hands the converged feature to the host, which pushes it, opens the PR and
  publishes the review.
- **Parked:** at a real blocker, an open PR that lists the blockers, followed
  by a question to you. A Warren-managed workload parks without a PR; its host
  asks you the question.

Confirm or override any agent entry when you return. A park resumes with your
`run.continue` (`gatereeve run continue <file>`, the file holding your
`authority`); the run stays at goal autonomy with its authorization, so don't
change autonomy to clear a park.

A goal run does not stop at review round 6 while the review is converging: it
continues through round 10 as long as each round has fewer open blocking
findings than the one before (or none), and records each continuation in the
run (`ROUND_CONTINUATION`, shown in `status.rounds`). It parks when findings
stop going down, or after round 10. Supervised runs still stop at round 6.
A human continuation permits one next round. Rounds 11 and 12 each require
separate decisions. Every scope stops at **12 counted rounds**. Use the
scope's `prompt.subject` from `status.rounds` for the `review-rounds`
decision (CLI flags `--review-scope` and `--choice`). A clean final review can qualify. An unfinished final review may
recover only on the same revision within the attempt budget. Otherwise
preserve the findings and stop before repairs. Decide whether to stop,
split or redesign. Restarting or editing requirements preserves the budget.
Only start a new scope for genuinely different work approved by the human.

### Recover an unused review approval

If a new shell invalidates verification, keep the run, candidate and round.
GateReeve now removes temporary Codex arg0 directories from the default
runner PATH. Real PATH changes still matter because a check can invoke
other tools. For a changing shell setup, [pin the runner PATH](plugin-src/shared/resources/DELIVERY-EXECUTION.md#runner-profiles)
before verifying. A pin controls where checks look for tools. It cannot
detect changes inside an installed executable. Use a pin for custom Codex
homes outside the standard `.codex` layout.

**Before granting or replacing a pair**, update all clients of this
feature. Explain that approval [permanently upgrades the store](plugin-src/shared/resources/RUN-STORES.md#store)
to exclude clients that could select an earlier verification. Reading
status and re-verifying leave compatibility unchanged.

1. Inspect `gatereeve status --json` and the affected scope in `rounds`.
   Finish outstanding jobs and settle any open planning review. Restore
   the intended toolchain, check the
   candidate and run `gatereeve evaluate verification --configuration checks.json`.
   To force a fresh execution despite a cached pass, add `--force-verification`
   with a new operation ID. Confirm a current PASS with local receipts and
   the required code-health evidence before seeking approval.
2. Read the scope again. If it shows `verificationRefresh`, the original
   question covered this equivalent rerun. If still parked, obtain human
   clearance through `run.continue` before dispatch. Clearing the same
   park preserves the approval in either order. A new park invalidates it.
   The candidate, checks, environment and receipt contents must match,
   including log bytes except explicitly selected Node TAP timing. Times can differ. A failure followed by a PASS,
   a new spec validation or planning review, missing original proof or even
   a new duration in unstructured output requires a fresh decision.
3. If `prompt.pair.replaces` appears, show the operator the old decision,
   new verification and question. Obtain explicit consent to withdraw and
   replace the unused pair. Record one `human.decide` of kind `review-rounds`
   with the current `reviewScope`, `choice: "continue"`, new `prompt.subject`,
   actual human instruction and context, reason and consequences. This works
   for a pre-update version 2 approval after re-verification. Both decisions
   remain recorded. The round and attempt counts stay unchanged.
4. Submit `review.execute` with a stable operation ID and omit an old
   `consumed` list so both reviewers receive the selected proof. A later
   park, changed candidate, selection, authority or agent decision requires
   the scope's stop guidance. Do not create a new run to clear it.

**After reservation, stop.** Even zero visible jobs can mean a crash during
dispatch. The start record spends both slots. Reconnect the same request
and ID only to publish retained results. A missing report cannot be
reconstructed by launching the pair again. A published unavailable result
may separately offer one human-approved provider recovery.

For interrupted local work, resume the existing run with the same
implementing contexts. Upgrade all clients before resuming. GateReeve
can publish two retained results and reconcile definitively dead local
verification owners. A dead verification requires a fresh pass. A terminal
planning failure releases the wait for publication but grants no approval.

**Optional startup consent.** The normal pair approval allows no retries.
With explicit approval of a provider-specific `prompt.startupOptions`
question, use its subject for the same `review-rounds` decision. If that
native process could not be created, the corresponding `providerRecovery`
entry may say `preauthorized: true`. Pass that flag, provider and subject
to `review.recover` once. The normal attempt ceiling applies. A timeout
or lost response needs the original recovery rules. Progress reports
preserve the recovery question. Repeating an identical reviewer selection
keeps its identity.

See [runner profiles and reviewed CI jobs](plugin-src/shared/resources/DELIVERY-EXECUTION.md#reviewed-ci-jobs)
for optional stable job labels, advisory checks and strict fallback.

### Review preparation

Before reserving a new pair, GateReeve checks that both review prompts fit.
On long reviews, it can group repeated locations or direct reviewers to
`history/repairs.json` in their read-only workspace. Every repair and required
decision still counts. If even the smallest presentation is too large, the
error reports the size and limit. Check planning and verification inputs for
unnecessary bulk before trying again. The same check runs before a new
recovery attempt. This does not restore previously spent attempts.

The agent does not decide how a qualified candidate is delivered. GateReeve's
`status` (and `next`) reports `delivery`: the procedure for this run, chosen from
its recorded state, and the exact next command. There are three procedures:
local slice, hosted, and Warren-managed. The requirements every boundary shares
stay in one place.

The boundary deliberately refuses to evaluate an ambiguous local state. New
runs default to local slice delivery: commit the intended slice, pin the exact
base and head, run local verification and paired independent review, and record
the accepted checkpoint with `gatereeve slice integrate`. The checkpoint
requires current mandatory proof and acceptance authority; no intermediate PR
or hosted CI is needed. The final FEATURE boundary still requires hosted CI and
the applicable PR policy on the exact reviewed head.

For a standalone hosted slice run (explicit `gatereeve run start
--slice-delivery hosted` or an existing legacy run), the intended code must be
committed, pushed and synchronized with the PR head using the configured
delivery policy. A Warren-managed workload never pushes or opens PRs itself:
hosted slice delivery is unsupported there, and its accepted FEATURE goes to
the host through `gatereeve warren handoff`. Evidence
does not become accepted simply because either type of boundary was started.

Review the resulting evidence and residual risks before requesting another
human's approval.

### 7. Complete or continue the feature

If the feature fits in one PR, the final boundary also verifies the complete
feature against every rubric criterion.

For a larger feature, prefer sequential, independently vetted slices on the
feature/integration branch. Each accepted local slice has a retained checkpoint
identity and exact commit; the next slice uses that head as its base. Optional
`gatereeve slice tag` creates an annotated tag on the accepted commit.
`gatereeve slice backup` requires explicit backup authority and an existing,
observably unprotected remote feature branch; it cannot create a remote branch,
force a push, or push to a protected, development or release branch. Neither
tags nor backup replace acceptance evidence.

At the final FEATURE boundary, review the whole feature and deliver it with the
procedure `status` names: the hosted PR path for a standalone run, or the
host-owned handoff in a Warren-managed workload. Release merge remains
separately authorized.

In a standalone run where you explicitly selected hosted slice delivery
(never a Warren-managed workload, where it is unsupported), continue using small
sequential PRs: submit the slice, wait for its authorized merge into the
integration branch, update that branch, and create the next delivery branch
while keeping the stable feature ID and cumulative record. Hosted delivery
branches may include the same feature ID plus an ordinal and description:

```text
as-1234-customer-export
as-1234-customer-export-02-web-interface
as-1234-customer-export-03-observability
```

Each slice remains small and independently reviewable while the feature documents
retain the reasoning and progress of the whole effort.

### Choose how a project completes

Before a final merge, have the operator set the project's release policy in
`gatereeve-release.json` in the Git common directory. GateReeve's own repository
uses Release Conductor. Other repositories explicitly choose `external` for
verified deployments or `integration-only` when verified integration fulfills
the release obligation. Finalization and retention still apply in both modes.

If an existing run is stuck at `INTEGRATED`, keep its verified merge and use a
fresh reading of the running deployment. Follow the
[policy examples, signed snapshot format and recovery steps](plugin-src/shared/resources/PROTOCOL.md#project-release-policy-and-completion)
to refresh release evidence and check completion without redeploying.

### When a PR was merged outside GateReeve

If someone merges the feature's PR on GitHub directly, the run still shows an
unmerged PR. Record what happened with
`gatereeve reconcile-merge --number <PR> --source-repository <alias> --reason "<why>"`.
GateReeve checks the merge on GitHub and records it as an **outside,
ungoverned** merge: it never counts as acceptance or merge authorization. A
final PR into the release branch closes the run (it shows as closed by an
outside merge, not as a governed completion); a slice PR lets the run move on
to the next slice.

### Decide the follow-ups

Reviewers report findings that do not block: low-severity ones, and medium
ones the round 4-5 schedule demotes. Some gates also report conditions the
branch did not cause, such as a vulnerability already on the base branch.
GateReeve keeps each one as a **follow-up** and refuses Completion until every
follow-up has a decision:

- **accept the risk**: you have seen it and it does not need work;
- **new work**: GateReeve files a GitHub issue in the follow-up's repository
  (or reuses the open one for the same finding), or records a seed for the
  next feature when the repository has no GitHub remote;
- **reject**: it is not a real problem.

The defaults are: low accepts the risk, medium becomes new work, and a
pre-existing condition becomes new work at any severity. A high review
follow-up has no default; until you decide it, it blocks the release merge.
To take the defaults, answer "accept the defaults" when the agent asks. Goal
runs apply them on their own before the PR is ready and stop for you on an
open high; in a Warren-managed workload the host applies them when it
finalizes the delivery.

### How closely should I review this PR?

Read the GateReeve section in the GitHub description. For example, **Low
residual risk · Standard review** could mean a saved sort preference might
reset on refresh. Both reviewers judge the inconvenience minor, but the new
panel lacks a current screenshot. Check the panel yourself. Expand the evidence
to see the two judgments, local tests, affected files and remaining uncertainty.

Both reviewers assess each PR independently. Each failure starts with the
likelihood and the harm to one consumer. For material or worse harm, broad
reach, difficult recovery and difficult detection can raise the rating by up to
two levels. Irreversible effects set a minimum of high for material harm or
worse. Only demonstrated safeguards reduce risk. An independently enforced
activation approval can separate today's exposure from the activated change.

| Likelihood | Minor | Material | Severe | Critical |
| --- | --- | --- | --- | --- |
| Low | Low | Moderate | Moderate | High |
| Moderate | Low | Moderate | High | Critical |
| High | Moderate | High | Critical | Critical |

The highest supported residual assessment wins. Missing risk evidence gives
`risk:unknown`. A peer's credible concerns and verified local evidence stay
visible even if the other assessment is unavailable. When neither reviewer
reports a scenario, a low calculation requires both reviewers to explain
independently and with high confidence why no credible scenario exists.
High or critical risk calls for detailed review. A need for a particular
expert takes precedence.
Expedited review requires low risk, two high-confidence judgments, adequate
local proof, applicable visual evidence and no unresolved exclusion, material
finding, waiver or human decision. Other changes get standard review. The
`risk:` and `review:` labels give guidance only. No approval or merge follows.

#### Repository policy

GateReeve reads `.gatereeve/risk.json` from the pinned base. A policy change
itself requires ordinary scrutiny. For example, a repository might require
paired views, protect its release directory, and narrow the finance hint.

```json
{
  "hardPaths": ["release/"],
  "categories": {"finance": ["payments/"], "clinical": ["records/"]},
  "floors": {"records/": "severe"},
  "visuals": "paired"
}
```

Use exact paths or a trailing slash for a directory prefix. A category array
replaces its path hints. Set a category to false to disable it. Defaults cover
access, secrets, integrity, privacy, finance, infrastructure (including network
exposure), contract and governance. Reviewers must independently explain
false positives and identify indirect effects. Optional `examples` and
`expertise` are arrays of short explanations. A matching floor applies to the
PR's scenarios. Visual options are `visible` (default), `always` and `paired`
(matching base and current views for visible changes). Invalid policy prevents expedited review.

Use `gatereeve publish-review --source-repository <alias>` to refresh the PR.
If attachments are unavailable, upgrade GitHub CLI to a version supporting
`gh pr edit --attach`. GateReeve skips uncertain media and explains the gap.
Use `gatereeve risk-observe --json` to inspect classifications and subsequent
decisions. Provide a JSON file with the assessment ID in `id`, a reason and
`feedback` of `overclassified` or `underclassified` to record a correction.
Only supply `activeMs` for measured work. Elapsed decision time includes waiting.

The summary lists each follow-up with its decision and issue
link. `follow-ups.md` in the feature folder is a generated view (never edit
it), and `gatereeve follow-ups` lists them. A finding a later review marks
resolved is `fixed` and needs no decision. Reviewers sometimes reuse a finding
ID for a different defect; GateReeve treats a re-raised ID as the same finding
only when the reviewer says it is still present, so each follow-up describes
one finding. A follow-up is not a waiver: a
waiver accepts a gate that did not pass, while a follow-up records what to do
about a finding that never blocked.

## What the workflow creates

Specced work uses one cumulative feature folder:

```text
docs/issues/<featureId>/
```

The feature ID is stable across local slice checkpoints and sequential hosted PR branches. When an external task
number exists, preserve it in the ID—for example,
`as-1234-customer-export`—while storing the external task itself as structured
workspace configuration rather than relying on the name alone.

| File | What it tells you |
|---|---|
| `interview.md` | Your settled answers, examples, constraints, and open design questions |
| `design.md` | The approved problem definition and chosen solution shape |
| `spec.md` | Observable acceptance criteria and the verification rubric |
| `plan.md` | The implementation strategy mapped to rubric criteria |
| `issues.md` | The operational breakdown and current status of the work |
| `tracker.md` | Rubric progress, evidence, and the slice or PR log |
| `scratchpad.md` | Decisions captured while the implementation is moving |
| `decisions.md` | Human-promoted decisions worth preserving permanently |

At a governed slice or PR boundary, the workflow retains candidate evidence,
including evaluation, independent review, and related reports. Hosted delivery
also prepares the PR evidence packet. Treat these as evidence for one delivery slice; treat the feature folder above as the
cumulative record for the complete feature.

### Where run data lives

The run itself is kept outside your checkout, in a per-user **run store**: its
workflow database, retained review objects, progress and handoff reports. The
store is under `~/.local/share/gatereeve/run-stores`, or under
`GATEREEVE_RUN_STORE_ROOT` when you set it. Removing a worktree never removes
run data, and nothing in a run store is ever committed. Worktrees of the same
repository on one machine share a feature's run.

- **Older runs.** A run started before this change kept its store in
  `docs/issues/<featureId>/.gatereeve-current/`. GateReeve moves it on the next
  write. To move every idle one in a checkout and its worktrees at once, run
  `gatereeve store migrate --all <checkout>`.
- **Cleanup.** `gatereeve store sweep` previews every store and its harvest
  state. A store is removed only after the telemetry harvester has recorded a
  harvest covering its last change, and only when you confirm it. Removal is
  permanent.

`RUN-STORES.md`, in the plugin's resources, has the full layout.

## Feature identity and workspace configuration

For a single-repository feature, the repository root can also be the workflow
workspace root. For a product composed of several repositories, create one
workspace above them and use a single `.agentic-workflow.json` to define the
stable feature ID and participating repositories.

The agent should create or maintain this configuration when sequential delivery
or a multi-repository feature requires it. A typical shape is:

```json
{
  "schemaVersion": 1,
  "featureId": "as-1234-customer-export",
  "externalTask": {
    "id": "1234",
    "url": "https://tracker.example/tasks/1234"
  },
  "repositories": {
    "product": {
      "path": ".",
      "remote": "origin",
      "integrationBranch": "main"
    }
  }
}
```

Without this file, the workflow retains legacy behavior: the current Git
repository is the workspace, the current branch name is the feature ID, and the
feature documents live in that repository.

## When to invoke a skill directly

Natural-language requests are preferred because they work in both Codex and
Claude Code. Name a skill when you want to force one specific operation or make
your intent unambiguous.

| What you want | What to ask for |
|---|---|
| Run the complete lifecycle | “Use the software-development-workflow skill.” |
| Interview and synthesize a design | “Run workflow-design” or “Grill me about this feature.” |
| Configure profile and branch prefix | “Run workflow-setup.” |
| Diagnose an installation | “Run workflow-doctor and preserve its real exit status.” |
| Create or repair feature documents | “Run workflow-branch-bootstrap.” |
| Evaluate implementation against the spec | “Run workflow-spec-evaluate.” |
| Run the governed slice or PR boundary | “Run workflow-pr-boundary.” |
| Review a PR or local diff | “Run workflow-pr-review.” |
| Produce a visual reviewer-oriented walkthrough | “Run pr-explainer.” |
| Capture a decision immediately | “Run workflow-decision-record.” |
| Save resumable session state | “Create a checkpoint.” |
| Transfer work to another agent | “Create a handoff for `<recipient>`.” |

The Pattern Review family is intentionally more specialized. Ask for
`pattern-help` to see its operations. In ordinary feature work, the PR-boundary
workflow runs the applicable pattern gate; users do not need to orchestrate the
complete rule-learning lifecycle manually.

## Prepare a GitHub issue

The GitHub namespace prepares an issue without submitting an execution workload.
From an existing named feature branch, run:

```sh
gatereeve github prepare 123
```

Or create a fresh topic worktree using
`gatereeve github prepare 123 --feature tb-issue-123 --worktree /path/to/worktree`.
Preparation records the observed issue snapshot and starts or resumes supervised
full planning. Follow the normal design interview and design approval, draft and
validate the specification, then record the actual human approval using
`gatereeve decide approve-spec` with the exact validated spec hash. The approval
does not authorize implementation. Plan/issues may be prepared now or later.

After committing and explicitly pushing the approved artifacts to the feature
branch, run `gatereeve github prepare 123 --finalize` in that worktree. The
structured handoff identifies the exact published commit, original base, target,
issue snapshot, retained approval and validation references. A changed issue,
unapproved or uncommitted requirements, or missing exact remote commit refuses
preparation. A handoff is not an implementation grant or execution admission.

Two things do not count as a change, so a redispatch after an upgrade needs no
new approval when nothing you approved changed:

- **The issue's update time.** The issue counts as changed when its title,
  body or state changed (or it is another issue). A moved `updatedAt` alone,
  for example from comments including GateReeve's own park comments, does not
  count; the handoff keeps the snapshot recorded at preparation.
- **A newer validator build.** The spec-validation proof names the validator
  build that made it. When a GateReeve release changes that build, the proof
  stays current if the current validator, run on the same validated spec bytes,
  passes with the same policy, acceptance criteria and rubric rows (warnings may
  differ). Otherwise run `gatereeve validate-spec` again. A changed spec or
  design always needs a new validation. The same applies to an in-flight run's
  milestones after an upgrade.

### Run a prepared feature in Warren

Run the Warren operator on the same trusted host as the dedicated Warren local
runtime. Provision the immutable GateReeve package and Node executable, a
private operator configuration, separate retained state roots and a dedicated
read-only workload lease mount. Do not mount the operator configuration,
Warren token, evaluator homes, source archive, or authoritative ledger into
the workload. Both native reviewer subscriptions must pass actual independent
preflight; a version string or discovered binary is not qualification.

Supply the finalized preparation JSON and a private human grant JSON containing
the exact mandate, recorded human authority and finite continuation allowance.
The grant may also name the workload's `model`.

    gatereeve warren dispatch preparation.json --host-config host.json \
      --grant grant.json --request-id issue-123-first --cwd /path/to/prepared/worktree
    gatereeve warren status wf-... --ledger-root /path/to/ledger

The private host configuration is schemaVersion 1; it names instanceId,
projectId, baseUrl, tokenFile, dataRoot, ledgerRoot, checkpointRoot,
sourceRoot, reviewRoot, leaseDirectory, scratchRoot, installation
(archive, packageRoot, nodePath), package (version, digest), and reviewers
(claude-code executable/model, codex executable/model/home), and optionally
policyFile (see Parks, the questions inbox and the sweep) and consoleUrl
(see Park links below). Retained
directories and configuration must be private and canonical; leave a new scratchRoot absent so its managed ownership record can be initialized. The package
archive and installed bytes are checked, not just the version. Bootstrap rechecks
the actual mounted package file inventory and toolchain path against the host
observation; a new workload cannot deliver without its retained exact runtime pin. The token
file is the private Warren operator-client JSON, never an argument or prompt.

**Sandbox mounts.** Warren's local runtime mounts into the workload only the
paths listed under `[sandbox] read_only_paths` in the Warren project's
host-clone `burrow.toml` (for example
`~/.warren/data/projects/<owner>/<repo>/burrow.toml`). List the installed
package root, the Node executable (and its real path, when it is a symlink)
and the lease directory there, or a directory that contains each of them, for
example:

    [sandbox]
    read_only_paths = ["/home/me/.local/share/gatereeve-warren-pilot/<release>/package", "/home/me/.nvm/versions/node/v24.19.0", "/home/me/.local/share/gatereeve-warren-pilot/<release>/state/lease"]

Warren reads this file line by line: keep the array on one line, and note that
`#` starts a comment anywhere on the line and that paths that do not exist
are skipped. Update it for every new release directory. Every dispatch,
including a continuation, checks these mounts before it reserves or sends
anything. When one is missing it fails with `Warren sandbox cannot see the
<role> <path>`, naming the `burrow.toml` to edit; nothing is reserved or
spent. Only Warren's local runtime is supported, and dispatch needs the
project's `localPath` from Warren's operator API.

Before admitting a new workflow, dispatch runs the same repository setup
check as a goal grant against the prepared commit (a replay of an admitted
workflow is not re-checked). A blocking gap refuses dispatch and names
each gap with its remedy, plus a policy-file snippet where one applies. Warren
delivery needs hosted CI, so a hosted-CI gap has no policy override: fix the
setup and dispatch again.

Every new dispatch names its model explicitly, as Warren's `modelOverride`:
the grant's `model`, else the policy file's `model`, else `claude-opus-5-5`.
The model is pinned in the admission, and continuations reuse it. A workflow
admitted before this pin keeps sending no model.

Dispatch observes one logical workflow through local handoff, exact Warren
delivery and exact-head hosted CI. The controller publishes final acceptance
using the existing GateReeve core; green CI alone does not mean ready. A
bounded pre-approved CI remedy policy can identify the workflow ID, failed
job, failed step, substantive remedy and actual human authority; pass
--ci-remedy-policy to dispatch or coordinate. Only that matching genuine
failure may trigger a continuation; unknown, ambiguous or nonremediable
failures stop. No automatic extra allowance or merge.

    gatereeve warren coordinate wf-... --host-config host.json
    gatereeve warren observe wf-... --host-config host.json
    gatereeve warren observe wf-... --host-config host.json --recover-controller
    gatereeve warren continue wf-... --host-config host.json \
      --request-id issue-123-recover --remedy "Recover the observed interrupted workload"
    gatereeve warren continue-target wf-... --host-config host.json --request-id issue-123-target
    gatereeve warren extend wf-... --host-config host.json --operation-id grant-123 --grant extension.json
    gatereeve warren repin wf-... --host-config host.json --operation-id repin-123 --grant repin.json
    gatereeve warren continue-ci wf-... --host-config host.json \
      --request-id issue-123-repair --ci-run 123 --ci-attempt 1 --remedy "Concrete approved remedy"
    gatereeve warren finalize wf-... --host-config host.json --ci-run 123 --ci-attempt 1
    gatereeve warren cancel wf-... --host-config host.json --operation-id cancel-123 --authority authority.json
    gatereeve warren resume wf-... --host-config host.json --operation-id resume-123 --authority resume-authority.json

An interrupted dispatch with a durable explicitly unsent reservation may
retry the exact original request after recovery. For delivered continuations,
the full current CI inventory or protected target must still establish the
original trigger; a superseded unsent intent is discarded without spending
allowance and the coordinator reobserves, including when the release target
advances. Explicit operator-selected CI failures and automatic single-failure
policies retain their original distinct criteria on retry. Only one atomic submission
claim can send its POST. A claimed or legacy ambiguous dispatch must be
reconciled, never reposted or submitted under a fresh identity. Cancellation
discards only a known-unsent reservation; an explicit resume starts a new
automatic request epoch. Otherwise only a definitive validation rejection
confirmed absent from exact observed Warren requests can clear an ambiguous
reservation; a later dispatch uses a separately explicit request.

**Coordinator bound and handoff.** `--timeout-seconds` (default 1800) bounds
the coordinator's own waits: for the workload's workspace to start, and for
delivery, hosted CI and finalization after the workload ends (each gets a
full window). It does not bound a live workload. Once connected, the
coordinator serves the workload's leases until the run ends or the workflow
is cancelled. The leases belong to the live workload: no coordinator removes
them while the ledger records their writer as active. If a coordinator stops
while its workload is live, it hands off. On an error it releases its lock,
keeps the lease files and reports `phase: controller-handoff` without a
handback. A crash, signal or host restart leaves the same lease files and a
lock naming a dead process. The sweep restarts a controller whose lock is
missing or dead (`coordinate --recover-controller`), and the successor adopts
the leases by replacing each file atomically. Meanwhile the workload's
GateReeve calls wait and retry for up to 15 minutes, re-reading the lease
file each time, and only when the request could not have reached a host: a
missing lease file, a refused connection, or a 401 under a token the lease
file has since replaced. A successor removes the leases of writers that have
ended and its own interrupted temporary lease files; any other entry in the
lease directory stops it.

**Transient GitHub reads.** While the coordinator runs, a read-only GitHub
request that fails transiently is retried in place: an HTTP 5xx, a network
failure, a `gh` timeout, or an empty or truncated JSON body (including a
paginated list whose pages do not add up to its total). Only that read is
reissued, at most 5 times, after pauses of 5, 10, 20, 40 and 60 seconds, and
only while the pause plus the read's own 30-second timeout ends before the
coordinator's deadline. Each retry prints a `transient-retry` event with the
API path, attempt, pause and error. An HTTP 4xx, a changed delivery identity,
a failed write (a PR-body edit, an issue, a Warren dispatch) and an
unrecognized error are never retried and park as before. A read that still
fails after its retries parks in the same phase, and its blocker starts
`After N transient retries:`. When the coordinator returns, no read it started
is reissued. Reads outside the coordinator (preparation,
admission, other commands) are not retried.

The optional controller recovery
flag checks that the prior PID is dead and that the only stale lease files
belong to the exact active writer; it never kills a process or removes any
checkpoint/native review. A live/reused/unverifiable owner or foreign lease
blocks recovery. A lost native attempt remains uncertain and is not replayed
as new work. A stopped undelivered workload can continue explicitly under
the same retained mandate and allowance; extend records an exact current
checkpoint and human-authorized finite increase without dispatching. An
extension grant cannot carry `codeHealthOptOut`: extend refuses it with an
error, because the code-health opt-out is decided before dispatch (see
[Opt a run out](#opt-a-run-out)). A new
allowance grant permits a fresh automatic reservation for the same genuine
failure without replaying an earlier exhausted reservation.

**Moving a workflow to a newer package.** A workflow is admitted at one
GateReeve package, and every operator action refuses a host configured with
another one. To move a parked or ended workflow to a release that fixes what
stopped it, install the newer package, point the host configuration's
`package` and `installation` at it, and run `gatereeve warren repin` with a
private grant file holding exactly `authority` (your recorded instruction),
`checkpointId` (`lifecycle.checkpoint.checkpointId` from `gatereeve warren
status <workflow> --json`), `previous` (the workflow's current `{version,
digest}`: `lifecycle.packagePin` in the same output, or the admission's
`package` before any re-pin) and `package` (the host's new
`{version, digest}`). The operator
checks the installed files against the package archive and re-qualifies both
native reviewers (the same models as before) under the new package, then
records the re-pin in the ledger. The admission, mandate, checkpoint, allowance
and park history stay the same; the ledger keeps every earlier package in
`packagePins`, and the next workload bootstrap accepts only the new package.
It never dispatches: continue or answer the park as usual afterwards. A
cancelled workflow is resumed first; an active one is not re-pinned. Nothing
re-pins a workflow implicitly.

**Stamped packages and re-pin order.** Pack each release's CLI with
`npm run pack:release --prefix cli -- <tag> <destination>` from a checkout of
the release tag, not with a plain `npm pack` (see RELEASING.md). The packed
`package.json` then carries the tag's full version (for example
`0.1.0-rc.46`), and the package carries the release record
`resources/package-release.json` (tag, version and source commit); the host
refuses a package whose record does not name its own version. A re-pin
compares the workflow's current package (its retained, verified file
inventory) with the host's new one:
- The new package must be stamped by `pack:release`. An unstamped package
  is refused, whatever its version, because an unstamped `0.1.0` can come
  from any release.
- Between stamped packages, the new version must be strictly newer by
  Semantic Versioning. An older RC, or the same RC with another digest, is
  refused; a rollback is a cancellation and a new dispatch.
- A current package that is an unstamped build of stamping-era source (it
  contains `scripts/pack-release.js` but no release record) is refused,
  whatever the versions: its release can't be known. Cancel and dispatch
  again on a stamped package.
- One-time move from a pre-stamping pin: packages built before
  `pack:release` existed (such as rc.42's) carry version `0.1.0` and no
  `scripts/pack-release.js`. Such a pin moves to a stamped package whose
  `X.Y.Z` is `0.1.0` or higher (for example `0.1.0-rc.46`), since every
  stamped package is built from later source. This applies only when the
  current version is exactly `0.1.0`, the only base version released before
  stamping, and only ever as RCs.

**Planning proof after a re-pin.** The run's spec validation was proven by
the validator of the package it ran under. When the newer package's
validator differs (for example rc.42's `planning-facts/2` and rc.46's
`planning-facts/3`), host finalization of a re-pinned workflow refreshes that
proof before its final Verification: it runs `spec.validate` again on the
unchanged documents, recorded in the run under the latest re-pin
(`repin-spec-validate-<tag>`), and a spec validated under an earlier policy
is grandfathered as usual. The host final checkpoint accepts that one
validation only when the host's own validator reproduces it. A changed spec
or design is never refreshed and still refuses: it needs the workflow's own
`validate-spec` and authorization.

Ordinary verified protected target drift is incorporated in a bounded
continuation, never a development sink. All current exact-head Actions runs,
check runs and commit statuses must qualify; the reviewed required job names
can span workflows. The host records the latest observed check set for the
delivered head: if CI goes green, then red, then green again with the first
set, that set is the latest again and the earlier observations are kept. When
the host's retained final Verification no longer applies because its host
execution environment changed (for example PATH), finalize runs a fresh
Verification for the same candidate and CI attempt under a new operation
identity instead of replaying the old result; unchanged hosts replay it. A stopped blocker is retained; when a previously
delivered exact PR still exists, it becomes a visible draft listing unmet
gates, not an accepted or newly delivered head. An intentional cancellation is retained before
requesting remote cancellation. Explicit resume clears a reconciled
cancellation; it neither dispatches work nor increases the allowance.
Status distinguishes the retained workflow
and execution/delivery records; recorded-ready-pr is historical until live
qualification is refreshed. The final PR is unmerged.

### Parks, the questions inbox and the sweep

When a Warren-managed workflow can't continue, it parks: the workload ends,
the checkpoint is kept, and only a human answer resumes it. Each park carries
one structured question:
- the question itself;
- its context (blockers, run, checkpoint, issue or PR);
- 1 to 8 options, each stating exactly what it authorizes;
- a recommended option;
- a reason class: `authority`, `judgment`, `clarification` or `external`.

Inside a workload the agent raises the question with `goal.park` and no PR.
The host classifies its own handbacks, such as an exhausted allowance, failed
CI or open high follow-ups.

`gatereeve warren sweep` is a one-shot command for a Dagu timer (Fleet's
`gatereeve-warren-sweep` job runs it every 5 minutes on Playpen). For every
non-terminal workflow in the ledger, it:
- **Posts new parks once per channel:**
  - to the Warren questions inbox;
  - as a GitHub comment on the PR, or on the issue when there is no PR yet;
  - as one Slack DM line through the Daily Brief bot (`SLACK_BOT_TOKEN` and
    `SLACK_TARGET_USER_ID` from Dagu's private environment).
- **Retries only a failed channel:** a Slack DM at most 3 times, never one
  whose delivery is uncertain. A channel failure never changes workflow state.
  A Slack DM is recorded `pending`, then `sending` just before the request. A
  sweep killed before the request leaves `pending`, and the next sweep sends
  it. A sweep killed after the request started leaves `sending`, and the next
  sweep records it `uncertain` without sending it again. So does a `pending`
  written by an earlier GateReeve version, which recorded it before the
  request.
- **Turns an answer into recorded human authority** and resumes from the
  checkpoint: an allowance extension, a continuation remedy, a follow-up
  decision, cancellation, or "handle in T3", which closes the question and
  leaves the workflow parked. A late answer first catches up with release-target
  drift.
- **Rejects an answer it can't apply,** says why, and asks again, at most 3
  times; after that the park is flagged "needs T3".
- **Withdrawals:** a console withdrawal latches cancellation; a controller
  withdrawal changes nothing.
- **Controllers:** restarts a dead controller with a detached
  `coordinate --recover-controller`.
- **Digest:** sends one Slack digest a day of questions open longer than 24
  hours and of "needs T3" parks.
- **Budget:** stops starting new work after `--budget-seconds` (default 240).
  It exits 2 and starts with the unvisited workflows next time.

    gatereeve warren sweep --host-config host.json
    gatereeve warren answer wf-... --host-config host.json --option extend-2
    gatereeve warren answer wf-... --host-config host.json --option direction --note "Use the v2 API"
    gatereeve warren answer wf-... --host-config host.json --option retry --label false-block

**Park links.** The GitHub comment, the Slack DM and the digest link the
question's inbox page, `<consoleUrl>/questions/<id>`. `consoleUrl` is an
optional host-configuration key: the Warren console's `https:` origin as the
human's devices reach it, such as the tailnet HTTPS address on Playpen. It
must not be loopback and has no path. `baseUrl` stays the operator API
address. Without `consoleUrl`, a non-loopback `baseUrl` is used. With a
loopback `baseUrl` there is no link: the comment names the question ID, says
the host has no external console address, and lists the on-host answer
commands. Slack and the digest then link the GitHub comment.

**Fallback answers.** `warren answer` gives the same answer when the inbox
can't be used.
- **With the inbox:** when the inbox holds the open question, the command
  answers it there.
- **Without the inbox:** it records the answer in the ledger with CLI
  provenance; a later sweep withdraws the stale inbox question.
- **Refused:** notes matching a secret pattern, and a second answer to the
  same park.

**False blocks.** The `false-block` label marks a park as a GateReeve false
block. The original class is kept beside it for park-rate counting.

**Amendments.** An "Amend the requirements" answer is passed to the
continuation word for word. The agent either asks a clarification question or
records a human `amend` and restates it as a spec diff. The sweep posts that
diff once, and the published review summary lists it under "Requirements
changed mid-run by human answer".

**Secrets.** Every surface the sweep writes is redacted: the Warren token,
GitHub and Slack tokens, secret patterns, and the private host paths.

**Host policy file.** An optional `policyFile` key in the host configuration
names a private JSON file (mode 0600, one link, at most 64 KiB) that
pre-authorizes three kinds of answer at dispatch, and can set the dispatch
model:

    {
      "schemaVersion": 1,
      "authority": { "instruction": "Standing instruction in your words", "context": "Who, when, why" },
      "continuationAllowance": { "autoExtendBy": 2, "maxTotal": 6 },
      "codeHealthOptOut": { "repositories": ["owner/name"] },
      "ciRemedies": [{ "repository": "owner/name", "failedJob": "test", "failedStep": "npm test", "remedy": "..." }],
      "model": "claude-opus-5-5"
    }

How the policy applies:
- **Validation:** dispatch validates the file. An invalid file is refused,
  naming the key, and is never partly applied.
- **Snapshot:** dispatch snapshots the file into the ledger. Later edits don't
  affect a dispatched workflow, and the sweep never reads the live file.
- **Precedence:** an explicit per-run input wins for the same kind and scope:
  the grant's allowance, `--ci-remedy-policy`, or a recorded opt-out.
- **What each kind does:**
  - `codeHealthOptOut` records the human opt-out on the prepared run before
    admission.
  - `continuationAllowance` extends an exhausted allowance instead of asking,
    up to `maxTotal`.
  - `ciRemedies` act like `--ci-remedy-policy` for a matching job and step.
  - `model` is the dispatch model when the grant names none.
- **Low follow-ups:** accept-risk is already the built-in default, so the file
  has no key for it.
- **Snippets:** after an allowance or CI-remedy answer, the inbox outcome and
  the GitHub comment show a paste-ready snippet that would have pre-authorized
  it. A code-health setup gap found before dispatch shows the
  `codeHealthOptOut` snippet. The console never writes policy.

## Common operating patterns

### Resume work in a new session

Start the new session in the same workspace and say:

> Resume feature `as-1234-customer-export` using its workflow documents. Inspect
> the current repository, accepted checkpoint and any hosted PR state before continuing.

The agent should recover from the cumulative feature record, Git state, and any
current checkpoint rather than asking you to retell the feature history.

### Ask for a checkpoint

Use a checkpoint when you expect to pause and resume with the same agent:

> Create a checkpoint before we stop.

`CHECKPOINT.md` and `.checkpoints/` are local resumability artifacts. They are
not a substitute for maintaining `interview.md`, `tracker.md`, or decision
records, and they normally stay out of source control.

### Transfer work to another agent

Use a handoff when responsibility moves to a different agent or harness:

> Create a handoff for a new Codex agent whose objective is to complete the
> next delivery slice.

The agent will ask for the recipient and objective before writing the handoff.
Handoffs live under `.handoffs/` and normally stay out of commits.

### Review work without implementing it

Say exactly what you want reviewed:

> Review PR 123 using workflow-pr-review. Do not modify the branch.

The reviewer should begin read-only, distinguish blocking findings from
optional suggestions, and cite concrete evidence.

### Check whether reviews are converging

After several real runs, ask:

> Show the convergence measures for the runs since the last upgrade.

The agent runs `gatereeve metrics convergence --since <date> --format markdown`
(or you can, or open **Load convergence measures** in the desktop metrics
card). It reports four measures from the local metrics store:

1. **Rounds to PASS.** The median number of paired review rounds until a
   review scope passed, with open scopes counted at their current round. Met
   when the median is 3 or fewer and no run waived the review after a FAIL
   streak.
2. **Demoted findings.** Findings a reviewer marked blocking that the round
   schedule did not let block (low severity, or medium non-regressions in
   rounds 4-5), by severity, and whether each records its severity and failure
   scenario, and how many follow-ups are decided (accepted, new work,
   rejected or fixed) versus still undecided. Runs recorded before follow-up
   records make this part not measurable.
3. **Escaped defects traced to demoted findings.** A count, with no target:
   escaped defects whose confirmed origin is a demoted finding.
4. **Second opinion.** For each reviewer provider, how often it was
   UNAVAILABLE and how many findings it reported. Met when every provider is
   below 10% and reported findings.

Each reading is `met`, `not met` or `not measurable`, with its denominator.
Runs recorded before this version, and in-progress review scopes, make a
measure not measurable rather than met. A per-reviewer table shows each
provider and model's result statuses, UNAVAILABLE reasons and corrected or
rejected verdict rules. These are observations of your recorded runs, not
proof that the workflow improved; details are in
[PERFORMANCE.md](plugin-src/shared/resources/PERFORMANCE.md#convergence-measures-current8).

To link an escaped defect to the demoted finding that let it through, name the
finding when you confirm the origin; the agent records the origin link as
`finding:<result-hash>:<finding-id>`.

### Work without the workflow temporarily

You can explicitly ask an agent not to use the workflow for one task. To pause
it across sessions, use the native plugin enable/disable controls described in
[`INSTALL.md`](INSTALL.md#1-pause-or-resume-the-workflow-at-any-time). Your
profile and branch-prefix configuration remain intact.

## Code health

Runs started on this version require a **code-health check** at every PR-boundary
review round, in full and light runs. GateReeve compares Habit Hooks findings on
the changed files at the merge base and at the head, using the head's
configuration with inline suppressions neutralized on both sides. A round fails
only when the branch adds enforced smells: more issues of one rule in one file
than the merge base had. Existing smells stay advisory, and the agent receives
Habit Hooks coaching for what it introduced. Runs that were already in progress
when you upgraded keep their old rules.

### Set it up

1. Run `gatereeve code-health init --preset moderate` in the repository. It writes
   `.habit-hooks/` (including the vendored GateReeve plugin that enforces
   floating and misused Promises and swallowed exceptions), plus ESLint,
   `tsconfig.json` and Ruff configs with moderate limits: 40-line functions,
   5 parameters, complexity 15, depth 4 and 500-line files. Existing files are
   never overwritten; `init` says what to add to them by hand.
2. Install the tools it lists, for example
   `npm install --save-dev eslint typescript typescript-eslint …` and
   `pip install habit-hooks habit-hooks-typescript habit-hooks-python ruff deptry`.
3. Check the setup with `workflow-doctor --repository <path>` or
   `gatereeve code-health doctor`. Both report every missing piece with its install
   command and the effective thresholds. Nothing is installed for you.
4. Commit the files. They are governed configuration (step below), so the first
   run reports an approval subject.

Agents run the check during implementation with
`gatereeve code-health --base <integration branch>`. At the boundary, they add a
Verification check with `purpose: "code-health"`. The core runs the wrapper itself
and ignores the command an agent supplies for it. Ordinary final `ci` Verification
re-runs it on the exact head, because hosted CI does not. A Warren-managed
FEATURE after sandbox reap instead retains the original passing code-health
receipt from the exact delivered candidate, baseline and approvals, consumed
by both qualified native reviews. The final Verification explicitly references
that prior execution; it does not rerun project sensors on the credentialed
host or treat a hosted job name as code-health proof. Missing, changed or
failed retained evidence blocks readiness; exact-head hosted CI remains required.

### Approve configuration changes

Changes to `.habit-hooks/**`, ESLint, tsconfig, Ruff or knip config, the lint
tables of `pyproject.toml`, and any paths listed in `.habit-hooks/code-health.json`
(or the older `.habit-hooks/gatereeve.json`, which is still read) make the check
UNAVAILABLE until you approve that exact change. Loosened thresholds, snoozes and narrower scope all need your approval. The check names
the subject; record it with:

```bash
gatereeve decide approve-code-health-config --subject <sha256:…> \
  --instruction "Approve this code-health configuration change." --context "…" --reason "…" --consequences "…"
```

A later edit to any governed file needs a new approval. Agents cannot record it.

### Opt a run out

If a repository should not use the check for a run, record the opt-out yourself:
`gatereeve decide opt-out-code-health --subject <status codeHealth.optOutSubject> --instruction … --context … --reason … --consequences …`,
or start the run with `codeHealth: {optOut: true, authority}`. An opt-out lasts
for that run only. For a Warren run, record it on the prepared run before
`gatereeve warren dispatch`: admission refuses a run whose code-health setup is
missing at the prepared commit unless the opt-out is already recorded, and
`gatereeve warren extend` refuses a grant that carries `codeHealthOptOut`. Agents cannot opt a run out. A flag in `.agentic-workflow.json`
has no effect. The PR review summary states every opt-out. For a single candidate,
a scoped human `waive` of the `code-health` gate accepts a FAIL and keeps the
original outcome on record.

### Judging the rollout

Three counts show whether the default-on check is working for you. All three
come from records GateReeve already keeps:

- **Opt-outs:** `opt-out-code-health` decisions per run, visible in
  `gatereeve status` (`codeHealth.optOut`) and in each feature's run journal.
- **Configuration approvals:** `approve-code-health-config` decisions
  (`gatereeve status` `codeHealth.approvals`). Frequent approvals mean the limits
  or the governed set are too tight.
- **Check outcomes and cost:** the `code-health` receipt in each Verification.
  Its `startedAt` and `completedAt` give the duration, and its JSON output
  (`verdict`, `groups`, `counts`) gives the outcome and the new smells.
  `gatereeve status` shows the code-health outcome at acceptance. To list every
  receipt of a feature's run, from its checkout. The run store is outside the
  checkout (see [Where run data lives](#where-run-data-lives)); `gatereeve status`
  names it, whether it has moved yet or not:

  ```bash
  store="$(gatereeve status --json | jq -r '.data.runStore.directory')/objects"
  for result in $(gatereeve read events --json | jq -r '.data.data.events[] | select(.type=="JOB_FINISHED") | .payload.results[].hash'); do
    runner=$(gatereeve read result "$result" --json | jq -r '.data.data.result | select(.gate=="verification") | .runner.hash // empty')
    [ -n "$runner" ] && jq -c '.receipts[] | select(.purpose=="code-health") | {outcome, startedAt, completedAt, output: .stdout.hash}' "$store/${runner#sha256:}"
  done
  ```

  Each line is one receipt. Its `output` is the wrapper's JSON record, read with
  `jq '{verdict, counts}' "$store/<output hash without sha256:>"`.

## Gates and your authority

The most important boundaries are:

- **Design gate:** you approve the synthesized design before specification.
- **Spec validation:** deterministic checks establish that the acceptance
  criteria and rubric are usable before planning.
- **Slice boundary:** exact committed code and evidence are independently
  qualified and accepted before the next slice; local delivery records a checkpoint.
- **Hosted PR boundary:** code and evidence are synchronized with the PR head,
  reviewed and prepared for human review.
- **Feature completion:** every rubric criterion passes against the assembled
  feature, not merely the final slice.

Agents may recommend a decision and execute ordinary development work, but they
do not manufacture your approval. A failed judge or verification gate remains
blocking unless the underlying problem is fixed or you explicitly accept the
risk.

## Troubleshooting

### The workflow did not activate automatically

Start a fresh session and ask the agent to run `workflow-doctor`. For Codex,
also confirm that the plugin's `SessionStart` hook is trusted through `/hooks`.
Do not infer activation merely because a skill can be invoked manually.

### The agent asks for a branch prefix

Run `workflow-setup` and supply your own developer prefix. Do not copy another
developer's prefix. The selected profile and prefix are stored in namespaced
Git configuration and shared by the installed agents.

### The feature documents are missing or inconsistent

Ask the agent to run `workflow-branch-bootstrap` or diagnose the workspace
context. Do not create parallel feature folders merely because a later
sequential PR uses a different branch.

### The slice or PR boundary refuses to proceed

This is often a synchronization safeguard rather than a defect. Check for:

- uncommitted intended changes;
- a local slice whose base differs from the prior accepted checkpoint;
- missing or stale verification or review evidence;
- for hosted delivery only, unpublished commits, absent PR or mismatched PR head;
- a dirty target repository; or
- the wrong repository selected in a multi-repository workspace.

Resolve the reported mismatch and rerun the boundary. Do not bypass it by
reviewing a different diff informally.

### A verification job stays pending for ever

A job whose process stopped without recording an outcome keeps blocking the
proof recorded before it. If the job records its owning process and that
process is gone, `gatereeve abandon-job --job <id> --reason "<why>"` abandons
it. A job started before GateReeve recorded owners cannot be checked that way:
once it is at least 24 hours old, abandon it with your explicit confirmation by
adding `--instruction "<your words>" --instruction-context "<what it is>"`.

### Installation or upgrade checks fail

Return to the troubleshooting section of [`INSTALL.md`](INSTALL.md#troubleshooting)
and preserve the complete doctor report. Diagnose Codex and Claude Code
installations independently.

## Glossary

- **Activity:** work performed by a human or agent, such as design synthesis,
  implementation, or review.
- **Artifact:** durable information consumed or produced by an activity.
- **Exit gate:** a condition that must pass before the workflow advances.
- **Human on the loop:** a person monitors, steers, and authorizes consequential
  decisions while agents execute the detailed work.
- **Follow-up:** a finding that did not block (or a pre-existing condition a
  gate reported), tracked to a recorded decision before Completion.
- **Feature ID:** the stable identity for one complete feature, independent of
  the branch or checkpoint used for an individual slice.
- **Delivery slice:** one coherent, independently qualified unit within a larger
  feature, integrated by a local checkpoint or a hosted PR.
- **Evidence packet:** the reports and provenance produced for one slice or PR boundary.
- **Execution loop:** the agent's fast autonomous work-and-verify cycle.
- **Delivery loop:** the feature lifecycle from intent through accepted slices and final hosted delivery.
- **Learning loop:** the process that turns downstream mistakes into proposed
  rules and tools.
- **Stewardship loop:** periodic review of the workflow itself as models,
  platforms, and needs evolve.

## Further reading

- [`workflow-site/index.html`](workflow-site/index.html) — interactive visual
  overview, when reading from the source repository.
- [`plugin-src/shared/resources/policy/WORKFLOW.md`](plugin-src/shared/resources/policy/WORKFLOW.md)
  — canonical workflow policy.
- [`plugin-src/shared/resources/policy/WORKSPACE-CONTEXT.md`](plugin-src/shared/resources/policy/WORKSPACE-CONTEXT.md)
  — feature identity, multi-repository work, and sequential PR delivery.
- [`INSTALL.md`](INSTALL.md) — installation, configuration, upgrades, and
  native plugin management.
