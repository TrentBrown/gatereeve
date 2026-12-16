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
