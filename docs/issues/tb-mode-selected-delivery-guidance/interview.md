# Interview - tb-mode-selected-delivery-guidance

**Feature start:** 2026-12-04
**Status:** closed 2026-12-04

Design record for #220 ("Delivery guidance by mode"), P0 thread 2 of the
program tracked in #219. It folds in #217, #209 and #203. This is a goal run:
the human approved the design shape (D1–D3) in the coordinating thread and
granted goal autonomy; the agent answered the remaining questions (D4–D26).
D15–D19 revise D5, D7 and D12 after the first independent design review;
D20–D22 refine D15 and D16 after the second; D23–D25 after the third; D26
replaces the step sequence after the fourth.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and **Reversibility:**.

## Context at interview start

- Branch `tb-mode-selected-delivery-guidance` at `207098c7` (equal to
  `origin/main`, after #213 merged the Warren-managed path).
- `next` returns the same snapshot as `status`. The only delivery selector it
  exposes is `current.sliceDelivery` (`local | hosted`). Nothing names a
  delivery procedure.
- Managed mode is known to the core at runtime only: `runtime.warrenCheckpoint`
  and `runtime.warrenReview` exist only inside the host-admitted workload, set
  by the leased bootstrap (`GATEREEVE_WARREN_CHECKPOINT_LEASE`). The core uses
  that same signal to allow `warren.handoff`.
- `commands/pr-boundary.md` mixes requirements with standalone hosted delivery
  (push, PR, final `ci` Verification with code health, `review.publish`,
  closed-PR handling).
- The CLI package ships all of `resources/` (so a managed agent can read a
  command file under its package root). The Desktop projection stages only
  `protocol`, `release`, `storage`, `performance`, `code-health` and helper
  scripts, not `commands/`.
- `keepPullRequestsClosed` is parsed by the JS and Python context resolvers,
  written by `run.start`/`workspace.configure` and Warren admission, checked by
  Warren bootstrap, and drives `merge.prepare`, `merge.execute` and
  `review.publish` (closed-PR window).

## Decisions

### D1 - Split requirements from delivery

- **Question:** How should the boundary guidance be organised so a managed
  workload is not told to push, open a PR or re-run code health in CI?
- **Answer:** "`pr-boundary.md` keeps only the requirements that apply in every
  mode, plus 'for delivery, follow the procedure `next` names'. Each mode gets
  its own procedure: `delivery/local-slice.md`, `delivery/hosted.md`,
  `delivery/warren-managed.md` (adjust the names to fit the repo's
  conventions)."
- **Answered by:** human (approved design, relayed in the goal instruction)
- **Decision:** `pr-boundary.md` states only the mode-independent requirements
  (pinned candidate, converged paired review on local Verification, code health
  in every round, dependency scan, round policy, acceptance authority) and
  defers delivery to the procedure `next`/`status` names.

### D2 - Guidance chosen by recorded state, not by the agent

- **Question:** How does the agent learn which procedure applies?
- **Answer:** "Guidance is selected from the run's recorded state, never
  inferred by the agent. The core's `next`/`status` output names the procedure
  for this run and the exact next command, using the mode recorded on the run
  (`sliceDelivery`, Warren admission/bootstrap)."
- **Answered by:** human (approved design; #219 program rule "The run's
  recorded state chooses the guidance")
- **Decision:** The core computes the delivery mode and reports it. No prose
  asks the agent to work out whether it is local, hosted or managed.

### D3 - Fold in #217, #209, #203; standalone unchanged

- **Question:** What else is in scope?
- **Answer:** "Fold in #217: the managed procedure. #209: remove the closed-PR
  instructions and their plumbing/configuration. Slices are now pinned commits
  or tags, not PRs. #203: the USER-GUIDE no longer requires a draft PR at the
  boundary. Standalone behaviour must stay the same. Keep the Desktop protocol
  projection and package inventory in sync."
- **Answered by:** human (approved design)
- **Decision:** All three are in scope. #209's closed-PR removal is the only
  intended standalone behaviour change, and it is required by #209 itself.

### D4 - Procedure file names

- **Question:** Where do the three procedures live?
- **Answer:** Flat files in `resources/commands/`: `delivery-local-slice.md`,
  `delivery-hosted.md`, `delivery-warren-managed.md`.
- **Answered by:** agent
- **Options:** (a) `commands/delivery/*.md` subdirectory, as suggested;
  (b) flat `commands/delivery-*.md`. The inventory lists commands as a flat
  name list and every existing command is a flat kebab-case file, so (b) fits
  the repository's conventions, which the human explicitly allowed adjusting.
- **Reversibility:** Fully reversible; a rename touches the inventory, the
  core's procedure table and the docs.
- **Decision:** (b).

### D5 - The signal for each mode

- **Question:** Which recorded state selects each procedure?
- **Answer:** Managed: the core is running inside the host-admitted Warren
  workload (`runtime.warrenCheckpoint` and `runtime.warrenReview`, established
  only by the leased bootstrap after host admission). Otherwise the candidate
  scope and the recorded `sliceDelivery`: a `SLICE` under `local` uses
  `delivery-local-slice`; a `SLICE` under `hosted`, and every `FEATURE`, use
  `delivery-hosted`. Inside a managed workload a `SLICE` under `local` still
  uses `delivery-local-slice` (the bootstrap prompt already directs local slice
  checkpoints there, and `slice.integrate` pushes nothing), while a `FEATURE`,
  or a hosted `SLICE`, uses `delivery-warren-managed`.
- **Answered by:** agent
- **Options:** (a) infer managed mode from retained events (the Goal dial whose
  authority equals a Warren admission, or a recorded issue preparation);
  (b) use the runtime capability the core already trusts for `warren.handoff`;
  (c) add a new recorded event at bootstrap. (a) misreports managed mode when
  the same store is read outside the workload, where handoff is impossible.
  (c) adds a new event type and checkpoint-transport surface to a P0 guidance
  change. (b) is the exact authority the handoff itself requires: it is
  established by the verified host admission (the "Warren admission/bootstrap"
  the human named), never by the agent.
- **Reversibility:** Reversible: the selector is one pure function.
- **Decision:** (b).

### D6 - Shape of the status/next output

- **Question:** What do `status` and `next` report?
- **Answer:** A top-level `delivery` object in the snapshot (both operations
  already return the snapshot):
  `{mode, scope, basis: {sliceDelivery, managed}, procedure: {id, path,
  absolutePath}, requirements: {id, path, absolutePath}, procedures: {SLICE,
  FEATURE}, next: {step, label, operation, entryPoint, command}, reason}`.
  With no pinned candidate, `mode`/`procedure` are null, `procedures` still
  names the procedure for each scope, and `reason` says so. `absolutePath` is
  given only when the file exists in this installation (the Desktop projection
  does not ship `commands/`). With no current run, `delivery` is null.
- **Answered by:** agent
- **Options:** (a) a new `delivery` field; (b) extra entries in the static
  `actions` list; (c) make `next` return a different, smaller payload. (c) would
  change an existing contract consumers parse. (b) cannot carry the mode or
  procedure. (a) is additive.
- **Reversibility:** Additive field; removable without breaking readers.
- **Decision:** (a).

### D7 - The "exact next command"

- **Question:** Which command does `delivery.next` name for each mode?
- **Answer:** The command that performs this mode's delivery step once the
  boundary requirements hold, rendered through the installation's entry points
  like every other recovery command:
  - local slice: `slice.integrate` for the pinned candidate hash
    (`gatereeve slice integrate --candidate <hash>`);
  - hosted: `review.publish` (`gatereeve publish-review --number <PR>
    --source-repository <alias>`), after the procedure's push/PR/CI steps;
  - Warren-managed: `warren.handoff`
    (`gatereeve warren handoff --cwd <workspace>`), run with the same command
    prefix the workload bootstrap gave.
  The core does not observe the remote to decide whether a push already
  happened (status stays local and network-free).
- **Answered by:** agent
- **Options:** (a) one delivery command per mode; (b) a full step list with
  per-step completion computed from remote observations. (b) needs network
  calls in every `status` poll.
- **Reversibility:** Reversible; steps can be added later.
- **Decision:** (a), with the procedure file listing the ordered steps.

### D8 - Retiring closed PRs (#209)

- **Question:** How far does the #209 removal go, and what happens to existing
  configurations that contain `keepPullRequestsClosed`?
- **Answer:** Remove the closed-PR behaviour (closing PRs in `merge.prepare`/
  `merge.execute`/cleanup, the closed-PR publication window, the setting in
  templates, writers and docs). Existing files: every minimal configuration
  written so far contains `keepPullRequestsClosed: false`, and retained Warren
  admissions carry it too. Parsing therefore accepts and ignores `false`, and
  refuses `true` with a message that closed-PR delivery is retired (the same
  pattern as the retired `sliceBoundaryMode`). Writers (run start,
  `workspace.configure`, Warren admission, templates) stop emitting it;
  Warren bootstrap accepts it absent or `false`.
- **Answered by:** agent
- **Options:** (a) delete the key and reject any occurrence (breaks every
  existing configuration and retained admission); (b) keep parsing it but stop
  acting on it (silently ignores `true`, hiding a behaviour change);
  (c) accept `false`, refuse `true` with a retirement message.
- **Reversibility:** Reversible in code; a repository that relied on `true`
  gets an explicit error naming the retirement rather than silent open PRs.
- **Decision:** (c).

### D9 - Python helper resolvers

- **Question:** The Python helpers (`workflow_context.py`, `pr_context.py`,
  `boundary_context.py`) also parse the setting. Do they change?
- **Answer:** Yes, with the same rule as D8, so the JS and Python resolvers
  stay in parity (`context-parity.test.js`). Closed-PR branches inside
  `pr_context.py` are removed only where they exist solely for
  `keepPullRequestsClosed: true`; behaviour for open PRs is unchanged.
- **Answered by:** agent
- **Options:** (a) JS only; (b) both. Parity tests fail on (a).
- **Reversibility:** Reversible.
- **Decision:** (b).

### D10 - Managed blockers and the goal endpoint

- **Question:** The goal skill tells the agent to open a PR and park, and to
  end with `review.publish`. A managed workload cannot push or open PRs. What
  does the managed procedure say?
- **Answer:** The managed procedure ends at `warren handoff` followed by
  `warren await-delivery`; the host owns push, PR, hosted CI, the final
  Verification (which references the retained local code-health receipt) and
  publication. At a blocker, a managed workload reports it and ends without
  claiming delivery, as the bootstrap prompt says; it does not open a PR or
  call `goal.park`. The goal skill and WORKFLOW.md name this difference and
  defer to the procedure `next` names. A proper park-and-handback channel is
  the separate P1 item in #219.
- **Answered by:** agent
- **Options:** (a) change the goal terminal semantics for managed runs;
  (b) guidance only. (a) is P1 work ("Park and handback channel").
- **Reversibility:** Guidance only; fully reversible.
- **Decision:** (b).

### D11 - Audit scope

- **Question:** Which other guidance surfaces change?
- **Answer:** Every surface that states delivery steps: `policy/WORKFLOW.md`
  (Authorized work, PR presentation, standing permission), `PROTOCOL.md`
  (Code health CI coverage, Local slice checkpoints, Review summary, External
  blockers, Workspace configuration, a new "Delivery procedures" section),
  `commands/light-run.md`, `commands/pr-review.md`, the `goal`,
  `software-development-workflow` and `workflow-pr-boundary` skills,
  `scripts/session_start.py`, `USER-GUIDE.md` (#203), `cli/README.md`,
  `policy/WORKSPACE-CONTEXT.md`, `policy/profiles/quality-code.md`. Each either
  becomes mode-neutral and points at the procedure `next` names, or moves its
  mode-specific steps into the matching procedure file. Historical feature
  records under `docs/issues/` are not rewritten.
- **Answered by:** agent
- **Options:** (a) only `pr-boundary.md`; (b) every live guidance surface.
  The human asked for the audit.
- **Reversibility:** Guidance only.
- **Decision:** (b).

### D12 - SessionStart

- **Question:** What does SessionStart say about delivery?
- **Answer:** It reads `delivery` from status and names the procedure for each
  scope (and the current one when a candidate is pinned), replacing its own
  hard-coded local-slice prose. When the field is absent (an older core), it
  falls back to the current text.
- **Answered by:** agent
- **Options:** (a) keep hard-coded prose; (b) read the core's selection. (a)
  is the inference D2 forbids.
- **Reversibility:** Reversible.
- **Decision:** (b).

### D13 - Desktop projection and inventory

- **Question:** How are the Desktop projection and package inventory kept in
  sync?
- **Answer:** Regenerate `apps/desktop/resources` with
  `apps/desktop/scripts/stage-protocol.mjs` (which also refreshes
  `desktop-projection.json`), and add the three command files to
  `plugin-src/contracts/workflow-inventory.json`. Then rebuild generated plugin
  output with `plugin build` if the repository tracks it, and run plugin lint.
- **Answered by:** agent
- **Options:** none material; this is how #213 did it.
- **Reversibility:** Generated.
- **Decision:** As stated.

### D14 - Delivery: one FEATURE candidate

- **Question:** Deliver as local slices or one FEATURE candidate?
- **Answer:** One FEATURE candidate. The change is guidance plus one additive
  status field and a contained retirement; splitting it would add review rounds
  without reducing risk.
- **Answered by:** agent
- **Options:** (a) slices per issue; (b) one FEATURE.
- **Reversibility:** The plan can add a slice if review shows a need.
- **Decision:** (b).

## Revisions after the first independent design review

The first `planning.review` (Codex, FAIL) found that D5 chose managed mode from
the caller's runtime rather than the run's record (F1), that D7's "next
command" ignored progress (F2), that a managed hosted SLICE had no defined
path (F3), and that D12's fallback re-emitted standalone guidance (F4). The
entries below supersede D5, D7 and D12.

### D15 - Managed mode is recorded on the run (supersedes D5)

- **Question:** How is Warren-managed mode recorded so every reader of the
  run, inside or outside the workload, sees the same mode?
- **Answer:** `warren bootstrap` records a `WARREN_ADMITTED` event
  (`admissionId`, `workflowId`, `preparationId`) through a new internal
  operation, `warren.bind`, after it has verified the host admission. The
  operation is accepted only inside the scoped admitted workload (the same
  runtime capability `warren.handoff` requires), takes exactly those
  identifiers, is idempotent per admission, and is recorded on both the first
  workload and every continuation that finds it missing (so runs admitted
  before this change gain the record at their next bootstrap). Status reports
  `delivery.basis.managed` from the record, and `delivery.basis.executable`
  from the runtime capability (whether this caller can perform the managed
  steps).
- **Answered by:** agent
- **Options:** (a) runtime capability only (D5; rejected by review F1);
  (b) infer from the Goal dial's authority or reason text (string inference);
  (c) a dedicated recorded binding written by the verified bootstrap.
- **Reversibility:** Additive event type; old readers ignore it.
- **Decision:** (c).

### D16 - `next` follows recorded progress (supersedes D7)

- **Question:** How does `delivery.next` reflect where the run is?
- **Answer:** It is derived from local recorded state only (no network):
  1. no candidate → `prepare` (`candidate.prepare`);
  2. the acceptance milestone is missing anything other than the hosted-CI
     requirement → `requirements`, listing the missing items and naming the
     operation for the first missing gate (`review.execute` for `review`,
     otherwise `gate.execute`);
  3. then per mode:
     - local slice: `integrate` (`slice.integrate --candidate <hash>`), and
       after the checkpoint is recorded for this candidate, `next-slice`
       (`candidate.prepare`);
     - hosted: while only hosted CI is missing → `push` (the exact
       `git push <remote> <head>:refs/heads/<branch>`, then open or update
       the PR and record the `ci` Verification); once acceptance qualifies →
       `publish` (`review.publish` for the PR); after a recorded goal-ready
       publication for this candidate → `authorize` (`merge.prepare`, for the
       human);
     - Warren-managed (executable): while only hosted CI is missing →
       `handoff` (`warren handoff --cwd <workspace>`); after a recorded
       handoff for this candidate → `await-delivery` (`warren await-delivery
       --lease-file "$GATEREEVE_WARREN_CHECKPOINT_LEASE" --event <event>
       --commit <commit>` with the recorded values);
     - Warren-managed (not executable, e.g. an operator outside the
       workload) → `host` (`gatereeve warren status <workflowId>`): delivery
       belongs to the admitted workload and its host.
  The PR number is not observable locally; the hosted `publish` command keeps
  the `<PR>` placeholder and its label names the PR opened in the `push` step.
- **Answered by:** agent
- **Options:** (a) one fixed command per mode (D7; rejected by review F2);
  (b) the state-derived sequence above; (c) network observation of pushes and
  PRs in every status poll.
- **Reversibility:** Pure function of recorded state; steps can be refined.
- **Decision:** (b).

### D17 - Managed hosted SLICE is explicitly unsupported

- **Question:** What does a managed workload do with a pinned `SLICE` when the
  run records `sliceDelivery: hosted`?
- **Answer:** The core reports `mode: "unsupported"` with a reason: a managed
  workload cannot push or open slice PRs, so it integrates slices only under
  local slice delivery; with hosted slice delivery it delivers the whole
  `FEATURE` through the handoff. The managed procedure says the same.
- **Answered by:** agent
- **Options:** (a) silently treat it as local; (b) silently treat it as
  managed FEATURE delivery; (c) explicit unsupported state.
- **Reversibility:** Reversible.
- **Decision:** (c).

### D18 - SessionStart without the field (supersedes D12's fallback)

- **Question:** What does SessionStart say when status has no `delivery`
  field?
- **Answer:** It names the procedures from `delivery` when present. When the
  field is absent it says that this GateReeve core does not report the
  delivery procedure, points at the boundary requirements, and tells the agent
  to update GateReeve before delivery. It never falls back to mode-specific
  text.
- **Answered by:** agent
- **Options:** (a) fall back to the old local-slice text (rejected by review
  F4); (b) say the guidance is unavailable.
- **Reversibility:** Reversible.
- **Decision:** (b).

### D19 - Prepared merge actions keep their identity

- **Question:** The prepared merge action carries `keepClosed`, and its
  identity binds the human's `authorize-merge`. Does #209 remove the field?
- **Answer:** The action keeps `keepClosed: false` as a fixed value, so an
  open-PR action prepared and authorized before the upgrade still matches on
  re-preparation. Nothing reads it any more. A retained action recording
  `keepClosed: true` no longer matches and must be prepared again.
- **Answered by:** agent
- **Options:** (a) drop the field (every in-flight authorized merge would
  need a new human authorization after the upgrade); (b) keep it fixed.
- **Reversibility:** The field can be dropped in a later contract version.
- **Decision:** (b).

## Revisions after the second independent design review

The second `planning.review` (Codex, FAIL) found that runs admitted before
this change would be reported as standalone (F1), that the hosted `publish`
command still needed a PR number the core did not have (F2), and that a
non-goal hosted run never advanced past `publish` (F3). D20–D22 refine D15
and D16.

### D20 - Runs admitted before the binding existed (refines D15)

- **Question:** How is a managed run recognised when it was admitted before
  `WARREN_ADMITTED` existed and has not bootstrapped since?
- **Answer:** Managed mode is recorded either by `WARREN_ADMITTED` or by the
  bootstrap's own Goal grant: an autonomy `DIAL_SET` whose operation identity
  is `warren-goal-<admission>`, which only `warren bootstrap` writes inside the
  admitted workload. `delivery.basis.managedBy` names which record applied
  (`binding` or `bootstrap-grant`). A run whose first workload died before
  the Goal grant has no managed record and no local work to deliver; its
  continuation records both.
- **Answered by:** agent
- **Options:** (a) binding only (review F1); (b) binding or the bootstrap's
  deterministic grant operation; (c) migrate existing stores.
- **Reversibility:** Recognition rule only.
- **Decision:** (b).

### D21 - Hosted commands select the PR from the branch (refines D16)

- **Question:** How can the hosted `publish` step name an exact command
  before GateReeve has recorded which PR the agent opened?
- **Answer:** `review.publish` and `merge.prepare` accept the PR `number` as
  optional. Without it they select the single open PR whose head is the
  checked-out delivery branch in that repository, and refuse (naming the
  candidates) when there is none or more than one. The step's command then
  needs no placeholder: `gatereeve publish-review --source-repository
  <alias>`. A recorded publication (D22) supplies the number for later steps.
- **Answered by:** agent
- **Options:** (a) keep a `<PR>` placeholder (review F2); (b) record the PR
  from the CI run's `pull_requests` (empty when the push precedes the PR);
  (c) a new operation to record the PR; (d) branch-selected PR in the
  existing operations.
- **Reversibility:** Additive; an explicit `number` keeps working.
- **Decision:** (d).

### D22 - Recorded publication drives later hosted steps (refines D16)

- **Question:** How does a non-goal hosted run advance past `publish`?
- **Answer:** `review.publish` records a `REVIEW_PUBLISHED` event (repository,
  number, head, candidate, review result) in every run, not only the goal-ready
  record. The hosted sequence after `push` is then: `publish` until this
  candidate's publication is recorded; in a goal run, `ready` (the endpoint:
  stop, the release merge needs the human) once `GOAL_READY` is recorded;
  otherwise `authorize` (`merge.prepare --number <recorded number>`) until an
  `authorize-merge` decision for this candidate is recorded, then `merge`
  (`merge.execute --number <recorded number>`); after the integration is
  observed, `complete` (`milestone.pass completion`).
- **Answered by:** agent
- **Options:** (a) goal-only transition (review F3); (b) a recorded
  publication for every run.
- **Reversibility:** Additive event type.
- **Decision:** (b).

## Revisions after the third independent design review

The third `planning.review` (Codex, FAIL, three medium findings) found that
hosted progress did not distinguish a completed push from the outstanding PR
and CI step (F1), that progress was not tracked per repository for a
multi-repository candidate (F2), and that a legacy managed run had no source
for the `workflowId` its host-status command needs (F3).

### D23 - Hosted push is observed from the local remote-tracking ref

- **Question:** How does `next` know the push already happened without a
  network call?
- **Answer:** `git push` updates the local remote-tracking ref
  (`refs/remotes/<remote>/<branch>`). When that ref already equals the
  candidate head, the push is done and the step is `ci`: open or update the
  open PR from `<branch>` into the candidate's target branch (exact
  `gh pr create --base <target> --head <branch> --fill` when none exists),
  then record the hosted CI run as the `ci` Verification
  (`gate.execute ["verification"]` with a `ci` validation). Otherwise the
  step is `push`. Both are read from the local repository only. A stale
  remote-tracking ref (someone else pushed) can only make `next` say `push`
  again, which is safe: the push is a no-op or is refused.
- **Answered by:** agent
- **Options:** (a) no observation (review F1); (b) network observation in
  `status`; (c) the local remote-tracking ref.
- **Reversibility:** Reversible.
- **Decision:** (c).

### D24 - Progress per repository

- **Question:** How does `next` track a candidate that spans several
  repositories?
- **Answer:** `delivery.next.repositories` lists each candidate repository
  with its own step and command, derived from that repository's own records:
  remote-tracking ref (push/ci), `REVIEW_PUBLISHED` for that repository and
  candidate (publish), an `authorize-merge` decision whose prepared action
  names that repository (authorize), and `state.integrations[alias]` for this
  candidate (merge). The overall `step` and `command` are those of the first
  repository, in candidate order, that is not yet done. Local-slice and
  managed steps act on the candidate as a whole (managed handoff requires a
  single-repository FEATURE).
- **Answered by:** agent
- **Options:** (a) candidate-level only (review F2); (b) per repository with
  an overall step.
- **Reversibility:** Reversible.
- **Decision:** (b).

### D25 - `workflowId` for runs admitted before the binding (refines D20)

- **Question:** Where does a legacy managed run's `workflowId` come from?
- **Answer:** From the retained issue snapshot bound to the human design
  approval (`issue-preparation.json`), with the same derivation Warren
  admission uses (`wf-` and the first 32 hex digits of the identity of the
  issue's stable tracker, repository and issue IDs). New runs read it from
  `WARREN_ADMITTED`.
- **Answered by:** agent
- **Options:** (a) a placeholder (review F3); (b) derive from the retained,
  approval-bound issue snapshot.
- **Reversibility:** Reversible.
- **Decision:** (b).

## Revisions after the fourth independent design review

The fourth `planning.review` (Codex, FAIL, two medium findings in the D23–D24
fixes) found that a multi-repository hosted candidate stalled at the first
repository's `ci` step while another repository was unpushed (F1), and that
the `ci` step recommended `gh pr create` even when a PR was already open (F2).
D26 replaces the step sequence of D16, D22, D23 and D24 with one complete
model.

### D26 - The complete delivery progress model (supersedes the sequencing in D16, D22–D24)

- **Question:** What exactly does `delivery.next` report in every recorded
  state?
- **Answer:** Derived from local recorded state and local Git refs only:
  - **Any mode.** No current run → `delivery` is null. No candidate →
    `prepare` (`candidate.prepare`). `unsupported` → no command, with the
    reason. `requirements` while the acceptance milestone is missing
    anything other than the hosted-CI requirement: it lists the missing items
    and names the operation for the first one (`candidate.ready` for the
    readiness declaration, `review.execute` for the paired review,
    `gate.execute <gate>` for any other gate). The checks and reviewers
    inside those operations stay the model's choice, as the protocol already
    says.
  - **Local slice.** `accept` (a human `accept` decision for the candidate,
    only under supervised autonomy when none is recorded) → `integrate`
    (`slice.integrate --candidate <hash>`) → `next-slice`
    (`candidate.prepare`) once this candidate's checkpoint is recorded.
  - **Hosted, before acceptance qualifies.** `push` while any candidate
    repository's local remote-tracking ref (`refs/remotes/<remote>/<branch>`)
    differs from its head: one exact `git push <remote>
    <head>:refs/heads/<branch>` per unpushed repository. When every
    repository is pushed and only hosted CI is missing → `ci`, candidate-wide
    (CI qualification covers every repository in one Verification): per
    repository an idempotent "ensure an open PR" command
    (`test "$(gh pr list --repo <owner/repo> --head <branch> --base <target>
    --state open --json number --jq length)" != 0 || gh pr create --repo
    <owner/repo> --base <target> --head <branch> --fill`), then the `ci`
    Verification (`gate.execute ["verification"]` with a `ci` validation of
    each repository's run).
  - **Hosted, once acceptance qualifies.** A repository with no hosted CI can
    qualify before it is pushed, so `push` still comes first. Then, per
    repository not yet published for this candidate: `publish` (the ensure-PR
    command, then `review.publish --source-repository <alias>`, which selects
    the branch's single open PR). In a goal run, undecided follow-ups first
    → `follow-ups` (`followup.decide` with the policy defaults), and after
    `GOAL_READY` for this candidate → `ready` (the endpoint; no command).
    Otherwise, per repository: `authorize` (`merge.prepare --number <recorded
    PR> --source-repository <alias>`; the human, an applicable standing grant
    or a delegation then records acceptance and `authorize-merge`) until an
    `authorize-merge` for this candidate names that repository's action →
    `merge` (`merge.execute`) until its integration for this candidate is
    observed. When every repository is integrated: a `SLICE` → `next-slice`;
    a `FEATURE` → `follow-ups` while any are undecided, then `complete`
    (`milestone.pass completion`).
  - **Warren-managed.** A `SLICE` under local slice delivery uses the local
    slice steps. A `SLICE` under hosted slice delivery, or a `FEATURE` with
    more than one repository, is `unsupported` (managed handoff requires the
    whole single-repository `FEATURE`). In the workload: `requirements` →
    `handoff` once only hosted CI is missing (or acceptance qualifies) →
    `await-delivery` (with the recorded handoff event and commit) → `ready`
    after a `GOAL_READY` for this candidate (the host published). Outside the
    workload: `host` (`gatereeve warren status <workflowId>`). The host
    applies the follow-up defaults during finalization.
  - `next.repositories` carries each repository's own step and commands for
    the hosted steps; the overall `step` is the earliest unfinished one, and
    `command` its first command.
- **Answered by:** agent
- **Options:** (a) keep patching single transitions; (b) one complete,
  state-derived model covering every recorded transition.
- **Reversibility:** One pure function plus its tests.
- **Decision:** (b).
