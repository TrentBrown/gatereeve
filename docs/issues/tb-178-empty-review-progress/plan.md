# Plan - tb-178-empty-review-progress

## Strategy

Reproduce #178 before changing the shared reader. Keep the writer and journal lifecycle unchanged.

## Steps

- **P1.** In cli/test/review-activity.test.js use isolated progress files to check the empty and partial cases, an explicit selector, follow with a failing sleep guard, a real planning header and trailer, and both live and finished journal jobs with each of the empty and incomplete headers. **Advances:** R1, R2, R3, R4.
- **P2.** Filter after journal matching in reviewProgress, update the progress contract and regenerate desktop resources. **Advances:** R1, R2, R3, R4.

## Verification

Run the isolated activity and related review and projection tests, plugin checks, build, lint, code health and dependency scan. Require independent paired evaluation and hosted CI on the reviewed commit.

- **Final step:** Evaluate R1 through R4 and report the unmerged delivery status.
