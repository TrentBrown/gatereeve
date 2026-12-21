# Plan - tb-pr-risk-correctness

## Strategy

Use the [spec](spec.md) for criteria, [design](design.md) for boundaries and [interview](interview.md) for decisions. Reproduce each case on the unchanged implementation before fixing it. Two local stages share one final FEATURE candidate.

## Steps

- **P1.** Exercise mixed health and verification evidence through risk-evidence.test.js. Share local attribution in risk-scope, risk-input and core coverage while leaving delivery outcomes intact. Include wrong or missing checks, reruns and independent health reporting. **Advances:** R1.
- **P2.** Test both reviewer orders and malformed report controls, then scope the risk-judgment parser exception to direct clearance explanations for policy categories. Check policy, assessment and labels together. **Advances:** R2.
- **P3.** Add risk-disclosure.test.js regressions for current and deleted routes. Validate repository paths and separate label escaping from segment encoding in risk-render. **Advances:** R3, R5.
- **P4.** Test colliding run names and imitations. Preserve vetted values through publication, follow-ups and risk rendering while filtering free text. Inspect generated Markdown, including exact destinations. **Advances:** R4, R5.
- **P5.** Stage the CLI protocol, run affected suites and code health, check the dependency gate and record local paired review. Review the diff for accidental changes to automation or CI. **Advances:** R1, R2, R3, R4, R5.

## Verification

Use Node's test runner and synthetic evidence. Record failing examples before repairs and passing tests on the candidate. After local convergence push the topic once, open one PR closing #308 through #311, verify required hosted CI on its head and publish the assessment. Report rubric coverage and limits. Leave merge and deployment to separate authorization.
