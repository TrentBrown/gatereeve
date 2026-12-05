# Plan - tb-mode-selected-delivery-guidance

**Feature:** `tb-mode-selected-delivery-guidance`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-04

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases
  (D26 is the complete progress model; the spec refines its push observation).

## Strategy

One FEATURE candidate (interview D14). Core first, so the guidance can name
the exact field and steps, then the guidance, then the #209 retirement, then
sync and verification. Every change lands in `plugin-src/shared`; the Desktop
projection is regenerated, never edited by hand.

## Steps

- **P1. Delivery status in the core.** New `protocol/current/delivery-guidance.js`
  (mode selection, procedure resources, D26 progress, per-repository steps,
  legacy managed recognition and `workflowId`); snapshot `delivery` field in
  `adapter.js` for `status` and `next`; CLI forms for the new commands.
  **Advances:** R1, R2.
- **P2. Recorded events.** `WARREN_ADMITTED` (core reducer, `warren.bind`
  operation guarded by the scoped workload runtime, recorded by
  `warren bootstrap` on first and continuation workloads) and
  `REVIEW_PUBLISHED` (recorded by `review.publish` in every run).
  **Advances:** R2, R3.
- **P3. Branch-selected PR.** `review.publish` and `merge.prepare` accept an
  optional `number`; without it they select the single open PR from the
  checked-out delivery branch. CLI `publish-review` and `merge prepare` make
  `--number` optional. **Advances:** R2.
- **P4. Procedures and requirements.** Rewrite `commands/pr-boundary.md` as
  requirements only; add `delivery-local-slice.md`, `delivery-hosted.md`,
  `delivery-warren-managed.md`; list them in `workflow-inventory.json`.
  **Advances:** R4.
- **P5. Guidance audit.** WORKFLOW.md, PROTOCOL.md (new Delivery procedures
  section; Code health, Local slice checkpoints, Review summary, External
  blockers, Workspace configuration, operation table), light-run.md,
  pr-review.md, goal / software-development-workflow / workflow-pr-boundary
  skills, `session_start.py` (names procedures from `status.delivery`, no
  fallback text), cli/README.md, WORKSPACE-CONTEXT.md, quality-code profile,
  Warren bootstrap prompt pointer to the managed procedure. **Advances:** R5.
- **P6. #209 closed-PR retirement.** JS and Python resolvers refuse `true`
  and accept `false`/absent; remove closed-PR paths in `merge.prepare`,
  `merge.execute`, merge recovery and `review.publish`; writers and Warren
  admission stop emitting the key; bootstrap accepts it absent or `false`;
  recorded identities keep a fixed `false`; Python `pr_context.py` /
  `boundary_context.py` drop the closed-PR handling. **Advances:** R6.
- **P7. #203 USER-GUIDE.** Boundary wording "open PR (draft or ready)" and the
  guide-wide check. **Advances:** R7.
- **P8. Sync and tests.** Regenerate the Desktop projection
  (`apps/desktop/scripts/stage-protocol.mjs`); focused tests for P1–P7;
  affected suites; plugin lint and build. **Advances:** R8.

- **P9. Delivered endpoint.** In order: open the PR ready (not draft) into
  `main`, closing #220; add the PR-state receipt check (open, ready,
  unmerged, branch, base, head, closes #220) to the final Verification; after
  acceptance qualifies, apply the follow-up defaults and publish the review
  summary (`review.publish` verifies the section; `goal.terminal` becomes
  `ready-pr`); then comment on #219 with the PR link and head SHA.
  **Advances:** R9.

## Verification

- Focused node tests for delivery guidance, Warren bootstrap binding,
  publication, merge preparation, context parity and the resolvers; Python
  unit tests for `session_start.py`, `workflow_context.py`, `pr_context.py`;
  plugin lint/build; desktop projection check; the affected existing suites.
- **Final step:** Run full rubric evaluation and produce the completion report.
