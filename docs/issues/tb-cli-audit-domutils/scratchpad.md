# CLI audit working notes

## [1] Compare installed behavior against main at the Node floor

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Replace the parity check with a positive floor assertion when the separate SQLite compatibility defect is fixed.

**Blast Radius:** CLI compatibility evidence only

Preserve that exact failure as a baseline comparison and disclose it. Require positive installed status on Node 22.16.0 and Node 24, help at the floor, and proof that the updated CLI cannot resolve either DOM module. No engine or Warren change.

**Triggered by:** Both independently packed revisions fail status on Node 22.13.0 because node:sqlite lacks backup.

**Alternatives considered:**
Changing the shared checkpoint implementation or raising the engine floor would extend this audit fix. Testing only newer Node would conceal the baseline defect.
