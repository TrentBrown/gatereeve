# Design - tb-review-repair

**Status:** draft

Synthesized from `interview.md` (entries 1-17, all answered by the agent
under Trent's goal grant; entries 12-14 answer design review 1, 15-17
design review 2, 18 design review 3, 19 design review 4). Issues: #167, #135. Related: #136, #141, #140.
Paths are relative to `plugin-src/shared/resources/protocol/current/`.

## Problem

Two gaps in the reviewer repair contract make autonomous goal runs stop for a
human:

1. **#167.** `validateFormatRepair` (`execution.js:226`) compares the whole
   `mandateAssessment`. When an autonomous boundary reviewer omits the
   assessment, the contract error names it, but any repair that supplies it
   differs from `null` and is rejected, so the review stays UNAVAILABLE. A
   repair that keeps the mandate outcome but rewords its evidence is also
   rejected, although criterion and disposition evidence may change.
2. **#135.** Only the paired `review.execute` runs an automatic repair turn
   (`boundary-review.js:418`). A selection-tagged individual `gate.execute`
   review and a `planning.review` that return a contract-invalid verdict end
   UNAVAILABLE (planning: the operation fails). The planning review also
   counts its round before the provider launches (`delegation.js:285`), so a
   provider failure or formatting slip uses a goal round without producing
   an assessment.

## Intent

- A repair may supply an omitted mandate assessment and reword a stated
  assessment's evidence; it can never change a stated mandate outcome or the
  verdict outcome. "The verdict outcome" is the outcome GateReeve records
  for the original's own content: the boundary contract already records a
  PASS that reports a blocking finding as FAIL without any repair
  (`execution.js:876-884`, rule `pass-with-blocking-finding`), and a repair
  may only agree with that recorded outcome (interview 18).
- Every reviewer entry point (the paired review, every `gate.execute` of a
  reviewer gate and a planning review) gets at most one automatic repair turn with the same provider, model and
  effort, and keeps the original attempt retained.
- A review round (planning, paired boundary or individual selection-tagged
  review) is charged only when a reviewer returns a substantive result: a
  contract-valid verdict, including a reviewer-reported UNAVAILABLE.
  Provider failures, refusals and verdicts still invalid after the repair
  turn charge nothing, and repair turns never add a round.
- No reviewer contract changes, so every retained result keeps its
  qualification and no contract bump is needed (#136 untouched).

## Chosen shape

- **New module `review-repair.js`** (under 200 lines, listed in
  `plugin-src/contracts/workflow-inventory.json`):
  - `mandateAssessmentRepaired(before, after)`: an omitted (absent or
    `null`) assessment may be supplied; a stated assessment keeps a valid
    stated `outcome` (PASS, FAIL or UNAVAILABLE; an omitted or invalid one
    may be supplied) and may change `evidence`; a stated assessment cannot
    be removed. Throws the existing `Format repair must preserve mandate
    assessment` message naming what changed.
  - `validatePlanningRepair(original, corrected, documents)`: the planning
    substance check, applied to a copy of the original taken before
    `validateReview` normalized it. A valid stated value is kept, an
    omitted or invalid one may be supplied (#141's rule, field by field):
    - the outcome (no exception: a self-contradictory PASS that reports a
      blocking finding is not repairable);
    - findings matched by position (same count and order), per field:
      `id`, `evidence`, `failureScenario`, `classId`, `classStatement`
      (valid: a non-empty string), `document` (valid: a reviewed document
      path), `severity` (high, medium or low), `blocking` (a boolean);
    - the mandate assessment, by the rule above.
    The corrected output must also pass `validateReview`, which forbids a
    PASS with a blocking finding.
  - `PLANNING_REPAIR_RULE`: the repair rule text sent in the planning packet
    (`packet.repair.rule`), mirroring the boundary evaluator's repair
    sentence.
  - `executeIndividualGates(core, input, operation)`: for a `gate.execute`
    of reviewer gates (role `independent` or `assessment`, with or without
    `reviewerSelection`, one or several gates) with no explicit `repair`,
    runs `executeGates`, then gives every contract-invalid or
    malformed-output verdict (both carry `invalidVerdictContract`,
    `execution.js:1501`) exactly one repair execution under a derived
    operation identity (interview 19):
    - with a retained `unvalidatedVerdict`: `{gates: [gate], repair: <result>}`;
    - when no verdict of the execution was parseable: the same request, once;
    - an invalid gate without a retained verdict beside parseable peers:
      that gate alone, once.
    Returns the original value plus `repairs` (each repair execution's value,
    with its gate and the original result). Runner gates and calls with an
    explicit `repair` are `executeGates` unchanged.
- **`execution.js`:**
  - The explicit `repair` input accepts a gate of role `independent` or
    `assessment` (was `independent` only).
  - `validateFormatRepair` calls `mandateAssessmentRepaired` instead of the
    identity comparison. Its outcome check is unchanged: a repaired FAIL is
    accepted for an original PASS only when `passBlockers` finds the blocking
    content for which the contract itself records that original as FAIL
    (interview 16, 18).
  - A selection-tagged review no longer counts its round at reviewer launch;
    it calls `countReviewRound` after its verdicts are checked, when at least
    one is substantive (not UNAVAILABLE with reason `contract`,
    `malformed-json`, `provider-error`, `timeout` or `other`), before the
    result is published.
  - The evaluator instructions are unchanged.
- **`boundary-review.js` / `core.js` replay:** a new `BOUNDARY_REVIEWED`
  carries `roundCharge: "substantive"`, and replay counts it only when some
  outcome row is `completed` or `could-not-assess`. An event without the
  marker keeps today's rule; retained `ROUND_COUNTED` events still count.
- **`core.js`:** `gate.execute` dispatches through `executeIndividualGates`
  (plus the replay rule above).
- **`delegation.js` `reviewPlanning`:**
  - The provider call, receipt check and `validateReview` become one attempt
    function, run once, and once more as a repair when the first attempt
    failed `validateReview` or the adapter reported malformed output
    (`providerFailure.category === 'malformed-output'`). The repair packet
    adds `repair: {original, diagnostic, rule}`; its attempt ID is
    `identity({operation, subject, documents, attempt: 'repair'})` and its
    capture job is derived from the operation.
  - A parseable original is compared with `validatePlanningRepair`. With no
    parseable original (`original: null`, malformed output) the repair turn
    is a plain re-run validated as a fresh review: there is nothing to
    preserve (as `boundary-review.js:421` does).
  - The failed first attempt is retained as today
    (`retainFailedPlanningAttempt`), and the recorded `planning-review`
    links it as `repairOf`.
  - `countReviewRound` moves from before the launch to after the output is
    valid (and documents are still current), immediately before
    `PLANNING_REVIEWED`. `evaluateContinuation` and `assertRoundOpen` stay
    before any launch.
- **Warren review transport** (`warren-review-request.js`,
  `warren-review-host.js`): under a managed workload the repair turn retains
  a second planning intent with `attempt: "repair"` and
  `repair: {original, diagnostic}` inline. The host rebuilds the repair
  packet (with the shared rule) and attempt ID from the intent, and its
  request digest must equal the retained one; competing-intent and
  completion checks are per (operation, attempt). An intent without
  `attempt` is an initial attempt, so retained intents replay unchanged.
- **`PROTOCOL.md`:** the repair paragraph names all three entry points, the
  mandate rule and planning round charging.
- **Tests:** `validateFormatRepair` mandate cases (supply, reword, change
  outcome, remove, PASS with supplied FAIL); `gate.execute` automatic repair
  (selection-tagged, untagged and multi-gate calls repaired; malformed output
  re-run; repair also invalid; explicit repair not repeated; runner gates
  unchanged; same round); a boundary repair cannot turn a PASS without
  blocking content into FAIL and keeps a normalized FAIL; planning repair (repaired PASS, repair
  rejected for changed substance, malformed output repaired); planning,
  individual and paired reviews whose every attempt failed at the provider
  or stayed contract-invalid charge no round, while a reviewer-reported
  UNAVAILABLE does; retained `ROUND_COUNTED` events replay
  unchanged; a Warren-hosted planning repair is rebuilt and executed by the
  host, and a tampered repair intent is refused; both contract fingerprints
  equal their `main` values.

## Alternatives considered

- **Keep stated mandate evidence byte-identical** (interview 1b): rejects a
  repair of an empty or invalid evidence string.
- **The full boundary attempt sequence everywhere** (3b): adds automatic
  provider retries to individual and planning reviews, beyond #135.
- **Repair only selection-tagged or single-gate calls** (interview 4, 19b,
  19c): leaves other reviewer calls without repair (design review 4, F1).
- **Planning repair rule in the planning instructions with a planning
  contract version** (6b): would disqualify every retained planning PASS
  until #136 is solved.
- **Charge only planning rounds by substance** (interview 7): narrows the
  mandate (design review 2, F1).
- **Remove #141's boundary PASS-to-FAIL exception** (16b, 18b): its
  outcome is the one the contract already records, so removing it only makes
  already-FAIL verdicts with an unrelated format slip UNAVAILABLE.
- **Skip planning repair under Warren** (interview 8, 12c): leaves an entry
  point without repair (design review 1, F1).
- **Let the workload send the repair packet bytes to the host** (12b):
  breaks the host rule that it never runs a caller-supplied prompt.
- **Keep every stated finding value byte-identical** (14b): an empty
  evidence string or missing ID could never be repaired (design review 1,
  F3).

## Constraints

- Mandate: stop at a ready, unmerged PR; no merge, release, deploy, Playpen
  or remote-host change. Open the PR before boundary round 1; keep check
  arguments stable.
- Stay out of parallel threads' areas: Warren dispatch and run state, the
  release conductor, `publication.js` and review-packet text. The Warren
  review transport changes only to carry the planning repair intent.
- Reviewer contracts (`reviewContract`, `planningReviewContract`) stay
  byte-identical.
- Retained events (`ROUND_COUNTED`, `PLANNING_REVIEWED`,
  `BOUNDARY_REVIEWED`, results, Warren intents) replay unchanged.
- New files at most 200 lines; every new test file starts with the private
  scratch import.

## Open risks

- A provider failure no longer uses a round, so a goal run could repeat
  failing reviews without reaching round 6. Each
  attempt still costs provider time and leaves a retained failed attempt;
  the Stop hook's stall valve and the human remain the backstop.
- Two concurrent reviews of a new revision past round 5 (two planning
  reviews of one artifact, or two individual reviews outside a pair) could
  both pass `assertRoundOpen` before either counts. This needs two
  concurrent reviews of one artifact (outside ordinary use);
  `countReviewRound` stays idempotent per revision.
- A repaired planning PASS rests on a second provider turn that sees its own
  original output; the substance check keeps it from changing conclusions,
  as for boundary repairs.

## Changes
