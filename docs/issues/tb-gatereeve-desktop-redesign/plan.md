# Plan - tb-gatereeve-desktop-redesign

**Feature:** `tb-gatereeve-desktop-redesign`
**Spec:** [spec.md](spec.md)
**Design:** [design.md](design.md)
**Interview:** [interview.md](interview.md)
**Created:** 2026-12-30

## Inputs

The approved specification controls behavior and acceptance. The design sets the visual and service boundaries. The interview supplies the operator’s examples. Use the [walkthrough](visuals/GateReeve-walkthrough.pdf), [interactive study](visuals/gatereeve.html) and [earlier explorations](visuals/originals/GateReeve-design.pdf) for comparison. Preserve the originals. Keep implementation evidence separate.

## Strategy

**Build the investigation first.** From Overview, open the seven-round trend, select R5 and follow “Duplicate chunk” through two independent reports to its R6 verification. While inspecting R5, see that R7 is ready for Trent. If a reader needs raw output to explain the setback, revise the layout before extending it to the rest of the app.

| Milestone | What Trent can inspect | Work |
|---|---|---|
| First visual pass | A working browser journey with controlled records, light and dark appearance and a phone layout | P1–P2 |
| Trustworthy live view | The same components read actual local GateReeve records, recover a missed update and keep historical selections stable | P3–P7 |
| Full investigation | Inspect transition rules, compare gate evidence, follow a finding into a document and examine a safe trace | P8–P10 |
| Feature review | Compare the result with the studies and check R1–R22 on one candidate | P11 |
| Separate operating decisions | Verify private Playpen access, then decide on Desktop retirement with a parity report | P12–P13 |

These are checkpoints within one feature. The [work breakdown](issues.md) records dependencies. P2 and P3 can progress independently after agreeing on P1 examples. Start with P2 so the visual result comes early. P8–P10 share the selected revision and can proceed independently once those links work. Plan for a single final feature PR targeting `main` on the configured branch. No changes to Warren or T3 Code are needed.

### The main risks

- **A demo that works only with sample data.** Before expanding the screens, run the same journey through Core-produced records. Compare each link, including a reopened finding, against its source. If a necessary fact is missing, expose the gap and track the reader work under I-3. An unknown state cannot stand in for required support on the current model.
- **The observer changes the observed project.** Run integration checks against read-only sources. Keep identity checks and evidence filtering on the service side. Use isolated fixtures for early visual work.
- **Lost context.** Exercise replacement runs, vanished worktrees and delayed responses while the reader follows historical evidence. Keep the current outcome and the selected revision independent.

### Code boundaries

| Area | Approach |
|---|---|
| New web app | Put the browser, server and tests under `apps/web/`. Use a small Node service, browser modules and shared typed data shapes. Bundle assets locally. Keep presentation choices in the new app. Use the repository’s Node testing conventions plus browser interaction tests. |
| GateReeve Core | Extend the canonical readers in `plugin-src/shared/resources/protocol/current/` and existing storage readers under `plugin-src/shared/resources/storage/`. Keep facts and rule evaluation in Core. Reuse the same source through the repository’s staging machinery. Regenerate affected projections, avoiding hand edits to packaged copies. |
| Desktop | Use `apps/desktop/main/protocol-adapter.js`, `project-registry.js`, `preferences.js` and renderer tests as compatibility references. Preserve Desktop through the parity check. Leave terminal, IPC, updater, notification and command surfaces out of Web. |
| Test and release integration | Add Core contract tests alongside `cli/test/current-*.test.js`, browser and service suites under `apps/web/`, and a web check in the existing CI path. Include private configuration and recovery instructions with the app. Keep the live changes separate. |

### What must be learned from real records

The existing `currentSnapshot` contains recovery actions, paths and recent events. Returning it directly would expose too much and omit older rounds. `readCurrent('model')` currently describes a linear diagram. The browser also needs the conditions behind each branch. `readCurrent('artifact')` reads working content. A review link needs the retained bytes for its own revision.

Use narrow server responses for inventory, a selected run, and details fetched on demand. Bind a selection to the validated project, run, revision and relevant attempt or evidence reference. Include an observation position and freshness. Use Core’s event position for ordered workflow facts and separately refresh changing progress and working documents. Treat unavailable data as an explicit result. Do not add a second workflow database or backfill guessed history.

## Steps

The references after each step identify rubric rows. In the Atlas example, R5 and R7 refer to review rounds.

- **P1.** Define replayable evidence examples and expected answers. **Advances:** R7, R8, R10, R12, R13, R15, R17, R18.
- **P2.** Build the first browser investigation against those examples. **Advances:** R12, R14, R20, R21, R22.
- **P3.** Expose read-only Core observations and transition facts. **Advances:** R2, R7, R10, R11, R12, R13, R15, R16, R17, R18.
- **P4.** Protect the service and constrain returned evidence. **Advances:** R1, R2, R3.
- **P5.** Discover efforts and reconcile retained stores and final merges. **Advances:** R4, R6, R9.
- **P6.** Connect Overview, Workflow and Convergence to changing records. **Advances:** R7, R8, R9, R10, R12, R13, R14.
- **P7.** Preserve the selector, bookmarks and independent tab history. **Advances:** R5, R6, R14, R19.
- **P8.** Make the complete state machine inspectable. **Advances:** R10, R11, R21, R22.
- **P9.** Explain gate execution and installed capabilities. **Advances:** R15, R16, R20, R21, R22.
- **P10.** Connect documents, comparisons and safe review activity. **Advances:** R3, R17, R18, R19, R21, R22.
- **P11.** Verify the integrated feature and prepare evidence for independent review. **Advances:** R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11, R12, R13, R14, R15, R16, R17, R18, R19, R20, R21, R22.
- **P12.** After merge and separate authorization, verify the private deployment. **Advances:** R23.
- **P13.** After deployment, verify parity and retire Desktop only on a separate decision. **Advances:** R24.

## Verification

Use the following checks as work progresses. The [tracker](tracker.md) assigns each rubric row to its feature work and reserves live evidence for the last two rows.

1. **Prove the data path.** Generate disposable local stores through existing test helpers. Compare observer output with Core for the same revision, including missing facts, amendments, exceptions and alternate goals. Compare store contents before and after reads. Exercise missing, spoofed, other and lost identity, hostile documents, redaction and request isolation using disposable inputs.
2. **Prove the interactions.** Replay R1–R5, hold the R5 selection, deliver R6 and R7, then revisit from a fresh Overview. Repeat with changed identifiers, delayed replies, incomplete evidence, two tabs and a second device context. Check the three approved choices about repeated failures, hidden requests and manual restore.
3. **Review the design in context.** Capture Overview, Workflow, Convergence and Gates side by side with the studies. Annotate the setback, reopened issue and current actor. Cover 1260, 1020, 728, 390 and 320 CSS px. Recheck keyboard focus, touch, dark appearance, contrast, reduced motion and text alternatives throughout the journey. Compare hierarchy and comprehension rather than individual pixels.
4. **Run the repository checks.** Add the app test command under `apps/web`. Run it with focused Core tests and affected staging checks. Run `npm test --prefix cli`, `npm test --prefix apps/desktop` and `bash ci/portable-acceptance.sh` for the integrated candidate. Inspect generated diffs. Apply the repository dependency checks when adding or changing manifests. Include the new web package in verification coverage.
5. **Final feature step.** Run the full applicable rubric evaluation and independent reviews under the supervised workflow. Record pass, failure or unavailable evidence per row and produce the completion report for feature review. Keep R23 and R24 pending. A ready PR ends this assignment unless the operator gives further instructions.

## Deployment and recovery

P12 and P13 require distinct decisions after the feature merges. For P12, verify the authorized host, local source visibility, private route and denied access before making Web the normal entry point. If access or isolation fails, withdraw the Web route and keep Desktop available. For P13, compare the saved project list, ordering, last selection and surviving evidence with the operator. Flag Mac-only or ambiguous paths for explicit disposition. Keep Desktop available for unresolved discrepancies. Preserve the prior configuration and a return path through the transition. Leave workflow retention and shared records untouched.
