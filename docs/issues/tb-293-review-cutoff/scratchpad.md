# Decision Scratchpad - tb-293-review-cutoff

## D5
**Question:** How should a stale answer be distinguished from a decision about the next review?
**Answered by:** agent
**Options:** Accept a candidate hash alone, or bind the prompt to its scope instance and target round.
**Decision:** Use the prompt subject from status for each new decision, including the CLI. A stale candidate-only prompt is refused. A human can still settle a held round 6 result.
**Reversibility:** The journal retains the original decision and review identifiers. Later prompt formats can be versioned independently.

## [1] Preserve the six rounds while redesigning replay and prompt validation

[ ] **Promote**

**Answered by:** human

**Confidence:** HIGH

**Blast Radius:** Feature-final review of #293

Trent selected “Redesign replay and prompt validation”. The change covers historical request reconstruction and live authorization under the existing AC1–AC5. Preserve all six rounds, with no override, waiver or merge.

**Triggered by:** Round 6 park sha256:2ceaaddcad3a9ec3fb597a73141a5e836cc25f8eccd7903ff42d4d0f91eeca79, immediately before RESUMED event 142

**Alternatives considered:**
Split the scope or authorize only round 7.

## [2] Match attempts using operation and activity evidence and validate only live prompts

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** No event or evidence migration. The projection and prompt version can be revised without changing the journal.

**Blast Radius:** Review history, guidance and human authorization

Attribute historical findings within their original review period and keep cumulative spend. Count separately witnessed requests unless their operation, repair link or retained activity connects them. Validate all answers against the same current evidence as status. Changes to decision entries require new assessment but do not refresh attempts on the same documents.

**Triggered by:** Round 6 findings F51–F58 and the two Ubuntu acceptance fixtures

**Alternatives considered:**
Match charges by document alone, or generate decisions from the last refusal. Both approaches lose information when a retry changes the evidence.

## [3] Reserve both reviewer launches before dispatch

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Before approval the store remains compatible with older clients. An approved store requires a compatible client for all subsequent runs.

**Blast Radius:** Revision-specific goal boundary prompts, paired execution and access to the affected run store

Bind the human decision to the latest park and candidate evidence. Spend both positions in one journal entry before dispatch. A caller can reconnect to publish completed results. Loss of either result ends recovery without another launch. Count substantive evidence independently of this reservation.

**Triggered by:** The installed client treats a continuation as open-ended and can replace a run after encountering an unknown event.

**Alternatives considered:**
A separate receipt could diverge from the journal. Changing the contract name would prevent recognition by existing archive readers. Use the existing transaction and SQLite version check to keep older writers out while preserving the archive layout.

## [4] Use publication to settle a one-pair reservation throughout its scope

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The change remains local. A future first approval requires a compatible reader for this store.

**Blast Radius:** Goal boundary reviews, supplemental assessment jobs, evidence qualification and recovery from abandoned jobs

A reservation stays outstanding across candidate changes until both independent reports are published. A completed negative assessment settles dispatch without granting acceptance. Keep ordinary verification available, but require the approved evidence and decisions when admitting each job. Allow the first peer to finish before the second starts. An independently verified abandonment settles its claim without making the ID reusable.

**Triggered by:** A disposable full-rigor workflow accepted an older candidate after a newer review lost its publication. Additional probes showed that agent decisions could change under an existing answer and abandoned verification could prevent a fresh answer.

**Alternatives considered:**
A check only at launch let stale proof pass. A global ban on assessments would affect unrelated scopes. Limit the restriction to an outstanding pair in its own boundary scope.

## [5] Recover one unavailable reviewer on the original revision

**Answered by:** human

**Confidence:** HIGH

**Reversibility:** The reviewer launch is spent. The original timeout, completed peer and recovery receipt remain in the same journal.

**Blast Radius:** The failed Codex assessment in feature round seven.

Trent authorized a retry if worthwhile. The first attempt reached report validation and timed out after 15 minutes. I used one 30-minute window with the original candidate, review input and provider. Claude retained its original verdict. The retry returned a substantive report. This permission does not authorize another pair.

## [6] Bind live planning answers separately from completed review proof

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The code is local. A store that records a planning start requires a compatible reader thereafter.

**Blast Radius:** Planning status, review admission, delivery guidance and reporting for recovery attempts.

A planning prompt includes current document and decision fingerprints. Admission binds the exact prepared candidate. After both reports arrive, the original publication and current content identity determine applicability. A fresh preparation of unchanged content keeps the evidence and cannot spend the grant again. The first planning start protects the store in the same transaction as the new event.

**Triggered by:** Round seven found stale planning answers, a lost PASS on re-preparation, an older reader replacing the run, and delivery advice recommending unavailable actions.

**Alternatives considered:**
Reopening both reviewer slots repeats completed work. A separate recovery ledger could diverge from the durable job claim. The existing start event consumes one extra provider attempt and its finish updates the original pair in the reporting projection.

## [7] Protect every review scope before the first launch

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The implementation is local. Upgrading an earlier store intentionally excludes older writers and requires compatible clients thereafter. Existing stores stay readable without an upgrade.

**Blast Radius:** Current workflow database, CLI, Desktop, plugins, Warren admission, planning and delivery.

A fresh store binds the cutoff contract at creation. Require an explicit resume of an idle legacy store, compare the verified journal tip under the write lock and retain its history. A new marker also excludes intermediate clients with different replay rules. Determine finality from recorded attempts separately from proof quality. Use publication order for competing results, and project the next action from the same rules used for admission. Keep stale current pair grants closed as tested. This change cannot grant a new review.

**Triggered by:** Round eight and the disposable design review demonstrated that supervised runs could skip protection, lost evidence could reopen a completed round, and advice could disagree with permission.

**Alternatives considered:**
Protecting only the last answer leaves older clients a window. Upgrading on status would change a store during inspection. Inferring an unused slot from missing proof could repeat completed work.

## [8] Separate repair instructions from permission to launch a review

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Local changes to guidance, receipt checks, CLI input and tests. No schema change or new decision type.

**Blast Radius:** Planning and boundary status, delegated approval, CLI resumption and Desktop inspection tests.

When the goal pauses before a revision exists, describe how a human can authorize repair work by resuming the parked run. Keep the review decision tied to a specific proposal. Read the evaluator receipt through the same helper in planning status and approval. Let the protocol supply default gates when the CLI has no whiteboard flag. Check both Desktop views against a newly created store.

**Triggered by:** Round nine identified misleading handback guidance, a rejected isolated CLI upgrade, missing planning evidence and two untested Desktop version assumptions.

**Alternatives considered:**
A generic continuation could authorize a review before its revision is known. Accepting extra upgrade fields would weaken the existing isolation check. A staging-only test cannot exercise the two views.

## [9] Preserve the boundary between repair guidance and review permission

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Local guidance reads the existing journal. No format change or new grant is required.

**Blast Radius:** Planning, boundary delivery, CI repair instructions and goal prompts.

Use a recorded park and human resumption after the current assessment to change the repair advice. Keep the next review behind its own decision. A held planning result remains distinct from a repair pause. Check current planning qualification before using a complete report to clear an exhausted attempt budget.

**Triggered by:** Round ten exposed a repeated pause after resumption, stale planning approval, a CI failure after clean review at the automatic cap and a held planning result after renewed authority.

**Alternatives considered:**
Inferring permission from the wording of a human answer could expand its scope. Reusing an old approval for new work would undermine the round limit. A new persistent grant is unnecessary for guidance.

## [10] Match recovery and approval to the reviewed revision

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Local projection changes only. The journal format and round counts are unchanged.

**Blast Radius:** Resume guidance, paired review prompts and validation of human answers.

Recognize a retry before the pause only when a published assessment links it to the same scope, round and revision. Keep unfinished starts and later activity disqualifying. Use the same scope and content check when offering and accepting a pair decision. If the candidate changed, ask for a fresh proposal. Preserve any reservation for the final round.

**Triggered by:** Round eleven exposed a repeated pause after recovery and an approval question for an obsolete revision.

**Alternatives considered:**
Ignoring all starts before a pause would hide unfinished work. Automatically moving a proposal to the new revision would weaken the link between the assessed work and the human decision.
