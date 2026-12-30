# Design - tb-gatereeve-desktop-redesign

**Status:** approved by Trent on 2026-12-30

**GateReeve · Web observer · 30 December 2026**  
[Interactive prototype](visuals/gatereeve.html) · [12-page visual walkthrough](visuals/GateReeve-walkthrough.pdf) · [Original studies](visuals/originals/GateReeve-design.pdf) · [Interview](interview.md)

## Problem

Trent wants to see what a development effort is trying to accomplish, what happened during implementation and what still needs his judgment. A saved directory, a checklist of gates and a stream of agent output each answer only part of that question. The desktop app also ties observation to a particular computer and puts a terminal beside evidence that needs room to breathe.

A particularly important case is a change that is ready today but went backwards yesterday. The interface must let the operator see the setback, understand which repair failed and verify what ultimately cleared the gate. The current status must remain apparent while reading old evidence.

## Intent

Open on the work that needs a person. Let one click explain a change in direction. Let another reach the exact evidence. Return to the same place after visiting another project or device.

Use **GateReeve** as the product name. An individual development effort is a **project**, even across repositories. Its assignment usually ends at a ready, independently reviewed pull request. The operator may still have a decision to make, and release obligations can outlive the merge.

The first release replaces Desktop with an independent observer. Operators navigate, read, compare and manage their viewing preferences. Decisions and execution stay in the originating systems. Retire the embedded terminal and leave notifications to T3 Code.

## Chosen shape

### The visual benchmark

![A selected round joins the history of review blockers, parallel reviews, the repair loop and the lifetime of a finding.](visuals/screens/convergence.png)

**Start here during a design review.** In the [prototype](visuals/gatereeve.html), choose the small trend below Recover interrupted uploads. The rise at round five should be the first thing the eye finds. Read down from the selected point to the two reports, then across to the reopened finding. Follow it to the verified repair in round six. Try Dependencies in Gates and compare the specification in Files. All examples use fictional evidence.

Keep the visual qualities of the original [Workbench](visuals/originals/captures/workbench.png), [Convergence](visuals/originals/captures/convergence.png) and [Gates](visuals/originals/captures/gates.png) studies. The [project selector](visuals/originals/captures/projects.png) and [exit map](visuals/originals/captures/exit-map.png) inform navigation and closure. The saved studies explore different examples. Their labels, numbers and arrangements can change.

| Preserve | Adapt |
|---|---|
| A small arch mark, clear ink on a quiet surface, generous whitespace and thin rules | Give the project name and current question the strongest type. Hide the repeated product chrome in focus reading. |
| Teal marks the selected path. Amber marks an obstruction. The graph uses the same language as the loop. | Reserve a distinct blue for advice. Add words, symbols, line patterns and selection outlines so color never carries a verdict alone. |
| A restrained dotted canvas, two equal reviewer lanes and a visible path back to repair | Draw from actual attempts. Allow pending lanes, missing data and checks that overlap. Avoid implying a mandatory sequence. |
| A round stays identifiable across the trend, gate matrix and finding history | Use a short round label, revision and duration as a common anchor. Keep the latest project outcome separate from the selected historical verdict. |
| One calm reading surface | Start with the explanation. Open detailed output on demand. Avoid stacks of status tiles, persistent side inspectors and competing navigation rails. |

Use a system sans-serif with tabular numbers. Start around 32 px for project titles, 19 px for sections, 14–16 px for body copy, and 12–13 px for metadata. Space related items closely and separate sections with 20–32 px. Use quiet tinted surfaces for selections and evidence. Test both light and dark themes. Maintain readable contrast, visible keyboard focus, logical headings, text alternatives to graphs, and meaningful controls without hover. Respect reduced motion.

### Arrive and choose a project

![Overview with a design question, an independently reviewed PR and a separate advisory.](visuals/screens/overview.png)

At the root, show the **Overview**. A direct evidence link goes straight to its target. Lead with the number of distinct projects needing a human and the reasons. Within each project prioritize the most urgent unresolved item and expose any others. Group the remaining work under **Worth watching** and **In progress**. An agent repairing a failed check belongs outside the human queue unless an explicit decision is pending.

- **Needs you** requires current evidence of an outstanding operator action. Show the exact question or PR, what is waiting, and where to respond. Reconcile answered and superseded requests. A logged question, a pause or a stale observation alone does not establish a pending decision.
- **Worth watching** explains a derived observation and links to its evidence. Start with comparable completed rounds where blockers rise, a verified repair that reopens, or a repeated failure on the same check. Suppress duplicate warnings and retire them when newer evidence clears them. Label “Advisory” explicitly. Leave inactivity warnings off until normal duration and coverage are understood.
- **In progress** shows the chapter, current activity and observation freshness. If observation fails, retain the last known state with its time and a specific reason. Never count unreadable projects as healthy or declare the whole queue clear on partial coverage.

Keep a flat project list. Discover eligible projects only within configured roots. Use the effort’s title first, then repository context and status to distinguish similar names. One project can span Atlas and Relay. Two unrelated Atlas efforts have separate rows. Pins take precedence in the sidebar. Edit mode allows keyboard reordering, pinning, reversible hiding and manual archive or restore. Hidden items remain discoverable through Edit. Pinned archives remain reachable from Pins. These actions change only presentation.

Archive on confirmed merge of the last required final PR for the current delivery. A slice, a closed unmerged PR, a superseded revision or one repository in a partial merge cannot trigger that rule. Keep any outstanding human action discoverable even after automatic archival. Preserve the reason for closure, including outside merges. Read surviving records in Archive and show missing evidence explicitly. No extra snapshot system.

### Move through one effort

**Workflow** translates the underlying phases into three chapters. The selected chapter controls what is available. An early interview shows its question and documents without blank review tabs. As evidence arrives, Convergence, Gates, Files, State machine and Activity are directly reachable. Keep each available view in a consistent position. Show the current goal and who acts next in the project header.

| Chapter | What the operator sees |
|---|---|
| Definition | Interview, design, specification and plan as a connected set of documents. Show applicable decisions, changes since approval, and what allows implementation. Handle brief-only workflows without false gaps. |
| [Implementation](visuals/screens/workflow.png) | Give the most space to the round diagram. Code and verification feed two independent review lanes. Show repairs returning to code, invalidated proof, and what a fresh check established. Selecting an element opens its evidence. |
| [Handoff](visuals/screens/handoff.png) | Explain readiness, handoff to the operator, merge authority, observed integration, release and finalization separately. “Ready for you” can be the successful end of the assignment while the PR remains open. “Complete” is a recorded outcome. |

**Convergence** initially plots distinct unresolved review blockers by completed round. Show reviewer totals separately. Attribute a shared issue once only when supported by finding identity. Preserve both reports. Missing rounds remain gaps. Changing the metric to time retains the round. Selecting a finding reveals its path through new, still open, repaired and reopened states. A code change is distinct from a verified fix. Keep dependency and code-health findings visible alongside reviews without counting them twice or rolling incomparable metrics into one score.

**[Gates](visuals/screens/gates.png)** places checks down the side and rounds across the top. Select a cell to see the actual revision, attempt, provider, obligation, result, output and proof. Separate pass, fail, accepted exception, retry, reuse, inactive and unknown. Link reused proof to its source. Show vulnerability identity, severity, affected component, baseline and recheck when available. For code health show rule, affected location, repair and comparable measurement. Show recorded order alongside required dependencies and suggested order.

**[Gate catalog](visuals/screens/catalog.png)** is installation-wide. Distinguish built-in rules, installed providers and gates active for the selected run. Show versions and safe configuration where known, applicability reasons and recommended sequencing. A provider present today need not have assessed an earlier round. Keep activation and configuration changes outside the observer.

**[State machine](visuals/screens/states.png)** exposes the complete workflow model independently of the three chapters. Highlight the path actually taken, current state and possible next transitions. Inspect an edge to see required conditions, satisfied proof, unmet conditions, exceptions and the source rule. Show repair loops, pauses, amendments, revoked approvals, goal-dependent exits and alternate closure paths. Distinguish “unknown” from “blocked”. The prototype illustrates one path and its forks. The delivered view needs versioned model data from Core. Its existing linear diagram cannot supply all the rules. Keep authoritative eligibility in Core and use read-only projections of its evaluations. Never run a protected operation to see if it succeeds.

### Read and investigate

**[Files](visuals/screens/files.png)** opens the exact retained version from a review link. Show the working copy separately. Include a heading outline, rendered Markdown, diagrams, tables, highlighted code, focus mode and side-by-side or unified comparisons. Preserve heading order and label both revisions. Link the paragraph to the relevant gate, decision and finding. If only a hash remains, show that fact. Never silently substitute the newest document. Treat rendered content as untrusted, disable executable markup and remote loads, and confine cross-document navigation to known artifacts.

**[Activity](visuals/screens/activity.png)** combines live reviewer progress, an ordered timeline and a trace inspector. Show model, elapsed time, last operation, attempt state and reported counts in their native units. A Codex command count and a Claude file count measure different things. Distinguish jobs, attempts and counted rounds. Open a correlated attempt from a gate or timeline event to inspect safe prompts, inputs, operations, outputs and receipts. Protect sensitive content before it reaches the browser. Omit anything that cannot be safely presented. No raw terminal, secret reveal or blanket transcript access.

### Keep the operator oriented

Follow live progress until the operator inspects historical evidence. Keep the round, finding and scroll location stable on new events. Show newer rounds quietly and offer **Return to live**. Switching among views keeps the selected revision where applicable. A view with only current information labels that scope. Project selection restores the last valid context. An explicit link overrides saved location. Losing an artifact shows an unavailable state. A different run in the same folder opens its current summary with an explanation.

Each tab owns its navigation and history. Store only identifiers and layout preferences for the operator across devices. Save deliberate navigation, never a background refresh. Use per-project updates so a stale tab cannot replace unrelated viewing preferences. Never jump another open tab to a new selection. Keep evidence and credentials out of these bookmarks.

On desktop use a collapsible project rail and one generous workspace. On a tablet move selection into a drawer and stack the diagram above findings when necessary. On a [phone](visuals/screens/overview-phone.png) prioritize the next decision and evidence, stack the [round details](visuals/screens/convergence-phone.png), and keep the [matrix](visuals/screens/gates-phone.png) navigable with a persistent row label, visible selected round and touch-sized targets. Offer a linear list of transitions and a unified diff. Preserve access to every view.

### Service boundary

GateReeve Web runs initially on Playpen. The hosting machine is replaceable. Restrict the page, resources and data endpoints to Trent’s authenticated Tailscale identity with no public listener. Fail closed when identity is missing. Keep preference writes separate from read-only access to workflow records. Do not expose shell access, arbitrary paths, command execution or approval operations.

The service resolves configured workspaces, observes each eligible local run through GateReeve’s read interfaces and joins available documents to retained records. Use the configured workspace identity, repository context, feature and run identifiers to validate selections. Match aliases and worktrees against the actual store origin. A folder or title alone is insufficient. Link multiple repositories through explicit workspace membership. If identity is ambiguous, surface the conflict. Inventory retained stores separately so worktree removal need not erase archive visibility.

Maintain a lightweight current summary across the observed projects. Refresh changed projects, reconcile periodically and load large details on selection. Tie responses to project, run, revision and observation position. Discard late responses when the user switches projects. Surface stale or incomplete observations. Avoid creating a parallel workflow database. Do not assume an ephemeral UKS worker contains the authoritative store. Evidence must reach this observer's local environment to appear.

Optional links open known GitHub issues, PRs, commits and T3 conversations. Validate destination type and identity. A reporting target alone cannot identify where to answer. Keep all views useful with these services absent. Defer distributed collection, Warren and Harvester telemetry, cross-project Insights and multi-user administration.

## Alternatives considered

- **Refit Electron.** Retains existing local readers, but also keeps device-specific access and obsolete terminal machinery. Replace the presentation and reuse tested read contracts.
- **A repository tree and seven equal phase tabs.** Easy to map to code, awkward for cross-repository work and disproportionately small for implementation. Use flat projects, three chapters and an explicit state machine.
- **Mirror every worker or maintain a separate evidence warehouse.** Wider coverage would add synchronization, retention and access-control responsibilities. Start with accessible source records and label gaps.
- **Predict progress with one health score.** Hides whether an agent needs help. Show the observed issue, the responsible actor and evidence instead.

## Constraints

The [interview](interview.md) governs the first version. The example screens are a visual guide. The main interactive journey uses one fictional seven-round project. Other projects are deliberate short examples. Data, time and links are simulated. Persistent preferences, discovery, authentication, real-time updates, exhaustive transition coverage, full document rendering and redaction require engineering and verification. The studies grant no authority to alter a project. Keep the original [visual archive](visuals/originals/GateReeve-design.pdf) and [source checksums](visuals/ORIGINALS.sha256) available alongside this design.

## Open risks

- **A convincing but wrong status.** Reconcile the model against actual Core output, including amended requirements, external closure, a missing reviewer, partial merges and an absent plugin. Never infer permission from an illustration.
- **Confusing then with now.** Test whether an operator can explain both the round-five setback and the round-seven finish without losing either revision. Check the same task in a narrow window, by keyboard and with dark appearance.
- **A noisy or stale Overview.** Validate observation freshness, large workspaces and alert deduplication against representative histories. Tune advisory thresholds with examples before relying on them.
- **Disclosure and lost evidence.** Exercise denied identities, hostile Markdown, missing stores, stale bookmarks and sensitive traces before rollout. Existing cleanup can remove historical records permanently.
- **Cutover.** Reconcile existing saved paths with discovered project identities and preserve meaningful viewing preferences. Verify parity of evidence access before retiring Desktop. Deployment and migration timing remain undecided.

## Changes

2026-12-30 · Trent approved the initial design for specification. Only the status and this entry changed from the reviewed draft (SHA-256 `2ed776b2c7b382c0b671d323d998a54bb50b99793156787ba74e0ade8de5fc8e`).
