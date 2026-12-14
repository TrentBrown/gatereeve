# Design - tb-289-gate-findings

## Problem

Trent authorized the recommended work which includes GateReeve #289. In #288 the generated record reached 24,291 characters. A reviewer needs to see a material failure or exception even when both independent reviewers pass.

## Intent

Make the compact view reproducible for hosted PRs. Preserve the managed section's integrity, original observations and human decisions. Coordinate evidence semantics with Thresher #11 and #12 without an archive dependency.

## Chosen shape

1. Version the two risk descriptions in the gate registry and pin them with new results. Project from the run's qualified verification and dependency evidence, including retained local Habit Hooks receipts, reuse pointers and per-repository coverage. Preserve original outcomes, findings and evidence references independently of later disposition events. Identify findings by run, candidate, repository, exact head, gate, immutable source reference and finding ID. Treat old or incomplete evidence conservatively.
2. Keep a short verdict and material limitations outside a single managed details fold. Show a Gate findings list only when needed. State severity, risk, action and safe accessible evidence where available. Group repeats, keeping distinct risks and exceptions. Limit visible examples by category, count the remainder and show each in the expandable record. Keep exceptions visible without a cap. Deduplicate paired mentions only with explicit shared identifiers. Report fixes only with a matched prior finding and comparable fresh passing observation. Require absence on the raw dependency head target even when the blocking list is empty. Keep routine inventories, original reviewer records, decisions, follow-ups and required disclosures available in details or the retained explainer.
3. Use controlled wording and validated fields for untrusted gate inputs. Keep logs, prompts, secrets and local paths out. Preserve author prose around the managed markers. Use one deterministic rendering for publication, readback and merge checks. Reject malformed marker boundaries, overflow and changed targets. Exercise these with offline retained-record fixtures and before/after examples, including unsupported Python with a candidate-specific exception.

## Alternatives considered

An external fold leaves stale text. Mining narratives loses source identity. A second archive risks drift.

## Constraints

No policy, merge, deployment, credentials, live data, Python support, media capture or Thresher changes. Deliver one ready unmerged PR. No invented audit or waiver. Full rigor and goal autonomy apply.

## Open risks

Legacy evidence may lack enough structure to attribute a finding. Report gaps instead of suggesting clean coverage. A reused scan cannot confirm a new fix. Publication cannot transfer a waiver to a new head. If acceptance applies an earlier decision to equivalent content, disclose that application with its original subject and the absence of a new decision. Leave acceptance and merge rules unchanged. Preserve the description size guard and exact section comparison.

## Changes

Scope follows issue #289 and the decisions in interview.md and scratchpad.md.
