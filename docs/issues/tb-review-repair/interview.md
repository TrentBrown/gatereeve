# Interview - tb-review-repair

**Feature start:** 2026-12-08
**Status:** active

Design record for #167 and #135 (reviewer repair contract). This is a goal
run. Trent authorized it ("Cleanup + start F (Recommended)") at full rigor,
and the manager thread relayed the task: let a repair supply a missing
mandate assessment without changing the verdict (#167); share the repair
turn with planning reviews and `gate.execute`, and charge the round only for
a substantive result (#135); check whether a review contract bump is needed
and handle retained-contract qualification (#136) if so. The agent answered
every question below from the issues and the code at `951cb1f7` (`main`).

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and
**Reversibility:**.

## Context at interview start

Paths are relative to `plugin-src/shared/resources/protocol/current/`.

- **Format repair today.** `validateFormatRepair` (`execution.js:212`)
  compares the original and corrected verdicts by substance. Findings,
  dispositions and history assessments already follow #141's rule: a field
  the original omitted may be supplied, a stated one keeps its substance.
  `mandateAssessment` is the exception: `execution.js:226` compares the whole
  object, so a repair cannot supply an omitted assessment (the contract
  error `Autonomous boundary review must assess the fixed human mandate`,
  `execution.js:749`, can never be repaired) or reword its evidence.
- **Where repair runs today.** Only `executeBoundaryReviews`
  (`boundary-review.js:393-424`) runs the attempt sequence: initial, one
  transient retry, one repair turn. `core.js:1760` sends `gate.execute`
  straight to `executeGates`; a selection-tagged individual review whose
  verdict breaks the contract is recorded UNAVAILABLE and stays so, although
  `executeGates` already accepts a manual `input.repair`
  (`execution.js:1256-1266`).
- **Planning review today.** `reviewPlanning` (`delegation.js:241-332`) calls
  the provider once. `validateReview` throws on a contract error, the attempt
  is retained as a failed attempt, and the operation fails. The round is
  counted before the provider launches (`delegation.js:285`), so a provider
  failure or malformed output still uses the round (pinned by
  `round-policy.test.js` "a planning review that fails at the provider still
  uses its round").
- **Boundary rounds today.** A round is keyed by (scope, revision). An
  individual or paired review counts it at reviewer launch
  (`execution.js:1408`) and again idempotently on `BOUNDARY_REVIEWED`
  replay unless every outcome was refused (`core.js:142-145`, #140).
  Retries and repairs of the same revision never add a round.
- **Contracts.** The boundary evaluator contract fingerprint covers the
  schema, the evaluator instructions and gate rules (`reviewContract`,
  `execution.js:328`); `REVIEW_CONTRACT_VERSION` lets results retained from
  an earlier version keep their qualification. The planning contract
  (`planningReviewContract`, `delegation.js:177`) fingerprints the output
  schema, the planning instructions and the rule, with no version (#136):
  any change there disqualifies retained planning PASSes.
- **Warren.** A managed workload's planning review is executed by the host,
  which rebuilds the exact initial request from a retained intent
  (`warren-review-host.js:129`, `warren-review-request.js:32`) and refuses
  any other request.

## Entries

### 1 — What may a repair do with the mandate assessment?

**Question:** #167 asks that a repair may supply a missing assessment and
asks what rewording is allowed. What exactly is substance?
**Answer:** Treat it like every other repaired field (#141): an assessment
the original omitted (absent or `null`) may be supplied; a stated
assessment keeps its `outcome`, and its `evidence` text may change. An
original assessment object that omitted `outcome` may have it supplied, as
an omitted finding field may. A repair may never remove a stated
assessment.
**Answered by:** agent
**Options:** (a) supply-if-omitted, keep stated outcome, free evidence;
(b) supply-if-omitted but keep stated evidence byte-identical;
(c) keep today's whole-object identity.
**Reversibility:** reversible; a validation rule with no stored-format change.
**Decision:** (a). Evidence is explanation that depends on the corrected
field, exactly like criterion and disposition evidence, which repairs may
already change. (b) rejects a repair that only fixes an empty or
contract-invalid evidence string. (c) is the bug.

### 2 — Can a supplied assessment change the verdict?

**Question:** If a repair supplies an omitted assessment, can that change the
overall outcome?
**Answer:** No. The outcome check in `validateFormatRepair` is unchanged:
the gate outcome stays as the original said (except #141's PASS-to-FAIL for
a PASS that reported a blocking finding). The verdict contract then still
requires a PASS to carry a PASS mandate assessment
(`execution.js:751`), so a supplied FAIL or UNAVAILABLE assessment on a PASS
verdict is rejected, and a supplied assessment on a FAIL verdict cannot turn
it into PASS.
**Answered by:** agent
**Options:** (a) rely on the unchanged outcome rule plus the contract;
(b) additionally require a supplied assessment to be PASS.
**Reversibility:** reversible.
**Decision:** (a). (b) would force a reviewer who found the mandate unclear
on a FAIL verdict to claim compliance.

### 3 — One repair sequence, or a repair turn per entry point?

**Question:** #135 asks to share the repair turn. Should `gate.execute` and
planning reviews get the whole boundary sequence (initial, transient retry,
repair) or only the repair turn?
**Answer:** Only the repair turn, through one shared module that owns the
rule "at most one automatic repair turn per reviewer attempt, same model and
effort, original retained". The boundary pair keeps its transient retry;
it is not part of #135, and adding an automatic retry of provider failures
to individual and planning reviews changes their cost profile.
**Answered by:** agent
**Options:** (a) repair turn only, shared module; (b) full sequence for
every entry point; (c) copy the repair logic into each caller.
**Reversibility:** reversible; a later change can add the retry.
**Decision:** (a).

### 4 — Which `gate.execute` calls get the automatic repair?

**Question:** `gate.execute` runs many gates. Which ones get the automatic
repair turn?
**Answer:** A selection-tagged individual review: `gates: ["review"]` with
`configuration.reviewerSelection` and no explicit `repair` (a delta
`prior` is allowed; the repair repeats the same input). That is the call #135 names, and the only individual call that
belongs to the paired-review contract (AC5 "one repair turn per reviewer per
round"). An explicit `repair` input keeps working as today and gets no
second repair. Other independent gates (`code`, `spec`, `judge`,
multi-gate calls) stay as they are: `executeGates` refuses repair for more
than one gate, and they are targeted perspectives outside the round policy.
**Answered by:** agent
**Options:** (a) selection-tagged single review only; (b) every
single-gate independent call; (c) every independent call.
**Reversibility:** reversible.
**Decision:** (a), superseded by entry 19 after design review 4.

### 5 — What does `gate.execute` return after a repair?

**Question:** The automatic repair records a second result. What does the
operation return?
**Answer:** The repair execution's value (its results are the latest
applicable ones and qualify), with `repairOf` naming the original result
reference. The original UNAVAILABLE result stays retained in the journal, as
in the paired round. A repeat of the same operation ID reconnects to both
executions through derived operation identities, as the boundary round does.
**Answered by:** agent
**Options:** (a) return the repair value plus `repairOf`; (b) return both
values in an array.
**Reversibility:** reversible.
**Decision:** (a): callers reading `results` keep working.

### 6 — How does a planning review repair?

**Question:** Planning reviews have no repair input. How does the repair turn
work there without changing the planning contract?
**Answer:** When the first attempt's output fails `validateReview` (a
contract error) or the provider reports malformed output, run one more
attempt with the same provider, model and effort, the same documents and a
packet that adds `repair: {original, diagnostic, rule}`. The rule text
travels in the packet, not in the planning instructions, so
`planningInstructions`, the output schema and `planningReviewContract` stay
byte-identical. The corrected output must pass `validateReview` and a
planning substance check: same outcome (or PASS-to-FAIL when the original
PASS reported a blocking finding), the same finding IDs with their document,
evidence, blocking and severity, stated fields kept and omitted fields
supplied, and the mandate rule of entry 1. The first attempt is retained as
today's failed attempt (with its activity), and the recorded review links it
as `repairOf`.
**Answered by:** agent
**Options:** (a) repair rule in the packet, contract unchanged;
(b) repair rule in the planning instructions plus a planning contract
version (#136).
**Reversibility:** reversible.
**Decision:** (a). It keeps every retained planning PASS qualified, so #136
is not triggered (entry 9).

### 7 — Charge the round only for a substantive result: where?

**Question:** Which review rounds change their charging?
**Answer:** Planning reviews. The round is counted after the reviewer
returns an output that passes `validateReview` (after any repair), just
before `PLANNING_REVIEWED` is appended. A provider failure, timeout,
malformed output or contract error that the repair turn did not fix charges
no round. The round 6 gate (`assertRoundOpen`) still runs before any
provider launches. Boundary rounds keep their current rule: retries and
repairs of the same revision already never add a round (they share the
revision), and an all-refused round is already not counted (#140); an
UNAVAILABLE reviewer still makes a boundary round, which is pinned by the
round policy and not part of #135's defect. The automatic `gate.execute`
repair shares its round the same way.
**Answered by:** agent
**Options:** (a) planning only, boundary unchanged; (b) also stop counting a
boundary round whose every reviewer failed at the provider.
**Reversibility:** reversible; retained `ROUND_COUNTED` events replay
unchanged.
**Decision:** (a), superseded by entry 15 after design review 2 (F1): the
mandate says the round is charged only for a substantive result, for every
in-scope entry point.

### 8 — Planning repair under a managed Warren workload?

**Question:** A Warren host rebuilds the exact initial planning request and
refuses any other. Should this feature extend the host transport to carry a
repair request?
**Answer:** First answered "no, follow-up"; design review 1 (F1) showed that
leaves a planning entry point without repair, contrary to the mandate. See
entry 12, which supersedes this entry.
**Answered by:** agent
**Options:** (a) skip repair under Warren, follow-up; (b) extend the host
intent and reconstruction.
**Reversibility:** reversible.
**Decision:** superseded by entry 12.

### 9 — Does this need a review contract bump (#136)?

**Question:** Evaluator-instruction edits need a contract bump. Does this
change?
**Answer:** No instruction, schema or rule text changes. The boundary
evaluator instructions already say a repair corrects only the reported
contract error and preserves listed substance (which never named the
mandate assessment); the diagnostic names the missing assessment. The
planning repair rule travels in the packet (entry 6). So `reviewContract`
and `planningReviewContract` fingerprints stay identical and
`REVIEW_CONTRACT_VERSION` stays `gatereeve-review/2026-12-c3`; retained
results keep qualifying, and #136's retained-planning gap is not touched.
Tests pin both fingerprints to their `main` values.
**Answered by:** agent
**Options:** (a) no contract change, pinned by tests; (b) bump and add
planning contract versioning (#136).
**Reversibility:** reversible.
**Decision:** (a). #136 stays its own issue.

### 10 — Where does the code live?

**Question:** `execution.js` (1610 lines) and `delegation.js` (649) are
large, and code health caps changed files. Where does new code go?
**Answer:** A new module `review-repair.js` (under 200 lines): the mandate
assessment rule, the planning substance check, the planning repair packet
rule and the individual `gate.execute` repair wrapper. `execution.js` calls
the mandate rule; `core.js` dispatches `gate.execute` through the wrapper;
`delegation.js` gains the repair attempt and moves the round count. The new
module is listed in `plugin-src/contracts/workflow-inventory.json`.
**Answered by:** agent
**Options:** (a) one new module; (b) edit each file in place.
**Reversibility:** reversible.
**Decision:** (a).

### 11 — Documentation

**Question:** What documentation changes?
**Answer:** `PROTOCOL.md`: the repair paragraph under "Dual boundary review
and autonomous authority" names the three entry points, the mandate rule
and that a planning round is charged only for a valid result. No
`publication.js` or review-packet text changes (Thread D's area).
**Answered by:** agent
**Options:** (a) PROTOCOL.md only; (b) also user-guide prose.
**Reversibility:** reversible.
**Decision:** (a).

### 12 — Design review 1, F1: planning repair under Warren

**Question:** Design review 1 (Codex, FAIL) found that skipping the repair
under a managed Warren workload leaves a named entry point without repair, so
a goal run there still stops. How is the repair carried to the host?
**Answer:** The workload retains a second planning intent for the repair
turn: the same `WARREN_REVIEW_INTENT` shape (`kind: planning-review`,
`schemaVersion: 1`) plus `attempt: "repair"` and
`repair: {original, diagnostic}` inline (the original output object or
`null`, and the contract diagnostic). The host (`prepareWarrenPlanningReview`)
rebuilds the repair packet from those fields and the shared repair rule, with
the repair attempt identity, and its request digest must still equal the
retained one. "Competing intents" and "already completed" are checked per
(operation, attempt). An intent without `attempt` is the initial attempt, so
retained intents replay unchanged. This touches the Warren review transport,
not dispatch or run state.
**Answered by:** agent
**Options:** (a) a repair intent rebuilt by the host; (b) let the workload
send the repair packet bytes; (c) keep the exclusion and file a follow-up.
**Reversibility:** reversible; intents without `attempt` keep today's meaning.
**Decision:** (a). (b) breaks the host's rule that it never runs a
caller-supplied prompt; (c) fails the mandate.

### 13 — Design review 1, F2: malformed output has no original

**Question:** When the provider's output cannot be parsed, there is no
original outcome or finding list to compare. What does the repair do?
**Answer:** As in the boundary round (`boundary-review.js:421`): with no
parseable original, the repair turn re-runs the same request (a second
attempt with `repair: {original: null, diagnostic}` so the reviewer knows its
first answer was unreadable), and the result is validated as a fresh review
with no substance comparison. There is nothing to preserve.
**Answered by:** agent
**Options:** (a) a plain re-run with no comparison; (b) no repair for
malformed output.
**Reversibility:** reversible.
**Decision:** (a).

### 14 — Design review 1, F3: repairing invalid finding fields

**Question:** The planning substance rule kept finding evidence and IDs
byte-identical, so a finding with empty evidence or a missing ID could not be
repaired. What is kept?
**Answer:** Findings are matched by position (same count and order). For
each field, a *valid stated* value is kept and an omitted or invalid one may
be supplied. Valid means: `id`, `evidence`, `failureScenario`, `classId` and
`classStatement` are non-empty strings; `document` is a reviewed document
path; `severity` is high, medium or low; `blocking` is a boolean. The same
principle applies to the outcome and the mandate assessment: a valid stated
`outcome` (PASS, FAIL or UNAVAILABLE) is kept (except #141's PASS-to-FAIL),
an invalid one may be supplied, and the corrected verdict must still pass
`validateReview`, which forbids a PASS with a blocking finding. The boundary
mandate rule (entry 1) uses the same "valid stated outcome is kept" test.
Comparison uses a copy of the original taken before `validateReview`
normalized it.
**Answered by:** agent
**Options:** (a) keep valid stated values, supply omitted or invalid ones;
(b) keep every stated value.
**Reversibility:** reversible.
**Decision:** (a). It is #141's rule applied field by field, and it still
cannot change a valid conclusion.

### 15 — Design review 2, F1: charge every review round only for a substantive result

**Question:** Design review 2 (Codex, FAIL) found that keeping boundary and
individual review charging unchanged narrows the mandate ("charge the round
only for a substantive result"). How are boundary rounds charged?
**Answer:** A round is charged only when a reviewer returns a substantive
result: a contract-valid verdict, including a reviewer-reported UNAVAILABLE
(`could-not-assess`, `missing-evidence`). An execution whose final attempt
is `verdict-rejected` (contract or malformed JSON, after the repair turn),
`provider-failed` (provider error, timeout, other) or `refused` charges no
round. Concretely:
- An individual selection-tagged `gate.execute` review no longer counts at
  reviewer launch (`execution.js:1408`); it counts after its verdicts are
  checked, when at least one is substantive, before the result is published.
  A paired round's members do the same, so the counted round still precedes
  `BOUNDARY_REVIEWED`.
- A new `BOUNDARY_REVIEWED` carries `roundCharge: "substantive"`; replay
  counts such an event only when some outcome row is `completed` or
  `could-not-assess`. An event without `roundCharge` keeps today's rule
  (counted unless every row is refused), and retained `ROUND_COUNTED`
  events still count, so earlier runs replay unchanged.
- The round 6 gate (`assertRoundOpen`) still runs before any launch, so a
  run past round 5 still cannot start a new revision without its decision.
**Answered by:** agent
**Options:** (a) charge substantive results only, for all three entry points,
with a marker for replay; (b) planning only (entry 7).
**Reversibility:** reversible; the marker keeps old events' meaning.
**Decision:** (a). The pinned test "an UNAVAILABLE reviewer still makes a
round" still holds for a reviewer-reported UNAVAILABLE beside a completed
peer; a provider-failed or verdict-rejected pair no longer makes a round.

### 16 — Design review 2, F2: PASS-to-FAIL is a verdict change

**Question:** The planning substance check allowed PASS-to-FAIL for a PASS
that reported a blocking finding, and the mandate forbids a repair changing
the verdict. Keep the exception?
**Answer:** Not in anything this feature adds. A planning repair keeps a
valid stated outcome exactly; a planning PASS that reports a blocking
finding is self-contradictory and cannot be repaired (the attempt fails, as
today, and charges no round). The boundary check's existing #141 exception
(`execution.js:216-223`) predates this feature and is not changed or
extended by it; the new mandate rule never relaxes the outcome check, so a
supplied or reworded mandate assessment can never change a boundary verdict
either.
**Answered by:** agent
**Options:** (a) no PASS-to-FAIL in new code, boundary #141 untouched;
(b) also remove #141's boundary exception; (c) keep the exception for
planning too.
**Reversibility:** reversible.
**Decision:** (a). (b) would revert an accepted earlier decision outside
this mandate and make more boundary reviews UNAVAILABLE; (c) is what the
reviewer rejected.

### 17 — Design review 2, F3: malformed output on an individual review

**Question:** Does the `gate.execute` repair trigger cover malformed output?
**Answer:** Yes. `executeGates` already marks an adapter
`malformed-output` failure `invalidVerdictContract: true`
(`execution.js:1501`), and the paired round triggers on the same flag. With
no retained `unvalidatedVerdict`, the repair turn re-runs the same request
(as `boundary-review.js:421`). The design now says so explicitly.
**Answered by:** agent
**Options:** n/a (clarification).
**Reversibility:** n/a.
**Decision:** state the trigger as "contract-invalid or malformed output".

### 18 — Design review 3, F1: is #141's PASS-to-FAIL a verdict change?

**Question:** Design review 3 (Codex, FAIL) holds that keeping #141's
boundary exception lets a repair change the verdict. Does it?
**Answer:** No: the recorded verdict is already FAIL before any repair. The
boundary contract normalizes a PASS that reports a blocking finding (or
marks an earlier blocking finding present) to FAIL deterministically, with
no provider turn: `checkVerdict` records rule `pass-with-blocking-finding`
and `original: {outcome: 'PASS'}` (`execution.js:876-884`). The repair
exception (`execution.js:216-223`) accepts a repaired FAIL only in exactly
the cases where `passBlockers` finds that same content, so the repaired
outcome equals the outcome the contract records for the original's own
content; a repair can never move a verdict away from what GateReeve itself
records for the original. The repair is never what decides PASS or FAIL.
The planning contract has no such normalization (`validateReview` throws
"Planning review PASS contradicts a blocking finding"), so the planning
repair gets no exception (entry 16). To make this explicit and testable,
the design states the rule as "a repair keeps the outcome GateReeve records
for the original's own content", and a test shows a boundary repair cannot
change a normalized FAIL, nor turn a PASS with no blocking content into
FAIL.
**Answered by:** agent
**Options:** (a) keep the boundary check, state the recorded-outcome rule
and test it; (b) remove the exception, making a self-contradictory PASS
unrepairable even though its recorded outcome is already FAIL.
**Reversibility:** reversible.
**Decision:** (a). (b) would turn verdicts the contract already records as
FAIL into UNAVAILABLE whenever they also carry an unrelated format slip,
which is the stop-for-a-human failure this mandate removes.

### 19 — Design review 4, F1: which `gate.execute` calls get the repair?

**Question:** Design review 4 (Codex, FAIL) found that limiting the
automatic repair to selection-tagged reviews leaves other `gate.execute`
reviews with the stop-for-a-human gap the mandate removes. Which calls get
it?
**Answer:** Every `gate.execute` that launches a reviewer: gates whose role
is `independent` (`review`, `code`, `spec`, `judge`, `reconcile`,
`triage`, `whiteboard`) or `assessment` (`pattern`, `explanation`), with or
without `reviewerSelection`, single- or multi-gate, and no explicit
`repair` input. After the execution, every verdict that is contract-invalid
or malformed (`invalidVerdictContract`) gets exactly one repair execution:
- a verdict with a retained `unvalidatedVerdict` is repaired by a
  single-gate execution `{gates: [gate], repair: <result>}` (the existing
  repair input, which already requires one gate and the same configuration
  and consumed proof);
- when no verdict of the execution was parseable (malformed output), the
  whole request is re-run once as the repair turn;
- a gate whose verdict was invalid without a retained verdict, beside
  parseable peers, is re-run once on its own.
The existing repair input is widened from `independent` to `independent` or
`assessment` gates. Runner gates (`verification`, `code-health`,
`dependency-scan`) launch no reviewer and are unchanged. The operation
returns the original value plus `repairs` (each repair execution's value,
naming the gate and original result); the latest applicable result per gate
is the repaired one. Only selection-tagged reviews belong to a round, so
only they charge one (entry 15).
**Answered by:** agent
**Options:** (a) every reviewer gate, per invalid verdict; (b) selection
tagged only (entry 4); (c) single-gate calls only.
**Reversibility:** reversible.
**Decision:** (a).
