# Spec - tb-gatereeve-desktop-redesign

**Feature:** `tb-gatereeve-desktop-redesign`  
**Created:** 2026-12-30

## Summary

GateReeve opens on the projects that need Trent. From there he can trace a decision or a setback to a specific revision, read the evidence, and return to the present without losing his place. The browser replaces the desktop observer. The workflow remains in GateReeve Core.

Use the approved [design](design.md) and [interview](interview.md). Preserve the [interactive study](visuals/gatereeve.html), [walkthrough](visuals/GateReeve-walkthrough.pdf), screens and original studies with this feature. The examples set the visual direction. The acceptance tests use supplied records so a static reproduction of the study cannot pass.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet.

## The defining journey

Use the fictional Atlas project **Recover interrupted uploads**. Replay the history in two stages, first through R5 and then through R7 while the operator is reading R5. Repeat the investigation from a fresh Overview at R7.

1. **Spot the setback.** From the project’s small trend, open Convergence. Distinct unresolved review blockers by completed round are 6, 4, 2, 2, 3, 1, 0. Select R5 at `81b3a75`. Its duration is 18 minutes. The selected point leads directly to the repair loop and two independent reports.
2. **Explain the rise from two to three.** “Overwrite a newer file” stayed open. “Stale checkpoint” cleared. “Duplicate chunk” cleared in R4 and reopened in R5. “Cancel ignored” appeared. Each reviewer reports two blockers and both report “Duplicate chunk” under the same finding identity. Preserve the two review reports with four mentions and count three distinct blockers. Follow the reopened finding to its specification paragraph and the verification in R6.
3. **Separate the checks.** R5 also introduces a high-severity dependency finding, DEMO-37. Show the affected component and baseline, the repair to 2.4.3, the fresh R6 check and R7’s reuse of that proof. Two code-health repairs cleared their R5 recheck. Neither check changes the review series. Reach the corresponding trace from a check.
4. **Keep both answers visible.** While reading R5, see that the latest revision `ce68e20` passed both reviews in R7 and PR #42 is open and ready for human review. R5 remains blocked on its own evidence. Return to live to see who acts next. The project stays out of automatic Archive until the final merge is confirmed.

Vary the names, revision IDs and order of arrival. Remove a report, remove shared finding identity, insert a retry and remove a retained document in separate cases. The display must follow the changed records. A missing measurement makes a gap. A shared title alone cannot establish identity.

## Observation rules

### Projects and attention

- Start at Overview unless opening an explicit link. One effort can span Atlas and Relay through explicit workspace membership. Two efforts in Atlas remain separate. Resolve aliases and worktrees against the actual record origin, workspace, repository, feature and run. Discover only eligible local efforts under configured roots and surviving records in their associated stores. A reused directory cannot inherit another run’s evidence.
- Use one flat project selector with title, distinguishing repository context and status. Pins come first. Edit supports keyboard reordering, pin or unpin, hide or reveal, archive or restore. Hidden projects remain reachable in Edit and pinned archives through Pins. Archive is a display preference. Restoring an automatically archived project survives refresh of the same merge record.
- Automatic archival requires confirmed merge of the last required final PR for the current delivery. Keep slice PRs, superseded heads, closed-unmerged PRs, partial merges and unknown final sets from triggering it. Explain the closure source, including an external merge. Preserve pending operator actions across archival. Hiding a project affects the selector only. Keep its pending requests on Overview.
- **Needs you** counts distinct projects with evidenced outstanding human work. Lead with an action holding up the current goal ahead of a nonblocking request, show the other requests, the reason work waits and the known place to respond. Reconcile answers and supersession. A question event alone, an agent repairing a check, a pause or a stale record is insufficient.
- **Worth watching** labels each derived signal “Advisory” and links its basis. Use a rise in distinct blockers between adjacent comparable completed rounds, a verified repair reopening, or the same check failing in two successive comparable rounds. Compare within one run using the same metric definition and review scope or the same check and applicable rule. Do not bridge gaps. A retry within one round does not satisfy the last rule. Suppress repeats of the same signal, retire it when cleared and omit inactivity alerts. When a project also needs Trent, keep the advice subordinate to the request. In the defining journey, R5 shows a rise and a reopening, R6 clears both and R7 surfaces the open PR.
- **In progress** shows routine work, chapter, activity and freshness. Reconcile changed and missed observations without a page reload. Keep large details out of the initial project summaries. A partial inventory must remain visibly partial even when the known action count is zero.

### Visual benchmark

Evaluate the screens as a sequence against the approved studies. Start at `visuals/screens/overview.png`, then compare `workflow.png`, `convergence.png` and `gates.png`. The project and question lead, the selected revision anchors the diagram and the evidence opens beneath it. Keep time and revision legible across views. Use whitespace and thin rules to group related evidence. Reserve teal for selection, amber for obstructions and blue for advice, each with a distinct textual or structural cue. Keep type sizes, spacing and placement adaptable.

In a walkthrough with the raw output closed, identify which round went backwards, which issue returned and who acts now. Verify the explanation against the underlying records. Repeat with the narrow and dark layouts. A different arrangement passes when it preserves those relationships and the operator can reach the same evidence.

### Evidence and navigation

- Workflow groups interview, design, specification and plan under **Definition**. Show applicable decisions, changes since approval and entry conditions for implementation. Support a brief-only effort. Reveal relevant views as evidence becomes available, without empty review navigation during interview.
- **Implementation** gives the round diagram the greatest space. Show code, verification, two equally prominent independent reviewer lanes, outcomes and the path back to repair. Expose pending, overlapping and invalidated evidence. Selecting an attempt leads to its proof.
- **Handoff** separates the assignment goal, readiness, who can merge, observed integration, release obligations and recorded closure. Default success is a ready, independently reviewed PR. Show alternate goals and exits from the actual records. Completion is an outcome. The observer supplies no action to advance a run.
- The interactive **State machine** covers the versioned Core model beyond these chapters. Show the path taken, current state, alternative edges and terminal outcomes. Each edge explains the source rule, conditions, satisfied proof, exceptions and missing conditions using Core’s read-only evaluations. Distinguish permitted, blocked and unknown. Cover loops, pauses, amendments, revoked approvals and alternate exits. A diagram alone cannot establish eligibility.
- Keep **Convergence** directly reachable. Select rounds from trend or history. Switching between blocker count and duration retains the round. Keep counts per reviewer, the distinct count and the lifecycle of a finding separately inspectable. Credit a verified repair only on evidence. When correlation is insufficient, show the available reports and mark the distinct total unknown.
- **Gates** places checks against rounds. Each cell leads to obligation, provider, revision, attempts, order, result, output and supporting proof where retained. Keep failure, pass, accepted exception, retry, reuse, inactivity and unknown distinguishable. Show source proof for reuse. For vulnerabilities include identity, severity, component, baseline and recheck. For code health include rule, location, repair and comparable measurements.
- **Gate catalog** distinguishes built-ins, installed providers today and gates applicable to the selected run. Include purpose, version, safe configuration, required or optional status and reasons for inactivity when known. Distinguish enforced prerequisites, suggested sequencing and actual execution order. Historical participation requires historical evidence.
- **Files** opens the linked retained revision and heading, with gate, decision and review references. Distinguish working documents from approved and reviewed copies. Offer ordered outline navigation, focus reading, rendered Markdown, diagrams, tables, highlighted code and labelled unified and side-by-side diffs between available versions.
- **Activity** connects live progress, a chronological timeline and trace inspection. Distinguish jobs, attempts and counted rounds. Show model, elapsed time, latest operation, state and counts in their reported units. Keep commands and files separate. Correlate safe prompt, input, operation, output and receipt details to the originating attempt. Mark omissions.
- Follow live until historical inspection begins. Preserve selection and reading position across updates, show newer progress quietly and offer **Return to live**. Carry revision context between applicable views and identify current-only data. Discard late responses for a different project, run, revision or observation position.
- Share sidebar preferences, last project and deliberate per-project navigation across devices. Store identifiers and layout preferences only. Restore a valid context on selection, honor direct links first and preserve each tab’s own history. Background refresh cannot save navigation, move another tab or overwrite another project’s preferences.

## Failure model

Handled conditions:

- One operator, authenticated through Tailscale, using laptop, desktop, tablet or phone browsers. GateReeve reads the configured host’s local evidence independently of Warren, T3 Code and GitHub. Playpen is the initial host. Use controlled identities, local stores, synthetic traces and simulated merge evidence for feature review.
- Missing or wrong identity denies page, assets and data, including direct document, preference, trace and live-update requests. Browser-supplied identity claims alone confer no access. Keep the listener private. Deny subsequent requests and stop streaming evidence on loss of authenticated access. Restrict writes to viewing preferences. Exclude shell, embedded terminal, execution, approval, provider changes and outbound notifications, including tab badges.
- Duplicate paths, ambiguous identities, a replaced run, deleted worktrees, missing stores, partial history, unsupported model versions, delayed responses, dropped updates and unavailable integrations are expected. Show conflict, gap or last-known state with time and reason as applicable. Reconcile on recovery. A changed run opens its own summary with an explanation. A missing target shows unavailable and its retained reference. Do not substitute current bytes, infer a pass or join unrelated histories.
- Accept untrusted documents and trace content for safe inspection. Confine artifact reads to verified targets, suppress executable markup and remote loads, and omit unsafe fields before sending responses. Offer optional contextual links only for validated GitHub issues, PRs, commits and T3 conversations. A reporting destination alone cannot identify an answer destination.

Outside these conditions, refuse unsupported sources, unknown paths, unverified links and requests to change workflow state. Explain the limitation without leaking private content. Keep unaffected projects usable. No distributed collection, second historical store, change to retention, Warren or Harvester telemetry, cross-project Insights, public sharing or multi-user administration.

## Acceptance Criteria

Apply the observation rules and failure model to each criterion. Use the defining journey and the contrasting cases in the rubric. Evaluate these eight criteria before deployment.

- **AC1.** Only the authenticated operator can inspect the private observer. It works independently on local records, limits changes to viewing preferences and withholds unsafe evidence.
- **AC2.** The selector represents each effort once, supports reversible organization, and preserves access to surviving evidence through manual archive, final merge and worktree removal.
- **AC3.** Overview prioritizes evidenced human requests, explains advisories separately and reports freshness and incomplete coverage as records change.
- **AC4.** Workflow identifies the goal and next actor across three chapters. State machine exposes the versioned Core paths, conditions and exits, including unavailable evaluations.
- **AC5.** Convergence explains the seven-round history through distinct findings, two independent reviews and verifiable repairs, preserving historical context as the live outcome changes.
- **AC6.** Gates and Gate catalog explain which checks applied, their ordering constraints, what ran and how individual findings were resolved or excepted.
- **AC7.** Files and Activity let the operator follow a decision, review or check to the correct document version and attempt, compare retained versions and recognize evidence gaps.
- **AC8.** The defining journey preserves visual hierarchy, access to the detailed views and the operator’s place across screen sizes, devices, tabs and input methods.

## Rubric

Each row requires its complete pass condition and cited evidence. Missing evidence leaves the row unverified. R1–R22 cover feature acceptance. R23–R24 belong to separately authorized deployment and desktop retirement.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 Private access | A local test instance with trusted test identity admits the operator and denies missing, forged and other identities on each surface in the failure model. Loss of identity stops live delivery. No public listener is configured. | A denied request exposes data or a route bypasses the identity boundary. | Listener inspection and identity-by-route results |
| R2 | AC1 Passive operation | A local effort opens with Warren and external integrations absent. Preference edits leave source records intact. Workflow commands, shell and notification paths are absent or refused. | An external service is required, a source record changes, or the browser can act on a run or send alerts. | Isolated run, surface inventory and before/after store comparison |
| R3 | AC1 Content safety | Hostile Markdown, diagrams, unsafe links, out-of-root targets and seeded sensitive trace fields are contained. Withheld detail is identified safely. | Script executes, remote content loads, an unrelated file opens or a seeded secret reaches a browser response. | Synthetic input cases, response inspection and network capture |
| R4 | AC2 Identity | One Atlas and Relay effort and a separate Atlas effort produce two rows despite aliases. Conflicts are visible. Replacement runs open separately with an explanation. | An effort duplicates, disappears silently or inherits a different history. | Discovery fixtures with worktrees, aliases and reused paths |
| R5 | AC2 Organization | Pins lead. Reorder, hide, reveal, archive and restore survive refresh. Edit reaches hidden items and Pins reaches pinned archives. | An item is stranded, restore is undone on refresh or keyboard editing is unavailable. | Selector interaction recording and persisted preferences |
| R6 | AC2 Closure | Only the final required merge triggers automatic archive, including confirmed external closure. Pending action and surviving records remain accessible after worktree removal. | A nonfinal case archives, a request disappears, or archiving changes retention. | Delivery event matrix and retained-store comparison |
| R7 | AC3 Attention | Two open requests on one project count once with both reasons and the blocking request first, even if hidden in the selector. Answered and replaced requests clear. Routine repairs stay outside Needs you. Known response targets open correctly. | Count follows events, a resolved request persists or a reporting link is offered as an unverified answer route. | Overview replay with and without contextual links |
| R8 | AC3 Advice | Each of the three signals appears once with its basis, stays advisory and clears on contrary evidence. Incomparable rounds, inactivity and retries alone produce no signal. | A signal invents a blocker, duplicates, survives clearance or depends on an unknown count. | Before/after histories and queue labels |
| R9 | AC3 Freshness | Overview loads summaries without detail bodies, reflects changes and recovers a missed update. Unreadable projects show last observation or unknown and qualify the count. | A stale response replaces newer evidence, the page claims a clear queue on partial coverage or requires manual refresh to recover. | Request log and interrupted observation replay |
| R10 | AC4 Chapters | Interview and brief-only cases expose applicable documents and decisions. Implementation emphasizes the two lanes and repair path. Handoff distinguishes ready, integration, release and closure against the selected goal. | Empty review tabs appear early, invalidated proof counts or readiness implies merge or completion. | Chapter captures for early, amended, active and terminal cases |
| R11 | AC4 State machine | For each supported model version the displayed nodes and edges match Core. Selected edges expose recorded path, rules, unmet and satisfied conditions and exceptions. Unavailable eligibility is unknown. | A branch is omitted, a protected operation is invoked, or the view guesses permission. | Model comparison and transition inspections for the paths in the observation rules |
| R12 | AC5 Explain R5 | The trend, duration switch, selected revision, reviewer reports and finding history reconcile to the defining journey. The reopened issue leads to the R6 verification. | R5 shows four distinct blockers, hides one report, counts a separate gate or treats a code edit as proof. | Replay, per-round count table and linked evidence |
| R13 | AC5 Incomplete history | Missing rounds stay gaps, pending lanes stay pending and ambiguous identity leaves the total unknown. Retries retain attempt identity without adding a completed round. | Missing data plots as zero, matching titles collapse unrelated reports or retries inflate the trend. | Changed-record cases from the journey |
| R14 | AC5 Then and now | Arrival of R7 leaves the R5 finding and reading position intact, with the new outcome visible. Return to live opens R7. A late response cannot switch the selection. | A refresh jumps to R7, rewrites R5 as passed or displays a different project’s detail. | Live replay with delayed and reordered replies |
| R15 | AC6 Execution | The matrix exposes the selected revision’s attempts, obligation and proof. R5 vulnerability and health details, R6 recheck and R7 reuse resolve to the correct sources. | A waiver appears as pass, reuse as a new scan, or health repairs and dependency findings lose their evidence. | Cell inspections for the journey and exception, retry, inactive and unknown cases |
| R16 | AC6 Catalog | Catalog explains applicability and safe provider details, distinguishes prerequisite from advice and contrasts both with actual order. Later installation cannot rewrite an earlier round. | Installed implies executed, an absent provider implies pass or a suggestion looks mandatory. | Two installation inventories against one retained run |
| R17 | AC7 Reading | A review opens its retained heading with related references. Focus, outline, diagrams, tables, highlighted code and both labelled diff modes work. A hash-only reference shows a gap. | A working copy substitutes for missing evidence, comparison labels reverse or a reader function is missing. | Working, reviewed, approved and hash-only document examples |
| R18 | AC7 Activity | Progress, timeline and inspector agree on job, attempt and round. The linked attempt shows available safe details, native units and explicit omissions. | A receipt links to the wrong attempt, commands become files or missing detail appears complete. | Interleaved reviewer histories with a retry and a redacted trace |
| R19 | AC8 Continuity | A second device restores sidebar and per-project context on selection. Root opens Overview. Deep links win. Back, refresh and concurrent tabs preserve independent positions and unrelated preferences. | A background tab takes over, saved location overrides a direct link or bookmarks contain evidence or credentials. | Two browser contexts, two tabs and saved-state inspection |
| R20 | AC8 Visual hierarchy | Light and dark examples show a quiet single workspace, prominent project and question, paired review lanes, visible repair return and consistent selected-round anchor. The visual benchmark identifies the R5 rise, returned issue and current actor without raw output. | Competing panels obscure the question, reviewer lanes imply sequence or the selected round and latest outcome are indistinguishable. | Annotated Overview, Workflow, Convergence and Gates captures alongside the saved studies |
| R21 | AC8 Responsive use | At 1260 and 1020 CSS px the operator can collapse and reopen the rail. At 728 px a drawer preserves access. At 390 and 320 px the next action leads, details stack, row and round stay identifiable, and linear transitions and unified diff remain reachable. | A view or action is lost, touch requires hover or the page requires sideways panning outside a contained diagram, table or diff. | Width matrix and touch walkthrough from Overview to trace and back |
| R22 | AC8 Accessible investigation | Keyboard focus is visible and ordered. Headings, text equivalents, selection cues and status words convey the journey without color or hover. Both themes preserve readable contrast and reduced motion is respected. | A keyboard trap, illegible state or graph-only signal prevents the investigation. | Keyboard replay, accessibility tree, contrast checks and reduced-motion captures |
| R23 | After merge: AC1 private deployment | Trent can open the hosted observer from the Mac over Tailscale. An unauthorized identity and public access are denied. Real local records open without Warren. | Private access fails, exposure is broader or a local effort requires Warren. | Sanitized deployment and access checks on the authorized host |
| R24 | After merge: AC2 and AC8 desktop retirement | Reconcile saved desktop paths and meaningful viewing preferences with discovered projects. Verify equivalent access to surviving evidence and resolve conflicts before retiring Desktop. | An effort or supported preference is silently lost, evidence parity fails or retirement precedes verification. | Operator cutover record and project-by-project parity checklist |

## Review choices

The approved design leaves a few details open. This draft proposes counting two successive comparable failures for the repeated-check warning, keeping hidden projects’ requests on Overview, and honoring a manual restore until a different final merge. The five widths in R21 are representative test cases. Layout breakpoints may differ.

## Changes

2026-12-30 · Initial supervised specification for review. Deployment and retirement require separate decisions.
