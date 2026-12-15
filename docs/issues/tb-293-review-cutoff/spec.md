# Spec - tb-293-review-cutoff

## Summary
GateReeve #293 limits each human continuation to one round and each review scope to twelve counted rounds.

## Definition of Done
The global workflow Definition of Done in or relative to resources/protocol/DEFINITION-OF-DONE.md applies.

## Failure model
Handle current/8 features in the persistent repository and feature store, existing round-policy journals including old grants and runs over budget, restarts and conflicting requests, provider failure and incomplete or invalid results. Count consecutive substantive revisions under the existing charging rule. Treat a different feature identity as different work. Require explicit human direction for unfinished work moved to a new scope. Deliberate deletion, false declarations, independent stores and identifying equivalent patches across unrelated features are outside the protocol's trust boundary. Refuse observed stale authority, missing required proof and unsafe current-state recovery with actionable errors.

## Acceptance Criteria

- **AC1.** A human continuation covers one next round in its scope. Round 6 retains its non-goal qualification stop. Goal rounds 6–10 without a grant require existing convergence. A complete zero count continues even after zero. A positive count must decrease against the most recent earlier complete count. Missing baselines for positive counts, flat positive counts, rising or incomplete evidence hand back. Refuse stale prompts by binding the decision to the scope instance, current subject and target round. Rounds 11 and 12 need separate human decisions.
- **AC2.** Refuse round 13 before paired, individual and planning launch in each autonomy, including legacy broad grants, over-budget upgrades, restart and concurrent admission. Keep a clean authorized final result eligible for normal checks.
- **AC3.** Bound recovery without changing substantive charge semantics. Allow at most 12 boundary job starts or 2 planning requests with built-in repair per round slot, including uncharged failures, revision churn and interruptions. At 12 permit only bounded recovery for the unfinished admitted revision and scope instance.
- **AC4.** Retain spend across process, dial, document and run-ID changes for the feature. Reject a second fresh run for an active feature, including concurrent starts. Keep planning documents, feature and slice independent. An explicit human split or redesign or an integrated slice closes its scope.
- **AC5.** Show used and remaining budget, recent completion and open blocking counts (unknown for incomplete evidence), risks and actionable handback identical for unchanged evidence. At exhaustion guide workers to stop before fixes and park if blocked, with stop, split or redesign choices. Preserve evidence and existing acceptance, rigor and merge requirements.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 authority | A #292-style continuation expires after one round and convergence or human decisions govern again through 12, including clear-after-clear, and stale prompts fail. | A grant leaks, a stop disappears or decisions cover both 11 and 12. | Policy and adapter tests |
| R2 | AC2 cutoff | Each path refuses past 12 before work and a clean final review still qualifies under ordinary rules. | Extra launch, count race, or clean final rejection. | Admission, upgrade and replay tests |
| R3 | AC3 attempts | Recovery and failed attempts respect the admitted revision at 12, substantive counting and finite per-slot limits across interruptions and changes. | Unlimited retries, a charge for transport failure or a new cycle after a complete final review. | Failure, retry and recovery tests |
| R4 | AC4 persistence | A duplicate fresh run is rejected, the same work retains spend, unrelated scopes remain usable and explicit new scope decisions are honored. | Silent refresh or interference across scopes. | Journal and lifecycle tests |
| R5 | AC5 handback | Unchanged evidence yields identical guidance on budget, risks, recent completion and blocker counts, preserves existing results and directs blocked workers to a scope decision before repair. | Automatic repair at exhaustion, hidden risks, inconsistent instructions or weakened gates. | Status and delivery tests, documentation and code inspection |

## Changes
Initial criteria for #293. Clarified convergence, recovery identity, run exclusion, prompt freshness and progress evidence after independent review.
