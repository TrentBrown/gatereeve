# Design - tb-cli-audit-domutils

**Status:** See the GateReeve design decision for approval.

## Problem

At 11d7fc3f the high-severity npm audit in ci/portable-acceptance.sh fails for the CLI. Its linkedom 0.18.12 dependency brings in domutils 3.2.2. This blocks unrelated work including PR #314.

## Intent

Restore the existing CLI audit and keep the distributed command, whiteboard evidence validation and desktop packaging working.

## Chosen shape

Remove linkedom from cli/package.json and let npm prune cli/package-lock.json. Keep commander and the Node engine floor unchanged. Commit 5433a606 deleted the generated artifact validator that imported linkedom. The whiteboard plugin compares an engine field with the literal linkedom-vm and needs no DOM parser to do so. Desktop declares its own dependency, uses it in renderer tests and requires it in the macOS package contract.

## Alternatives considered

An upgrade still has to cover both css-select and htmlparser2 paths and retains a library the CLI no longer uses. Overriding transitive versions risks incompatible ranges. Changing desktop's graph would require separate runtime and distribution decisions.

## Constraints

Separate ready, unmerged PR with auto-merge off. No waiver, CI change, release, deployment, credentials, live operations or changes to installed tools. Preserve desktop and whiteboard contracts. Use the existing full acceptance process.

## Open risks

Inspect dynamic imports and staged resources, then exercise a fresh tarball install outside the repository on the supported Node floor. Confirm the lock regenerates, run clean CLI install, tests and audit, and run whiteboard and desktop packaging tests. Desktop's separate dependency remains outside this CLI remediation. An actual runtime import or failing audit requires reconsidering removal.
