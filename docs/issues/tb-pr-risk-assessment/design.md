# Design - tb-pr-risk-assessment

**Status:** Draft for independent design review. The run record carries approval.

## Problem

A passing pair of reviews tells an approver whether the change met the requirements. It does little to explain who would be hurt by an error, how quickly it would be noticed or what a revert could recover. Reviewers currently face a long GitHub record and a separate local HTML report. A phone reviewer may have access to only the first. The people spending time on routine PRs need a reason to trust the recommendation and a short description of what still needs their judgment.

## Intent

Enable a human to approve one qualifying PR from the GitHub summary, with supporting evidence one disclosure away. A low rating alone gives no authority. Keep the risk label useful for prioritization even when missing verification, a protected change or a business decision demands closer review. Cover [gate findings](https://github.com/TrentBrown/gatereeve/issues/289) and [visual evidence](https://github.com/TrentBrown/gatereeve/issues/210) together. The [interview](interview.md) records 41 human decisions followed by explicitly attributed implementation choices. D34 defines the default exclusion behaviors.

## Chosen shape

### What a reviewer sees

The following are illustrative renderings. Each starts inside the managed section, after the author's text. The actual assessment carries the full revision identity. The two examples use short IDs for readability.

> **Low residual risk · Expedited review** · `bf2173a` · Both reviewers passed
>
> The saved-search panel now remembers the chosen sort order on refresh. A stale preference could restore the default order. No saved results change.
>
> **Check** the before and after captures for the same search. Switching back restores the original order.
>
> Inherent low → residual low · Limited exposure · Easy recovery · High confidence
>
> <details><summary>Visual evidence · desktop and narrow viewport</summary>
>
> Two paired views would appear here, captioned with the scenario, revision and viewport. The old view resets to name order. The new view retains date order. These captions illustrate placement, not test results.
>
> </details>
>
> <details><summary>Why low? · one scenario · verification and both reviews</summary>
>
> Minor inconvenience at moderate likelihood. Local tests cover current and missing preferences. Both reviewers agreed. No protected behavior was identified.
>
> </details>

> **High residual risk · Specialist review** · `cad81b4` · Both reviewers passed
>
> A billing export now retries timed-out submissions. A duplicate charge would require reconciliation. Ask a payments specialist to check the processor's idempotency window before approval.
>
> **Gate findings** — Dependency coverage was waived for one unsupported manifest. Its dependencies remain unverified. The waiver applies only to this revision.
>
> **Why high?** Inherent critical → residual high. A verified duplicate-request guard reduces likelihood to low. Severe consequences still start at moderate and broad exposure raises this one level. No credit for the planned alert.
>
> <details><summary>Failure scenarios, test receipts and disagreements</summary>
>
> Both reviewers identify the retry. One also reports a missing email after timeout. Keep that separate from the payment failure. Include both assessments and the waiver evidence here.
>
> </details>

### Collection and timing (D1, D7, D24–D26, D28–D32)

1. At preparation derive a per-repository inventory from the pinned base, head and target. Record changed paths, available diff counts, touched contracts, schema and policy signals, concentrations across modules and known consumers. Mark unavailable measures explicitly. Do not penalize generated line count or infer a user population from file counts.
2. Capture relevant visual proof while running local verification. Extend the existing paired review packet for a hosted slice or final feature in both rigors. A local-only slice continues ordinary review. The coordinator sees no risk verdict to pre-fill for either reviewer. Each fresh provider reads the same local evidence, full PR scope and applicable policy. Each reports both correctness and an independent risk assessment per repository. No routine third agent.
3. In delta rounds each provider accounts for previous scenarios with an explicit confirmation, reassessment or justified retirement, including interactions with the fix. Retain old evidence. Require a full reassessment when applicability cannot be established. If risk information alone remains incomplete, preserve valid correctness results and disclose the gap.
4. After both results the coordinator may group equivalent failures by provider and scenario ID, with reasons. Reject unknown IDs, duplicates, mixed repositories and merges of unrelated outcomes. Keep ungrouped scenarios as singletons. Conservative aggregation retains the original evidence and cannot reduce either assessment. No risk calculation spans repositories. Disclose both known external dependencies and known sequencing risks encountered in ordinary review in each affected PR, even if no deployment ordering is required. No dependency graph or required investigation of sibling PRs.
5. Compute the local assessment before publication. Hosted CI plans and results contribute no credit, conditional adjustment or classification. Keep this feature independent of the separate transition away from hosted delivery gates. A different externally enforced check can still prevent merge. The Warren host consumes the same retained assessment when it owns publication.
6. Publish after matching the observed head. Missing visual media during publication can remove expedited eligibility. A publication failure cannot improve a rating. No GitHub Action is required.

### Retained data and trust boundaries (D5–D7, D17–D19, D28–D30, D42–D44)

Use versioned records in the existing run store. A report references immutable pair results and receipts. The author cannot supply an approval or override a computed rating.

| Record | Minimum fields |
| --- | --- |
| Subject | Run, candidate, scope, repository alias, base, head, target, requirements, ruleset and policy digest, verification and reviewer identities |
| Independent assessment | Provider, repository, overall inherent and residual ratings, dimensions, confidence, verification strength, reasons, exposure assumptions, touched exclusions, outstanding decisions, required expertise, visible change, visual references, scenarios or explicit no-scenario rationale |
| Scenario | Stable local ID, trigger, causal path or grounded reasoning, affected consumer, harm, evidence, assumptions, immediate and optional activation profiles, prior disposition and rationale |
| Profile | Inherent and residual likelihood, severity, reach, recovery, detection, independent modifier reasons and specific mitigation evidence for each improved dimension |
| Reconciliation | Original IDs, groups, reasons, prior links, conservative ratings and preserved dissent |
| Report | Subject, calculation trace, label pair, disqualifiers, gates, available proof, reviewer focus, outstanding findings, warnings, follow-ups and corrections reference |
| Publication receipt | PR and head, report digest, managed text digest, comment IDs and digests, attachment hashes and returned URLs, observed labels, time, incomplete actions |

Separate risk parsing from the correctness contract. An invalid risk payload cannot turn a valid correctness assessment into an unavailable provider. Preserve existing format repair and mandatory correctness failures. Validate enums, bounds, uniqueness, evidence membership and repository identity before scoring. Never credit missing, foreign, stale or unconfirmed mitigation evidence. A passing test affects only the supported dimension. A plan, unexercised recovery procedure or future monitoring promise earns no credit. An invalid risk record yields unknown. Keep credible concerns from a valid peer visible.

### Scoring a scenario (D5–D7, D17–D28)

Record facts separately from assumptions. Admit demonstrated causal paths and specific implementation-grounded reasoning. Exclude generic speculation. Rate likelihood under expected workload, including frequency and input diversity. Low requires unusual conditions unlikely in operation, moderate is reasonably plausible, high is likely under ordinary or frequent conditions. Reduce confidence for important unknown dependencies.

Severity measures harm to one affected user or system, independently of likelihood and reach. Minor permits readily recoverable friction with no meaningful rework, incorrect business result, data or confidentiality compromise. Material includes meaningful disruption or bounded incorrect information. Severe includes substantial operational, privacy, financial or integrity harm. Critical includes catastrophic consequences, serious irreversible harm, fundamental compromise or essential data loss. Apply repository severity floors first.

| Likelihood | Minor | Material | Severe | Critical |
| --- | --- | --- | --- | --- |
| Low | Low | Moderate | Moderate | High |
| Moderate | Low | Moderate | High | Critical |
| High | Moderate | High | Critical | Critical |

Apply the same function to each inherent and residual profile.

- Isolated means one component or narrow case, limited a feature or subset, broad multiple features or substantial populations, system-wide essentially everyone or core operations.
- For material or worse, count broad/system-wide exposure once, difficult/impossible recovery once and difficult detection once. Require separate reasons for independent harms. A normal revert or coordinated but straightforward rollback and immediate or delayed but reliable detection do not qualify as difficult. Distinguish code rollback from repairing existing effects.
- Add zero, one or two levels for zero, one or two-plus independent concerns. Cap at critical. Irreversible material or greater harm sets a floor of high. Minor receives no adjustment.
- Within an equivalent failure use the more conservative dimensions across the two assessments. Keep the maximum of original and grouped scores. Do not combine a likely cosmetic failure with an unlikely catastrophic one. Each repository takes the maximum across its scenarios and both overall reviewer judgments. Explain discrepancies. For two explicit, independently reasoned high-confidence empty sets assign low. A single valid empty set does not erase the peer's scenarios. Missing evidence is distinct from an affirmative empty set.
- Show both immediate and intended activation risk when they differ. Use the greater residual rating unless a separately enforced approval for activation is evidenced. In that case use immediate risk while prominently disclosing activation risk. Display the inherent rating for the corresponding exposure. A flag by itself cannot establish independent approval.

### Eligibility and policy (D2–D4, D10–D16, D33–D34, D41)

Read the policy from the pinned base. Extend the existing tripwire vocabulary for advisory detection without changing light-rigor stops. Defaults cover identity and access decisions, secrets and cryptography, destructive data operations, privacy, financial operations, production infrastructure, deployment permissions and network exposure (including nonproduction services), breaking public contracts, workflow governance and the assessment policy itself. Safe additive schema/API changes can qualify. Each reviewer evaluates behavior independently, including indirect effects. A path hint can be cleared by both explanations. Either reviewer can identify a protected effect. Exact repository hard paths and the policy itself require deliberate human review. Repositories may add, narrow or disable other categories, supply examples, set severity floors, require expertise and impose stricter visual requirements. Invalid configuration cannot yield an expedited recommendation.

A PR needs low residual risk, high confidence from both reviewers, at least adequate local verification from both, passing required evidence with no applicable waiver, no mandatory exclusion, no substantive human decision and available visual proof when user-visible. Inapplicability is distinct from waiver. Disclose every open finding. Allow low findings and independently confirmed pre-existing findings neither introduced nor worsened. No other unresolved finding qualifies. Unknown or invalid risk data preserves ordinary review. All existing correctness and acceptance requirements stand.

Emit one of `risk:low/moderate/high/critical/unknown` and one of `review:expedited/standard/detailed/specialist` using one suffix per family. Specialist takes precedence if either reviewer or repository requires expertise. State who and why, without assigning anyone. Otherwise high/critical → detailed, eligible low → expedited, remaining → standard. Classification neither grants nor interrupts standing authority. Explicit exclusions guide human scrutiny, independently of authorization. No automatic merge or new delegation.

### The PR is the handoff (D8–D9, D16, D33, D35–D39)

Retire HTML generation and all requirements to possess an HTML file, including human, delegated, goal and host paths. Preserve immutable structured proof, historical readability and the existing authorization and head checks. Replace the old handoff check with a verified current report and receipt. Old HTML is not evidence of new risk approval. Republish from qualified inputs before presenting a migrated candidate.

Preserve author prose outside the managed markers. Use concise purpose, reviewed head, recommendation, concrete consequence, reviewer focus, visible verdicts, exceptions, uncertainty and material follow-ups first. Use expandable sections for per-reviewer evidence, criteria, scenarios, visual examples, file links, test methods, decisions, advisory mutation results and provenance. Keep existing required disclosures. Escape untrusted markup. Budget each section against the actual remaining description size. Use stable linked managed comments for excess detail. If essentials cannot fit, explain and refuse to truncate. Deduplicate equivalent narratives without losing dissent.

For #289, retain versioned descriptions of what code health and dependency checks protect in the gate registry. Derive candidate, applicability, coverage, issue identity, impact, disposition, evidence references and subsequent waivers from the store without archive access. Omit routine clean results from the visible summary. Distinguish confirmed fixes by a matching rerun. Keep failures, unavailable checks, stale proof and exceptions visible. Deduplicate findings already described by the pair. Retain advisories and pre-existing findings in details. Exclude prompts, raw logs, secrets and machine paths.

For #210, collect actual screenshots, paired views, sequences or video during local verification. Bind content digest, scenario, test outcome, revision, viewport and caption. Identify base images separately. Keep failure captures distinct from passing evidence. Inspect and redact before upload, prefer synthetic data and withhold uncertain material. Only approved-for-sharing derivatives leave the machine. Use GitHub-native image/video attachments via supported CLI capability detection, readable inline with captions. Keep source branches free of binaries. If support is absent, give upgrade guidance and explain the evidence gap. No alternate storage. Retain confirmed attachment URLs so re-publication does not upload unchanged media. On an uncertain write reread managed content before retry. Verify GitHub-rewritten links against the retained receipt. Links must work independently of local files.

Reconcile labels by name, preserving unrelated labels. Create missing labels when permitted. Warn if desired labels are missing. Block handoff on an unremovable misleading low/expedited label. On observed head drift invalidate text and managed classifications. An external push can leave stale labels before the next observation. Recheck identity and managed text, comments and receipt at protected consumption. Keep separate evidence of partial writes and retries.

### Calibration (D40–D41)

Count recommendations, ratings, disagreement, disqualifiers, outcome and measured incremental cost by assessment identity. Measure from the first verified usable publication to the first subsequent approval or change request for this assessment on this PR and head (D45). Exclude failed writes. Label repairs do not reset the clock. Measure active reviewer time separately when available. Record missing measures as unavailable. Offer optional over/underclassification feedback and a reason without prompting, mutating original evidence or training policy automatically.

## Alternatives considered

A third reviewer would repeat context acquisition. Pure model decisions lack reproducible safeguards. A weighted score implies unearned precision. Mandatory full review on each fix wastes evidence. A shared feature rating obscures independent changes. A second HTML surface, evidence branch and external media store duplicate access and retention work.

## Constraints

Keep deployment, branch protections, human release authorization and existing gate rules intact. This run uses the installed workflow. The wider CI removal is separate. No production testing, historical evidence deletion, automated reviewer assignment, bulk approval, automatic incident attribution or new unattended merging.

## Open risks

Check rubric consistency using historical and synthetic cases before expanding autonomy. Monitor underclassification and correlated reviewer assumptions. Validate GitHub attachment permissions and recovery with safe fixtures before claiming live interoperability. Multiple remote writes are not atomic. Preserve warnings and fail closed on misleading states. Separate assessment cost may be inseparable from review cost. Report coverage honestly.

## Changes

The independent decision and any later amendments are retained in GateReeve.
