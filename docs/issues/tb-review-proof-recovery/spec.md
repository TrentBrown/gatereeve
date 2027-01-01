# Spec - tb-review-proof-recovery

## Summary
Keep declared verification reproducible across shell sessions and let operators recover an unused goal pair after a verification refresh.

## Definition of Done
The global workflow Definition of Done in resources/protocol/DEFINITION-OF-DONE.md applies.

## Failure model
Handle controlled POSIX runner profiles, Codex temporary arg0 PATH entries, explicit PATH choices, current/8 version 2 one-pair grants, goal decision and review races in one store, re-verification, retained evidence loss, process interruption and partial launch. Historical consent does not imply automatic refresh. Outside the model are malicious store edits, changes to installed binary contents under identical declared inputs, cross-store coordination and recovery of unknown external launches. Reject observed missing or mismatched proof and unsafe continuation with actionable guidance. Use synthetic fixtures for the affected runs.

## Acceptance Criteria

- **AC1.** Implicit runner PATH excludes recognized transient Codex arg0 entries from execution and comparison. Keep other order and entry changes, explicit public or inherited PATH, private variable comparison and runtime provenance effective.
- **AC2.** A bounded pair continuation requires a current candidate and applicable passing verification under review rules. Refuse stale answers, unavailable or failed verification and unsettled jobs before recording approval. Bind each new pair prompt, subject and resulting decision to the selected verification and explicitly disclose that equivalent clean local reruns retain permission. Preserve stop choices and show how to refresh.
- **AC3.** Only grants disclosing equivalent refresh may automatically survive a verification-only series of current, equivalent local passes for the exact candidate before reservation. Bind both reviewers to refreshed proof, audit the refresh, and refuse stale explicit proof, changed inputs, intervening failure or unrelated evidence on this path.
- **AC4.** Offer a fresh human continuation for changed verification on an unused grant including an existing version 2 grant. Atomically supersede the prior grant on the same scope, round, revision and unchanged non-evidence pins. Retain history and counters, reject stale subjects and unauthorized substitution.
- **AC5.** Concurrent decisions and starts cannot duplicate permission. Reservation spends the pair even on interruption before jobs or after one start. Keep original reconnect, provider recovery, attempt limits, independent evaluation and acceptance requirements.
- **AC6.** Explain normal use, drift diagnosis, recovery, consent, stop conditions, remaining constraints and recommendations to operators.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 runner | Temporary helpers disappear from child and comparison together while real profile changes invalidate proof. | Temporary helper retained, ignored tool path drift or differing child and digest. | Profile and execution tests |
| R2 | AC2 approval | Current review proof gates the actual prompt and answer, both bound to that proof with equivalent rerun consent. | Missing binding, absent disclosure, noncurrent grant or misleading continuation. | Offline decision tests |
| R3 | AC3 equivalent rerun | Current equivalent passes alone carry disclosed approval and feed both jobs. | Eligible rerun refused, historical expansion, hidden failure, stale input or silent evidence switch. | Journal and dispatch tests |
| R4 | AC4 replacement | A fresh bound decision supersedes an unused permission without losing history or changing spend. | Replay, lost history, scope reset or legacy dead end. | Restart and replacement tests |
| R5 | AC5 reservation | Competing writers, restart and partial failures preserve single spend, independent review and existing limits. | Extra attempt, swapped grant or incomplete qualification. | Race and interruption tests and existing regressions |
| R6 | AC6 operator guidance | Instructions distinguish automatic, confirmed and refused cases with tradeoffs. | Missing recovery or misleading assurance. | Guide and protocol text |

## Changes
Initial criteria. Clarified mandatory prompt disclosure, verification binding and failure conditions after independent review.
