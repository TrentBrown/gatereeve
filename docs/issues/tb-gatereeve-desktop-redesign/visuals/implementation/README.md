# Visual review of the observer

These captures use fictional Atlas data from the browser tests. No live workflow or identity appears here. To regenerate them, set SHOTS to a private output directory and run the browser tests. Keep the studies intact.

| Moment | Study | Browser capture and reading cue |
|---|---|---|
| Overview | [Study](../screens/overview.png) | [At R5](overview.png) the operator sees two advisories on the project. Neither asks for approval. |
| Workflow | [Study](../screens/workflow.png) | [Loop](workflow.png) puts the two reviewers side by side in the process, with a return to repair. The agent acts next. |
| Convergence | [Study](../screens/convergence.png) | [R5 selected, R7 current](convergence.png) keeps 81b3a75 in view. The rise from two to three blockers and the reopened Duplicate chunk finding explain the setback. There are four reports of blocking issues and three distinct blockers. The human now reviews PR 42. |
| Gates | [Study](../screens/gates.png) | [Dependencies at R5](gates.png) keeps DEMO-37 separate from the two reviewers. Follow its R6 check and R7 reuse through the matrix. |

The blocker sequence is 6, 4, 2, 2, 3, 1, 0. R4 verified the repair, R5 reopened it and R6 verified it again. A new commit alone never closes a finding.

[Dark comparison](convergence-dark.png) · [1020](round-1020.png) · [728](round-728.png) · [390](round-390.png) · [320](round-320.png)

The narrow series follows the repaired finding to R6. The rail gives way to a drawer. The two lanes and text verdict remain legible. Browser checks exercise keyboard selection, an independent phone context, Back from an attempt, retained reading, accessible graph names and reduced motion. Measurements cover these viewports in Chromium. A physical-device check belongs to cutover.

The [Definition](definition.png) and [Handoff](handoff.png) captures bookend the implementation loop. Definition has no Convergence tab before review begins. Handoff keeps qualification, merge authority, integration and closure separate. These are browser fixture captures. The CLI goal test independently observes publication of PR 12 through Core and checks the direct edge to Ready PR.

[After an amendment](amended.png) both R7 reviewer reports still show PASS. The loop marks their proof superseded and shows the current result as unknown. The sidebar and project both show implementation in progress.
