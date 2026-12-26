# CLI audit plan

## Strategy

Limit product edits to the two CLI npm files. Verify the graph independently of the checkout, then check each consumer and the full portable path.

## Steps

- **P1.** Remove the retired dependency with npm. Compare exact commander pin and Node engine against base in manifest and lock, compare a regenerated lock, perform a clean install, inspect the resulting graph and run the existing audit and dependency scans. **Advances:** R1.
- **P2.** Review static and computed imports including staged resources. Record the Node 24 version with the CLI suite results. Pack an export of base 11d7fc3f and the candidate CLI independently. For each Node version in AC2, record the version, install each tarball in a separate temporary prefix outside the checkout and list both trees. Use createRequire from the installed candidate bin to verify both resolution failures. Assert usage, status exits and the exact R2 diagnostic or status JSON fields against a fresh Git branch. Disclose the existing floor failure separately. **Advances:** R2.
- **P3.** Run whiteboard-validator.test.js covering a valid defense, stale receipt and empty repository evidence. Probe the surviving whiteboard plugin function validateWhiteboardBundle with fresh copies of the valid fixture. Delete artifactValidation.engine in one and defenseOutput.challenges[0].evidence in another. Refresh each receipt and assert the respective R3 error substring. For the empty array case whiteboard-validator.test.js lines 210–213 refresh the receipt and assert /needs repository evidence/. Verify the desktop diff is empty and run stage-protocol.test.js and macos-package.test.js. **Advances:** R3, R4.

## Verification

Run code health and the existing portable acceptance script, then obtain both independent reviews. Require full hosted CI including desktop runtime and packaging for the candidate head. Stop with an unmerged PR.
