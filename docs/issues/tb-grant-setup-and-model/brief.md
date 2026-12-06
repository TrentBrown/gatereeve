# Brief - tb-grant-setup-and-model

## Goal

Two pre-dispatch grant improvements for the Warren autonomy program
(TrentBrown/gatereeve#219, whose rule is that authority decisions belong in
the grant before dispatch).

1. **Grant-time setup check (#231).** Before a goal grant or a Warren
   dispatch, GateReeve checks that the target repository is set up for what
   acceptance requires, and reports every gap while the human is still
   present, instead of the run parking mid-way:
   - **code health:** committed Habit Hooks setup (`.habit-hooks/config.toml`
     and `.habit-hooks/gatereeve/config.toml` at the checked commit), or a
     recorded or policy-file opt-out;
   - **hosted CI:** GitHub Actions enabled for the repository; at least one
     committed workflow that runs on pull requests; none of those workflows
     disabled (for example `disabled_fork`); and every secret those workflows
     reference (other than `GITHUB_TOKEN`) present as a repository,
     organization or environment secret.

   Each gap names its remedy and the grant-time answers that settle it. Where
   a Warren host policy kind can express the answer, the report carries a
   paste-ready policy snippet (the #224 D9 pattern): a code-health gap gets a
   `codeHealthOptOut` snippet for the policy file, and for a standalone goal
   run a `run.start` `codeHealth` opt-out fragment.
2. **Explicit dispatch model (GateReeve side of TrentBrown/warren#7).** Trent
   decided on 2026-12-06: "Opus 5.5 default". Every new Warren dispatch
   request carries an explicit model, sent as Warren's `modelOverride` field
   (a string; checked in Warren `src/server/handlers/runs/dispatch.ts` at
   `main` 9f23be5b). The model is resolved once at admission and pinned in the
   admission record: the grant's `model` wins, then the host policy file's
   `model`, then the default `claude-opus-5-5`. Continuations reuse the pinned
   model.

## Scope

In:

- A new protocol module `current/grant-setup.js` that inspects one repository
  (committed files at a given commit through `git`, live GitHub state through
  `gh api`) and returns a structured report: per-area status, gaps with
  `blocking`, remedies, grant options and snippets.
- A runnable entry `protocol/grant-check.js` (`node <plugin-root>/resources/protocol/grant-check.js --cwd <repo> [--policy-file <path>] [--commit <rev>]`)
  that prints the report as JSON and exits 0 when nothing blocks, 1 when a
  gap blocks, 2 when the check itself fails.
- `warren-policy.js`: an optional top-level `model` key; a
  `code-health-opt-out` snippet kind in `policySnippet`.
- `warren-operator.js`: an optional `model` in the operator grant; dispatch
  loads the policy before admission, resolves the model, and runs the setup
  check, refusing dispatch on a blocking hosted-CI gap and naming every gap
  and its snippet. The existing code-health refusal in
  `warren-admission.js` stays and reuses the shared path list.
- `warren-lifecycle.js`: `workflowAdmission` accepts an optional `model`.
- `warren-api.js`: `buildWorkloadRequest` sends `modelOverride` from the
  admission.
- Goal skill (`skills/goal/SKILL.md`): the grant prerequisites add the setup
  check, for the run's repository and for every sibling repository a goal
  thread launches; gaps are reported to the human and the answers recorded in
  the grant (code-health opt-out at `run.start`, accepted local CI or a setup
  fix in the mandate constraints).
- Docs: PROTOCOL.md (Goal autonomy grant prerequisites; Warren policy `model`
  key and dispatch model), USER-GUIDE where it documents the Warren grant and
  policy file.
- Tests for each changed module, and the staged desktop copy regenerated with
  `npm run stage:protocol`.

Out:

- Any change to the core protocol operations, round policy, spec validation or
  the candidate revision (owned by the `tb-park-rate-reducers` thread).
- A new policy kind for accepting local CI. Warren-managed FEATURE delivery
  requires hosted CI, so a hosted-CI gap blocks Warren dispatch with no
  policy override; for standalone runs the human's answer goes in the grant.
- Comparing the model Warren reports it ran against the requested model.
- Release files and version bumps.

## Rigor

Trent chose light rigor for this run with this exact scope in view: the
dispatch brief names the explicit model in the dispatch request and grant,
the grant and policy-file overrides, and the grant-time check. The contract
additions are optional fields: a grant, policy file or admission without
`model` stays valid, and old admissions keep their identity (see the failure
model). If `candidate.prepare` classifies the change as a tripwire (for
example public API), goal autonomy raises the run to full rigor automatically
and the full workflow follows; the agent does not pre-empt that classifier.

## Failure model

- A GitHub API read that fails (no permission, network) for the Actions
  setting or the workflow states is itself a blocking gap
  (`hosted-ci-unverified`): Warren dispatch fails closed, and a goal grant
  reports it so the human settles it while present. Only the secret listings
  may stay unverified; that is a warning, never "ready".
- A user-owned repository has no organization secrets; GitHub answers 422 or
  404 for that listing, which counts as an empty list.
- Blocking hosted-CI gaps: Actions disabled or unreadable, workflow states
  unreadable, or no active committed workflow that runs on pull requests.
- A referenced secret that cannot be found, and a pull-request workflow that
  GitHub reports as disabled while another stays active, are non-blocking
  gaps: workflows can guard optional secrets, and the acceptance CI plan may
  not need that workflow, so they are reported for the human to decide rather
  than refusing dispatch.
- The model name is validated as `^[A-Za-z0-9._-]{1,100}$`; anything else is
  refused at grant or policy load.
- An admission recorded before this change has no `model`. A replayed dispatch
  of such a workflow keeps omitting the model so its admission identity does
  not change, and its continuations send no `modelOverride`, as before.

## Findings log

- 2026-12-06: planning review 1 (Codex) FAIL. F2 (unknown CI facts let
  Warren dispatch proceed) accepted: unreadable Actions setting or workflow
  states are now a blocking gap. F1 (contract changes need full rigor)
  answered in the Rigor section.

- 2026-12-06: Warren `POST /runs` reads the model as `modelOverride`
  (`optionalString`), applies it over the agent frontmatter, and freezes the
  declared model on the run; warren#12 then overwrites `runs.model` with the
  model the CLI reports. Org-secret listing returns HTTP 422 for the
  user-owned repositories TrentBrown/gatereeve, warren and fleet.
- 2026-12-06: `TrentBrown/warren` lists `.github/workflows/acceptance.yml` as
  `disabled_fork`, the #231 instance shape; `TrentBrown/fleet` has no
  workflows.
- 2026-12-06: pull-request detection reads only the top-level `on:` key; a
  plain text match counted `workflow_run` conditions as triggers. Code health
  caps new files at 200 lines, so the hosted-CI half lives in
  `current/grant-setup-ci.js`, and the model-name check moved to
  `contracts.js` to keep `warren-lifecycle.js` within its 500-line limit.
- 2026-12-06: the check run on live repositories: TrentBrown/fleet reports
  both #231 gaps (no code-health setup, no pull-request workflow) as
  blocking; TrentBrown/warren and TrentBrown/gatereeve are ready (Warren with
  non-blocking notes: `ui-design-review.yml` disabled_manually, two missing
  secrets).
