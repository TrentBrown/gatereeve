# Design - tb-293-review-cutoff

## Problem
Issue #293 documents a run that reached 54 rounds after one human decision. Human continuation currently authorizes later revisions in the same scope indefinitely.

## Intent
Bound spend on planning and independent boundary reviews without trading away existing review quality, provider recovery, or proof.

## Chosen shape
Use one round policy for every autonomy. Preserve rounds 1–5, the existing non-goal handback at counted round 6 and the goal test of completed, decreasing or clear findings before rounds 6–10. A human continuation identifies the next counted round only in the open scope. It may also settle a held current result for qualification. Older decisions preserve already executed history and cannot authorize an indefinite sequence. Check the absolute limit before consulting permissions. Require distinct human decisions for 11 and 12. Leave post-round-5 adjudication refused.

Use the existing append-only feature store. Reject parallel fresh runs for that feature, fail closed on unreadable current state, and preserve spend across document changes and autonomy changes. Separate scope closure by human split or redesign and normal slice integration from changing text. Preserve older evidence and do not rewrite events. A different feature ID denotes different work under the workspace contract. Agents must obtain an explicit human scope decision before moving unfinished work there.

Gate paired, individual review (including untagged) and planning execution before launch. Check live state at serialized journal admission. Bind counting and retries to their admitted round and scope so races and replay cannot create an extra charge or open an extra round. Keep one charge per consecutive substantive revision. Bound attempts separately by round slot across revision churn, including provider failures, same-content relaunches and interrupted work. A slot allows at most 12 boundary job starts (two pairs with initial, transient and repair turns per provider) or two planning executions with their built-in repair. Attempts can be spent by interruptions. A clean or blocked completed twelfth round closes launches. Allow bounded recovery of missing evidence for that same unfinished review. An upgraded run already above 12 launches nothing.

Use retained evidence for idempotent handback in status and next-step guidance. Report spent and remaining rounds, recent completion and blocker counts, outstanding risk and stop, split or redesign choices. Direct the goal worker to check before another repair, preserve the branch and findings and park when blocked. A clean final round still uses normal qualification. No automatic gate exception, merge, lower rigor or new work.

## Alternatives considered
A prompt-only cap leaves direct calls uncovered. Charging every transport error changes the verdict contract. A global similarity index cannot reliably identify intent and would couple unrelated features.

## Constraints
One focused PR from current main. Keep the installed workflow, other runs, releases and merge authority untouched.

## Open risks
Concurrent admission, interrupted pair recovery, older grants and stale decision prompts require explicit regression tests. GateReeve governs protocol work and agent guidance. It cannot prevent manual editing, dishonest work relabeling or deliberate store deletion.

## Changes
Initial design for #293.
