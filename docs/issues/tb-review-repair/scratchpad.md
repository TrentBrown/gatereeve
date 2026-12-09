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

## 2026-12-09 — Implementation

### 26 — Existing tests that pinned the old behavior

**Question:** Three existing tests pinned behavior this feature changes on
purpose. How are they updated?
**Answer:**
- `round-policy.test.js` "a planning review that fails at the provider still
  uses its round" becomes "... charges no round (#135)" (spec R5 names it).
- `round-policy.test.js` "a reintroduced boundary finding stays a regression
  in the round after its reintroduction": the fixture's round-3 verdicts
  are both contract-rejected (they omit the reconsidered history), so that
  round now charges nothing and the review labelled `round-5` is counted as
  round 4, in the same narrowed band. The test asserts round 4 and still
  asserts the FAIL it exists for.
- `review-activity.test.js` "failed attempts after launch retain their
  activity": the `rejected` and `malformed` individual reviews now get one
  automatic repair, which fails the same way; the test reads the latest
  result from `results` and asserts the repair count.
- The two whole-identity mandate assertions (`reviewer-contract`,
  `current-reviewer-selection`) are replaced by the AC1 rule (spec R1).
- `current-boundary-review.test.js` "a reviewer whose adapter reports spawn
  counts only once its process starts": a reviewer that spawned and then
  timed out now charges no round (spec AC5).
- `current-core.test.js` "qualified closure reuses equivalent review": the
  fixture's last answer leaves the open finding without a disposition, so it
  runs once plus its automatic repair (2 launches), and stays UNAVAILABLE.
- `sweep-records.test.js` "a round carries its fixed claims as sweep
  records": the fixture's `round-5` pair is contract-rejected (no disposition
  for the claimed finding), so it charges no round and the individual review
  is round 5; that individual review now answers validly (dispositions and
  history assessment), so its claim joins the counted round as before.
**Answered by:** agent
**Options:** (a) update each to the specified behavior with its reason;
(b) rewrite the round-policy fixture so round 3 stays valid.
**Reversibility:** reversible.
**Decision:** (a). (b) would hide the new charging rule the change exists for.

### 27 — Warren transport answers a refused repair intent as unavailable

**Question:** Spec R4 says the host refuses a tampered or duplicate repair
intent. How is that observed?
**Answer:** The host transport (`warren-review-transport.js`, unchanged)
answers any refused reconstruction with HTTP 200 and `status:
"unavailable"`, `launched: false`; 409 is only for a malformed request or a
digest that differs from the intent's own. The test asserts exactly that and
that no reviewer launched.
**Answered by:** agent
**Options:** n/a (observed existing behavior).
**Reversibility:** n/a.
**Decision:** assert the transport's existing refusal shape.

### 28 — A split single-gate repair names the original's consumed proof

**Question:** `executeGates` derives consumed Verification automatically
only for `review`, `spec` and `judge`, and the repair input requires the
original's exact consumed proof. How is a gate split from a multi-gate call
(for example `code` from `code`+`spec`) repaired?
**Answer:** The wrapper reads the original execution's prepared input and
passes its `consumed` list explicitly for a gate split from a multi-gate
call. A single-gate call repeats its own input unchanged.
**Answered by:** agent
**Options:** (a) pass the original's consumed list; (b) relax the repair
input check.
**Reversibility:** reversible.
**Decision:** (a). (b) would weaken the existing substance guard.

### 29 — Operation-ID replay of `gate.execute` goes through the wrapper

**Question:** A repeated `gate.execute` operation ID returned the recorded
`JOB_FINISHED` without `results` or `repairs`. How does a replay return the
same `results` (spec AC2)?
**Answer:** `core.js`'s replay branch sends a `gate.execute` replay through
`executeWithRepair`, whose executor returns each retained execution (the
original and its derived repairs) and runs only a repair that never ran.
**Answered by:** agent
**Options:** (a) route replays through the wrapper; (b) document that a
replay returns only the event.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-09 — Main merge and boundary round 2

`main` moved when #273 merged (`9642dfc2`). Following the manager's relayed
instruction ("merge all six, then cut rc.47 and retry Pilot C") and mandate
constraint 3, the branch merged `origin/main` (only the generated Desktop
projection conflicted; it is regenerated by staging) and `featureBaseSha`
became `9642dfc2`. Round 2 was a fresh full review (no history after a base
change); the manager's load-relief kill interrupted its first attempt, whose
two jobs were abandoned and the round re-run.

### 30 — Round 2, claude-code/F1: every `gate.execute` names `results`

**Question:** PROTOCOL.md says to read a `gate.execute` outcome from
`results`, but runner gates and an explicit `repair` returned only the
journal event. Fix the code or the text?
**Answer:** The code. `executeWithRepair` now returns `results` (the
execution's result references) for every call, including runner gates and
an explicit repair, which still get no automatic repair. A test checks
`results` for a `verification` call and an explicit repair.
**Answered by:** agent
**Options:** (a) always return `results`; (b) narrow the PROTOCOL.md row to
reviewer gates.
**Reversibility:** reversible.
**Decision:** (a): one rule for every caller.

### 31 — Round 2, codex/F1: the code-health `--base` after the main merge

**Question:** Codex rated the code-health `--base` change between
Verifications 4 and 5 a mandate violation (entry 25 predicted it). How is it
settled?
**Answer:** Rebutted as unsupported by autonomous adjudication, with the same
evidence as entry 25: the core builds that argument from the candidate pin
(`code-health.js` `codeHealthCheck`), and the mandate's constraint 3 and the
human's relayed merge instruction required bringing in `main` and updating
`featureBaseSha`. Every agent-specified check identity is unchanged across
all Verifications (process receipt).
**Answered by:** agent
**Options:** (a) adjudicate with evidence; (b) revert the merge (contradicts
the instruction).
**Reversibility:** reversible.
**Decision:** (a).

### 32 — Round 2, claude-code/F2 (low): the whole-request re-run's attempt label

**Question:** A whole-request `gate.execute` re-run is labelled `initial` in
its execution receipt, not `repair`. Fix now?
**Answer:** No; it is low and non-blocking (metrics attribution only). Filed
as a follow-up through the policy default.
**Answered by:** agent
**Options:** (a) follow-up; (b) thread an attempt label through `executeGates`.
**Reversibility:** reversible.
**Decision:** (a).

## 2026-12-09 — Boundary round 3

Claude passed (claude-code/F1 resolved, codex/F1 unsupported). Codex failed
with codex/F1 (the code-health `--base` reading, kept present) and codex/F2.

### 33 — Round 3, codex/F2: stale round-policy text

**Question:** PROTOCOL.md's Round policy section still said a round includes
a reviewer that ran and was UNAVAILABLE, and the Paired review outcomes and
regression-baseline paragraphs described only the earlier rule. Fix?
**Answer:** Yes. The three paragraphs now state the substantive-result rule,
name the statuses that charge nothing and say rounds recorded earlier replay
as recorded. The documents receipt checks the new text and that the stale
sentence is gone.
**Answered by:** agent
**Options:** (a) fix the text; (b) accept the risk.
**Reversibility:** reversible.
**Decision:** (a).
