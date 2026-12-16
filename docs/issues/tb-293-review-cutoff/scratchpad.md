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
