# Design - tb-mode-selected-delivery-guidance

**Status:** draft

**Basis:** [interview D1–D26](interview.md) (D15–D26 supersede or refine D5, D7
and D12 after four independent design reviews; D26 is the complete progress
model). Issue #220, part of #219 (P0);
folds in #217, #209 and #203.

## Problem

`resources/commands/pr-boundary.md` mixes what every review boundary requires
with how delivery happens, and the delivery part is written for standalone
GateReeve. Inside a Warren-managed workload that guidance is wrong (#217): it
tells the agent to push once, open the PR, re-run code health in the final
`ci` Verification and run `review.publish`, while the host owns all of those
there. The agent only learns otherwise from the bootstrap prompt, which reads
as a recovery rather than the procedure.

The same standalone assumptions recur in WORKFLOW.md, PROTOCOL.md, the
light-run procedure, the goal and boundary skills, SessionStart and the
USER-GUIDE. Two leftovers make it worse: closed-PR delivery
(`keepPullRequestsClosed`, #209) is still documented and plumbed although
slices are now pinned commits or tags, and the USER-GUIDE still says the
boundary needs a draft PR (#203).

`next` returns the same snapshot as `status` and names no procedure, so the
agent has to infer its delivery mode from prose.

## Intent

The run's recorded state chooses the guidance (#219 program rule). The core
reports which delivery procedure applies and the command that performs it;
the agent never works out its mode from prose. Requirements stay in one place
and apply in every mode. Standalone behaviour stays the same, apart from the
closed-PR retirement #209 asks for.

## Chosen shape

1. **Requirements file.** `commands/pr-boundary.md` keeps only the
   requirements that apply in every mode: a pinned candidate from clean source,
   explicit readiness, paired review on local Verification, code health in
   every round when required, the dependency scan, the round policy, optional
   pattern review, packet closure and the acceptance authority rules. For
   delivery it says: follow the procedure `next` (or `status`) names in
   `delivery.procedure`.
2. **Three procedures** in `resources/commands/`:
   - `delivery-local-slice.md`: `slice.integrate` on the qualified candidate,
     `slice.read`, optional `slice.tag`/`slice.backup`; no push, PR, hosted CI
     or `review.publish`.
   - `delivery-hosted.md`: after the pair qualifies, push once, open or update
     an open PR (draft or ready), record hosted CI as the `ci` Verification for
     the exact head with the code-health check re-run in it, one paired delta
     round after a CI failure, `review.publish`, then acceptance/merge
     authority (`merge.prepare`, `authorize-merge`, `merge.execute`, standing
     and delegated grants, external blockers). In a goal run: the ready PR
     endpoint, follow-up defaults and the PR park.
   - `delivery-warren-managed.md`: never push, open/update/merge a PR or run
     `review.publish`; local slices still use `slice.integrate`; after full
     local FEATURE convergence, run `warren handoff` with the bootstrap's
     command prefix, then `warren await-delivery` for the returned event and
     commit. The host pushes, runs hosted CI, builds the final Verification
     that references the retained local code-health receipt (PROTOCOL.md Code
     health), and publishes. At a blocker, report it and end without claiming
     delivery; do not open a PR or call `goal.park`.
3. **Managed mode is recorded.** `warren bootstrap`, after verifying the host
   admission, records a `WARREN_ADMITTED` event (`admissionId`, `workflowId`,
   `preparationId`) through a new internal operation `warren.bind`. It is
   accepted only inside the scoped admitted workload (the runtime capability
   `warren.handoff` already requires), takes exactly those identifiers, and is
   idempotent per admission. A continuation that finds it missing records it.
   A run admitted before this change is recognised from the bootstrap's own
   Goal grant (an autonomy `DIAL_SET` with operation `warren-goal-<admission>`,
   written only by `warren bootstrap`); `basis.managedBy` names the record
   used (D20), and its `workflowId` is derived from the retained,
   approval-bound issue snapshot exactly as admission derives it (D25).
4. **`delivery` in `status`/`next`.** The snapshot gains an additive
   `delivery` object: `mode` (`local-slice | hosted | warren-managed |
   unsupported`), `scope`, `basis {sliceDelivery, managed, managedBy, executable}`,
   `procedure` and `requirements` (`id`, resource-relative `path`, and
   `absolutePath` when the file exists in this installation),
   `procedures {SLICE, FEATURE}`, `next {step, label, operation, entryPoint,
   command, commands?, missing?}` and `reason`. A step that acts on each
   candidate repository (push, ci, publish, authorize, merge) lists one
   command per repository in `commands`; `command` is the first. With no current run, `delivery` is null.
   - **Selection** (one pure function of recorded state): `managed` = a
     recorded `WARREN_ADMITTED` or bootstrap Goal grant; `SLICE` +
     `sliceDelivery: local` → local slice (managed or not); in a managed run,
     a `SLICE` under hosted slice delivery or a multi-repository `FEATURE` →
     `unsupported` (managed handoff needs the whole single-repository
     FEATURE); otherwise managed → Warren-managed, standalone → hosted. With
     no candidate, `mode` is null and `procedures` names each scope's
     procedure.
   - **Progress** (`next`): interview D26 is the complete model. In short,
     from local recorded state and local Git refs only: `prepare` →
     `requirements` (missing items, operation for the first) → per mode:
     local slice `accept` (supervised, for the human) → `integrate` →
     `next-slice`; hosted `push` (any repository whose remote-tracking ref
     differs from its head) → `ci` (candidate-wide: an idempotent ensure-PR
     command per repository, then the `ci` Verification) → `publish`
     (ensure-PR, then `review.publish` selecting the branch's open PR, per
     repository not yet published) → goal: `follow-ups` (policy defaults) and
     `ready`; otherwise `authorize` (`merge.prepare` with the recorded PR) →
     `merge` (`merge.execute`) per repository → `next-slice` for a SLICE, or
     `follow-ups` then `complete` for a FEATURE; Warren-managed in the
     workload `requirements` → `handoff` → `await-delivery` → `ready` after
     the host's goal-ready record, outside the workload `host`
     (`gatereeve warren status <workflowId>`).
   - **Per repository**: `next.repositories` gives each candidate repository
     its own hosted step and commands from its own records; the overall step
     is the earliest unfinished one.
   - Commands render through the existing entry-point machinery, with new CLI
     forms for `warren.handoff`, `warren.await-delivery` and `warren.status`.
   - **Hosted PR selection** (D21): `review.publish` and `merge.prepare`
     accept `number` as optional; without it they select the single open PR
     whose head is the checked-out delivery branch, and refuse when there is
     none or more than one. So the `publish` command needs no placeholder.
   - **Recorded publication** (D22): `review.publish` records
     `REVIEW_PUBLISHED` (repository, number, head, candidate, review) in
     every run, which drives the later hosted steps.
5. **SessionStart** names the procedures from `delivery`. Without the field
   it says the core does not report the delivery procedure and to update
   GateReeve before delivery; it never falls back to mode-specific text.
6. **Audit.** Mode-specific delivery prose in WORKFLOW.md, PROTOCOL.md,
   light-run.md, pr-review.md, the goal / software-development-workflow /
   workflow-pr-boundary skills, USER-GUIDE.md, cli/README.md,
   WORKSPACE-CONTEXT.md and the quality-code profile either becomes
   mode-neutral and points at the named procedure, or moves into the matching
   procedure. PROTOCOL.md gains a "Delivery procedures" section documenting
   the field and the selection rule.
7. **#209 retirement.** Closed-PR delivery is removed: `merge.prepare` no
   longer requires or records a closed PR, `merge.execute` and cleanup no
   longer close PRs, `review.publish` drops the closed-PR window, writers
   (run start, `workspace.configure`, Warren admission, templates) stop
   emitting `keepPullRequestsClosed`. JS and Python resolvers accept a legacy
   `false` and refuse `true` with a retirement message; Warren bootstrap
   accepts the key absent or `false`. Recorded identities keep the key at a
   fixed `false` so evidence recorded before the upgrade still matches: the
   prepared merge action (`keepClosed: false`, D19), the candidate's
   repository identity and the standing-authorization scope.
8. **#203.** USER-GUIDE says the boundary assembles evidence into the open PR
   (draft or ready), and the rest of the guide is checked for the same
   assumption.
9. **Sync.** The Desktop projection is regenerated with
   `stage-protocol.mjs`; the inventory lists the three new command files.

## Alternatives considered

- **Managed mode from the caller's runtime** (the first draft). Rejected by
  the first design review: an operator reading the run outside the workload
  would be told the hosted procedure (D15).
- **Infer managed mode from the Goal dial's authority or reason.** Rejected:
  string inference, which the program rule forbids.
- **One fixed delivery command per mode** (the first draft). Rejected by the
  first design review: it does not follow progress (D16).
- **A `<PR>` placeholder, or the PR from the CI run's `pull_requests`.**
  Rejected: the placeholder is not an exact command (second review), and a
  push-triggered run that precedes the PR records no PR (D21).
- **Network-observed step tracking** in `next` (has the branch been pushed,
  does a PR exist). Rejected: every `status` poll would call GitHub (D7).
- **Delete `keepPullRequestsClosed` outright.** Rejected: every existing
  minimal configuration and retained admission contains `false` (D8).
- **`commands/delivery/` subdirectory.** Rejected in favour of the flat
  command naming the inventory uses (D4).

## Constraints

- Don't merge. End at a ready, unmerged PR into `main`.
- Standalone behaviour stays the same, except the #209 retirement.
- Guidance is chosen by recorded state, never inferred by the agent.
- Desktop projection and package inventory stay in sync.
- `status` stays network-free and additive; existing fields keep their shape.
- #219 program rules apply. When the PR is ready, comment on #219 with the
  PR link and head SHA.

## Open risks

- **Bootstrap Goal grant as evidence.** Recognising older runs relies on the
  bootstrap's deterministic operation identity; a human could in principle
  reuse that identity by hand. It still requires the human authority and
  mandate a Goal grant always needs.
- **`next` granularity.** Whether a PR is already open is not observed
  locally; the `ci` and `publish` steps use an idempotent ensure-PR command,
  and `review.publish` selects and checks the open PR. A stale
  remote-tracking ref can only repeat the safe `push` step.
- **New event types.** `WARREN_ADMITTED` and `REVIEW_PUBLISHED` cannot be
  replayed by an older core (its reducer refuses unknown events), as with
  `WARREN_DELIVERY_READY` in #213. Upgrade the plugin, CLI and Desktop
  together.
- **Retired `true`.** A repository that set `keepPullRequestsClosed: true`
  now fails to resolve until it removes the key. This is deliberate (#209) and
  the error names the fix.
- **Goal terminal in managed runs.** `goal.terminal` still expects
  `review.publish`; a managed workload ends at host acknowledgement instead.
  The guidance says so; changing the terminal semantics belongs to the P1
  park-and-handback item.

## Changes
