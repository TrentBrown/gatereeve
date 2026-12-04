# Stage A — independent review and delivery handback

**Observed:** 2026-12-01T21:26:49.971670-08:00  
**Reviewed commit:** `ebb2155ccfe64a237add29151104bb3c63347332`  
**Candidate:** `sha256:e87b7b4bbb46dcbb1c6db69b6230f13ba18aa576834b7d480ec2372a9cde9b70`  
**Scope:** SLICE, R1–R4 (P1–P4; I-1–I-4), not the 16-row FEATURE.  
**Disposition:** both independent reviews PASS; local verification and prior behavior coverage PASS; hosted CI pending. No PR, push, merge, deployment, or Stage B authorized.

## Stage A rubric (scoped tracker supplement)

| Criterion | Recorded result | Evidence |
|---|---|---|
| R1 — default and compatibility | PASS (both) | Persisted local/hosted policy; legacy compatibility; current CLI, hook and guide mode; final hosted CI distinction. |
| R2 — local proof discipline | PASS (both) | Required exact-source verification, paired review, gate/authority enforcement, actual archived native pilot and negative cases. |
| R3 — pinned integration and durable identity | PASS (both) | Exact checkpoint chain, receipt closure and history, stale/missing proof refusal including direct retry and resume. |
| R4 — tags, backup and hosted path | PASS (both) | Exact annotated tag and non-force permitted backup, refusal of protected, unverified or absent destination, and hosted regression suite. |
| R5–R16 | NOT YET | Deferred Stage B. R16 Stage A sub-evidence established, but full staged scenario remains unqualified. |

These are the independently scored criteria from `coverage.status`, not a passed acceptance milestone. I-1–I-4 are implemented and locally reviewed; no hosted delivery or release is marked done. I-5–I-10 remain open. The canonical tracker, issues, decisions and plan were inputs to the review and are intentionally preserved byte-for-byte; editing them now would invalidate the exact review in current/8. This report is a supplemental tracker/issue status record for the separately authorized delivery step.

## Verification and reviewer evidence

- Verification result: `sha256:ea0d8817079aa037f3121a31a8d09db5743a662380990c761b64c9f999fd3439` (five exact-candidate commands, five PASS).
- Runner: `sha256:8cd880aa5471452577fcd660aa8b1a9cd803a14d12b43194f0d580e29440d317`.
- Boundary review event: `sha256:88d82c27a35466ea6df10ea7f979f23a911c58f20a1e02f9b2bdeb8b4a8b70cd`.
- Pair: `sha256:438cc7f5f00d24e504c0f067aee52d8d76bc3eb739f53ec0de6910b4cb150fb6`. Codex: `sha256:9f71536698cea1e1ccd7955bd1c58937ff71d0d85facada96ce4dcc7307ab3e5` PASS; Claude Code: `sha256:059a9681b20ea96732a42fa31947ee7ad4e3e85d295bbcae62650dfbfd9643c6` PASS.
- Both accepted the explicit previous-command coverage replacement; all prior-check behaviors qualify. Every recorded blocking finding across review rounds was resolved; no new finding in the final pair. Original FAILs and intermediate verdicts remain available in the run store.
- Scoped CLI/desktop regression commands: 243 and 171 top-level passes (12 skips, no failures), with the 200-case core suite and other sharded suites covered within their top-level entries. Extra native composition/contract checks: 17 PASS, no failures. Python script/pattern/smoke suites: 74 + 29 + 2 PASS. Package validation, native validation, lint, build, and exact CLI/desktop/MCP/plugin parity pass (one additional parity test).
- Dependency-scan: PASS; no changed dependency manifest, so no Vulnicide call.
- Actual two-slice T3 native pilot requalification: archived four native receipts, two exact accepted Git commits/tags; checker closes 68 content-addressed references. Archived earlier execution, not claimed fresh on this commit. No live hosted pilot or comparative hosted elapsed-speed measurement.
- Skips: native optional smoke/repair and host cross-device unavailable cases; not waived into passing hosted CI.

| Command receipt | Output object |
|---|---|
| Stage A exact candidate governance and regression suites — PASS | `sha256:4750c8f5c1117ad4bae6132ef62bf9d13bf9f67af34a6378a1dbf116a4c9935e` |
| Complete shared fixture consumer coverage, desktop protocol runtime and user guide verification, plus exact CLI/native/staging and database history suites — PASS | `sha256:4a66a599e30eacb906d9269e1ca4226b1e73c52caaae71f69eb89a38da83b628` |
| Plugin manifest, native contracts, lint, package build and mirrored source parity — PASS | `sha256:65777d3419bedeefa467df7e9d5eaead840c8ce309d2baf520b93336db4e5da2` |
| Verify and bind the archived actual two-provider two-slice pilot receipts, evidence closure and exact Git tags; not a new pilot execution — PASS | `sha256:889de003c8866d1ebe1aef4c16f2342a6902c58f1a8f326c3fc5471dde5dad6a` |
| SessionStart and operational guidance; native hook composition, Python scripts and policy regression — PASS | `sha256:adec029385ae132fa9e3f4db3a9044554f80e5f98ffdc2116aa0f1c5d15f6573` |

## Current acceptance and authority

All five current required outcomes (context, review, verification, dependency-scan, packet) report PASS. The milestone check remains **not allowed**: the governing run predates the new local default and is hosted. The sole missing observation is a passing hosted CI Verification for this exact candidate head. The product local-slice behavior is the assessed change; it does not retroactively change this run’s policy.

- Stage A mandate handback recorded: `sha256:094829744f42588eb70de0ffe652f2bd4c80a155b3fd225194e817b75f648718` (mandated → supervised).
- No new authority is recorded or inferred. Separate human direction is needed before hosted delivery and before Stage B. Do not use independent proof as merge authorization.

## Coordination dependency

Harvester [#32](https://github.com/TrentBrown/harvester/issues/32) is deferred to the Stage B coordination boundary. Approved R10/R15 and design section 7 already require retained Warren/GateReeve correlation, exact candidate identity, fine-grained evidence, and separation of projection from authority. The explicit versioned cross-system association, retry/continuation semantics and execution/gate/delivery outcome distinctions remain Stage B implementation-contract details; no conflicting Stage A requirement or expansion of authorization identified.

## Durable evidence

`/Users/trent.brown/.local/share/gatereeve/run-stores/stores/0e77a1e0038e170dd9f9898f4f2573a262ef1eba9f8da8593ab1db792fc02c64` — authoritative run store, run portable-autonomous-workflows-start-20261201. Supporting archive: `/Users/trent.brown/.local/share/gatereeve/qualification-pilots/tb-portable-autonomous-workflows/2026-12-01-stage-a`.

## Hosted Stage A delivery (2026-12-02)

Reconciled exact delivery head `5fcbd45eb219cb360b646f25a64b8bd7522d4ace`
against `5b4dc1a7ec276a700e2d780a2f6c764ba1fa80ae`. Trent approved
continuation from review round six. Both actual independent review providers
passed on the reconciled pinned candidate. All six local verification checks
passed. [PR #205](https://github.com/TrentBrown/gatereeve/pull/205) had one
macOS runtime smoke timeout, then passed the unchanged head on retry. All 18
checks passed; [Actions run 46830853324, attempt 2](https://github.com/TrentBrown/gatereeve/actions/runs/46830853324/attempts/2)
confirmed the exact candidate, all 13 planned jobs successful (two other jobs
skipped). The governed final Verification retained the six same-tree receipt
checks and actual observed CI scope:

`sha256:c1b5bf017c01b8f3aa0f68b3050fb754757ad7128cb4869ef2b9a824cd3fca4d`

The governing acceptance check allowed passage with no missing proof;
`milestone.pass acceptance` and `review.publish` succeeded. The retained
review handoff is `sha256:6f961bc61a27cd827838b1356896156eecdd12493ad807692ac9be7bb0d9c09f`.
This is Stage A SLICE qualification (R1–R4), not whole-feature acceptance.
PR #205 remains unmerged; Stage B starts on a separate dependent topic
branch from the accepted SHA under the separately granted mandate.

## Stage A release-branch merge (2026-12-02)

Trent explicitly authorized merging Stage A PR #205: "Yes, I authorize the
merge. Let's proceed with that approach." Before merging, the live PR
reported all 18 checks passed, no pending/failed checks or unresolved review
threads, and the exact independently qualified head
`5fcbd45eb219cb360b646f25a64b8bd7522d4ace`.
The two intervening main commits modified only
`workflow-site/releases/desktop.json`, with no overlap with Stage A.
A read-only merge-tree calculation was conflict-free.

T3's exact-head merge operation returned merged, and GitHub subsequently
confirmed that state. The observed main merge commit
`fbc76f513349ed672684d929056301053d51d11d` has parents
`a36db7925c09f2cb18044a10c07e7ee35369a0c9` (prior main) and
`5fcbd45eb219cb360b646f25a64b8bd7522d4ace` (qualified Stage A).
The dependent Stage B topic then incorporated that main commit through a
normal merge, `5495de31527adced53de6ba78128957797f923c0`.
Only Desktop release metadata changed relative to its prior tip.

This is a historical Stage A delivery observation, not a new acceptance or
merge milestone for the active Stage B run. Stage B's amended commitments,
mandate, Warren prerequisite and independent pilot/review requirements remain
unchanged; no deployment or Stage B merge was authorized.
