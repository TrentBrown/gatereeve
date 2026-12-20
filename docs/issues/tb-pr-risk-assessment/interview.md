# GateReeve PR risk assessment design interview

## D1 — Approval from the summary

**Question** — What should an expedited review let a human do in the first version?

**Answer** — “B, with an eye toward C and D in the future.”

**Answered by:** human

**Decision** — A human can approve an individual qualifying PR from its purpose, risk assessment, verification results and outstanding decisions. The reviewer can open the diff whenever something warrants closer inspection. Keep future bulk approval and delegated approval in mind. This feature introduces neither in the first version.

## D2 — Risk-based eligibility with repository-configurable exclusions

**Question** — Which changes can qualify for expedited human review?

**Answer** — “B, with the exclusions configurable per repository.”

**Answered by:** human

**Decision** — Assess each PR on its merits. A mandatory exclusion configured for the repository rules out expedited review even when both reviewers judge the change low risk. The default exclusions and the extent of repository overrides remain open.

## D3 — Repository overrides and policy changes

**Question** — How much authority should repositories have over the default exclusions?

**Answer** — “B.”

**Answered by:** human

**Decision** — A repository may add, narrow or disable any default exclusion. Changes to the risk assessment policy itself always require deliberate human review and cannot qualify for expedited review. Apply the policy from the pinned base commit so a PR cannot change the rules used to assess itself.

## D4 — Detecting protected behavior

**Question** — Should exclusions apply to files or behavior?

**Answer** — “C.”

**Answered by:** human

**Decision** — Use deterministic rules to flag potentially protected changes. Both reviewers independently assess whether the change affects protected behavior. Either can flag effects the rules missed, including indirect effects through shared code. Repositories can also designate paths that unconditionally require human review and are ineligible for expedited review.

## D5 — Conservative aggregation of reviewer disagreements

**Question** — How should GateReeve handle reviewer disagreement about risk?

**Answer** — “A.”

**Answered by:** human

**Decision** — Use the more conservative assessment for each disputed dimension. Preserve both assessments and their reasoning, disclose disagreements and retain them for later evaluation. Disagreement alone triggers no additional reviewer or reconciliation round.

## D6 — Overall risk classification

**Question** — How should GateReeve combine the reviewers’ overall judgments with its deterministic calculation?

**Answer** — “I like your revised approach.”

**Answered by:** human

**Decision** — Each reviewer independently assesses the risk dimensions and gives an overall PR risk judgment. GateReeve separately computes a rating from the assessed dimensions using a decision matrix and explicit rules. Use the highest of the three overall ratings. Retain disagreements between the calculation and the reviewers for calibration. The example matrix and modifiers are illustrative. How to aggregate dimensions across failure scenarios remains open.

## D7 — Assess individual failure scenarios

**Question** — Should GateReeve assess the PR as a whole or assess individual failure scenarios?

**Answer** — “B.”

**Answered by:** human

**Decision** — Each reviewer independently identifies and rates credible failure scenarios. Apply D5 within the same scenario, keeping distinct scenarios separate. The highest calculated scenario rating supplies the deterministic rating for D6. The user raised a separate question about where to present the details.

## D8 — Retire the HTML explainer

**Question** — What should become of the HTML explainer?

**Answer** — “c”

**Answered by:** human

**Decision** — Retire the GateReeve HTML PR explainer entirely, including its generation and the requirement that it exist before merge. Make the GitHub PR the self-contained review surface, with material risks, exceptions and uncertainties visible and supporting detail expandable. Retain the underlying structured evidence for future reporting. How to handle oversized PR descriptions remains open.

## D9 — Concise PR descriptions and overflow

**Question** — How should GateReeve handle oversized PR descriptions?

**Answer** — “C.”

**Answered by:** human

**Decision** — Budget space for each section and eliminate duplicated reviewer narratives. Preserve the author’s description and keep the primary assessment, material risks, exceptions and uncertainties visible. When supporting details cannot fit, publish them in linked, GateReeve-managed PR comments. Retain the full structured evidence.

## D10 — Incomplete risk assessments

**Question** — Should a missing or invalid risk assessment block acceptance when both correctness reviews are valid?

**Answer** — “B.”

**Answered by:** human

**Decision** — If either risk assessment remains missing or invalid after applicable format repair, preserve valid correctness verdicts, mark risk unknown, disclose the gap and require ordinary human review. The PR is ineligible for expedited approval. Incomplete risk evidence alone does not block ordinary human acceptance or excuse a missing correctness review or failed mandatory verification.

## D11 — Verification and confidence for expedited review

**Question** — What verification strength and assessment confidence should expedited review require?

**Answer** — “B.”

**Answered by:** human

**Decision** — Require low overall risk, high assessment confidence and verification rated adequate or strong for the change. Under D5, either reviewer reporting weaker verification or lower confidence rules out expedited review. All other eligibility conditions still apply. Future automatic merge thresholds remain undecided.

## D12 — Outstanding findings and expedited review

**Question** — Can a PR with outstanding findings qualify for expedited review?

**Answer** — “C.”

**Answered by:** human

**Decision** — Permit low-severity findings and independently established pre-existing findings that the PR neither introduces nor exacerbates. Disclose every outstanding finding. Any finding requiring a substantive human decision rules out expedited review. All other eligibility requirements remain in force.

## D13 — Waived checks and expedited review

**Question** — Should an explicitly waived check disqualify expedited review?

**Answer** — “A.”

**Answered by:** human

**Decision** — Any waiver of a required check or required coverage for the current candidate rules out expedited review, even with approved substitute evidence. A check determined to be inapplicable under the applicable policy does not itself disqualify the PR. Disclose waivers for ordinary human review.

## D14 — Independent GitHub risk and review labels

**Question** — How should GateReeve label pull requests in GitHub?

**Answer** — “B.”

**Answered by:** human

**Decision** — Give each assessed PR exactly one risk label (`risk:low`, `risk:moderate`, `risk:high`, `risk:critical` or `risk:unknown`) and one independent review recommendation (`review:expedited`, `review:standard`, `review:detailed` or `review:specialist`). For example, a low-risk change with a waived check can carry `risk:low` and `review:standard`.

## D15 — Specialist review recommendations

**Question** — How should GateReeve determine when to recommend a specialist?

**Answer** — “C.”

**Answered by:** human

**Decision** — A repository rule or either independent reviewer can trigger `review:specialist` regardless of risk. Identify the expertise needed and explain why. This takes precedence over the default recommendation and remains advisory in the first version, with no automatic assignment or additional approval requirement. Otherwise use expedited for eligible low risk, standard for other low, moderate or unknown risk, and detailed for high or critical risk. Preserve normal requirements and disclose incomplete evidence.

## D16 — Invalidate stale assessments during GateReeve operations

**Question** — What happens when someone pushes additional commits?

**Answer** — “a”

**Answered by:** human

**Decision** — When GateReeve detects a changed PR head during its operations, invalidate the stale assessment and remove the obsolete classifications. Use no additional GitHub Actions workflow for this purpose. After an external push, GitHub may still show the old assessment until GateReeve next detects the change. Prominently identify the reviewed commit. Labels never confer merge authority.

## D17 — Inherent and residual risk

**Question** — Should GateReeve measure inherent risk, residual risk or both?

**Answer** — “C.”

**Answered by:** human

**Decision** — Assess each scenario before and after accounting for verification and mitigations. Show both ratings and explain what changed the assessment. Use residual risk for the GitHub risk label. Mandatory exclusions and safeguards still apply to expedited eligibility.

## D18 — Evidence for risk reductions

**Question** — What evidence is required to reduce a risk rating?

**Answer** — “B.”

**Answered by:** human

**Decision** — Credit mitigations demonstrated through execution or independently verified as existing safeguards. Cite the supporting evidence for each reduction and identify the affected scenario and dimension. Disclose untested procedures and future commitments separately without reducing residual risk on their account.

## D19 — Immediate and activation risk

**Question** — Should GateReeve assess the risk of merging or the risk of using a change?

**Answer** — “C.”

**Answered by:** human

**Decision** — When materially different, assess and disclose residual risk for immediate delivery and for intended activation separately. Use the higher rating for the GitHub label unless evidence confirms that activation requires a separate, independently enforced approval. In that case use the immediate rating and still disclose activation risk. A plan to seek approval is insufficient.

## D20 — Consequence-sensitive baseline risk matrix

**Question** — Where should GateReeve draw the line for low risk?

**Answer** — “B.”

**Answered by:** human

**Decision** — Only minor consequences at low or moderate likelihood qualify for a low baseline. Material or greater consequences always establish at least moderate risk. Apply this matrix per scenario before additional modifiers, overall reviewer judgments and eligibility checks.

| Likelihood | Minor | Material | Severe | Critical |
| --- | --- | --- | --- | --- |
| Low | Low | Moderate | Moderate | High |
| Moderate | Low | Moderate | High | Critical |
| High | Moderate | High | Critical | Critical |

## D21 — Minor consequences

**Question** — May minor consequences include easily recoverable functional defects?

**Answer** — “I'm comfortable with that definition.”

**Answered by:** human

**Decision** — Minor consequences include limited inconvenience, cosmetic degradation or easily recoverable friction, including functional defects. They do not compromise data integrity, confidentiality, business correctness or the ability to complete an important task without meaningful rework.

## D22 — Blast radius adjustment

**Question** — How should blast radius affect the calculated risk?

**Answer** — “B.”

**Answered by:** human

**Decision** — Assess severity for an affected user or system separately from the extent of exposure. For material, severe or critical consequences, increase the baseline by one level for broad or system-wide exposure, up to critical. Apply no blast radius increase for minor consequences or for isolated or limited exposure. Isolated covers a single component, operation or narrow use case. Limited covers a feature, subsystem or identifiable subset of users. Broad covers multiple features, services or substantial user populations. System-wide covers essentially all users, tenants or core operations.

## D23 — Accumulating independent risk modifiers

**Question** — Should risk modifiers accumulate?

**Answer** — “C.”

**Answered by:** human

**Decision** — For each scenario with material or greater consequences, count independent concerns from broad or system-wide exposure, difficult or impossible recovery, and difficult detection. Count the D22 exposure adjustment once. Increase the baseline by one level for one concern or two levels for two or more independent concerns, capped at critical. Reviewers must establish independence. Minor consequences are exempt. Credible irreversible material or greater harm sets a minimum of high.

## D24 — Credible failure scenarios

**Question** — What constitutes a credible failure scenario?

**Answer** — “B.”

**Answered by:** human

**Decision** — Admit a scenario with a demonstrated causal path or a specific, technically plausible explanation grounded in the implementation. Exclude unsupported speculation. Distinguish established facts from assumptions and reduce assessment confidence when important dependencies remain uncertain.

## D25 — No credible failure scenarios

**Question** — What if neither reviewer identifies a credible failure scenario?

**Answer** — “B.”

**Answered by:** human

**Decision** — When both reviewers independently and explicitly conclude with high confidence that there are no credible failure scenarios and each explains why, assign low risk. All other eligibility requirements still apply. An absent or incomplete assessment remains unknown under D10. No reviewer must invent a scenario.

## D26 — Failure likelihood under expected usage

**Question** — Should reviewers use qualitative likelihood definitions grounded in expected real-world usage?

**Answer** — “Yes.”

**Answered by:** human

**Decision** — Low likelihood requires unusual conditions unlikely to arise during expected operation. Moderate means a failure could reasonably arise under identifiable circumstances. High means it is likely during ordinary operation or under frequently encountered conditions. Consider available evidence about usage patterns, execution frequency, input diversity and operating conditions. State assumptions and adjust confidence when evidence is missing. Avoid invented numerical probabilities.

## D27 — Severity definitions and repository-specific floors

**Question** — Are the remaining severity definitions and repository-specific severity floors appropriate?

**Answer** — “Yes.”

**Answered by:** human

**Decision** — Keep Minor as defined in D21. Material means meaningful disruption, incorrect information or rework with bounded consequences. Severe means substantial operational, financial, privacy or data integrity harm. Critical means catastrophic consequences, including serious irreversible harm, fundamental security compromise or loss of essential data. Rate severity independently of population size and likelihood. Repositories may provide domain-specific examples and additional minimum severity levels.

## D28 — Reconciling independently identified scenarios

**Question** — How should GateReeve reconcile failure scenarios identified independently?

**Answer** — “B.”

**Answered by:** human

**Decision** — After both independent reviews, the existing coordinating agent proposes which scenarios describe equivalent failures. GateReeve preserves the original assessments and evidence and applies conservative aggregation under D5 within equivalent groups. The coordinator cannot discard scenarios, reduce ratings or change evidence. Ambiguous matches remain separate. Reconciliation requires no additional dedicated reviewer.

## D29 — Incremental reassessment

**Question** — When should risk assessments be repeated?

**Answer** — “B.”

**Answered by:** human

**Decision** — Establish a complete assessment in the first paired review. In subsequent rounds each reviewer reassesses affected scenarios and interactions, identifies new ones, explicitly confirms which earlier assessments remain applicable and justifies retiring any scenario. Preserve prior evidence. Require a full risk reassessment when prior applicability cannot be established. The final assessment covers the complete PR.

## D30 — Complete assessment independently of hosted CI

**Question** — Should GateReeve complete its assessment entirely before publication?

**Answer** — “Yes.”

**Answered by:** human

**Decision** — Complete GateReeve verification, paired review, risk classification and the human review recommendation against the local candidate before PR publication. Hosted CI plans and outcomes supply no GateReeve review or assessment evidence and cannot adjust ratings. Disclose unavailable verification, reflect limitations in confidence and preserve mandatory verification and waiver requirements. Respect external GitHub merge rules independently. Coordinate removal of existing hosted CI requirements from the wider workflow as a separate change. This supersedes the proposed conditional adjustments for hosted checks.

## D31 — Independent PR classification with incidental disclosure

**Question** — Should GateReeve classify PRs independently and disclose cross-repository risks encountered during review?

**Answer** — “Yes.”

**Answered by:** human

**Decision** — Assess and classify each PR independently. Preserve ordinary paired correctness review across the candidate. Disclose known external dependencies and sequencing risks encountered during review in each affected PR’s assessment. Require no additional dependency investigation solely for risk assessment. Defer dependency graphs, feature-level risk calculations and automatic propagation of ratings between PRs.

## D32 — Formal assessments at PR boundaries only

**Question** — Should local slices receive formal risk assessments?

**Answer** — “B.”

**Answered by:** human

**Decision** — Require formal risk assessment during paired review of candidates destined for a PR, including hosted slice PRs and final cumulative feature PRs. Local-only checkpoints retain the existing correctness review and verification requirements without formal risk scoring. Apply D29 from the first review round of each PR-bound candidate.

## D33 — GitHub label publication failures

**Question** — Should GitHub labeling failures block the workflow?

**Answer** — “C.”

**Answered by:** human

**Decision** — Warn and continue if labels are missing. Block handoff until corrected if GateReeve cannot remove a misleading `risk:low` or `review:expedited` label. Create standard labels when permitted, reconcile managed labels on republication and preserve unrelated labels. Labels never grant authority.

## D34 — Default exclusions from expedited review

**Question** — What default exclusions should GateReeve ship with?

**Answer** — “I'm comfortable with that default set.”

**Answered by:** human

**Decision** — Apply the following defaults using D4’s behavioral assessment and D3’s repository overrides. Only the risk assessment policy is unconditionally protected. Backward-compatible public contract additions and nondestructive database changes can qualify on their merits.

| Category | Excluded behavior |
| --- | --- |
| Authentication and authorization | Changes to access decisions, identity verification or permission enforcement |
| Secrets and cryptography | Changes to credential handling, encryption or key management |
| Data integrity | Destructive migrations, irreversible transformations or bulk deletion |
| Privacy | Changes to sensitive data collection, disclosure or retention |
| Financial operations | Changes to charges, payments, refunds or financial calculations |
| Infrastructure | Changes to production infrastructure, deployment permissions or network exposure |
| Public contracts | Breaking changes to APIs, schemas or externally consumed interfaces |
| Workflow governance | Changes to approval requirements, verification enforcement or merge authorization |
| Risk assessment policy | Any change to the rules governing risk assessment itself |

## D35 — Complete PR presentation and visual evidence

**Question** — How much of the PR presentation redesign belongs in this feature?

**Answer** — “c”

**Answered by:** human

**Decision** — Include both GateReeve #289 (material gate findings and exceptions) and #210 (capture and retention of screenshots and other visual testing evidence) in the first release. Deliver a self-contained GitHub PR review experience with a concise visible summary and expandable supporting evidence. Visual evidence policy and storage remain to be decided.

## D36 — Visual evidence and expedited review

**Question** — When should visual evidence be required?

**Answer** — “B.”

**Answered by:** human

**Decision** — Deliberately collect relevant visual evidence during local verification. A user-visible change needs visual evidence available to the PR reviewer to qualify for expedited approval. Disclose missing evidence and allow ordinary human review when existing requirements are satisfied. Changes without visible effects need no visual evidence. Repositories may impose stricter requirements.

## D37 — Agent judgment for visual evidence publication

**Question** — What visual evidence is safe to publish automatically?

**Answer** — “c”

**Answered by:** human

**Decision** — Agents may select and publish evidence from any authorized environment after inspecting it and redacting sensitive content where necessary. Prefer synthetic data and capture only relevant application content, excluding unrelated browser and desktop content. Withhold material if suitability remains uncertain. Disclose missing evidence and apply D36. No additional per-capture approval or mandatory environment allowlist.

## D38 — Prefer GitHub-native visual evidence storage

**Question** — Should GateReeve prefer GitHub-native storage and avoid additional infrastructure wherever practical?

**Answer** — “Yes.”

**Answered by:** human

**Decision** — Prefer native GitHub attachments if reliable supported automation is available. Investigate a dedicated evidence branch before adding external infrastructure. Keep evidence accessible after worktree deletion, tied to the exact reviewed commit and restricted to the intended repository audience. Display screenshots inline within expandable PR sections. Keep screenshots and recordings out of application source branches.

## D39 — GitHub-native attachments only for published visual evidence

**Question** — Should GitHub-native attachments be the exclusive visual evidence storage mechanism for the first version?

**Answer** — “Yes.”

**Answered by:** human

**Decision** — Use GitHub-native attachments exclusively for published visual evidence in the first version. This supersedes the fallback options in D38. Retain D38’s accessibility, provenance and presentation requirements. Detect GitHub CLI attachment support and give actionable upgrade guidance when unavailable. Apply D36 when evidence cannot be published. No evidence branch or external storage fallback.

## D40 — Passive measurement and optional human corrections

**Question** — How should GateReeve measure whether risk classification and expedited review are working?

**Answer** — “B.”

**Answered by:** human

**Decision** — Capture observable outcomes without routine feedback prompts. Track risk and recommendation distributions, reviewer and calculation agreement, expedited disqualifiers, approval and change-request outcomes, publication-to-decision elapsed time, and assessment time and token usage where measurable. Distinguish elapsed time from active human review time. Allow optional human reports of overclassification or underclassification with optional explanations. Defer automatic correlation with incidents, corrective changes and reverts.

## D41 — Existing autonomous authority

**Question** — Should risk assessment affect existing delegated or autonomous authorization?

**Answer** — “A.”

**Answered by:** human

**Decision** — Risk assessment is informational for existing authorization in the first release. No rating or recommendation grants, revokes or suspends existing authority. A high or critical rating alone does not interrupt an otherwise authorized unattended workflow. D10 and D36 describe eligibility for expedited human review. Existing verification, approval and publication requirements remain distinct from the risk recommendation. Defer risk-based changes to authorization until calibration data is available.

## Interview close

### Settled

- A human can decide on an eligible individual PR from GitHub. The two reviewers assess credible failure scenarios during their existing review. GateReeve calculates risk and publishes the more conservative result across both judgments and its calculation.
- The GitHub description carries the decision summary, material caveats and expandable evidence. Include #289 and #210, retire the HTML explainer and use native attachments for publishable visual evidence.
- Evaluate PRs independently before publication using local evidence. Keep external merge requirements separate. Removing the wider workflow’s existing hosted CI dependencies is coordinated work under D30.
- Keep risk and recommended review effort separate. Collect passive calibration data and optional corrections. A classification alone cannot change existing unattended authority. Preserve explicit policy protections (D3–D4) and the publication safeguard for misleading labels (D33) independently of the rating.

### Remaining uncertainties and validation

- Validate the rubric against representative past PRs. Measure missed risks, unnecessary escalations and added review cost. Elapsed time awaiting a decision cannot establish actual reviewer effort saved.
- Define and test the evidence schema, summary size budgets, attachment publication and reuse, recovery from partial publication, and how the existing merge handoff verifies the GitHub record after HTML retirement.
- The local GitHub CLI observed during the interview lacked attachment support. Native uploads, access behavior and republication still need end-to-end verification with a compatible CLI. No upload was attempted.
- The accepted design leaves a window for stale labels after an external push and does not proactively discover cross-repository dependencies. Preserve the reviewed commit and known limitations in the PR.

### Deferred

Bulk approval, new delegated or automatic merge authority, rating-based restrictions on existing authority, independent cross-repository risk analysis and automatic correlation with subsequent incidents, fixes or reverts are outside the first release.

This record captures interview decisions only. Design synthesis, approval and implementation remain separate steps.

## D42 — Publication integrity and recovery

**Question** — How should a large or partially published report be handled?

**Answer** — Keep one canonical report with content-addressed parts and a separate publication receipt.
**Answered by:** agent
**Options:** Truncate the record, repeat uploads on retries, or verify managed parts by identity and reuse confirmed media.
**Reversibility:** Version the renderer and regenerate from stored inputs. Uploaded media may persist, so sanitize before upload.
**Decision** — Use deterministic per-section budgets, retain the author text and surface essential caveats even when the details overflow. Refuse an unrepresentable summary. Reconcile existing comments and attachment references on retries. Check current head and managed content before handoff.

## D43 — Preserve the running protocol during migration

**Question** — Which rules govern the workflow that delivers this change?

**Answer** — Keep the installed protocol intact. Implement local assessment in the product and isolate existing delivery obligations.
**Answered by:** agent
**Options:** Modify the active installation, or exercise new behavior in source and deliver under the current installation.
**Reversibility:** Existing receipts remain readable. No installation change is needed.
**Decision** — Apply D30 to assessment. Remove the broader hosted CI dependencies in separate coordinated work. Respect the installed tool's delivery gates and GitHub's external requirements for this run.

## D44 — What counts as adequate support for a scenario?

**Answer** — Record explicit scenario references and reviewer reasons. Treat unresolved evidence conservatively.
**Answered by:** agent
**Options:** Infer links from prose, or use bounded structured references and verify their membership.
**Reversibility:** Extend the versioned format without changing retained assessments.
**Decision** — Keep unmatched scenarios. Apply only supported mitigation credits. Preserve the stricter per-reviewer result when grouping. Expose feedback as a separate observation that cannot rewrite the original recommendation.

## D45 — Start of decision latency on repeated publication

**Question** — When does a human first have the opportunity to decide?
**Answer** — Count from the first verified usable publication of this assessment on this PR and head.
**Answered by:** agent
**Options:** Start with the first attempt, the first verified publication or the latest label repair.
**Reversibility:** Recompute from retained publication receipts under a later reporting policy.
**Decision** — Ignore incomplete writes. A permitted missing-label warning still gives a usable report. Reposting the same assessment does not restart the clock. Count the first subsequent approval or change request on that head. Keep active effort separate and unavailable unless measured.
