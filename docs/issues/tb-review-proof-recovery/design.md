# Design - tb-review-proof-recovery

## Problem
A shell changed PATH after a successful verification. A goal boundary accepted one pair, refused dispatch on stale evidence and left the operator unable to replace the unused grant after rerunning checks. The evidence digest covers the entire result list, including new executions with identical receipts.

## Intent
Reduce unnecessary handbacks without permitting a stale review or an extra job. Keep this a GateReeve change with synthetic fixtures, no live store repair, deployment or merge.

## Chosen shape
- Resolve the controlled runner profile once consistently for launch and qualification. Exclude recognizable Codex temporary arg0 directories only from the implicit PATH. Preserve explicit PATH settings, ordinary PATH drift, other variables and runtime provenance.
- Use the live candidate and review verification rules for the prompt and decision. Withhold continuation on unavailable, failed, stale or unsettled proof. Bind new pair prompts to the chosen verification and disclose clean rerun semantics.
- For an unused grant, require the same active scope, next round, candidate and revision, reviewer selection, authority, park and decisions. For new grants alone, allow appended current local PASS receipts equivalent to the approved verification under the existing runner equivalence rule. Require the exact candidate, unchanged configuration and effective environment and substantive receipts, including output. Use the refreshed proof for both jobs and audit it at reservation. Refuse explicit stale consumption.
- Offer one fresh human review-rounds continuation to withdraw and replace the unreserved grant when verification changes. Include the prior event and current pins in the subject and decision. Existing current/8 version 2 grants can recover this way after re-verification. Preserve the old decision, scope, attempts and evidence. Split and redesign remain separate choices.
- Serialize against the journal sequence and existing claim guard. Never refund REVIEW_ROUND_STARTED. Preserve frozen history, one start per slot, crash reconnection, provider recovery and qualification. Check both sides of the race offline.

## Alternatives considered
See interview D2–D4. Checking only the resolved top-level command overlooks transitive commands. Global PATH replacement can break local package managers. Separate revoke and grant steps add an intermediate state and a second operator action. Automatic retries on missing publication risk duplicate provider launches.

## Constraints and risks
No snapshot of installed tools, external services or executable contents. Operators must declare extra inputs or use a controlled tool installation. Output with volatile bytes can still need a decision. No relaxation of CI, convergence, authority changes, attempt limits or review independence. Document narrower operator options and remaining friction.
