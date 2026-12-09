# Decision Scratchpad - tb-review-repair

**Feature start:** 2026-12-08

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-19 (`interview.md`).

## 2026-12-08 — Design approval

### 20 — What does a repaired `gate.execute` return? (design review 5, F1)

**Question:** Design review 5 (Codex, FAIL; mandate PASS) found that
returning the original value plus `repairs` shows callers the original
UNAVAILABLE result after a successful repair. Round 6 was refused, so the
round-5 design was approved by autonomous judgment with this finding settled
here. What is returned?
**Answer:** Callers read the `JOB_FINISHED` event's `payload.results` (the
CLI prints the value as JSON). So: a top-level `results` lists each
requested gate's latest result in request order (the repair's where one
ran); when one execution's results cover every requested gate after repair
(a single-gate call or a whole-request re-run), `event` and `state` are that
execution's, so `event.payload.results` is repaired too; otherwise `event`
stays the original execution's, which is not rewritten because its hash
binds its payload. `repairs` lists `{gate, original, value}` per repair
execution and `repairOf` the original results. PROTOCOL.md says to read
`results` (spec AC2, AC6).
**Answered by:** agent
**Options:** (a) top-level merged `results` and the repair event where one
execution covers the request; (b) the original value plus `repairs`;
(c) append a synthetic summary event.
**Reversibility:** reversible.
**Decision:** (a). (c) would add a journal event type for a convenience view.

## 2026-12-08 — Specification

### 21 — Bringing in `main` and stable check arguments

**Question:** The mandate asks both to keep Verification check arguments
stable and to bring in `main` as other PRs merge, updating `featureBaseSha`.
The protocol builds the code-health check with `--base <featureBaseSha>`, so
a merge changes that one argument. How are both kept?
**Answer:** Bring in `main` as it moves: before each Verification that
precedes a boundary round, fetch and merge `origin/main` when it moved, and
update `featureBaseSha` to the new merge base. Every check the agent
specifies keeps exactly its arguments. The code-health check is built by the
protocol from `featureBaseSha`, which the mandate itself directs updating, so
its `--base` follows the base in force; the process receipt compares it on
its other arguments and checks `--base` against the recorded base (spec
AC7). First answered "merge only when needed"; spec review 1 (F2, F3) found
that narrower than the mandate.
**Answered by:** agent
**Options:** (a) merge as `main` moves, code-health `--base` follows the
mandated base; (b) never merge; (c) merge only on conflicts or shared files.
**Reversibility:** reversible.
**Decision:** (a). The two constraints come from the same mandate, and the
only argument that moves is one the protocol derives from the base the
mandate tells the agent to update.

### 22 — Manager reports and issue links

**Question:** Spec review 1 (F4) found the manager reports and issue
comments missing from the plan and criteria; spec review 2 (F3) found an
`After merge:` row for them deferred past the run's endpoint. Where do they
go?
**Answer:** The issue comments are posted when the PR is opened, before
round 1, so a Verification receipt checks them (AC8, R8). The manager
reports happen at the goal endpoint, which no boundary review can observe,
so they are plan step P8 and a spec section "Endpoint steps", not a rubric
row.
**Answered by:** agent
**Options:** (a) comments in the rubric, reports as an endpoint step;
(b) both as an `After merge:` row; (c) both as boundary rows.
**Reversibility:** reversible.
**Decision:** (a).

### 23 — `review.publish` is not review-publishing work

**Question:** Spec review 2 (F4) read "publish the review summary" as work
in the parallel thread's area. Is it?
**Answer:** No. The mandate keeps this thread out of review-publishing
*code* (`publication.js`, review-packet text). Running the protocol's
`review.publish` operation is required for the goal endpoint (`ready-pr`
needs it) and changes no code. The plan now says so.
**Answered by:** agent
**Options:** n/a (clarification).
**Reversibility:** n/a.
**Decision:** clarify P7 and the spec's endpoint section.

### 24 — `gate.execute` keeps the original event

**Question:** Spec review 2 (F1, F5) found that replacing `event` and
`state` with the repair execution's contradicts the approved design
("returns the original value plus `repairs`"), and that a multi-gate call
would mix views. What is returned?
**Answer:** Exactly the design's value, the original execution's `event`
and `state` plus `repairs`, with two added fields: `results` (each gate's
latest result) and `repairOf`. The original `JOB_FINISHED` event is an
immutable record of the original execution; the operation's outcome is
`results`, which PROTOCOL.md names (spec review 3 dropped a CLI help
change the design did not plan). This supersedes the
event replacement in entry 20.
**Answered by:** agent
**Options:** (a) design value plus `results`; (b) replace `event` for
single-execution repairs (entry 20); (c) amend the design.
**Reversibility:** reversible.
**Decision:** (a): consistent with the approved design, one rule for
single- and multi-gate calls.

## 2026-12-08 — Implementation authorization

### 25 — Code-health `--base` and the stable-arguments constraint (spec review 5, F1)

**Question:** Spec review 5 (Codex, FAIL, mandate FAIL; no coverage
findings) held that letting the code-health check's `--base` follow
`featureBaseSha` breaks "keep verification check arguments stable". How is
it settled?
**Answer:** By autonomous judgment (`authorize-implementation`, finding
rebutted as unsupported). The agent declares the code-health check only by
purpose; the core builds its command, with `--base` from the candidate pin
(`code-health.js` `codeHealthCheck`). The same mandate tells the agent to
update `featureBaseSha` when bringing in `main`, which moves that pin. Every
agent-specified argument stays identical (R7 compares them exactly). If
`main` merges between rounds, the final `ci` Verification reruns every
receipt identity on the final head.
**Answered by:** agent
**Options:** (a) rebut with evidence and authorize; (b) never merge `main`
(contradicts constraint 3); (c) park for a mandate clarification.
**Reversibility:** reversible; a human can amend the mandate or ask for (b).
**Decision:** (a). The two constraints come from one mandate, and the only
moving argument is one the core derives from the base the mandate directs.
