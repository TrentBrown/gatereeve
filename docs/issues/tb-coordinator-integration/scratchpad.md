# Decision Scratchpad - tb-coordinator-integration

**Feature start:** 2026-12-08

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S1 — A delivered steer of every kind needs an assessment

**Context:** Spec review round 1 F2: the failure model handles delivered
`scope-change` steers, but the gates required assessments only for delivered
`answer` and `guidance`.
**Decision:** Every delivered steer, whatever its kind, needs an observed,
unchanged record and an assessment before acceptance and delivery. Warren's
contract never delivers a `scope-change`, so this only adds a fail-closed
guard; it narrows the design's "delivered `answer` or `guidance`" wording to
"every delivered steer", which is stricter, not a change of direction.
**Answered by:** agent
**Options:** ignore delivered scope changes (Warren refuses them); assess
every delivered steer.
**Reversibility:** reversible.

## S2 — NEEDS text per report state

**Context:** Spec review round 1 F3: `NEEDS: <…>` had no testable content.
**Decision:** AC3 names the NEEDS text for each of the seven states, taken
from the recorded state (the blocker's resolution, the park's question, the
asked question, the merge instruction, or "nothing"), and R3 tests it.
**Answered by:** agent
**Options:** free text; a fixed per-state rule.
**Reversibility:** reversible.

## S3 — Report state lifetimes and the PR line

**Context:** Spec review round 2 F1 and F2: a report state had no end, and a
PR without a GitHub remote had no defined PR line.
**Decision:** Each report state holds only while its condition holds
(`ready-pr` ends when a repository merges or completion is recorded;
`merged` ends when completion is recorded; `parked`, `question` and
`blocked` end when their record is cleared). A PR without a GitHub remote is
reported as `PR: #<number> (no GitHub remote)`, with the head when one is
recorded.
**Answered by:** agent
**Options:** keep reporting a state after it ends; end each state with its
condition.
**Reversibility:** reversible.

## S4 — What a report may not carry, and review freshness after a steer

**Context:** Spec review round 3: the design forbids local paths, host names
and secrets in reports, but AC3 covered only absolute paths; and the spec did
not state that a new steer assessment voids earlier boundary reviews.
**Decision:** Report text replaces filesystem paths (any token with a `/`
outside the PR line's github.com URL), URLs, IPv4 addresses, dotted host
names and the secret patterns GateReeve already screens Warren questions with
(`warren-questions.js` `hostRedactor`, plus secret-named environment values).
AC8 states, and a test proves, that an assessment recorded after a boundary
pair makes that pair stop qualifying until a new pair assesses it (the
existing agent-decision binding of boundary reviews).
**Answered by:** agent
**Options:** absolute paths only; every class the design names.
**Reversibility:** reversible.

## S5 — Scrub supplied text only, and prove the origin/main start

**Context:** Spec review round 4: a two-label internal host (`cache.lan`)
escaped the stated host rule; R7 contradicted AC7 on optional tags; R14 did
not prove the branch started from `origin/main`.
**Decision:** Every agent- or human-supplied text in a report has every
dotted name (two or more labels with a letter), slash token, URL, IPv4 and
secret pattern replaced; GateReeve's fixed wording is left as written, so
operation names stay readable. R7 now accepts a response without a
`workflowId` key, or without a coordinator tag for an admission without a
coordinator. R14's receipt shows the head descends from the recorded feature
base `ab71b210`, which was `origin/main` at the grant.
**Answered by:** agent
**Options:** a top-level-domain list; every dotted name in supplied text.
**Reversibility:** reversible.

## S6 — Where the dispatch checks sit

**Context:** Implementation of AC7.
**Decision:** The prepared run's report routing is checked in
`admitAndDispatchWarren` right after the admission identity is computed and
before any policy decision, admission or network effect. The coordinator
capability and lookup run in `dispatchWarrenWorkflow` after the sandbox mount
preflight and before the reservation, so a refusal reserves and spends
nothing; reconciling an already-sent dispatch is never blocked by them. The
response tag check runs on the POST response and on a reconciled run.
**Answered by:** agent
**Options:** check after reservation; check before reservation.
**Reversibility:** reversible.

## S7 — Steer assessments reach reviewers through the decision helper

**Context:** Implementation of AC8 without touching review publishing.
**Decision:** `agentDecisions(featureHome, state)` appends the steer entries
when given the run state. Every review, delegation, goal-status, goal-ready
and Warren finalization caller passes the state; `publication.js` keeps
calling it without state, so the PR summary lists document entries only.
`STEERS_OBSERVED` and `STEER_ASSESSED` withdraw a published goal summary;
`REPORT_TARGET_SET` and `REPORTED` do not.
**Answered by:** agent
**Options:** a separate reviewer input field (changes the review contract);
the existing agent-decision path.
**Reversibility:** reversible.

## S8 — The Stop-hook backstop blocks only a report the agent must send

**Context:** Implementation of AC6.
**Decision:** The Stop hook blocks when `next` is a `report` step with
`action: "send"` (a due `t3:` report). The human-actor `report` step for a
bound run Warren does not hold is a stop for the human, not something the
agent can clear, so it does not block.
**Answered by:** agent
**Options:** block on every report step; block only on agent-sendable ones.
**Reversibility:** reversible.

## S9 — Keep issues.md as authorized

**Context:** Boundary review round 1 codex/F2 (low): `issues.md` statuses lag
the delivered work.
**Decision:** `issues.md` is one of the implementation commitments (design,
spec, plan, issues); editing it after `authorize-implementation` would void
that authorization and need an in-mandate amendment past planning round 5.
Progress is recorded in `tracker.md` and on the PR instead. The low finding
is left to the follow-up defaults.
**Answered by:** agent
**Options:** edit issues.md and amend; record progress in the tracker.
**Reversibility:** reversible; a later run can refresh the statuses.
