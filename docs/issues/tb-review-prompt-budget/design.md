# Design - tb-review-prompt-budget

## Problem

PR #301 exposed a limit before either reviewer launched. The existing estimator moved all 23 historical reports to an index, yet a reconstruction of each prompt measured 576,324 characters against a 524,288-character cap. The 190 repair records occupied 393,728 characters. Starting the pair spent both slots.

## Intent

Deliver Stage 1 as an independently releasable change. Bound reviewer prompts without dropping proof or changing what each reviewer verifies. The release can benefit a previously prepared candidate without changing its source. PR #301 stays parked.

## Chosen shape

Keep canonical gate inputs, history, fix records, evidence checks, verdict validation and recovery identity intact. Change only the reviewer view. Use the original representation when it fits. Under pressure, group consecutive line numbers by path in historical records, preserving order and repeats, and refer to matching current repair details once. Preserve each record’s class, finding and round association. Give both reviewers access to every original repair record and claim as structured files at fixed, read-only paths inside their own sealed view when using a compact representation. Retain the exact relation to the corresponding input. For larger packets use an explicit file reference with counts and instructions requiring review of all original records and claims, including repeated findings across rounds. Never interpret an omitted inline entry as cleared or unavailable. Always keep mandatory decision and coverage requirements. Preserve full prior reports and the existing history index.

Use a deterministic shared sizing function for local preparation and sealed materialization, including the trusted Warren path. Account for the actual instructions, schema, self-validation fields, history selection and evidence index. Compare the final serialized prompt length in the adapter's units, allowing equality. Use the same frozen pair baseline, provider configuration and selection for preflight and dispatch. Size both initial members before recording a fresh pair reservation. Ensure a recovery that cannot fit fails before spending its one job. A reused result needs no launch. Reconnect existing operations through the retained path, without rerunning the pair. Keep the live checks at admission and the final adapter guard. No new client-controlled bypass. Preflight has no reviewer calls or review reservations. Ordinary immutable preparation objects may be retained.

When mandatory material cannot fit even after disclosure, refuse with the measured size, limit and actionable reason. If files cannot be materialized, fail closed before sending a dependent request. Do not promise recovery from unrelated failures after admission.

## Alternatives considered

Raising the limit delays the same failure. Summaries and selective verification would change the review contract. Dropping claims loses evidence. Rewriting the journal would change retry identities. Prefer deterministic compression with progressive disclosure, using the existing sealed reviewer workspace.

## Constraints

Keep all original review duties, including verification of earlier searches, sites, tests and dependent behavior. Avoid new services, provider attempts, protocol migrations and changes to merge or release authority. The local unused-approval hotfix and PR #301 recovery are separate. #305 and #306 are cross-referenced follow-ups after deployment. Stage 1 ends at a ready PR under Goal. Merge to main needs separate approval, followed by the normal signed release process.

## Open risks

Duplicating preparation can increase latency and introduce drift. Share computation where practical, verify exact final sizing and test both provider positions with asymmetric inputs. Evidence files must survive isolated local and managed materialization. A compact view still costs reviewer reads. Exercise extreme inputs, small unchanged requests, exact thresholds, retention, replay, and blocked admissions with deterministic fixtures. Measure the retained #301 case offline without changing its run.
