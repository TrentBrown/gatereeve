# Branch Tracker - tb-289-gate-findings

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Evidence | IN REVIEW | - | P1 |
| R2 | Fold | IN REVIEW | - | P2 |
| R3 | Risks and fixes | IN REVIEW | - | P2 |
| R4 | Exceptions | IN REVIEW | - | P1 |
| R5 | Integrity | IN REVIEW | - | P3 |
| R6 | Examples | IN REVIEW | - | P4 |

## Review Log

Independent design review passed. The adapter validated the specification.

Implementation authorized after independent specification review. The two new publication assertions failed against the original renderer. The focused replacement and waiver cases passed after integration. The GitHub control-escape test caught an overly broad path match. Narrowing it restored the original readback contract. Evidence fixtures cover attribution, absence, reuse, redaction and the #288 inventory. The adapter retains subsequent verification and paired assessments.

Round 1 on 95f4a8d0 requested changes. Corrected repository attribution, waiver presentation, shared reviewer risks, scan adapter comparison, credential filtering and Markdown fence handling. Added the independent audit fixture and exercised the real equivalent-content acceptance path. Reproduced the follow-up placeholder regression and confirmed its fix. Widened verification to include affected callers, packaging and Desktop parity.

On 56ae6a04 the unfiltered 18-file run, Desktop renderer build, staged parity, native build and plugin checks passed. Habit Hooks failed on the size of gate-findings.js. Moved the dependency projection and comparison helpers into dependency-evidence.js without changing the policy or verification scope.
