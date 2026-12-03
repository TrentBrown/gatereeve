# Branch Tracker - tb-portable-autonomous-workflows

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-01

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Default and compatibility | PASS | [#205](https://github.com/TrentBrown/gatereeve/pull/205) | Exact accepted 5fcbd45e; whole-feature requalification remains required |
| R2 | Local proof discipline | PASS | [#205](https://github.com/TrentBrown/gatereeve/pull/205) | Exact accepted 5fcbd45e; whole-feature requalification remains required |
| R3 | Pinned integration and durable identity | PASS | [#205](https://github.com/TrentBrown/gatereeve/pull/205) | Exact accepted 5fcbd45e; whole-feature requalification remains required |
| R4 | Tags, backup and hosted path | PASS | [#205](https://github.com/TrentBrown/gatereeve/pull/205) | Exact accepted 5fcbd45e; whole-feature requalification remains required |
| R5 | Preparation independent of execution | NOT YET | - | Initial implementation and local tests PASS; independent Stage B review pending |
| R6 | Explicit admission and idempotency | NOT YET | - | Planned for P5 / P6 / P7 / P10; I-5 / I-6 / I-7 / I-10 |
| R7 | Trusted runtime and two providers | NOT YET | - | Planned for P5 / P7 / P10; I-5 / I-7 / I-10 |
| R8 | Mandate and amendments/base drift | NOT YET | - | Planned for P7 / P9 / P10; I-7 / I-9 / I-10 |
| R9 | Authority and follow-ups | NOT YET | - | Planned for P7 / P9 / P10; I-7 / I-9 / I-10 |
| R10 | Durable isolated state | NOT YET | - | Planned for P5 / P8 / P10; I-5 / I-8 / I-10 |
| R11 | Cancel and replay | NOT YET | - | Planned for P8 / P9 / P10; I-8 / I-9 / I-10 |
| R12 | Exact host delivery | NOT YET | - | Planned for P5 / P9 / P10; I-5 / I-9 / I-10 |
| R13 | Final CI and continuation | NOT YET | - | Planned for P9 / P10; I-9 / I-10 |
| R14 | Blockers and terminal reporting | NOT YET | - | Planned for P8 / P9 / P10; I-8 / I-9 / I-10 |
| R15 | Correlation and separation | NOT YET | - | Planned for P5–P10; I-5–I-10 |
| R16 | Real staged validation | NOT YET | - | Planned for P4 / P10; I-4 / I-10 |

## Review Log

Stage A SLICE R1–R4 independently qualified at exact head 5fcbd45eb219cb360b646f25a64b8bd7522d4ace in [PR #205](https://github.com/TrentBrown/gatereeve/pull/205), hosted CI attempt 2 passed, acceptance recorded and review published. See [Stage A review and delivery evidence](verification/stage-a-review.md). No release merge. Stage B separately in progress; R5–R16 are not yet accepted.

Stage B actual Pilot A exercised approved issue preparation, native reviewer admission, two paired review boundaries, a governed continuation, and retained state after reap. It reached no accepted slice or PR; code-health was UNAVAILABLE and the continuation allowance is exhausted. See [preflight evidence](verification/stage-b-preflight.md). All Stage B rubric criteria remain NOT YET.

Pilot A then resumed under the explicit human allowance extension and pilot-only opt-out; the actual existing core reached ready-pr on exact head 60c89836 ([pilot PR #2](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/pull/2)). Two accepted local slices, both independent FEATURE reviews, code-health opt-out recorded, exact CI and all other acceptance gates passed; no merge. Remaining Stage B criteria still await broader pilot evidence and independent review.

Pilot B exercised exact first delivery to [pilot PR #5](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202/pull/5), actual hosted CI red, one automatically dispatched same-workflow continuation, native paired review and exact delivery fail-closed. Its corrected head passed the pair but a stale-candidate dependency receipt prevented delivery; PR #5 remains red/unmerged. No additional allowance was used. The new local exact-candidate proof guard and reuse prevention regression passed. R13/R16 positive end-to-end proof remains blocked pending explicit additional allowance and a successful red-to-green continuation. The separate approved actual no-delivery cancellation probe passed (one cancelled workload, exact topic unchanged, no PR, retained store/correlation). Stage B rubric is not independently accepted. See [preflight evidence](verification/stage-b-preflight.md).

The explicitly extended final Pilot B corrective run now reached ready-pr on the same private PR #5 (exact head b263f056; hosted CI 47142992989/1 green); the earlier withheld delivery remains in the record. The actual existing core acceptance and review publication were recorded after authenticating the prior independently reviewed same-source runner coverage across reap. This satisfies the missing real staged red-to-green pilot observation, with host-integration corrections disclosed, not a claim the original pinned version ran fully unassisted. Separate cancellation remains PASS. The full GateReeve Stage B FEATURE itself is still pending actual independent review/hosted CI.

Second independent FEATURE pair returned FAIL and identified actionable
recovery/replay, current-CI and coverage gaps. Local fixes at `d6c0f2de`,
expanded affected tests, and explicitly authorized actual live runtime
attestation `run_0bbdpbp0tf8h` are retained in the Stage B verification
record. No additional delivery. Final independent acceptance remains
pending; all Stage B rubric rows remain NOT YET. Separate existing
protected-main dependency findings and the narrowly scoped human waiver
are recorded in [dependency remediation](verification/stage-b-dependency-remediation.md).
