# Spec - tb-mode-selected-delivery-guidance

**Feature:** `tb-mode-selected-delivery-guidance`
**Created:** 2026-12-04
**Issue:** #220 (part of #219; folds in #217, #209, #203)
**Design:** [design.md](design.md), interview D1–D26

## Summary

When this branch is complete, the GateReeve core tells the agent which
delivery procedure applies to its run and the command that performs it, from
the run's recorded state. `pr-boundary.md` states only the requirements that
apply in every mode. Three procedure files hold the mode-specific delivery
steps: local slice, hosted, and Warren-managed. Guidance that assumed
standalone delivery is either mode-neutral or lives in the matching procedure.
Closed-PR delivery is retired (#209), and the USER-GUIDE no longer requires a
draft PR at the boundary (#203). Standalone behaviour is otherwise unchanged.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Project-specific items:

- The Desktop protocol projection (`apps/desktop/resources`, including
  `desktop-projection.json`) is regenerated from `plugin-src/shared/resources`
  and matches it.
- `plugin-src/contracts/workflow-inventory.json` lists every new command file,
  and plugin lint passes.

## Failure model

Handled conditions:

- A governed run with no pinned candidate, a pinned `SLICE` or a pinned
  `FEATURE` candidate.
- Recorded `sliceDelivery` of `local` or `hosted`, including historical runs
  that replay as `hosted`.
- The core running inside the host-admitted Warren workload (checkpoint and
  review runtime present) or outside it.
- An installation whose resources do not include `commands/` (the Desktop
  projection).
- No current run (`current-entry` mode).
- Workspace configurations with `keepPullRequestsClosed` absent, `false` or
  `true`; retained Warren admissions whose configuration carries `false`.

Outside the model, the feature detects and refuses with a clear error, never a
silent best effort:

- A configuration with `keepPullRequestsClosed: true` is refused by every
  resolver with a message that closed-PR delivery is retired and the key must
  be removed. A non-boolean value is refused as before.
- A Warren bootstrap whose admitted configuration carries
  `keepPullRequestsClosed` other than absent or `false` is refused.
- A prepared merge action from before the retirement that records a closed PR
  is refused at re-preparation (identity mismatch), not executed. Open-PR
  actions prepared before the retirement keep their identity (`keepClosed:
  false`).
- `review.publish` or `merge.prepare` without a PR number when the delivery
  branch has no open PR, or more than one, is refused naming what was found.
- `warren.bind` outside the scoped admitted workload, or with any field
  other than the admission identifiers, is refused.

## Acceptance Criteria

- **AC1. Status names the procedure from recorded state.** `status` and
  `next` include a `delivery` object for a governed run (null with no current
  run). It reports `mode` for the pinned candidate (`local-slice`, `hosted`,
  `warren-managed` or `unsupported`; null with no candidate, with a reason),
  `basis` (`sliceDelivery`; `managed` and `managedBy` from the recorded Warren
  binding or, for runs admitted earlier, the bootstrap's recorded Goal grant;
  `executable` from the scoped workload runtime), the procedure and
  requirements files (resource-relative path, and absolute path only when the
  file exists in this installation) and the procedure for each scope.
  Selection: `SLICE` under local slice delivery → local slice (managed or
  not); in a managed run, a `SLICE` under hosted slice delivery or a
  multi-repository `FEATURE` → unsupported with a reason; otherwise managed
  → Warren-managed; otherwise hosted.
- **AC2. `next` follows recorded progress.** `delivery.next` names the step
  and the command rendered through the installation's entry points, derived
  from local recorded state without network calls. `unsupported` mode has
  step `unsupported` with no command and its reason, and no delivery step is
  reported for it. Otherwise: `prepare` (no candidate);
  `requirements` (acceptance is missing anything other than the hosted-CI
  requirement; lists the missing items and names the operation for the first
  one: `candidate.ready` for the readiness declaration, `review.execute` for
  the paired review, `gate.execute <gate>` for another gate); local slice `integrate`
  (`slice.integrate --candidate <hash>`) then `next-slice` after its
  checkpoint, and `accept` first under supervised autonomy when no human
  acceptance of the candidate is recorded; hosted `push` while one or more candidate
  repository has not reached a later step, with the exact command
  `git -C <path> push <remote> <head>:refs/heads/<branch> && git -C <path>
  update-ref refs/remotes/<remote>/<branch> <head>` (the named command
  itself records the remote-tracking ref the next transition reads, whatever
  the clone's fetch refspec); a repository is past `push` when its
  remote-tracking ref equals its head **or** a later step for this candidate
  is recorded for it (a `ci` Verification, its publication, an
  `authorize-merge` naming it, or its observed integration), so a branch
  deleted and pruned after merge never returns to `push`; then `ci`
  (candidate-wide, while only hosted CI is missing: an idempotent
  ensure-open-PR command per repository, `test "$(gh pr list ... --state
  open --json number --jq length)" != 0 || gh pr create ...`, then the `ci`
  Verification), `publish` (`review.publish` selecting the branch's open PR) once
  acceptance qualifies (preceded by the ensure-open-PR command) and until
  this repository's publication is recorded for the candidate. In a goal run
  with a FEATURE, `follow-ups` (`followup.decide` with the policy defaults)
  comes **before** `publish` whenever one or more follow-ups are undecided
  and a repository is still unpublished, so the published summary already
  carries the decisions. This is interview D26's order ("undecided
  follow-ups first") and the goal skill's rule ("Before publishing the final
  summary, apply the policy defaults"); design item 4's one-line summary
  lists the goal steps after `publish` for brevity and is refined here; after publication, `ready` (the endpoint, no
  command) once `GOAL_READY` covers this candidate.
  Otherwise, per repository, `authorize` (`merge.prepare` with the recorded
  PR number) until an `authorize-merge` names its action, then `merge`
  (`merge.execute`) until its integration for the candidate is observed;
  when every repository is integrated, `next-slice` for a SLICE, or for a
  FEATURE `follow-ups` while one or more are undecided, then `complete`
  (`milestone.pass completion`). Warren-managed in the workload:
  `requirements`, then `handoff` (`warren handoff`), then `await-delivery`
  (with the recorded handoff event and commit), then `ready` once the host's
  `GOAL_READY` covers the candidate; outside the workload `host`
  (`warren status <workflowId>`).
  No command contains a placeholder for a value GateReeve holds (the checks
  inside a Verification configuration and the CI run identifiers remain the
  agent's input, as the protocol already says). For a
  multi-repository candidate, `next.repositories` gives each repository its
  own hosted step and commands from its own records. The overall step is the
  **earliest step in the sequence** that a repository has not finished
  (`push` before `ci` before `publish` before `authorize` before `merge`),
  with every repository at that step listed in `commands`; the candidate-wide
  `ci` step starts only when every repository is past `push`. After a hosted
  CI failure (the candidate's latest Verification is a `ci` validation whose
  outcome is FAIL), the step is `ci-failed`: fix locally as a new candidate
  (`candidate.prepare`), run one paired delta round on the fix, then push and
  rerun CI; for a failure the agent attributes to a flaky job, the step's
  label names recording a rerun of hosted CI as a new `ci` Verification on
  the same head. A repository's
  progress is its latest recorded step, and a later record supersedes every
  earlier step: its observed integration implies authorized, published and
  pushed; an `authorize-merge` naming it implies published and pushed (the PR
  number then comes from that prepared action); its publication or a
  `GOAL_READY` for the candidate implies pushed. So a run upgraded after its
  PR was published and authorized goes straight to `merge`. A publication
  made before the upgrade with nothing later recorded has no record; the
  `publish` step republishes, which is idempotent and records it. A managed run recognised from the
  bootstrap Goal grant derives `workflowId` from the retained,
  approval-bound issue snapshot exactly as admission does.
- **AC3. Hosted PR selection and recorded publication.** `review.publish` and
  `merge.prepare` accept the PR number as optional; without it they select the
  single open PR whose head is the checked-out delivery branch and refuse,
  naming what they found, when there is none or more than one.
  `review.publish` records `REVIEW_PUBLISHED` (repository, number, head,
  candidate, review result) in every run.
- **AC4. Managed mode is recorded by the bootstrap.** `warren bootstrap`
  records `WARREN_ADMITTED` (`admissionId`, `workflowId`, `preparationId`)
  through `warren.bind` after verifying admission, on the first workload and
  on each continuation where it is missing; it is idempotent per admission.
  `warren.bind` is refused outside the scoped admitted workload and refuses
  every input field other than those identifiers.
- **AC5. Requirements only in `pr-boundary.md`.** `pr-boundary.md` contains
  the requirements that apply in every mode and directs delivery to the
  procedure `next` names; it contains no push, PR, hosted-CI, `review.publish`,
  merge or closed-PR steps. It keeps each universal requirement: a pinned
  candidate from clean source; explicit readiness that launches nothing; the
  paired review via `review.select`/`review.execute` on actual local
  Verification covering every changed area; the dependency scan and its
  vulnicide guidance; delta reuse; the round policy; the code-health check in
  each round when required; optional pattern review; packet closure;
  acceptance authority (human, standing, delegated or goal/mandated) and the
  tripwire stop; `delivery.resume`; and the autonomous-authority limits.
- **AC6. Three procedures.** `delivery-local-slice.md`, `delivery-hosted.md`
  and `delivery-warren-managed.md` exist in `resources/commands/` and together
  carry every delivery step `pr-boundary.md` used to state for its mode. The
  local-slice procedure carries `slice.integrate` with its proof and
  authority conditions, `slice.read`, optional `slice.tag`, human-authorized
  `slice.backup`, the next slice from the checkpoint, and forbids pushing
  (other than the human-authorized `slice.backup`), an intermediate PR,
  hosted CI, `review.publish` and `merge.prepare`. The hosted procedure
  preserves the standalone steps (push once after convergence, open or update
  an open PR, `ci` Verification with code health re-run, one paired delta
  round after a CI failure, `review.publish` with the explainer and Mutineer
  handoff, acceptance and merge authority including standing and delegated
  grants and the per-PR release-merge instruction, external blockers) and,
  for goal runs, the follow-up defaults, the ready-PR endpoint, the PR park
  and the PR watcher. The managed procedure
  (#217) forbids pushing, PR operations and `review.publish`, keeps local
  slice checkpoints, ends with `warren handoff` then `warren await-delivery`,
  states that the host's final Verification references the retained local
  code-health receipt, and says to record a blocker as `goal.park` without
  `pr` (Amendment 2) and end without a PR, and that a managed hosted SLICE is
  unsupported.
- **AC7. Other guidance is mode-neutral.** WORKFLOW.md, PROTOCOL.md,
  light-run.md, pr-review.md, the goal, software-development-workflow and
  workflow-pr-boundary skills, SessionStart, USER-GUIDE.md, cli/README.md,
  WORKSPACE-CONTEXT.md and the quality-code profile state no standalone-only
  delivery step as universal: each either defers to the procedure `next`
  names or labels the step with its mode. PROTOCOL.md documents the `delivery`
  field and selection rule. SessionStart names the procedures from
  `status.delivery`. When the field is absent it says that this GateReeve
  core does not report the delivery procedure, points at the boundary
  requirements, and tells the agent to update GateReeve before delivery; it
  contains no mode-specific delivery text in that case.
- **AC8. Closed PRs retired (#209).** No live guidance describes closed-PR
  delivery. `merge.prepare` requires an open PR (draft or ready) whatever the
  configuration; `merge.execute`, merge recovery and `review.publish` never
  reopen or close a PR or use a closed-PR publication window. `run.start`,
  `workspace.configure`, Warren admission and the configuration templates no
  longer write `keepPullRequestsClosed`. JS and Python resolvers accept it
  absent or `false` and refuse `true` naming the retirement; Warren bootstrap
  accepts it absent or `false`. Recorded identities keep the key at a fixed
  `false` so evidence recorded before the upgrade still matches: the prepared
  merge action (`keepClosed: false`), the candidate's repository identity and
  the standing-authorization scope.
- **AC9. USER-GUIDE boundary wording (#203).** USER-GUIDE.md says the boundary
  assembles evidence into the open PR (draft or ready) for hosted delivery and
  contains no statement that the boundary needs a draft PR.
- **AC10. Standalone unchanged and in sync.** Existing standalone tests for
  status, local slices, hosted delivery, merge, publication and Warren
  bootstrap/admission pass (updated only where #209 removes closed-PR
  behaviour). The Desktop projection is regenerated and the inventory lists
  the new command files; plugin lint and build pass.
- **AC11. Delivered endpoint.** (Amended: see Changes.) The feature ends at a ready (not draft),
  open, unmerged PR from `tb-mode-selected-delivery-guidance` into `main`
  whose head is the accepted candidate head, whose description closes #220
  and carries the published review summary, and a comment on #219 names the
  PR link and head SHA.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 — Mode selection | For every governed case, `delivery` carries `basis.sliceDelivery` equal to the recorded policy, `basis.managed`/`managedBy`/`executable`, and a `requirements` reference to `pr-boundary.md` (resource-relative path; absolute path only when the file exists), plus the selected `procedure` reference with the same shape. Tests show `delivery` for: no run (null); run without candidate (null mode, both scope procedures, reason); local SLICE → local-slice; hosted SLICE and FEATURE → hosted; recorded-managed FEATURE → warren-managed (executable true inside the workload runtime, false outside); recorded-managed local SLICE → local-slice; recorded-managed hosted SLICE and multi-repository FEATURE → unsupported; absolute path null when `commands/` is absent; `next` returns the same field. | One of the pass conditions is not met: a listed case reports the wrong mode or procedure, the basis or requirements reference is missing or wrong, managed mode is taken from the runtime rather than the record, the field is missing from `next`, or an absolute path is given for a missing file. | Focused core/adapter tests on the candidate; a real `gatereeve status --json` observation on this run. |
| R2 | AC2, AC3 — Progress steps and PR selection | Tests cover each step: prepare, requirements (missing items; `candidate.ready` for a missing readiness declaration, `review.execute` for the review, `gate.execute` for another gate), accept (supervised local slice), integrate and next-slice, push (command updates the remote-tracking ref), ci (remote-tracking ref equals head), publish, follow-ups, ready (goal), authorize, merge, complete, handoff, await-delivery (recorded event and commit), host; commands have no placeholders and render for CLI and adapter entry points; `review.publish`/`merge.prepare` without a number select the branch's single open PR and refuse none or several; `REVIEW_PUBLISHED` is recorded in supervised and goal runs; a two-repository candidate with one repository unpushed reports `push` (not `ci`) as the overall step, and with both unpushed reports `next.repositories` entries for both with their own step and commands and both push commands in `commands`; a goal FEATURE with undecided follow-ups reports `follow-ups` before `publish`; an `unsupported` candidate reports step `unsupported` with no command; a failed `ci` Verification reports `ci-failed`; a repository with an `authorize-merge` but no `REVIEW_PUBLISHED` (published before the upgrade) reports `merge` with the action's PR number, and an integrated one is done; a legacy managed run's `host` command carries the derived `workflowId`; an integrated repository whose tracking ref was pruned does not return to `push`. | One of the pass conditions is not met: a listed state yields the wrong step or command, a command contains a placeholder for a value GateReeve holds or needs network observation in status, a recorded handoff, checkpoint, publication or authorization is ignored, or PR selection picks an ambiguous PR. | Focused tests on the candidate. |
| R3 | AC4 — Recorded Warren binding | Bootstrap records `WARREN_ADMITTED` once on a first workload and on a continuation that lacks it, not twice; `warren.bind` is refused outside the scoped workload and with extra fields; checkpoint export retains the event; a run with only the bootstrap Goal grant is reported managed (`managedBy: bootstrap-grant`). | One of the pass conditions is not met: the binding is missing after bootstrap, duplicated, accepted outside the workload or with an extra field, lost in the checkpoint, or a run with only the bootstrap Goal grant is not reported managed. | Warren bootstrap/checkpoint tests on the candidate. |
| R4 | AC5, AC6 — Requirements split and procedures | `pr-boundary.md` has only mode-independent requirements and the pointer to `next`; it keeps every universal requirement listed in AC5; the three procedure files exist and carry every step listed in AC6 for their mode (local slice: integrate, read, tag, backup, next slice, and the prohibition of pushing other than an authorized backup; hosted: push, PR, ci with code health, delta round, publish with explainer, authority, release merge, external blockers, goal follow-ups, ready endpoint, park and watcher; managed: the #217 steps and the unsupported managed hosted SLICE). | One of the pass conditions is not met: a delivery step remains in `pr-boundary.md`, a universal requirement listed in AC5 is lost, a procedure file is missing or lacks a step listed in AC6 for its mode, the local-slice procedure permits a push other than the authorized backup, or the managed procedure tells the agent to push, open a PR, re-run code health in CI or publish. | File review by both boundary reviewers; a guidance test asserting required and forbidden phrases per file. |
| R5 | AC7 — Guidance audit | Each listed surface either defers to the named procedure or labels the mode of each delivery step; PROTOCOL.md documents the field, selection and steps; SessionStart names procedures from `status.delivery` and, without the field, says the core does not report the procedure and to update GateReeve before delivery, with no mode-specific text. | One of the pass conditions is not met: a listed surface still states a standalone-only step as universal, PROTOCOL.md does not document the field, selection and steps, SessionStart does not name the procedures from `status.delivery`, or without the field it infers or falls back to a mode or omits the update instruction. | Diff review; SessionStart Python tests for present and absent `delivery`. |
| R6 | AC8 — Closed-PR retirement | Tests: `true` refused by JS and Python resolvers with the retirement message, a non-boolean value refused, `false`/absent accepted; Warren bootstrap refuses an admitted configuration carrying `true`; a retained prepared action recording `keepClosed: true` is refused at re-preparation; `merge.prepare` refuses a closed PR; `merge.execute` and merge recovery never reopen or close a PR; `review.publish` refuses a closed PR whose head differs; writers and Warren admission omit the key; bootstrap accepts absent/`false`; open-PR prepared actions keep `keepClosed: false`, and candidate repository identity and standing-authorization scope keep `keepPullRequestsClosed: false` (a candidate and a standing grant recorded before the change still match); no live guidance mentions closed-PR delivery. | One of the pass conditions is not met: a JS or Python resolver accepts `true` or a non-boolean, bootstrap accepts an admitted `true`, a retained closed-PR action is executed, a closed-PR code path remains reachable, a writer emits the key, bootstrap refuses a configuration without the key, retained `false` configurations stop resolving, or an open-PR action's, candidate's or standing scope's identity changes. | Focused JS, Python and parity tests on the candidate; a grep of live guidance. |
| R7 | AC9 — USER-GUIDE (#203) | USER-GUIDE.md says "open PR (draft or ready)" for the boundary and nowhere requires a draft PR. | One of the pass conditions is not met: USER-GUIDE.md lacks the "open PR (draft or ready)" wording, or still says the boundary needs or creates a draft PR. | Diff review and a grep receipt. |
| R8 | AC10 — Standalone unchanged and sync | Affected suites (current core, delivery targets, local slices, goal, workspace config, context parity, Warren bootstrap/admission/checkpoint/controller, publication, SessionStart, plugin lint/build, desktop projection) pass on the candidate; projection and inventory are in sync. | One of the pass conditions is not met: a listed suite fails, or the projection or inventory differs from the source. | Local Verification receipts on the candidate; hosted CI on the final head. |
| R9 | AC11 — Delivered endpoint (boundary part) | Before acceptance, Verification checks pass on the candidate head: the PR (read with `gh pr view`) is open, ready, unmerged, from `tb-mode-selected-delivery-guidance`, into `main`, on the candidate head and closes #220; the PR description carries the GateReeve review-summary section for that head; and a #219 comment names the PR link and the head SHA. | One of the pass conditions is not met: the PR is draft, merged, closed, from another branch, into another base, on another head or does not close #220; the summary section for the head is missing; or no #219 comment names the PR and head. | PR-state, summary-section and #219-comment receipts in the final Verification. |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.

### Amendment 1 - R9 is checked at the boundary only through pre-acceptance receipts

- **Old R9:** also required, after acceptance qualifies, a successful
  `review.publish` for the PR and head and `goal.terminal` `ready-pr`.
- **New R9:** the boundary row checks what can exist before acceptance: the PR
  state, the published review-summary section for the head, and the #219
  comment. The post-acceptance publication and `goal.terminal` `ready-pr`
  remain the goal endpoint (AC11), which the core itself enforces through
  `status.goal.terminal`; they are not a boundary rubric condition, because a
  boundary review must pass before either can exist.
- **Why:** with the old wording no boundary review could evidence R9; Codex
  rated it UNAVAILABLE in rounds 5 and 6.

### Amendment 2 - A managed workload parks without a PR (#224)

- **Old AC6 (managed procedure):** report a blocker and end without a PR or
  `goal.park`.
- **New AC6:** record the blocker as `goal.park` without `pr` (blockers,
  evidence and the structured question of PROTOCOL.md's Park record), then end
  without claiming delivery; never open a PR to park behind.
- **Why:** #224, merged to `main` after this spec was approved, made
  `goal.park` accept a managed workload's park without `pr` and made the Warren
  bootstrap prompt tell the agent to record it, so the host can ask the human.
  Keeping the old wording would contradict the merged contract. The mandate
  (#217 managed procedure, guidance selected from recorded state) is
  unchanged; R4 and R5 assess the new wording.
