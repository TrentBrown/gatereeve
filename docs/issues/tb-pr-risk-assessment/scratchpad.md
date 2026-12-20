# Decision Scratchpad - tb-pr-risk-assessment

**Feature start:** 2026-12-18

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## [1] Use pinned JSON policy and separate advisory reports

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Version the report and regenerate the section from preserved receipts. Earlier verdicts remain readable.

**Blast Radius:** Review protocol and GitHub publication

Read .gatereeve/risk.json from the base. Request one nullable JSON string in the structured verdict so provider schema constraints cannot make individual scenario fields mandatory for correctness. Validate separately. Keep original reports and derive the recommendation locally. Use the existing managed section with digest-linked comments and immutable receipts.

**Triggered by:** D3, D10 and D42 require independent evidence and safe degradation

**Alternatives considered:**
Expanding the strict correctness schema couples failures. An extra review pass repeats source acquisition.

## [2] Restrict paired visual evidence to visible changes

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The policy and renderers are versioned, and a later publication can change the presentation.

**Blast Radius:** Eligibility and capture handling

Paired requires matching base and head views for visible changes. Always requires a head view on every change. Only accept newly produced files matching a previously inspected digest. Scope overflow comments to the reviewed revision and preserve earlier evidence.

**Triggered by:** Independent review found ambiguity between paired and always

**Alternatives considered:**
Requiring paired captures for backend-only changes penalizes work without a visible surface. Deleting older comments would destroy history.

## [3] Withdraw receipt credit after unsuccessful local verification

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The retained evidence permits recalculation if finer check identities become available.

**Blast Radius:** Risk scoring and visual eligibility for the affected PR

When current local verification fails or is unavailable, withhold credit for earlier test receipts in that PR. Retain independently verified safeguards in pinned source. A hosted-only failure or an isolated sibling failure does not withdraw local proof. Preserve the earlier receipt as history. Restore credit when local verification qualifies again.

**Triggered by:** Round five found that a failing rerun could leave a low risk rating in place.

**Alternatives considered:**
Matching individual checks by display name could misidentify which command failed. Substituting a new receipt would assert that the reviewers inspected it.

## [4] Keep independent causes visible in disagreement measurements

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Recompute future comparisons from the separately retained reviewer assessments. Published observations keep their original evidence.

**Blast Radius:** Disagreement display and calibration for the affected repository. No change to approval authority.

Compare cause, consumer and harm when matching ungrouped scenarios. Ignore whitespace differences. Different descriptions of the cause can produce a conservative disagreement even when two people intended the same thing. The recommendation still uses the highest supported rating.

**Triggered by:** Round six showed that tax rounding and a duplicated fee could be counted as agreement because both produce the same incorrect total.

**Alternatives considered:**
Comparing just the consequence loses independent causes. Inferring semantic equivalence from similar words can merge distinct failures. Retaining each description makes the comparison auditable.

## [5] Keep local verification gaps scoped to the affected PRs

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Retained command identities and comparison inputs allow recomputation for a future publication.

**Blast Radius:** Recommendations across related PRs. Delivery requirements remain unchanged.

Record local gaps before granting any hosted delivery credit. A rejected check comparison affects the repositories of both the original and replacement commands. When either repository cannot be established, withhold expedited review across the candidate.

**Triggered by:** A hosted result improved a local recommendation, while a rejected sibling check demoted an unrelated PR.

**Alternatives considered:**
Ignoring an unscoped rejection risks a false expedited recommendation. Applying every identified gap globally needlessly slows independent changes.

## [6] Retry an unavailable publication read before requiring another write

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The stricter invalidation policy can be reinstated without migrating existing receipts.

**Blast Radius:** Readiness and retry behavior during protected PR handoff.

Block delivery on any failed read. Withdraw the recorded readiness on a confirmed mismatch. A failed observation alone preserves the last verified receipt and requires a fresh successful read before delivery.

**Triggered by:** A temporary GitHub error erased the last verified publication.

**Alternatives considered:**
Automatically republishing on every transient error creates unnecessary writes. Proceeding without verification could use stale evidence.

## [7] Restore guard credit only after its own local pass

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Future reports can recompute from the original checks and reviews. No existing receipt or reviewer decision changes.

**Blast Radius:** Risk reductions, activation approval and visual evidence for the affected PR. Existing delivery qualification stays in force.

Use the existing repository, command and arguments identity for each local guard. Capture unmet commands before coverage replacement. Keep their reviewed receipt IDs as history until the same command qualifies again. A cited deletion can explain risk but cannot demonstrate an active guard.

**Triggered by:** A passing verification without the failed command revived an earlier safeguard. A sibling-only failure also revoked unrelated proof.

**Alternatives considered:**
The latest aggregate outcome misses earlier failures. Matching test names conflates distinct commands. Substituting a different receipt would overstate what reviewers examined.

## [8] Separate scenario citations and shared disclosure from safeguard credit

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Recompute reports from the original pinned review inputs. Existing verdicts and historical receipts stay unchanged.

**Blast Radius:** PR risk calculation, evidence and GitHub publication within a single repository.

A pinned link can explain harm without proving a live guard. Validate each reviewer against its own proof before combining distinct checks and approved captures for display. Require two valid empty judgments to calculate low from no scenarios. Preserve public revision and evidence identifiers through run ID filtering and bind every attachment draft to the observed branch.

**Triggered by:** Round ten found five discrepancies between pinned inputs and the published evidence.

**Alternatives considered:**
Sharing receipts before validation can give credit for an unseen check. Choosing one reviewer hides evidence. Following link targets would leave the pinned tree. Skipping redaction or accepting unbound drafts could disclose private text or edit another branch.

## [9] Keep public evidence distinct by its meaning and position

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Recompute disclosure and scoring from the existing inputs. No migration or change to prior receipts is needed.

**Blast Radius:** Local scoring, visual sequences and disclosure on the reviewed PR.

Normalize whitespace and case before comparing modifier explanations. Keep the source rule visible with each health finding. Preserve the order of captures within each receipt while reusing uploads by content. Treat pinned repository paths and verified receipt and follow-up IDs as structured fields. Continue to filter secrets, excluded names and local paths in public output.

**Triggered by:** Round eleven reproduced inflated scores, collapsed rules and frames, lost cached evidence, and damaged source links and identifiers.

**Alternatives considered:**
Comparing raw prose can double count one concern. Comparing only rendered text or image bytes can erase distinct evidence. Broad run-name or path exceptions could disclose private content.
