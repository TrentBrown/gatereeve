# Decision Scratchpad - tb-293-review-cutoff

## D5
**Question:** How should a stale answer be distinguished from a decision about the next review?
**Answered by:** agent
**Options:** Accept a candidate hash alone, or bind the prompt to its scope instance and target round.
**Decision:** Use the prompt subject from status for each new decision, including the CLI. A stale candidate-only prompt is refused. A human can still settle a held round 6 result.
**Reversibility:** The journal retains the original decision and review identifiers. Later prompt formats can be versioned independently.
