# Decision Scratchpad — Public follow-up redaction

Design decisions D1 and D2 are recorded in the interview and decision log.

## [1] Separate prose slashes from path starts

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The text heuristic can be refined without changing stored records.

**Blast Radius:** Free text in public follow-ups and PR summaries

Preserve a slash spaced between plain lowercase words as prose. Quote paths whose first component starts with a space to make the path boundary explicit. Continue withholding ambiguous trailing text once a path starts.

**Triggered by:** A spaced slash in prose can become adjacent to a later path when Markdown folds lines.

**Alternatives considered:**
Mask after every slash, losing later text, or require quotes for every path, exposing ordinary raw paths.
