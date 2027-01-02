# Decision Scratchpad - tb-core-continuity

**Feature start:** 2027-01-01

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## [1] Make both opt-ins explicit

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Leave timing unset and use the ordinary pair question to retain strict handling. New consent upgrades store compatibility permanently.

**Blast Radius:** Local verification, review startup, and store readers.

Limit timing to opt-in Node TAP diagnostics and summary durations, retaining the actual redacted bytes. Use a unique approval subject for a named reviewer and a proven native spawn error. Retain the same attempt cap and recovery mechanism.

**Triggered by:** Opaque stdout and a missing launch callback cannot prove that a change is harmless.

**Alternatives considered:**
Generic log rewriting, implicit consent, and retry after an arbitrary provider exception risk concealing new evidence or repeating work.

## [2] Use workflow labels and exact live check status

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Literal checks remain available. A changed plan requires new review.

**Blast Radius:** Hosted Actions verification.

Use a workflow path and a unique leading job token. Exclude only a named completed failure confirmed optional by GitHub for the live same-repository PR and exact check. Preserve the source classification, reason and observed policy. Keep Warren host policy unchanged.

**Triggered by:** Job titles change and native job IDs change across runs.

**Alternatives considered:**
Name-only matching is brittle. A finalizer-supplied skip list could hide a failed required check.

## [3] Limit CLI parity to supported core resources

[x] **Promote**

**Answered by:** human

**Confidence:** HIGH

**Blast Radius:** The copy comparison in the core CLI measurement suite.

Remove the desktop package lookup and comparison from the CLI test. Retain staged CLI file and byte equality with the canonical resources, the current/8 contract assertion and the MCP report checks. Leave the desktop application, its own tests and hosted job definitions untouched. A stale desktop copy will no longer fail the core measurement suite.

**Triggered by:** Both Ubuntu acceptance jobs on f5a9e510 failed only on the deprecated desktop copy. Trent asked, “Can we just remove the desktop parity check since we're deprecating the desktop app anyway?”

**Alternatives considered:**
Updating the deprecated copy would continue its maintenance. Skipping the whole test would lose core coverage.
