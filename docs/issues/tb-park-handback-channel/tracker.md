# Branch Tracker - tb-park-handback-channel

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-04

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | `goal.park` takes a structured question | PASS (local) | rounds 1–9 | P2 / I-1 |
| R2 | Park records come from the cause table | PASS (local) | rounds 1–9 | P1, P3 / I-1, I-2 |
| R3 | At most one post per channel per park | PASS (local) | rounds 1–9 | P5, P6 / I-3 |
| R4 | Channel failures leave state unchanged | PASS (local) | rounds 1–9 | P5, P6 / I-3 |
| R5 | Answers become human authority and resume the run | PASS (local) | rounds 1–9 | P7 / I-3 |
| R6 | Inconsistent answers are rejected | PASS (local) | rounds 1–9 | P7 / I-3 |
| R7 | Late answers refresh the target first | PASS (local) | rounds 1–9 | P7 / I-3 |
| R8 | Amendment notes stay verbatim | PASS (local) | rounds 1–9 | P8 / I-4 |
| R9 | Policy file is validated | PASS (local) | rounds 1–9 | P4 / I-2 |
| R10 | Policy is snapshotted at dispatch; precedence applies | PASS (local) | rounds 1–9 | P4 / I-2 |
| R11 | Policy kinds take effect | PASS (local) | rounds 1–9 | P4 / I-2 |
| R12 | Snippets only for authority answers | PASS (local) | rounds 1–9 | P4, P7 / I-2, I-3 |
| R13 | `warren answer` fallback | PASS (local) | rounds 1–9 | P9 / I-4 |
| R14 | Withdrawal, recovery and digest | PASS (local) | rounds 1–9 | P3, P6 / I-2, I-3 |
| R15 | Warren contract test | PASS (local) | rounds 1–9 | P10 / I-4, I-5 |
| R18 | Sweep covers the ledger within budget | PASS (local) | rounds 1–9 | P6 / I-3 |
| R19 | Warren console works on phone and desktop | PASS (local) | rounds 1–9 | I-5 |
| R20 | Human false-block reclassification | PASS (local) | rounds 1–9 | P7, P9 / I-3, I-4 |
| R21 | No secrets on park surfaces | PASS (local) | rounds 1–9 | P5–P7 / I-3 |
| R16 | After merge: sweep runs on Playpen | NOT YET | - | After merge and release; I-6, deployment |
| R17 | After merge: live round trip | NOT YET | - | After merge and release; deployment |

## Review Log

Append pull-request review boundary entries here.

- **2026-12-05, FEATURE candidate on PR #225:** paired Codex and Claude boundary review, rounds 1–9. Round 6 was continued by Trent. Round 8 was a fresh full review after the main (#222) merge moved `featureBaseSha` to `4a5e87c`. Local Verification receipts cover R1–R15 and R18–R21, including R15 (Warren contract) and R19 (Warren console run against Warren PR #13 head `1a29a5d`). The final status is in the PR review summary.
