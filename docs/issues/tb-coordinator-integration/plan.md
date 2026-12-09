# Plan - tb-coordinator-integration

**Feature:** `tb-coordinator-integration`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-08

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.

## Strategy

Keep the new behaviour in new modules under `protocol/current/` (each at
most 200 lines) and touch existing files only to call them: run-state
projection and operations in `core.js`, the `next` layering in
`delivery-guidance.js`, the Stop hook, and the Warren dispatch, bootstrap,
connection and delivery paths. Test each module with focused suites, then
run the broad CLI suite, plugin build and validation, Desktop protocol tests
and code health in one Verification whose check arguments stay fixed from
round 1. Open the PR before boundary review round 1.

## Steps

- **P1.** Run state: `coordination-state.js` (target grammar, projection of
  `REPORT_TARGET_SET`, `REPORTED`, `STEERS_OBSERVED`, `STEER_ASSESSED`, park
  settlement), `run.start` `report`, the `core.js` event cases and operation
  routing. **Advances:** R1.
- **P2.** Reports: `report.js` (holding states, keys, message, `next` step,
  Warren confirmation) and `report-ops.js` (`report.target`,
  `report.record`), layered in `delivery-guidance.js`; Stop-hook backstop.
  **Advances:** R2, R3, R4, R5, R6.
- **P3.** Dispatch tags: request `workflowId`/`coordinatorId`, grant and
  admission `coordinatorId`, bootstrap carry and bind,
  `warren-coordination.js` report routing, pre-POST capability and
  coordinator checks, post-POST and reconcile tag checks. **Advances:** R7.
- **P4.** Steers: `steers.js` (`steer.observe`, `steer.assess`, decision
  entries, acceptance blockers), `steer-step.js`, `goal.js` decision helper and
  its callers, `warren-steers.js` (connection scope and delivery check),
  bootstrap observation and prompt line. **Advances:** R8, R9, R10, R11.
- **P5.** CLI commands (`run start --report-target/--report-title`,
  `report target`, `report record`, `steer assess`), entry-point forms,
  metrics operation list, workflow inventory, staged copies; PROTOCOL.md,
  `delivery-warren-managed.md` and the CLI README. **Advances:** R1, R4, R8,
  R13.
- **P6.** Verification with fixed checks (focused suites, full CLI suite,
  plugin lint/build/validate, Desktop protocol adapter, code health, the
  #246 model suites, PR-state receipt), PR opened before review round 1,
  paired boundary review, CI. **Advances:** R12, R14.

## Verification

- **Final step:** Run full rubric evaluation and produce the completion report.
