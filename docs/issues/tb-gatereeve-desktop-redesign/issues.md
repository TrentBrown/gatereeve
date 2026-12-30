# Issues - tb-gatereeve-desktop-redesign

**Feature:** `tb-gatereeve-desktop-redesign`
**Spec:** [spec.md](spec.md)
**Plan:** [plan.md](plan.md)
**Created:** 2026-12-30

Local work breakdown. Estimates express relative effort. S is a focused check, M covers a cohesive interaction, and L spans multiple components or evidence sources. The final two items are separate operational decisions. P1–P10 implemented locally. P11 verification and independent review are in progress.

## I-1 - Build the seven-round replay

- **Status:** in progress
- **Estimate:** M
- **Plan steps:** P1
- **Rubric criteria:** R7, R8, R10, R12, R13, R15, R17, R18
- **Depends on:** none
- **PR:** -

Create synthetic evidence under `apps/web/test/` for Atlas, a second Atlas effort and a shared Atlas and Relay effort. Use specification R12 as the independent count oracle. Provide events through R5 and the R6–R7 update separately. Include the two reviewer mentions of the same reopened finding, the dependency recheck, two health repairs, retained document versions, a redacted trace and a ready PR. Supply mutations for retry, missing proof, replaced identity, brief-only work and superseded requests.

**Check** the expected series 6, 4, 2, 2, 3, 1, 0 against an independently written expectation table. Change names and revision IDs to reveal hard-coded presentation. Keep fixtures out of the production bundle.

## I-2 - Make the setback legible in the browser

- **Status:** in progress
- **Estimate:** M
- **Plan steps:** P2
- **Rubric criteria:** R12, R14, R20, R21, R22
- **Depends on:** I-1
- **PR:** -

Create the web shell, project rail, type and spacing styles, paired review lanes, selectable trend, repair loop and finding history. Start with a test-only data source. Use real selection and history controls. Keep the selected round close to both the diagram and evidence. Show the newer outcome without moving the reader. Use the same labels and reading order for keyboard, touch and text equivalents.

**Check** the R5 investigation before and after delivery of R7. Compare desktop, dark and narrow captures to the saved studies. Make the returned issue, the result of its repair and the person who acts next readable without a raw trace. Carry the components into I-6.

## I-3 - Project authoritative Core facts

- **Status:** in progress
- **Estimate:** L
- **Plan steps:** P3
- **Rubric criteria:** R2, R7, R10, R11, R12, R13, R15, R16, R17, R18
- **Depends on:** I-1
- **PR:** -

Work from `protocol/current/adapter.js`, `core.js`, `review-activity.js`, finding history, round status, obligations and delivery records in the shared resources. Add a read-only projection of the versioned transition model, including forks, loops, goal exits, rule sources and evaluated conditions. Share rule predicates with Core wherever possible. Document the source of each projected field. Distinguish an outstanding request from an asked-only event.

Separate summary reads from on-demand revision, attempt, proof and activity reads. Use retained references to locate reviewed content and independently label working files. Test with Core-produced stores and compare with I-1. Report unknown for unsupported facts. If a field needs new Core support, add the narrow reader and its tests at the source. Avoid duplicating the transition policy in Web.

**Check** agreement on incomplete lanes, invalidated proof, waived gates, changed goals, missing source bytes and provider changes. Compare read-only store state before and after. Verify staged reader parity for existing consumers.

## I-4 - Constrain the private service

- **Status:** in progress
- **Estimate:** L
- **Plan steps:** P4
- **Rubric criteria:** R1, R2, R3
- **Depends on:** I-3
- **PR:** -

Expose purpose-specific reads and narrowly scoped preference updates under `apps/web/server/`. Use a private ingress and verify the single allowed Tailscale identity at the trusted boundary. Reject direct bypass and caller-provided identity assertions. Apply the same check to page, assets, data and refreshes. Prefer short authenticated refresh requests and stop updates on loss of identity. Constrain preference requests to the application origin and accepted fields.

Resolve opaque references to permitted artifacts on the server. Return selected safe fields only. Exclude raw snapshots, action strings, path inputs, executable markup, credentials and unclassified trace content. Keep diagnostic messages safe. Bundle local assets and prohibit arbitrary outbound loads.

**Check** the route-by-identity matrix, including interrupted access, against a controlled test boundary with no production credentials. Inspect network responses with planted test secrets. Confirm the process can operate with read-only workflow sources and writable preferences alone.

## I-5 - Discover projects and reconcile closure

- **Status:** in progress
- **Estimate:** M
- **Plan steps:** P5
- **Rubric criteria:** R4, R6, R9
- **Depends on:** I-3, I-4
- **PR:** -

Resolve configured roots via `protocol/context.js`. Match worktrees and aliases to verified origins with `storage/run-stores.js` and the current run-store readers. Inventory surviving stores separately within the permitted scope. Use explicit membership for multi-repository efforts. Separate project identity from selected run and revision. Expose conflicts and replaced runs without following arbitrary directories.

Compute automatic archive eligibility from the required final set for the current delivery. Record the closure source and a stable reference to the observed merge for preference reconciliation.

**Check** duplicate paths, unrelated efforts, missing worktrees, ambiguous origins, replaced runs, partial and external merges, superseded heads, slices and closed-unmerged PRs. Verify a partial inventory reports its limits.

## I-6 - Connect the attention queue and investigation

- **Status:** in progress
- **Estimate:** L
- **Plan steps:** P6
- **Rubric criteria:** R7, R8, R9, R10, R12, R13, R14
- **Depends on:** I-2, I-4, I-5
- **PR:** -

Bind the browser to authenticated summary and detail reads. Reconcile observations periodically and refresh affected selections. Coalesce duplicate observations. Ignore stale responses using selection identity and request order. Preserve last-known time, the reason for a gap and partial coverage. Keep the initial payload free of document and trace bodies.

Count unresolved projects once, rank a blocking request first, and keep archived and hidden requests visible. Show verified optional response links. Derive warnings for an adjacent count rise, a reopening and two successive comparable check failures. Suppress, clear and distinguish advice from Core blockers. Show three chapters, conditionally expose views, and keep open-ready, merged and released states distinct.

**Check** the same investigation from disposable local records with optional integrations absent. Delay replies, drop an update and revisit R5 from R7. Preserve gaps, unknown totals, both reviewers, comparable metrics and the selected revision across the duration switch.

## I-7 - Keep project context across devices

- **Status:** in progress
- **Estimate:** M
- **Plan steps:** P7
- **Rubric criteria:** R5, R6, R14, R19
- **Depends on:** I-5, I-6
- **PR:** -

Persist only validated identifiers and layout preferences separately from source records. Support keyboard pinning, reordering, hiding, revealing, archiving and restoring. Tie the manual restore override to the observed final merge. Save deliberate changes as per-project updates with stale-write protection. Keep browser history, focus and scroll local to each tab. Restore the last valid context when entering a project. Direct links win and missing targets explain the gap.

**Check** two tabs and a second browser context making interleaved changes. Exercise root, deep link, Back, reload, disappearing evidence and a new run in the same directory. Inspect saved data and compare workflow stores before and after.

## I-8 - Explain the state machine

- **Status:** in progress
- **Estimate:** M
- **Plan steps:** P8
- **Rubric criteria:** R10, R11, R21, R22
- **Depends on:** I-3, I-6
- **PR:** -

Build graph and linear views from the same versioned Core response. Highlight recorded path and current state separately from possible transitions. Inspect an edge to read the conditions, applicable exceptions, remaining proof and source rule. Link directly from a chapter or decision.

**Check** node and edge sets against each supported model. Include repair, pause, amendment, revoked approval, unknown evaluation, alternate goal and outside closure. Keyboard and phone users must be able to inspect the same edge without invoking operations.

## I-9 - Show checks, repairs and the catalog

- **Status:** in progress
- **Estimate:** M
- **Plan steps:** P9
- **Rubric criteria:** R15, R16, R20, R21, R22
- **Depends on:** I-3, I-6
- **PR:** -

Build the round-by-check matrix and an installation-wide catalog with a selected-project context. Separate current installation, historical applicability and actual participation. Distinguish required order, suggestions and observed order. Show each cell’s proof and attempt, accepted exceptions, retries, inactivity and unavailable facts. Preserve the selected column and row identity on phones.

**Check** DEMO-37 and both health repairs in R5, the fresh R6 recheck and R7 reuse. Follow the proof to its source. Change today’s catalog and verify that earlier participation stays unchanged. Check the layout against the saved Gates screen.

## I-10 - Follow exact files and safe traces

- **Status:** in progress
- **Estimate:** L
- **Plan steps:** P10
- **Rubric criteria:** R3, R17, R18, R19, R21, R22
- **Depends on:** I-3, I-4, I-6
- **PR:** -

Connect Files and Activity using the same run, revision, attempt and evidence references. Render safe local Markdown, diagrams, tables and highlighted code with focus mode, ordered outline and links back to decisions, checks and reviews. Offer unified and side-by-side comparisons with explicit version labels. Use retained hashes to verify content. A missing version stays missing.

Use live review progress and retained activity for the chronological timeline and inspector. Correlate safe inputs, operations, outputs and receipts without mixing jobs, attempts or rounds. Preserve native units and explicit omissions.

**Check** changed working bytes, a hash-only review, hostile documents, withheld values, interleaved reviewer attempts and retries. Verify links from I-8 and I-9 during integration, including a phone journey back to the original selection.

## I-11 - Verify the feature and prepare review evidence

The first independent pair asked for stronger evidence from the Core store. Include the retained-record replay, partial reviewer evidence, context isolation and visual contrast in the repair checks.

- **Status:** in progress
- **Estimate:** L
- **Plan steps:** P11
- **Rubric criteria:** R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11, R12, R13, R14, R15, R16, R17, R18, R19, R20, R21, R22
- **Depends on:** I-7, I-8, I-9, I-10
- **PR:** -

Run the integrated checks in the plan. Exercise project links, decision routing, catalog, graph, comparisons and timeline together. Include a clean-start browser, controlled access loss, simultaneous reading and live updates, and a store whose worktree is gone. Add repository CI coverage and operating instructions for configuration, access loss, source diagnosis and rollback.

**Check** each applicable row against the candidate. Retain sanitized visual comparisons, replay results, coverage gaps and independent findings. Report the feature state under the supervised workflow. Do not deploy or retire Desktop here.

## I-12 - Verify private access on Playpen

- **Status:** open
- **Estimate:** S
- **Plan steps:** P12
- **Rubric criteria:** R23
- **Depends on:** I-11
- **PR:** -

**After merge only, with separate deployment authorization.** Verify the Web service on the approved host and the private route from Trent’s Mac. Confirm denied access and a representative real effort with Warren absent. Withdraw the route if isolation or access fails.

**Evidence** is a sanitized access matrix and observation check for R23. Leave Desktop available.

## I-13 - Reconcile Desktop and decide cutover

- **Status:** open
- **Estimate:** M
- **Plan steps:** P13
- **Rubric criteria:** R24
- **Depends on:** I-12
- **PR:** -

**After merge and private deployment.** Prepare the parity report before requesting retirement. Reconcile the existing preference formats in `apps/desktop/main/preferences.js`, including legacy recent worktrees, ordered project paths and last project. Map supported preferences to verified identities. Report unmatched Mac-only paths and ambiguous mappings. Exclude terminal sizing, window geometry and obsolete notification settings.

**Evidence** is a project-by-project parity record for R24. Verify surviving documents, reviews, gates and activity before retirement. Preserve a recovery route and withhold cutover until mismatches are resolved and the operator authorizes it.
