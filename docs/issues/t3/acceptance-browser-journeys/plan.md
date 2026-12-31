# Plan — #329

## Strategy

Follow the [parent P11 plan](../../tb-gatereeve-desktop-redesign/plan.md). Use one frozen comparison commit and separate synthetic inputs. Keep the deployment hold.

## Steps

- **P1.** Reproduce the adjudication test failure from the clean server-only tree. Depend on the shared Core verdict and check CLI entry points and transitive static and literal dynamic imports in a staged tree. Verify that the new image still excludes the browser client. **Advances:** R1.
- **P2.** Exercise the built Web client, socket service and private preferences with Atlas. Add state history, separate checks for initial denial and mid-session identity loss, and responsive journeys covering the Atlas and visual expectations. Compare captures to preserved studies. **Advances:** R3, R4.
- **P3.** Build and run Ubuntu 22.04 then 24.04 from a pinned Git archive using a dedicated builder with headroom checks. Verify plugin, CLI, staged Desktop and Web contracts. **Advances:** R2.
- **P4.** Keep fresh receipts with commands, commits, environment, results, failures, skips, visual observations and pending combined verification. **Advances:** R5.

## Verification

Run the isolated negative control, Web tests including Chromium, Desktop check and the image default command. Record the results of each. Review R1–R5 independently for this hosted slice. Leave the combined candidate, full redesign clearance and rollout to the coordinator.
