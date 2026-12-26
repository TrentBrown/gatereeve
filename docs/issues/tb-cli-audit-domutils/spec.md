# Spec - tb-cli-audit-domutils

## Summary

Remove the obsolete CLI dependency that causes the portable audit failure.

## Definition of Done

The GateReeve global Definition of Done applies. Keep existing CI scope, audit severity and acceptance gates intact. Deliver a separate unmerged PR without release or deployment.

## Failure model

Handle clean npm installs from the CLI lock, isolated base and candidate tarballs on Node 22.13.0, 22.16.0 and 24, source tests on Node 24, valid whiteboard evidence, stale receipts, a missing engine field, and both absent and empty challenge evidence, and the existing desktop staging and packaging contracts. A missing CLI dependency, invalid evidence, installation failure, unreproducible lock or failing audit must surface as an error. If registry or test infrastructure is unavailable, report missing proof and stop delivery until verified. Previously installed copies and desktop dependency remediation are outside this change.

## Acceptance Criteria

- **AC1.** The CLI installs from a reproducible lock with only commander pinned at 11.1.0, unchanged Node engine >=22.13.0 and without linkedom or domutils. The existing high-severity npm audit exits successfully without overrides or suppression.
- **AC2.** The CLI suite passes on Node 24. Compare fresh installs of base 11d7fc3f and candidate tarballs outside the checkout on Node 22.13.0, 22.16.0 and 24. Both print usage on each runtime. Both return successful protocol status JSON for a fresh Git branch on 22.16.0 and 24. At 22.13.0 both reproduce the same missing SQLite backup export error. Neither linkedom nor domutils resolves from the installed candidate on these runtimes.
- **AC3.** Whiteboard validation still accepts valid evidence and rejects stale receipts, a missing engine field and both absent and empty challenge evidence while retaining the linkedom-vm format.
- **AC4.** Desktop retains its independent runtime dependencies, staging and macOS package contract.

## Rubric

Every pass condition in a row is required. A false condition fails the row even on exit zero. Missing evidence blocks qualification.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 install and audit | Clean npm ci and unmodified high audit succeed, regenerated lock matches byte for byte, manifest and lock root retain Node >=22.13.0 and solely commander 11.1.0, installed tree matches | Lock drift, wrong engine, dependency or version, bypass or failed command | CLI manifest diff, npm ci, npm ls, lock comparison and npm audit output |
| R2 | AC2 CLI compatibility | Node 24 suite exits zero with zero failures. On each AC2 runtime both DOM probes from the installed candidate bin give MODULE_NOT_FOUND and both packages print Usage with exit zero. Both status --json calls on 22.16.0 and 24 exit zero with ok true, data.contract gatereeve/current/8 and data.featureId matching the test branch. Both 22.13.0 calls exit 1 with the identical missing backup diagnostic in Changes | Wrong or unproven runtime, failed tests, unexpected exit or diagnostic, missing usage, malformed JSON, wrong or missing status field, or resolution result other than MODULE_NOT_FOUND | Node 24 version and suite counts, base and candidate versions of Node, installed trees, probes, usage, status exits, floor errors and checked JSON |
| R3 | AC3 whiteboard validation | Whiteboard suite passes. The plugin validateWhiteboardBundle accepts the valid linkedom-vm fixture, rejects stale receipt, throws "needs repository evidence" for both absent and empty challenge evidence, and throws "generated artifact validation is invalid or stale" for a missing engine (message substrings) | Invalid evidence accepted, valid evidence rejected or wrong message or format | Whiteboard suite, absent evidence and missing engine probes with refreshed receipts, and source diff |
| R4 | AC4 desktop packaging | Desktop tree unchanged and stage-protocol and macos-package suites pass | Desktop diff or test failure | Desktop diff and test output |

## Changes

2026-12-26 — AC2 and R2 now test compatibility against independently packed main. The original positive status assumption at 22.13.0 failed on both revisions with `Error: The requested module 'node:sqlite' does not provide an export named 'backup'`. The unchanged Warren checkpoint module imports that export. Report this existing defect explicitly. A matching failure establishes parity only, and cannot establish working status at the floor. Keep positive status checks on 22.16.0 and 24 and leave the engine declaration unchanged.
