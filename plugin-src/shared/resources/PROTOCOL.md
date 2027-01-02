# GateReeve current protocol

`resources/protocol/plugin-adapter.js` is the authoritative native adapter.
The optional `gatereeve` CLI and desktop read the same current contract,
`gatereeve/current/8`. Send one JSON request on stdin or via `--request-file`:

```json
{"operation":"status","cwd":"/absolute/workspace"}
```

Use `status` before a milestone; use `milestone.check` for eligibility and the
protected operation for passage. Readiness is a declaration, not a review launch.
The core does not constrain individual edits, commits or the model's chosen
execution order. Missing/failed proof leaves repair available. There is no
remediation-attempt cap. Respect explicit human pause/escalation instructions.

## Operations

All mutations take `input` and an optional stable `operationId`. Reuse the same
identity and exact input after an uncertain response. Conflicting reuse fails.

| Operation | Input and purpose |
| --- | --- |
| `status`, `snapshot`, `next` | Current phase, commitment hashes, obligations, applicability, exceptions and milestone blockers, and `delivery`: the delivery procedure and next step chosen from the run's recorded state (see Delivery procedures) |
| `read` | Top-level `kind` = artifact/events/model/result/activity; artifact/result `id` must come from status. `activity` takes a review record hash (a review result, a planning review, or a failed planning review attempt linked by an `artifact` observation) and rebuilds that review from the run store alone (see Review progress and retained activity) |
| `review.discover` | `provider: codex or claude-code` returns the local executable and version. Codex also returns catalog models, visibility and reasoning efforts. Read-only, no review or model request |
| `review.progress` | Optional `job` (a review job or planning review operation ID). Read-only: one row per review attempt with provider, model, elapsed time, files read, current activity, tokens and state (see Review progress and retained activity) |
| `run.start` | `implementers`: actual implementing context IDs; optional `runId`, `sliceDelivery: local|hosted` (new run default local, retained runs preserve policy), `optionalGates: ["whiteboard"]`, `rigor`/`autonomy` choices `{value, authority?, reason?}` (defaults `full`/`supervised`; every explicit choice needs `authority` or `reason`, and a non-default value needs an observed human `authority`; `delegated` and `autonomous` also need the protected release branch; autonomous additionally needs a fixed human mandate); optional `codeHealth: {optOut: true, authority}` (a human opt-out of the default-on code-health check; see Code health); optional `workspace: {confirmFeature, authority}` or `{replace: true, authority}` (see Workspace configuration); optional `report: {target, title?}` (see Coordinator reports and steer governance). In a repository with a GitHub remote and no workspace configuration it writes a minimal one and records it in `STARTED.workspace` |
| `workspace.configure` | Optional `{confirmFeature, authority}` or `{replace: true, authority}`. For an existing run without a workspace configuration, write it under the run-start rules and record `WORKSPACE_CONFIGURED`; reports `written: false` when the configuration already names the feature |
| `run.set-dial` | `dial: rigor|autonomy`, `value`, `actor: human|agent`, `reason`, `authority` (required for `human`, forbidden for `agent`). Raising rigor or returning to supervised is open to either actor. Rigor never falls within a run: to work light, start a new light run on a new topic branch; this run and its evidence stay retained. Asking for `light` on a light run reports that it is already light Delegating (`autonomy: delegated`) is human-only, must name the run (`runId`) and needs the release branch observed as protected (see Delegated autonomy) |
| `planning.review` | `artifact: design|spec|brief`, `configuration: {provider, model, reasoningEffort?}`; an independent fresh-context review of the planning artifact, recorded as `PLANNING_REVIEWED` with its exact subject. A delegated planning decision cites a PASS |
| `delegation.apply` | `action`: the exact prepared `SLICE` merge action into the integration branch. Under delegation only: records `accept` + `authorize-merge` with the `delegated-evaluator` authority when every required gate PASSes and the review summary is published |
| `run.resume-current` | For a [store upgrade](RUN-STORES.md#store), supply only the existing `runId`, `implementers` and observed human authority as `reviewUpgrade`. Otherwise use the same run identity with optional `planning.design` and `planning.implementation` observed human decisions. Establishes current authority without interpreting old journals. When nothing is retained to resume (no current run and no earlier activation), it starts a fresh run under the `run.start` workspace rules, including `workspace`; resuming an existing run or activation refuses `workspace` and writes nothing |
| `human.decide` | See decisions below |
| `decision.ask` | `kind`, optional `subject`, `question` (at most 500 characters): record that a decision question is being presented to the human, as a `DECISION_PENDING` event with `asked: true`. It carries no authority and is not a pending decision; metrics measure the human's wait from it to the human-confirmed answer of the same kind |
| `spec.validate` | Run trusted spec lint after the model's semantic review of AC, rubric and boundary feasibility |
| `candidate.prepare` | `repositories: [{alias,base,head,target?}]` full commit IDs, `scope: SLICE|FEATURE`, `criteria: ["R1", ...]`; FEATURE requires every rubric row. A full-rigor run fails naming `decisions.md` when the feature's decisions log is missing. A light run has no rubric: `criteria` is exactly `["brief"]` for either scope, and its change is classified by the tripwires (result `tripwires`) |
| `candidate.ready` | Declare the pinned candidate ready; launches nothing |
| `slice.integrate` | `candidate`: exact current local SLICE hash; qualify current mandatory evidence and candidate-specific human acceptance or current unattended authority, record accepted commit checkpoint and retained receipt. No hosted merge or push. |
| `slice.read` | `checkpoint`: accepted local slice identity from status; return the retained qualification receipt and references. Read-only. |
| `slice.tag` | `checkpoint`, `repository`: annotate the exact accepted commit with a stable local tag; verify an existing tag on retry; never overwrite a conflicting tag. |
| `slice.backup` | `checkpoint`, `repository`, `authority`: explicit human authorization to push the exact accepted commit to its own existing, observably unprotected GitHub feature branch. No branch creation, force push, tag push, release or development destination. Remote identity must match the checkpoint; a retry observes the exact commit. |
| `gate.execute` | `gates: [id]` or `["code","spec"]`, explicit `configuration`, typed `consumed`, bounded `history`, labeled `claims`, optional `prior` for a delta. `["dependency-scan"]` takes no configuration (send none or `{}`) and an optional top-level `forceRescan: true` (CLI `gatereeve evaluate dependency-scan --force-rescan`); see Dependency scan. Read the outcome from `results`: each requested gate's latest result, in request order. A reviewer gate's contract-invalid or malformed verdict gets one automatic repair execution (see Format repair); the value then also carries `repairs` and `repairOf`, while `event` stays the original execution's `JOB_FINISHED` |
| `job.abandon` | `jobId`, `reason`, optional `authority`: records `JOB_ABANDONED` for a pending verification or acceptance-assessment job that will never finish. A manually abandoned job no longer invalidates proof recorded before it, and neither source cleanup nor `delivery.resume` waits for it. A job with an owner record is abandoned only when its owning process is verifiably gone (its recorded process identity no longer matches), and `authority` is refused for it. A job without an owner record (started before owner records existed; issue #198) needs human-confirmed `authority` and a `JOB_STARTED` at least 24 hours old; its record adds `owner: null`, the authority, `startedAt` and `basis: "ownerless-age"`. Refused for a live process, a job with a retained outcome (reconcile it), and delivery (completion) jobs |
| `milestone.check` | `name: implementation|acceptance|merge|completion`; reports missing proof/authority without writing |
| `milestone.pass` | Record an allowed milestone; merge must use its protected action |
| `merge.prepare` | `repository`, optional PR `number`, `method`; derive the exact source/target action, including `deliveryTarget: integration|release`, to present for authorization. Without `number` it selects the single open same-repository PR whose head is the checked-out delivery branch, and refuses none or several. The PR must be open; a draft and a PR ready for review are both accepted, and draft status is not part of the action (closed-PR delivery is retired; actions keep `keepClosed: false`). Rejects a PR whose candidate scope does not match its target (see Delivery targets). Without a workspace configuration it fails naming `workspace.configure` |
| `review.select` | `observations`, exactly two `reviewers`, `reason`, optional developer `instruction` and replacement `previous` selection event. Record runtime discovery and daily-driver/high-effort choices after applying configured reviewer preferences |
| `review.recover` | For a provider marked `preauthorized` in status, use only `provider`, `subject` and `preauthorized: true` to recover a proven startup failure once. Otherwise retry one published unavailable provider once under fresh human authority. Supply `provider`, current `subject` from the scope’s `providerRecovery`, `authority` and the unchanged `originalInput` from `review.execute` (default `{}`). Use a new stable operation ID. |
| `review.execute` | Run the selected pair in parallel; optional `consumed`, bounded `history`/`claims`, `coverageClaims`, per-provider `prior` and shared non-identity `configuration`. Requires a current passing verification: order `candidate.prepare` → `gate.execute ["verification"]` → `review.execute`; without one it refuses with `VERIFICATION_REQUIRED` and records nothing (see Paired review outcomes). Individual `gate.execute review` results alone do not satisfy acceptance |
| `review.adjudicate` | Autonomous authority (`mandated` or `goal`) only: exact `candidate` hash and `pair` identity, complete material-finding `dispositions`, `reason`, retained `evidence`, optional `stopReason`; preserves original reviewer outcomes |
| `review.publish` | `repository`, optional PR `number` (default: the single open PR from the delivery branch, as for `merge.prepare`); write the current independent `review` summary for the candidate head into a delimited section of the open PR's description and record `REVIEW_PUBLISHED` (repository, number, head, candidate, review). Idempotent; refuses without a current qualifying review result, on a closed PR, or when the PR head differs from the candidate head |
| `warren.handoff`, `warren.bind` | Warren-managed workload only (the scoped admitted runtime). `warren.handoff` takes no input and records the qualified local FEATURE handoff (`WARREN_DELIVERY_READY`); `warren.bind` takes exactly `admissionId`, `workflowId`, `preparationId` and, when the admission names one, `coordinatorId`, and records `WARREN_ADMITTED`. Only `warren bootstrap` calls `warren.bind`, after verifying the host admission; it is idempotent per admission |
| `report.target` | `target` (`t3:<threadId>` or `warren:<crd_ coordinator ID>`, or `null` to clear) and optional `title`: set, replace or clear where reports on this run go (`REPORT_TARGET_SET`; `run.start` takes the same as optional `report`). Refused in a Warren-bound run and inside a managed workload. See Coordinator reports |
| `report.record` | Exactly `key`: confirm that the due report `next` named was sent to the run's `t3:` target (`REPORTED {key, state, target, messageDigest}`). Refused for any other key, a `warren:` target, a Warren-bound run and a managed workload |
| `steer.observe` | Managed workload only, called by `warren bootstrap`: exactly `runId` and at most 500 `steers`, the host's Warren steer records for that run (`STEERS_OBSERVED`). A known record is not recorded again; a different record under a known ID is refused. See Steer governance |
| `steer.assess` | Goal runs only: exactly `steerId`, `assessment` (`in-mandate` or `scope-change`) and `reason` for a host-observed delivered steer (`STEER_ASSESSED`, with the observed kind, sender and body). One assessment per steer; an identical repeat is idempotent |
| `merge.execute` | Same action selector; requires current proof, human acceptance, authorization bound to the prepared action and the current review summary on the PR. A hosting-rule refusal fails with `EXTERNAL_BLOCKER`, not a gate failure |
| `integration.observe` | `repository`, optional configured `branch`; fetch and verify actual reviewed-content integration, independent of acceptance |
| `integration.reconcile` | `repository`, `number`, `reason`: record a PR merged outside GateReeve as `OUTSIDE_MERGE_RECORDED`, an observed, ungoverned merge (issue #199; see Outside merges). The run then moves on or closes |
| `run.pause`, `run.continue` | Actual `authority` instruction; continuation never follows merely from elapsed time. A human `run.continue` also clears a goal park |
| `followup.decide` | Exactly `followUps` (1 to 512 IDs) or `select` (`{status?, severity?, origin?}`, at least one key), exactly one of `decision` (`accept-risk`, `new-work`, `reject`) or `defaults: true`, `reason`, `authority` (`human-confirmed`, or `policy-default` with `defaults: true`), optional `pr` (issue backlink) and `prRepository` (the PR's repository alias; required with `pr` when the workspace has more than one repository). An issue filed in the PR's repository links `#N`; one filed in another repository links the PR URL, or `PR N (repository name withheld)` when the URL contains a `followUpRedactions` name. Records one `FOLLOW_UP_DECIDED` event and regenerates `follow-ups.md`; `new-work` files a GitHub issue first (see Follow-up records) |
| `followup.list`, `followup.render` | Read the run's follow-up records (counts, undecided IDs, open highs, policy defaults and the next step), or regenerate `follow-ups.md` in the feature folder |
| `goal.park` | Goal autonomy only: `pr: {repository, number}`, non-empty `blockers` and `evidence`, and a structured `question` (see Park record). The PR must be open (draft or ready for review) and its description must list every blocker. Inside a managed Warren workload `pr` is refused: the host owns delivery and reads the question back from the checkpoint. Records `PARKED` with the full park `record`; `status` `goal.terminal` becomes `parked` and `goal.park.record` shows it (see Goal autonomy) |

Unsupported old operations are rejected. Start a current run; do not replay,
convert, overwrite or delete old locks/journals. A resume with missing approvals
reports those obligations. Supply observed prior instructions for unchanged
commitments; ask only for genuinely missing decisions. Do not restart an
unchanged interview or invent provenance.

## Run dials

Every run carries `rigor` (`full | light`) and `autonomy` (`supervised | delegated | mandated | goal`; `mandated` was called `autonomous` before current/8 goal autonomy, and `autonomous` remains an accepted alias that records and replays as `mandated`),
recorded in `STARTED` and in each `DIAL_SET` event with value, source
(`explicit | built-in`), actor, instruction or reason, and time. Defaults are
`full` and `supervised`. No global, repository or workspace configuration changes
them. `status` reports current values in `dials` and the defaults in
`dialDefaults`, and the configured delivery branches in `branches`. With no run,
ask the human "full or light?" before non-trivial work. Delegated autonomy is a
human decision naming the run (see Delegated autonomy). `DIAL_SET` events the
protocol records itself carry `source: automatic`, `actor: gatereeve` and a
`trigger` (`tripwire` raises rigor; `amend`, `external-blocker` and
`protection-lost` return autonomy to supervised). A run from an earlier contract is retained unchanged and
reported as needing `run.resume-current`; the resumed run starts at the defaults
unless a choice is supplied.

### Light rigor

A light run's sole planning commitment is `brief.md` in the feature home, with
goal, scope and findings-log sections. Interview, design, spec, plan, issues and
spec validation are not required. The commitment subject is derived from the
brief (contract, feature, `rigor: light`, brief hash) and appears in `status`
`commitments`. Under supervision, a human `authorize-implementation` naming that
subject is the implementation authority; no `approve-design` or `spec.validate`
precedes it. It is accepted in any phase before integration. The findings log
may grow during the run: while the brief matches the authorized brief outside its
findings log section (with its nested sub-headings), `commitments`
keeps the authorized subject and no new decision is needed. Whitespace compares
as Markdown renders it: in prose, trailing whitespace and inner whitespace runs
are ignored, a blank line counts as a block separator (runs of blank lines count
as one; blank lines at the ends are ignored), leading indentation counts (it carries list
structure), and a hard line break counts (two or more trailing spaces before a line
that is neither blank nor a heading; the number of spaces does not matter); fenced
code, lines indented four or more columns (tabs advance to the
next multiple of four; indented code, including blank lines between such lines),
raw HTML `<pre>`, `<textarea>`, `<script>` and `<style>` content (from the line
that opens the tag, unescaped and outside code and HTML comments, to the line that closes it,
or to the end when unclosed; tracked outside the findings log only, and headings
are still found there) and inline code spans compare verbatim. The same
comparison decides a delegated hand-back. Any other change
(goal, scope, preamble or another section) no longer matches the authorized
subject, so implementation, candidates and gates stop until the changed brief is
authorized again; that decision supersedes earlier authority, acceptance and
exceptions. A candidate still pins the exact brief bytes, so a findings-log edit
after `candidate.prepare` needs a fresh candidate (no human decision). `amend` is
refused while light.

Raising rigor to full voids the brief-bound authority: the subject becomes the
full design/spec subject and the phase returns to `DESIGNING`. Backfill interview,
design, spec, plan and issues, then record `approve-design`, `spec.validate` and a
new `authorize-implementation` and prepare a rubric candidate before acceptance.
Light candidates and their evidence do not qualify for the full candidate.

Light acceptance requires the same gates as full (context, review, verification,
dependency-scan and packet; retention and the other completion obligations at completion).
The step-by-step light procedure is `resources/commands/light-run.md`; skills route
light runs to it instead of the full planning procedures.

### Tripwires

Light candidates are classified by deterministic tripwires at `candidate.prepare`
and again at every milestone check from acceptance on. Path rules match every
changed path between the candidate's base and head (added, modified or deleted);
content rules match lines the head adds (binary files and files over 1 MiB are
classified by path only and listed as `skipped`). Built-in categories:

| Category | Built-in rules (examples) |
| --- | --- |
| `migrations-schema` | `migrations/`, `migrate/`, `alembic/` paths; `*.sql`, `*.prisma`, `schema.rb`; `schema/` directories; added `CREATE/ALTER/DROP TABLE...`, `ADD COLUMN`, migration calls |
| `auth-security` | path segments such as `auth`, `security`, `permissions`, `oauth`, `login`, `password`, `credentials`, `crypto`, `rbac`, `acl`, `jwt`, `session`; any change to `.gatereeve/tripwires.json` |
| `secrets` | `.env*`, key material (`*.pem`, `*.key`, `*.p12`, ...), `id_rsa`-style keys, `credentials*`/`secrets*`, `.npmrc`/`.netrc`; added private-key blocks, AWS, GitHub, Slack and provider API keys, quoted secret assignments |
| `public-api` | OpenAPI/Swagger documents, `*.proto`, GraphQL schemas, `*.avsc`, `*.schema.json`, `*.d.ts` |
| `data-deletion` | added `DROP TABLE/COLUMN`, `TRUNCATE`, `DELETE FROM`, bulk-delete calls, recursive removal |

A repository extends or narrows them in `.gatereeve/tripwires.json` (modeled on
pattern-review triggers), read from the candidate's pinned **base** commit so a
change cannot weaken its own tripwires:

```json
{"schemaVersion":1,"categories":{"public-api":{"paths":["plugin-src/contracts/**"],"content":[{"pattern":"export\\s+interface","ignoreCase":true}]},"secrets":{"excludePaths":["test/fixtures/**"]},"auth-security":{"builtIn":false}}}
```

`paths`/`excludePaths` are globs (`**`, `*`, `?`, `{a,b}`; no `/` matches the file
name anywhere), `content` entries are regular expressions, and `builtIn: false`
drops a category's built-in patterns (never the configuration-file rule). An
invalid configuration makes classification unavailable, which blocks acceptance.
Hits record category, rule, repository, path and line, never matched text; they
are recorded in `TRIPWIRES_EVALUATED` and shown in `status` `tripwires`.

- **Supervised:** a hit blocks acceptance until the human escalates to full
  (`run.set-dial rigor full`) or records `stay-light` with `subject` equal to the
  hit-set identity in `status` `tripwires.subject`. That decision covers only the
  hits it names: a new hit needs a new decision, and a re-authorized brief voids it.
  A hit is identified by category, rule, repository and path, not by line or
  content, so further risky content added to an already-covered path under the
  same rule stays covered (deliberate: fix iterations on the same hits do not
  re-ask). Re-check such paths before relying on a stay-light decision.
- **Delegated:** a hit raises rigor to full automatically (recorded `DIAL_SET`,
  `trigger: tripwire`), at preparation or when acceptance or `delegation.apply` is
  attempted. Any `stay-light` decision is rejected.
- **Full rigor:** not classified. A run without hits is unaffected.

## Decisions

A decision includes `kind`, exact `subject` hash from current status or the
captured design, `reason`, `consequences` and:

```json
{"authority":{"kind":"human-confirmed","instruction":"Actual user quote","context":"Concrete proposal and conversation context"}}
```

Available message/conversation IDs are optional. This is a cooperative record,
not authentication. Kinds: `approve-design`, `approve-spec`, `authorize-implementation`, `accept`,
`waive`, `amend`, `policy-amend`, `authorize-merge`, `authorize-standing`,
`revoke-standing`, `stay-light` (see Tripwires), `review-rounds`, `approve-code-health-config`, `opt-out-code-health` (see Code health).

Authority kinds: `human-confirmed` (an observed human instruction), `policy-default`
(follow-up default decisions only; see Follow-up records),
`delegated-evaluator` under delegated autonomy, and `autonomous-evaluator` under
explicit autonomous authority (see the current/8 sections below). Status,
snapshot and decision records always carry the kind; a delegated decision is never
reported or counted as human-confirmed.

`approve-spec` binds an observed human instruction to the exact validated
full specification in PLANNING. It is not implementation authorization.
This permits issue preparation to end after design/spec approval without
requiring optional plan/issues. When the issue preparation snapshot record is
present, human design and specification approvals (or a human implementation
authorization) additionally retain its exact reference. A changed snapshot
cannot reuse these approvals for a newly prepared issue.

`authorize-merge` (alone or as an `accept`/`waive` continuation) is refused
unless the PR description already carries the current review summary from
`review.publish` for the prepared head (see Delivery targets).

Waivers name `gates` and preserve FAIL/UNAVAILABLE. They default to this candidate.
A current `verification` waiver also covers the verification obligations checked
after a PASS outcome (prior-behavior coverage, the assessed-evidence or CI
qualification and the hosted-CI exact-head check): each waived residual is kept
on the verification outcome as `waivedCoverage` (and so in the acceptance
`MILESTONE` record) instead of blocking. A `waive` decision records `observed`:
each waived gate's outcome, reason and any `waivedCoverage` from the milestone
check when the human decided. A waive-and-accept that is still blocked is refused
naming what is missing. A PASS with `waivedCoverage` is not a passing gate for
standing, delegated or autonomous acceptance, adjudication and merge (they still
need every required gate to PASS), and the PR summary shows each waived
residual.
Optional `findings` narrows an exception to named current blocking findings; it
cannot satisfy another finding. A findings-scoped waiver applies only to a FAIL:
an UNAVAILABLE result (for example a dependency scan that could not run) needs a
whole-gate waiver even when it lists findings. For `review`, the current
blocking findings are each member's material findings: newly raised ones and
earlier findings a reviewer retains as a `present` disposition, by their stable
finding identity (#214). The waiver must name every one of them, and a pair
with a missing or UNAVAILABLE member is never findings-waivable, even when the
other member's FAIL makes the pair FAIL. Waivers are per gate, so waiving
`dependency-scan` never waives `verification`. The core binds command/configuration, evaluator
rules, blocking findings and live runtime assumptions, including consumed proof
transitively, external expiry, current pattern policy, support documents and integration state. Changed risk needs a new scoped decision. An interrupted decision
retains its original risk scope; repeating it never expands that authority.
Unknown decision fields are rejected rather than silently ignored.
An amendment names the latest commitment decision in `previousSubject`; old/new documents remain retained. It supersedes earlier direct planning, candidate acceptance, merge authority and exceptions even when old bytes return. If the
same instruction expressly authorizes implementation, use
`actions: ["authorize-implementation"]`; the core revalidates the amended spec.
A waiver can include `actions: ["accept","authorize-merge"]` only when the quote
expressly includes those actions and `action` is the exact prepared merge object.
No action is inferred from a risk acceptance. Explicit policy amendments can
change named reconciliation, triage, explanation or Whiteboard exception policy for this candidate; integrity, factual truth and actual authority cannot be waived. Explanation requires such a policy amendment. An ordinary enabled-Whiteboard waiver requires `waiverBasis: { classification: "NON_BEHAVIORAL", evidence: <retained reference> }` from the observed human decision. The basis bytes must remain intact. Behavioral or unknown changes require an explicit Whiteboard policy amendment instead.

Specification validation uses the current factual Markdown extractor, bound to its
parser, policy and Node runtime. Stable IDs and pass/fail/evidence fields are
required; layout is flexible. Duplicate or ambiguous requirements fail extraction.
Issue/tracker lint checks references; feature coverage and material-decision triage
are independent judgments batched into existing reviews. No per-task rubric mapping
or checkbox can grant passage. `spec.validate` refreshes unchanged commitments
without new implementation authority. Failed validation remains retained.
A passed proof bound to an earlier validator build stays current (#254) when
the current validator, run in memory on the exact spec bytes the proof
validated (its `facts.source`), passes with the same policy, source,
acceptance and criteria facts; warnings may differ. Nothing is recorded. Any
other stale proof, a failed proof, or a spec or design that differs from the
validated one still needs `spec.validate`.

Under policy `planning-facts/2`, validation also requires a `## Failure model`
section (present, not empty, no `TODO`) and refuses unbounded wording in
criteria: a line of the `Acceptance Criteria` or `Rubric` section (or, when that
heading is absent, an extracted AC or rubric line) that uses `always`, `any`, `all cases`,
`never fails`, `converges` or `robust`, outside code, fails unless the same line
carries a failure-model reference, a numeral (requirement IDs do not count) or
`at most`, `at least`, `up to`, `no more than` or `within`. One diagnostic names
every offending line. Policy `planning-facts/3` adds a third rule (issue #232):
a rubric row not marked `After merge:` fails when its Pass or Evidence field
names evidence that exists only after acceptance, which no boundary review can
see: `goal.terminal`, `GOAL_READY`, `REVIEW_PUBLISHED`, a readback of the review
publication (`review.publish`, `publish-review` or "publication" with
"readback" across the two fields), `ready-pr` together with a reference to this
run's own status ("this run", "run status", "status shows", "this PR" and
similar), or the phrases "after acceptance", "post-acceptance", "once
acceptance", "after merge", "post-merge" or "after the PR merges". No field is
exempt; operation names on their own are not flagged. In Pass and Evidence,
only the marker written as a code span (`` `After merge:` ``) names the marker;
"after merge" in prose is flagged. A field-list field includes its wrapped
lines, up to a blank line, another field, a heading or the next requirement. The diagnostic names the
row and the fix: keep only pre-acceptance evidence (the PR is open, ready,
unmerged, on the candidate head and closes the issue) and leave publication and
the goal endpoint outside the rubric, or mark the row `After merge:`. In a
mandated or goal run, an in-mandate amendment fixing such a row is recorded
under autonomous-evaluator authority without a park. A grandfathered spec gets these rules as warnings instead
(returned by `spec.validate` and retained in its proof with
`grandfathered: true`): its exact bytes were validated in this run under an
earlier policy or already grandfathered, or `run.resume-current` validated it
while resuming an active run or a retained activation with an observed
`planning.implementation` approval of the current commitments. Every other spec,
including a changed spec in an old run and a fresh start through
`run.resume-current`, is held to them. The portable `lint_spec.py` applies them
as failures; `--specification-rules=warn` reports them as warnings instead, for
record checks of feature homes that may hold a grandfathered spec (CI's
review-artifact validation and the portable-acceptance record check). Light briefs may carry an optional
`## Failure model` section and are not linted.
Python remains a leaf provider for Git integration/context checks; it does not
control semantic planning acceptance.

## Delegated autonomy

A human delegates one named run: `run.set-dial` with `dial: autonomy`,
`value: delegated`, `actor: human`, the observed instruction and `runId`, or an
explicit `autonomy` choice at `run.start`. Delegation is rejected unless every
configured repository's release branch is observed as protected through the
non-admin branches API (`GET repos/{owner}/{repo}/branches/{release}`, field
`protected`). The observations are recorded on the `DIAL_SET` (`protection`). The
Git fallback names no release branch, so it cannot delegate. There is no
configured or standing delegation for runs that do not exist yet. Status
`delegation` reports the event, instruction, scope, hand-back triggers, hand-backs
and delegated decisions.

**Planning.** `planning.review` runs an independent fresh-context review of
`design` (design.md, approve-design), `spec` (spec, design, plan and issues,
authorize-implementation) or `brief` (brief.md, light authorize-implementation).
While delegated, `human.decide` for `approve-design` or `authorize-implementation`
may carry `{"kind":"delegated-evaluator","delegation":"<status delegation.event>","evaluation":"<PLANNING_REVIEWED event>"}`
instead of a human instruction. It is accepted only when the cited review is a PASS
of that artifact for exactly the decision's subject, no later review of that
subject supersedes it, the reviewer is not an implementing context and release
protection is re-observed. The recorded authority cites the delegation instruction
and the evaluator result. Full runs still need `spec.validate`. Other kinds, and
any delegated authority while supervised, are rejected. In a run raised from light
rigor (for example by a tripwire), design and spec reviews also receive the brief
last authorized while light and must block commitments that go beyond its goal or
scope; a delegated decision must cite such a review.

**Delivery.** Under recorded local slice delivery, `slice.integrate` qualifies
the current delegated authority, release protection and every mandatory gate
before recording an exact `SLICE` checkpoint, without a PR or merge. In hosted
slice delivery, `delegation.apply` accepts and authorizes the merge of a `SLICE`
candidate only for a prepared PR into a distinct integration branch, with every
required gate PASS (no exceptions) and the review summary published.
`merge.execute` then merges through the protected path after re-observing
protection. `FEATURE` PRs, release-branch merges and repositories whose
integration and release branches are the same have no delegated merge; they need
the per-PR human `authorize-merge`. `delivery.resume` records a qualifying local
checkpoint or applies delegation for a hosted SLICE PR into integration.

**Hand-back.** Autonomy returns to supervised, recorded as `DIAL_SET`, on:

- a scope-changing amendment: any `amend` recorded while delegated, or a light
  re-authorization of a brief that changed anywhere outside its findings section
  (the Findings heading and its nested sub-headings); preamble, goal, scope,
  sub-headings and any other section count as scope. Under any authority: a
  delegated one is refused and hands back; a human-confirmed one is recorded and
  hands back (the `DIAL_SET` precedes the `DECIDED`);
- an agent hand-back (`run.set-dial autonomy supervised`, `actor: agent`, with a
  reason; always allowed);
- an external merge blocker (`MERGE_BLOCKED`). The recorded blocker voids the
  delegation's authority even if recording the hand-back fails (the error then
  carries `handBackFailed: true`);
- release-branch protection observed lost before a delegated decision,
  `delegation.apply` or a delegated merge. An unobservable state refuses the
  action without handing back.

After a hand-back the delegated acceptance no longer authorizes, delegated
decisions are refused, and a delegated `authorize-implementation` no longer
counts: implementation, candidates and gates stop until the human records
`authorize-implementation` (a full run may re-authorize its unchanged validated
commitments in place). `status` shows a `hand-back` blocker until a human decision
is observed. Only a human can delegate again.

## Code health

Runs started under `code-health/1` carry the optional `code-health` gate by
default, in both rigors. `status` reports `codeHealth: {policy, required, optOut,
optOutSubject, approvals}`; runs started earlier report `required: false`.

- **Check.** Add a Verification check with `purpose: "code-health"`. The core
  ignores its command, arguments and `ciCheck` and runs the bundled wrapper
  (`resources/code-health/cli.js run --base <candidate target> --json`, plus
  `--approved <subject>` for each recorded config approval) on the pinned head.
  The wrapper compares Habit Hooks findings at the merge base and the head and
  exits 0 PASS, 1 FAIL or 2 UNAVAILABLE. Its receipt does not change the
  Verification outcome of the other checks. Receipts are recognized by that
  command shape, not by one installation's wrapper path, so the CLI, plugin
  and desktop app accept each other's receipts. A Verification whose
  code-health receipt did not pass is never reused: re-requesting it re-runs
  the check, for example after installing a missing tool.
- **Rounds.** A review round qualifies only when its consumed Verification has
  a PASS `code-health` receipt for every candidate repository (one check per
  repository alias), or a scoped human `waive` with `gates: ["code-health"]`
  covers the candidate. Acceptance reports the `code-health` outcome from the
  accepted Verification, per repository; a waiver keeps the original outcome.
- **CI coverage.** Local SLICE checkpoints still require qualifying
  code-health receipts when the run enables the gate; CI is deferred, not
  code health. Hosted CI does not run the wrapper. For hosted SLICE and final
  FEATURE, re-run the `code-health` check in the final `ci` Verification on the identical tree; a
  passing receipt for the same repository covers each consumed code-health
  receipt, whatever approvals its command carried. For a Warren-managed FEATURE
  after an exact governed delivery and reap, the final Verification may instead
  explicitly reference the original passing local wrapper receipt on that exact
  candidate, baseline and approval list consumed by both qualified native
  reviewers. This is retained execution, not a rerun or a hosted job-name mapping;
  missing, changed or failed evidence blocks readiness, and hosted CI remains
  required. The human code-health waiver
  that let a round qualify also excuses its receipt's coverage, and a run
  opted out of code health owes none. Code-health receipts are not historical
  command-coverage obligations for later candidates; each candidate proves its
  own code health.
- **Config approval.** A change to governed configuration (`.habit-hooks/**`,
  ESLint, tsconfig, Ruff and knip config, the lint tables of `pyproject.toml`,
  and paths listed in `.habit-hooks/code-health.json` or the legacy
  `.habit-hooks/gatereeve.json`) is UNAVAILABLE until a
  human records `human.decide` kind `approve-code-health-config` with the
  subject the wrapper reports. A later governed edit needs a new approval.
- **Opt-out.** Only a human opts a run out: `human.decide` kind
  `opt-out-code-health` with `status.codeHealth.optOutSubject`, or `codeHealth:
  {optOut: true, authority}` at `run.start`. The workspace configuration has no
  code-health setting. The published PR review summary states an opt-out.
- Both code-health decision kinds refuse delegated and autonomous authority.

## Execution and evidence

Required acceptance obligations: context, verification, review, dependency-scan
and packet, in both rigors. `dependency-scan` is required of runs started after
it was introduced (their `STARTED` records `introducedGates`); a run started
before has no such blocker. Two fresh independent cross-provider `review` perspectives each cover code defects/interactions, every approved
criterion, validation sufficiency, scope/decision reconciliation, project rules,
findings/fixes and a useful human explanation. Each perspective's five explicit responsibility
conclusions are `code`, `requirements`, `evidence`, `scope`, `findings`.
`code`, `spec`, `judge`, `reconcile`, `triage`, `pattern` and `explanation` remain
available supplemental assessments, not a mandatory second review sequence.
Completion retains finalization, release observation, retention, whole-feature
coverage and actual integration. Whiteboard remains opt-in.

In a light run the requirement basis is `requirements/brief.md`. The `review`
gate assesses code defects and interactions, verification sufficiency and scope
against the brief's goal and scope, scoring the single `brief` criterion, with the
same fresh independent-evaluator qualification as full. Blocking findings use
`brief` or `gate:<gate>`; findings about the brief cite `requirements/brief.md`.
Rubric criteria and spec/planning paths are rejected. `spec`, `judge`,
`reconcile` and `triage` need a rubric or planning record and are refused for a
brief-based candidate; `code`, `pattern`, `explanation` and an enabled Whiteboard
remain available. Light reviewers hold documentation and operations prose to a
"good enough" bar: a finding about it blocks only when a reader following the text
as written, in a realistic scenario, reaches a wrong or unsafe outcome (a wrong
command, flag, path or value; a missing warning before a destructive or
irreversible step; a contradiction with the shipped code or the brief). Wording,
style, structure, narrower restatements, unmentioned rare edge cases and
suggestions to document more are low. Documentation the brief asks for remains a
requirement. Full-rigor reviews have no such bar.

Use the test pyramid as a heuristic: choose quick focused deterministic checks
and useful early independent discovery while implementing. Run wider integration
and browser checks when changed behavior warrants them. The agent chooses order,
review count, batching, scope and model diversity, within the round policy below.
Strongly consider independent models for consequential persistence/authority
changes, uncertain findings, repeated misses or divergent conclusions. Record a
short strategy/reason through `workflow.observe`, preferably at an existing work
boundary. Ordinary implementer self-review is not another mandatory gate.

### Dependency scan

`dependency-scan` is a required, waivable runner gate at acceptance (full and
light). It blocks introduced high or critical npm vulnerabilities and
introduced Python advisories of unknown severity. Run it on the prepared candidate, alone in its
call: `gate.execute ["dependency-scan"]`. Run it after verification and before
`packet`, and again after any change to the candidate.

- **npm scanner.** GateReeve calls `vulnicide deps gate --json` (vulnicide 1.3.0 or
  later) and never runs `snyk` itself. vulnicide and an authenticated Snyk CLI
  (`snyk auth`, or `SNYK_TOKEN` in the environment, which is inherited only when
  set) must be installed on the host. The check identity is fixed:
  `{repository, command: "vulnicide", args: ["deps","gate","--json"]}`.
  Manifests, SHAs and paths travel only in the stdin request, never in the args.
  The gate takes no configuration and refuses supplied checks. Its receipts are
  never verification coverage.
- **Declaration.** `.gatereeve/dependency-scan.json` is read from the candidate's
  pinned **base**, so a branch can't opt itself out. Its shape is
  `{"scanner": "snyk" | "none", "devDependencies": true | false, "reason": "..."}`.
  If the file is absent, the defaults are `snyk` and `true`. Any non-default
  value needs a `reason`. `scanner: "none"` gives PASS with
  `applicability: "declined-by-repository"` and the reason. A malformed file is
  UNAVAILABLE. The file added or changed only on the branch has no effect.
- **What is scanned.** A directory counts as touched when its `package.json` or
  its sibling lockfile (`npm-shrinkwrap.json`, `package-lock.json`, `yarn.lock`,
  `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`) changed. Two changes don't count: a `package.json` with no
  dependency fields and no lockfile on either side, and a `package.json` whose
  dependency fields are identical, with the lockfile unchanged. Deleted
  manifests are not scanned. With nothing touched the gate is PASS with
  `applicability: "no-dependency-change"`, and vulnicide is not run. A touched
  `package.json` that declares dependencies but has no lockfile at head is
  UNAVAILABLE. Changed unsupported manifests such as `requirements*.txt`,
  `uv.lock`, `pom.xml` and `go.mod` also make the gate UNAVAILABLE.
  Independent npm and Python observations remain visible.
- **Bun coverage.** Keep the existing `bun.lock` as the only lockfile.
  For a single project, the gate converts each pinned text v1 lock and its
  matching manifest offline. It writes the original manifest and a temporary
  npm v3 lock to the scanner target. No installation, package resolution,
  project scripts or local dependency tree are involved. The ordinary scanner
  still needs its usual service access.
  The supported subset uses UTF-8 JSON (trailing commas allowed in the lock),
  8 MiB per input, up to 10,000 default-registry packages at 32 levels,
  lowercase names, stable numeric releases and SHA-512. Numeric ranges,
  comparisons, star, caret, tilde, intersections and unions are supported.
  A matching root `latest` tag uses its exact historical resolution.
  Nested locations distinguish equal ranges. Ordinary, dev, optional and peer
  edges, optional peers, binary maps and scalar OS/CPU allowlists are retained.
  The literal `none` stays restrictive. No packages are filtered by host.
  A malformed or inconsistent side, missing target (except an absent optional
  peer), overlapping declaration groups on a parent, unsupported source,
  workspace layout, binary lock or second lock
  alongside Bun makes that comparison UNAVAILABLE. When a directory
  switches formats, the preferred native lock must be npm v3 with matching root declarations
  and a complete, reachable graph in the supported range subset. Native
  ordering still selects shrinkwrap before package-lock, then Yarn and pnpm.
  For migrations, GateReeve checks the root identity and accepts a bounded
  set of npm registry metadata. Bundled packages, links, nested dev declarations,
  inconsistent dependency flags, unknown lock fields, non-default resolutions
  and non-SHA-512 integrity are unsupported.
  A native root `latest` request requires a pinned target with its default
  registry tarball URL. Other transitions are unsupported. A deleted
  manifest with its original unchanged lock is skipped. A changed orphan
  Bun lock is unavailable. Check the input named in
  the report. A manifest new on the branch or a missing base lock retains
  the empty comparison rule. Do not add a companion lockfile.
- **Python coverage.** A changed `pyproject.toml`, even a console-script edit,
  triggers a direct runtime audit. Install Python 3.11+ and pip-audit (tested
  with 2.10.1) on the trusted host PATH outside the project. Use pipx,
  a virtual environment or a system install. The scanner isolates HOME
  and disables user site-packages, so user-site installs can fail. Isolated
  `tomllib` reads regular Git blobs up to 256 KiB. Each present side must
  declare an explicit static `project.dependencies` array of up to 128
  unique package names pinned to numeric releases such as `example==2.1.0`
  (zero-padded release segments normalize to integers). Build requirements and transitive packages
  are excluded. Deleted projects and empty pairs skip. Dynamic fields,
  extras, markers, URLs, ranges, optional dependencies, dependency groups
  and alternative dependency sources are unsupported. The parser checks known source and
  dependency settings in uv, Poetry, PDM, Rye, Pixi, pip, pip-tools, Hatch and setuptools.
  It rejects inline package index variables in test environment settings,
  including tox. Any nonempty tox `deps` or `constraints` declaration,
  even `deps = pytest`, makes the comparison unavailable. The scanner
  also refuses tox `indexserver`, custom `install_command` settings,
  pip-tools index options and installer arguments that select sources.
  Hatch environment dependencies, extra dependencies, features and
  groups are also unsupported, including test tools and matrix overrides.
  For pip arguments the parser accepts known non-source options, including
  proxies, build settings and output paths. Unknown options and positional
  requirements make coverage unavailable. Package data, test scripts,
  environment names and forwarded variable names alone do not select
  an index. Hatch overrides including `set-` replacements receive the same
  checks as their parent environment. Empty dependency lists and disabled
  no-index settings such as `PIP_NO_INDEX=0` do not change the source.
  The scanner never interprets scripts or substitutions.
  Coverage assumes public PyPI and excludes external resolver configuration.
  Linter, test, wheel layout and package-discovery settings may coexist
  with the runtime pins.
  The base decline applies to both scanners. The dev option only affects npm.
- **Python execution.** pip-audit receives generated pins in a private
  scratch directory with a fresh HOME and no inherited scanner credentials.
  It queries the PyPI vulnerability service with package names and versions,
  using strict JSON mode, `--disable-pip` and `--no-deps`. No project code
  runs and no packages are installed. Equal inputs share one observation.
  Every requested pin needs a matching result. Missing tools, timeouts,
  malformed output, skipped packages and incomplete comparisons mean
  UNAVAILABLE. New advisory IDs per normalized package and manifest block
  regardless of severity. Existing IDs are marked present or fixed.
  Update affected pins and rerun the gate. Python receipts live in
  `runner.python` with normalized findings and input digests, without
  raw logs. They consume no Snyk tests.
- **Base and head.** For each touched manifest, one vulnicide call scans the
  pinned base and the exact head. A manifest new on the branch has a head
  target only. Inputs are written from git objects into run-owned scratch
  directories holding only `package.json` and the lockfile, so the checkout is
  never touched. Both sides are scanned under the **base** `.snyk`
  (`policyPath`). The head `.snyk` is passed only to annotate branch
  suppressions (`annotatePolicyPath`) and is never placed in a target
  directory.
- **Verdict.** A high or critical head finding whose `(vulnId, package)` is
  absent from the base scan of the same manifest is introduced and makes the
  gate FAIL. Each introduced finding is a blocking finding with a stable id,
  `dependency-scan:<repo>/<manifest>:<vulnId>:<package>`, so a human
  findings-scoped waiver can name it. A head `.snyk` ignore doesn't clear a
  finding: it is shown as "suppressed on this branch" with its reason.
  Pre-existing base high and critical findings are listed as still present or
  fixed, and they never block.
- **UNAVAILABLE.** The gate is UNAVAILABLE, with its reason shown and never a
  PASS, when:
  - vulnicide is missing or older than 1.3.0;
  - vulnicide exits 2 (malformed request) or with another nonzero code;
  - the runner times out (each target is allowed 600 s);
  - the output isn't a valid schemaVersion 1 response, or has an unknown
    schemaVersion;
  - a target is reported unavailable (`not-installed`, `not-authenticated`,
    `quota-exceeded`, `network`, `unsupported`, `scanner-error`);
  - a declaration, lockfile or manifest problem from the list above applies;
  - an unexpected input-preparation or result-reading error occurs.

  Introduced findings from the same run are still listed. A dirty or moved
  checkout fails the gate as it does for other runner gates.
- **Reuse.** A fresh, complete scan is reused for under **24 hours** when all
  of these are byte-identical: each manifest's `package.json` and lockfile at
  base and head, the base and head `.snyk`, the declaration, `includeDev`, the
  remote URL, and the vulnicide and Snyk versions. The versions come from a
  zero-target probe request, which consumes no Snyk test. Policy
  `dependency-scan/3` rejects prior applicability and scan proof. It binds
  Bun source blob IDs, conversion version and projected lock digest per side,
  plus the pip-audit version, Python manifest
  paths, base presence and normalized pins on each side. A metadata edit
  can reuse those observations. The current result keeps its own commits
  and blob IDs and recomputes the verdict. Waivers stay candidate-specific.
  A reused result names
  the scan it reused and that scan's time, and records `testsConsumed: 0`.
  `forceRescan: true` always scans again. An UNAVAILABLE scan is never reused.
  The 24-hour limit applies only to reuse. A PASS stays current at acceptance
  for its exact candidate content and base and head commits.
- **Quota record.** Every result records `testsConsumed` and each target's
  `isPrivate`. Metrics count tests consumed, targets and private targets per
  result.
- **What people see.** The result, the `review.publish` PR summary, the PR
  description, the acceptance `MILESTONE` outcome row and a waiver's `observed`
  all carry the same compact record:
  - the outcome, with applicability or the declaration;
  - the scan time and reuse, and the tests consumed;
  - introduced findings, with branch suppressions marked;
  - pre-existing findings (present or fixed);
  - unsupported manifests and unavailable reasons.

  An npm FAIL names the next step: in the affected manifest directory, run
  `vulnicide deps build --target <dir>` and
  `vulnicide deps explain --target <dir>`, then use the remediate-vuln skill on
  the matching packet, then rerun `gate.execute ["dependency-scan"]`.
- **Known limitation.** When `SNYK_TOKEN` is set it is part of the runner
  environment identity (as an HMAC, never the value). Rotating or unsetting it
  makes an earlier result stale, so the gate has to be rerun.

### Round policy

Each review scope has a round counter: the slice PR candidate scope (`slice`),
the feature-final review (`feature-final`) or one planning document
(`planning:<artifact>`). One round is one paired review of one candidate revision
(one planning review of one document revision) in which a reviewer returned a
substantive result: a contract-valid verdict, whatever its outcome, including a
reviewer-reported UNAVAILABLE (see Round charging). A round in which no reviewer
returned one (every outcome `refused`, `provider-failed` or `verdict-rejected`
after the repair turn) is not counted; rounds recorded before this rule (#135)
replay as recorded, where only an all-`refused` round was not counted. Only consecutive reviews of one revision share a round: returning
to an earlier revision is a new round, so the counter never moves backwards, and
retained proof of an earlier revision is qualified under the scope's next round
(it cannot pass the round 6 hand-back). Planning regression history reads every
completed planning review of the scope, retries of one revision included.
For a historical assessment, use the severity band and regression baseline
of its original amendment period. Keep all charges in the cumulative budget.
Match old planning charges to requests by operation, repair link and retained
activity. A later request for the same document still spends an attempt.
Changing agent decision entries invalidates an earlier assessment for goal
approval without adding attempts to the document's slot.

A scope has a hard ceiling of **12 counted rounds** in every autonomy.
Restarting, switching autonomy or amending documents (including a new light
authorization) preserves spend. Resume the same repository and feature ID.
The active run excludes a second fresh run. Restore damaged review history
before resuming. Do not move unfinished work to another feature, branch or
store to reset its budget. A new feature ID denotes different work and needs
an explicit human scope decision. GateReeve does not infer equivalent work
between different features. Integration of every repository closes the slice. A human split or
redesign closes only the named scope and records the decision. Describe the
new work in the decision and update its requirements before reviewing it.
Retain earlier findings, but obtain new review evidence for the new scope.
Rounds executed before round-policy/1 are not counted.

Read `status.rounds.scopes` before starting repairs. Each row shows the
count, remaining rounds, attempts, band, pending permission and latest
continuation. Every scope includes recent completion and open blocking
counts. Missing evidence means unknown risk. At exhaustion the retained
journal yields the same handback on repeated reads. A clean authorized final
review can qualify normally. If blocked, preserve the branch, results and
open findings. Stop before further fixes or reviewer launches and present
the evidence and choices to stop, split or redesign. Goal workers record
`goal.park` under their delivery procedure. Stopping leaves the scope intact.
No cutoff grants a waiver, resolves findings, lowers rigor or authorizes a merge.

- Rounds 1-3: every in-scope finding with a failure scenario that is not low
  blocks (the reviewer's `blocking` flag).
- Rounds 4-5: only `high` findings and `medium` regressions of the previous fix
  block. A regression is a finding new in this round on a path (planning: a
  document) the previous round's fix changed; it keeps the status of the round
  that first raised it, even when re-reported, until it is resolved; a finding
  fixed and later reintroduced is judged afresh. A finding of a class a `fixed`
  claim swept (its `classId` equals a sweep record's `classId`, from a round no
  later than this one) is also a regression of the previous fix, whether it is
  new or an earlier finding still present, unless it is that record's own
  claimed finding (see Fix claims and sweep records). Peer reviews of one round are
  judged together: a finding counts as resolved only when no other reviewer of
  that round still marks it present or re-reports it as a finding (an ID an
  earlier report raised), so a disagreement keeps its regression status. Within
  a round each provider's latest report is its perspective, so a same-revision
  re-review (for example after a disputed claim) supersedes that provider's
  earlier report, and the round that first raised a finding can still close
  it; the next round's history carries the raising review and every later
  report that reopened or closed the finding, so a finding resolved and later
  reintroduced keeps being judged from its reintroduction. A round is the round policy's scope epoch (how many times the scope
  has closed), round and revision (`packet.roundPolicy` carries all of them),
  so two individual selection-tagged reviews of one revision are judged as one
  round. A planning round counted by an earlier version when its review failed
  at the provider keeps its documents as the next round's regression baseline
  (such a review is no longer counted; see Round charging). Reviewers
  receive `packet.roundPolicy` (scope, round, band and the previous fix's changed
  paths) and apply the band themselves. Other findings stop blocking and stay
  visible on the pair member (`demotedFindings`). The mechanical demotion only
  corrects a blocking flag the band no longer allows: a reviewer FAIL counts as
  PASS for the pair only when it rests on demoted findings alone, with every
  criterion, responsibility and coverage decision passing, complete coverage and
  a passing mandate; any failed row keeps the FAIL. Such a demoted peer FAIL is
  not newer blocking evidence against the other reviewer's PASS in the same
  round.
- Low never blocks in any round, including a low regression. Findings without a
  severity (earlier contracts) read as `unrated` and block exactly as before.
- Round 6 in supervised, mandated and delegated runs holds qualification
  for a human decision. The goal policy below applies before round 6 starts.
  Use `human.decide` with `kind: "review-rounds"`, `reviewScope`, the exact
  `prompt.subject` from the scope row, `choice` (`continue`, `split` or
  `redesign`) and the usual observed human authority, reason and consequences.
  The subject binds run, scope instance, current revision, boundary candidate
  when applicable, proposed revision at handback, target round and the live
  review evidence. All three choices expire when recovery withdraws the
  question. Read status again before answering a changed prompt. A continue
  settles a held result and authorizes **one next counted round**. Reapply
  policy immediately afterwards. Old broad decisions preserve historical
  qualification only. Rounds 11 and 12 each need separate human authority.
  No continue is available at 12. A human `run.continue` clears a park
  separately and grants no review round. Adjudication stays refused from 6.
  In a Warren-managed workload park without a PR and let the host ask.
- A pause for repairs precedes a proposal. After a human resumes the
  parked run, `review-repair` guides the worker through the authorized
  changes and verification. The resume event changes the prompt. It
  grants no review attempt. Once a proposed revision has its own
  handback, answer that new prompt. A held planning result can still
  require a qualification decision without any repair.
- When a goal boundary has stopped on a proposed revision, a scope prompt
  with `pair` offers one attempt by each selected reviewer. Refresh the
  subject after parking. Before answering, ensure all clients of this store
  support the [store upgrade](RUN-STORES.md#store). Explain that the first
  such approval permanently excludes clients without `pair-continuity/1`.
  A continue binds the candidate, reviewer selection, goal authority, latest
  park, evidence and agent-authored decisions. Except for the equivalent
  refresh below, changes invalidate
  unused permission. A pre-policy version 2 approval stays bound to its
  original evidence until replaced. Before approval,
  the live checkout, current implementation approval, passing verification,
  local receipts, code-health requirement and outstanding jobs are checked.
  The latest planning start in an open scope needs a matching publication
  or a terminal failure. For a failed final repair or nonrepairable launched
  attempt, the retained activity `OBSERVATION.terminalRepair` settles the
  start atomically. Otherwise look for `PLANNING_REVIEW_FAILED`. Either
  record retains the charge and grants no approval.
  An initial failed attempt may still be under repair. Wait for the result
  or resolve that planning scope within its budget. Once the pair is
  reserved, new planning reviews wait for its publication.
  Resolve missing evidence first. See [runner profiles](DELIVERY-EXECUTION.md#runner-profiles).
  To request new receipts despite a reusable PASS, supply top-level
  `forceVerification: true` with `gate.execute ["verification"]` and a new
  operation ID (CLI `evaluate verification --force-verification`). Replaying
  the original ID still reconnects.
- A new `prompt.pair` names the selected `verification` and discloses
  `refreshPolicy: equivalent-local-verification/2`. Before reservation, a
  sequence of equivalent local passes can retain that permission. Each
  appended result must be a current verification PASS with the identical
  retained input on the exact candidate, local alternative scope and equivalent
  receipts including output bytes except opt-in [TAP timing](DELIVERY-EXECUTION.md#runner-profiles). Timestamps and execution IDs may differ.
  Between passes, allow verification jobs, routine action, report and
  transition bookkeeping, and human clearance of the same park. Clearance
  may come before or after the rerun. Launch still requires an active goal. A new spec validation, planning assessment, other evidence,
  failure or abandoned job requires fresh consent. After reviewer preparation,
  admission checks the full sequence and agent decisions again before spending
  the pair. Status shows `verificationRefresh` and the
  reservation records `refresh` with the previous and selected proof and
  current evidence digest. Both reviewers must consume the selected proof.
- For changed verification, including a pre-policy version 2 grant, inspect
  `status.rounds.scopes[].prompt.pair.replaces`. It names the unused decision
  that a fresh human `review-rounds` continue will withdraw and replace in
  one `DECIDED` event. Use the new subject and record the actual instruction.
  This requires unchanged scope, candidate, round, revision, selection, goal
  authority, latest park and agent decisions. Retain the old event and counts.
  A changed non-evidence binding or a spent pair cannot use this procedure.
  If there is no replacement proposal, follow the current hold guidance.
- Supply a stable operation ID to `review.execute`. The start record spends
  both positions before either launch, even if no result is counted. No
  individual launch, automatic retry, format repair or reused report can
  fill a position. If publication was interrupted, reconnect with the same
  request and ID to publish both saved results. With missing results,
  preserve the evidence and stop for a scope decision. Until both reports
  are published, an earlier passing revision cannot qualify or establish
  convergence. While the pair is outstanding, GateReeve refuses extra
  independent assessments in that boundary scope. Ordinary verification
  stays available. A new result from outside the pair before either job
  starts prevents that launch. Normal acceptance checks still apply.
- Explicit `run.resume-current` first reconciles saved outcomes. For new local
  verification jobs only, a matching boot and process namespace, absent
  owner and no retained result permit audited abandonment. A new passing
  verification must start after that barrier. Unsupported hosts, legacy
  jobs, other boots and live owners remain pending. Upgrade every client
  first because this also commits the store marker. Resume also attempts
  publication of a reserved local pair with both matching finished jobs
  and the original request retained. No reviewer can launch on that path.
  Older pairs still require the original operation ID and input.
- Identical validated `review.select` requests retain the selected event.
  Provider recovery subjects remain valid through confirmation, action
  claim/release, transition and report bookkeeping. Other events invalidate
  the old subject. Unchanged slot, authority and proof are rechecked.
- For optional startup consent, present a named `prompt.startupOptions`
  question. Only on explicit approval use that option's subject instead of
  the ordinary continue subject. The resulting grant can authorize the
  existing one recovery attempt for that provider after a proven native
  spawn failure. No automatic recovery on timeouts, process exits, missing
  results, ambiguous starts or prior ordinary grants. A preauthorized
  option uses the retained request, with the same 1,800-second limit.
- Otherwise a published unavailable result may offer `providerRecovery`. Use its
  provider and subject for recovery. The scope prompt has a different
  subject for split or redesign. Get explicit
  human approval for that provider, revision and round before using
  `review.recover`. The retained report inputs must match except for a
  1,800-second timeout. A started job spends the extra attempt even on
  interruption. Keep the original result and use the new outcome in that
  same pair. The peer, round count, attempt budget and ceiling still apply.
  If recovery fails or no option exists, preserve the evidence and stop.
- Goal round continuation (`goal-round-continuation/1`, issue #230). In a goal
  run, round *r* of a scope with 6 ≤ *r* ≤ 10 (`GOAL_ROUND_CAP`) continues
  without the human while the review converges. A report's open blocking
  count is its non-low findings flagged `blocking` plus its `present`
  dispositions of earlier non-low blocking findings. Use journal publication order
  for each provider's latest report, including overlapping jobs. Pending
  jobs leave convergence unproven. Lost inputs or results can prevent
  qualification but never reopen a completed final round. For example, a boundary
  round is complete when at least two providers report and every latest
  report is PASS or FAIL, a planning round when its latest review is PASS or
  FAIL; a complete round's count is the sum over those reports. Before round
  *r* starts (`review.execute`, an individual `gate.execute`
  review or a planning review), with no human `review-rounds` decision for that
  round, GateReeve compares round *r*−1 with the latest complete round before
  it and records `ROUND_CONTINUATION` `{reviewScope, epoch, round, revision,
  outcome, kind, reason, policy: {id, cap, rule}, evidence: {compared}, autonomy}`:
  `continue` (`clear` when round *r*−1 has no open blocking findings,
  `converging` when its count is lower) or `hand-back` (`incomplete` when round
  *r*−1 is not complete, `no-baseline`, `not-converging` when the count did
  not go down, `cap` past round 10). A new record is appended only when the
  evaluation differs from the latest one for that round, and the latest
  governs. A `continue` covers exactly its round, and only while the run is at
  goal under the autonomy dial event it records; any autonomy change voids it.
  A `hand-back` refuses to start the round, so it uses no round. After an
  `incomplete` hand-back, re-review the round *r*−1 revision (prepare the same
  candidate content again if the source moved; it is the same round) and
  retry; park only if its reviews stay incomplete. For the other kinds the
  goal run parks; a human `review-rounds` decision is then accepted although
  round 6 has not started, and it covers only that round. `status.rounds`
  shows each scope's latest evaluation (`continuation`). Supervised, delegated
  and mandated runs keep the round-6 hand-back unchanged.

A round is counted (`ROUND_COUNTED`) when the first review of a new revision
returns a substantive result (a contract-valid verdict, whatever its
outcome; #135), on every entry path: `review.execute`, an individual
`gate.execute` review, or a planning review. A provider
error, timeout, or malformed or contract-invalid output still invalid after
the repair turn therefore uses no round. Rounds counted at review start by
earlier versions replay unchanged (see Round charging). A new revision past round 6 is
refused without the human decision, except that in a goal run a round from 6
to 10 also starts under the goal round continuation's `continue` for that
round and revision, and a goal run's round 6 itself does not start without
one. A review run under this policy records
`roundPolicy` in its input. Individual reviews without the recorded selection
cannot satisfy paired proof or establish convergence.

A second limit covers uncharged attempts, including retained starts from
earlier round-policy journals. Each
round number allows up to 12 boundary job starts across paired and individual
calls (two pairs including transient and repair turns), or two planning
requests each with its existing single repair. Admission is recorded before
launch. Changing revisions before a substantive result, interruption or
an uncertain provider failure leaves the attempt charged. Local discovery
failures occur before admission. For planning, a retained Codex catalog
rejection or invalid API key before inference can release the reservation.
Replay checks the original request, failed record and full event stream.
`status.rounds.scopes[].providerRejections` counts these failures separately.
Missing evidence, repairs, timeouts, mixed output and reviewer verdicts keep
their charges. A parked goal still requires the usual human continue instruction.
At round 12 only an
unfinished review of the same revision may recover within this limit, even
when the first attempt returned no verdict. A
completed FAIL ends launches just as a completed PASS does. Above 12 even
same-revision recovery is refused. Exact operation replay can still read
completed evidence.

Every execution input records `reviewContractVersion`. A result retained from an
earlier version keeps its recorded qualification on resume although the
evaluator rules changed since (spec AC11); within one version the rules
fingerprint must match exactly.

Planning reviews and light runs follow the same schedule; when a light run's
counter reaches 4, `status` advises raising rigor (advice only).

Runner configuration is `checks: [{repository,command,args,purpose,ciCheck?,timeoutMs?,replaces?}]`.
`replaces: [{repository?,command,args,reason}]` declares earlier check identities
the check replaces (the repository defaults to the check's own). Each declaration
becomes a `check-replacement` coverage claim in any review, spec or judge
assessment that consumes the verification; acceptance counts the replaced identity
as covered once that assessment passes the matching coverage decision, with no
extra round. A rejected replacement leaves the identity uncovered.
Fresh exact-head proof replaces history (#214, narrowed): when the accepted
Verification of a FEATURE or hosted-slice candidate in a hosted-CI repository
is a current passing `ci` Verification whose runs are on the exact heads of
exactly the candidate repositories, and it qualifies the scope the current
converged pair assessed (the CI qualification below), historical identities
and replacement coverage with no applicable evidence (for example after a host
PATH change) are not required. They stay retained and are listed on the
verification outcome as `supersededCoverage` (policy `fresh-exact-head-ci/1`);
this is not a waiver and not a reconciliation of the old coverage. A check
whose latest applicable Verification FAILED still blocks until it is re-run
or replaced.
No dependency directory, toolchain or external runtime-tree fingerprint is taken.
`externalRuntimeInputs` from older configurations is historical declaration only;
it creates no equivalence assurance. Declared controlled environment, runtime
metadata, source/configuration, actual command results and artifact integrity are
retained. Source and approved-document hashes remain authoritative for their own
purposes. A local check is an observation at execution time, never proof that
mutable installed dependencies or remote services remain unchanged.

For acceptance, the consumed Verification must include `configuration.validation`:
`{kind:"ci", runs:[{alias,repository,run,attempt,requiredChecks:[...]}]}` fetches
actual completed GitHub jobs for the exact candidate head. Executed, skipped and
failed jobs remain visible; the independent review assesses the declared required
scope. Missing/insufficient CI can use `{kind:"alternative",reason,scope}` with
actual local check receipts. This is a proposal until independently assessed.
A green badge alone is insufficient. Focused local loops do not require this
broad backstop until acceptance is requested. A CI run reporting no jobs is "no CI
checks" and leaves Verification UNAVAILABLE; it is never passing CI.

**CI after review convergence.** `candidate.prepare`, `review.execute` and
`alternative` Verification work on a head that exists only as a local commit.
During rounds, the Verification a round consumes needs at least one passing
runner receipt on the candidate tree (otherwise the review is not qualifying), plus
receipts for the focused tests of every changed source area and every affected
test suite; reviewers assess that coverage in the evidence dimension and report a
missing receipt as an evidence finding. For a `SLICE` under recorded local
slice delivery, complete convergence with independently assessed local receipts
and `slice.integrate`; do not push or record hosted CI merely for that slice.
For standalone hosted SLICE or final FEATURE delivery, after the scope converges,
push once and record a `ci` Verification for the exact head (`checks` may be
empty for a `ci` Verification); in a Warren-managed workload the agent never
pushes: it hands off and the host records that `ci` Verification (Delivery
procedures). A runner-role check, with no model call, qualifies it against the
converged reviews: the run is on the exact candidate head (a same-tree other
commit never qualifies); every CI job the converged reviews' consumed local
Verification planned in `validation.ciRequiredChecks` (assessed by the
reviewers during the rounds; a list applies to every selected repository, an
object names jobs per repository alias) is a passing required check of that
repository's run; every required check
passed, every other job of the run succeeded, was skipped or met the
[reviewed exception policy](DELIVERY-EXECUTION.md#reviewed-ci-jobs); and every local
receipt the reviews
consumed is covered, either because its `ciCheck` (else its `purpose`) is among
the run's passing required checks, or because the final Verification carries a
passing receipt of the same check on the identical tree. An uncovered receipt
fails the check by name. A local alternative Verification that declares the
plan records how qualification will cover each of its receipts in
`runner.validation.ciCoverage` (policy `ci-after-convergence/1`): `hostedJob`
lists the receipts a planned job covers, `unplannedJob` the receipts whose
`ciCheck` names a job the plan omits (covered only if the final run requires and
passes that job, or by a rerun), `sameTreeRerun` the receipts the final `ci`
Verification must rerun on the identical tree, and `codeHealth` the code-health
receipts. Plan a check that no hosted job can run (for example a
cross-repository contract or console check that needs a sibling checkout) with
no `ciCheck` and stable arguments, and rerun it in the final `ci` Verification.
Reviewers assess such a check itself; its absence from the hosted plan is not a
plan gap, because qualification enforces the rerun. A qualified CI Verification keeps the converged reviews
qualifying and reusable (`review.execute` reuses them; reuse reason
`ci-qualified`); `milestone.check` shows the result as `ciQualification` on the
verification outcome. A `ci` Verification for a different tree is rejected naming
both trees, and a different commit with the same tree is not the exact head.
Acceptance refuses a latest Verification that is local evidence the converged
reviews did not assess (rerunning the same checks on the same tree is the same
evidence). For hosted SLICE and final FEATURE scopes, a candidate repository
with hosted CI (workflows under `.github/workflows/` in its tree) is accepted
only on a passing `ci` Verification for the exact candidate head; local evidence
alone never suffices there. A local SLICE defers that requirement to the final
FEATURE boundary, retaining every applicable mandatory gate and independently
assessed local verification. A repository without hosted CI keeps the
independently assessed local alternative (interview D35). These acceptance rules apply once a pair member was reviewed under
the round policy; a pair retained from an earlier contract keeps its recorded
qualification (spec AC11). After a hosted CI failure, fix locally, run one paired delta review of
the fix (one round), then rerun hosted CI. The PreToolUse guard warns, without
denying, on `git push` to a topic branch while the current candidate's paired
review is not a qualifying PASS.

Every Verification result and runner record carries `provenance` (both rigors):
`agentRun` lists each agent-run command with outcome and receipt (index and
retained stdout/stderr), `hostedCi` lists each CI run observed on the exact head
with its jobs, `none` marks the absence of both, and `summary` states "no CI
checks" whenever no hosted job was observed. The summary is appended to the
result summary, and the verification outcome in `milestone.check`/`status`
includes the structured `provenance`.

The effective per-check limit is `check.timeoutMs ?? configuration.timeoutMs ??
600000` milliseconds. For example, `configuration.timeoutMs: 5400000` allows a
90-minute integration check. Limits must be integers from zero through
2147483647; an explicit zero disables the timer. Receipts record the effective
limit and distinguish an actual timeout from a nonzero exit or process/launch
failure. A timeout remains UNAVAILABLE and does not count as a completed check.

Declared execution context is checked before/after execution and on reuse.
Context comparison does not enumerate runtime trees or require a per-file cache.
Changed source, approved requirements, configuration, explicit validity or
consumed evidence still invalidates applicability. Preserve every executed
receipt when postflight fails. Never relabel past checks as fresh executions.

Request
real project build/lint/test/runtime checks; do not substitute `true` or a fabricated
receipt. Only results in a completed recorded job and its retained service
outcome can qualify. Passing runner results require successful receipts for all
declared checks; copied result objects cannot become consumed or delta proof.
The public provider receipt contract is `2.1.0` with `read-only/deny/isolated`
policy; old provider receipt requests are rejected. Release-observer messages
use their separate observation contract, not an old workflow interpreter.
Finalization checks bind the observed integration SHA. Publishing or
deploying needs separate explicit authority; a generic check request is not that
authority. The model chooses substantive checks appropriate to approved scope.

Independent configuration names `provider: codex|claude-code` and explicit
`model`, optionally `reasoningEffort`. Each boundary review uses a fresh context independent of implementation and its peer, and
consumes applicable Verification. Supplemental assessments are optional. Prior reports are context, not
instructions; claimed dispositions are labeled. Reviewers must find new
supported defects, verify affected fixes and cover interactions. Missing or
contradictory output is UNAVAILABLE, never PASS.

**Idle-stop inhibitor.** Reviewers wait on the model API for long quiet
stretches. On Linux, when `systemd-inhibit` is on `PATH` and grants the lock,
every reviewer process runs as `systemd-inhibit --what=idle --mode=block
--who=GateReeve --why="<provider> <role> review: <feature>"` (the reason is at
most 120 characters, single-line, and carries no prompt text or environment
values; every local user can read it with `systemd-inhibit --list`). The lock
belongs to the reviewer process and is released when it exits or crashes, so
idle-stop automation such as Fleet treats the host as busy while a review runs.
A refused lock, a missing `systemd-inhibit` or another platform launches the
reviewer exactly as before. Receipts record `isolation.idleInhibitor:
true|false`. The wrapped launch stays in the evaluator's process group, so an
interrupt or cancellation of the evaluator still ends the reviewer and releases
the lock. A timeout or the output limit sends SIGTERM and, two seconds later,
SIGKILL to the wrapper, the descendants recorded before the first signal and
any they started since; the SIGKILL fires even if the wrapper has already
closed, so a reviewer that ignores SIGTERM is still ended.

Frozen requirements, source manifests, inputs, results and receipts live in the
feature's run store. That store is outside every checkout, under the per-user
run-store root (issue #173, `RUN-STORES.md`). It is found from the workspace's
repository key and the feature ID, never from a file in the worktree. Git is
optional for those records. Source itself remains in Git, protected by owner/run-specific refs under
`refs/gatereeve/`; source files are not copied into the retained evidence store.
Candidate publication requires complete owned base/head/target pins and filtered
manifests. Exact commits establish provenance; equivalent filtered content can
still reuse qualifying evidence. Routine qualification checks identities and
object availability, trusting Git between substantive reads. Reviewer views verify
raw blob contents while streaming, then expose complete isolated source trees.

Path-recognized records are excluded before blob reads; ambiguous workflow JSON
has an 8 MiB classification bound and rejects above it with a specific diagnostic.
The retained metadata/evidence object's 64 MiB limit remains; there is no aggregate
source byte limit. Symlinks and gitlinks retain the existing non-following view
semantics. No checkout filters, archive substitutions or implicit source fetches
are used. Source Git must support `--no-lazy-fetch`; older unsupported Git fails
closed rather than silently fetching missing objects. Missing source blocks
affected proof and requires repair or fresh review.

Retain non-source referenced evidence, including failed specification validation
inputs and diagnostics. Lost failed-validation proof stays visible after later
success and blocks retention until restored. This refactor does not prune old
source-copy stores or change log retention. No automatic bundles or backups are
created. Deleting workspace data still requires scoped authorization.

Completion checks run with source pins intact. After durable completion, release
only the completed run's refs not needed by active jobs; independent active runs
own their own pins. Interrupted or conflicting cleanup stays pending and retries
on a later mutation. Status is read-only. Historical completion survives expected
pin release; missing retained non-source evidence is still reported. Later reuse
requires available source and active ownership, never an assumption that the old
refs survived. Current/4 does not qualify old source-copy proof: resume unchanged
planning with observed approvals and obtain fresh validation. Historical files
remain intact.

Equivalent qualifying input content permits reuse; bookkeeping and identical-tree
SHAs alone do not require reruns. Changed requirements, configuration, declared
environment assumptions or consumed proof require refresh. Unknown
relevance means wider proof. Qualified deltas retain earlier proof and explicitly
cover changed paths/interactions. Provider retries reconcile recorded jobs;
uncertain in-flight jobs do not automatically relaunch. Repository selections and
compatible gate sets have canonical identity independent of caller ordering.
The latest qualified review may reuse its own finding closures when explicit
claims, selected history, consumed proof and other inputs remain equivalent;
a later failure cannot be skipped to resurrect an older pass.

## Project release policy and completion

Before preparing a final FEATURE merge, the project operator chooses the
completion policy in `gatereeve-release.json` under the directory returned by
`git rev-parse --path-format=absolute --git-common-dir`. This file is shared by
worktrees in one clone. Provision it separately on each delivery host. Keep
write access with the trusted operator. The candidate and gate request cannot
choose a provider. Use one regular, non-symlink UTF-8 JSON file per repository,
up to 256 KiB. Only the keys shown for that mode are accepted.

```json
{"version":1,"repository":"example/app","branch":"main","mode":"integration-only"}
```

Use the GitHub owner/repository of the configured remote and the exact release
branch. GateReeve normalizes repository names to lowercase. The modes are

- `managed` uses the same fields as above. Only `trentbrown/gatereeve` supports
  this mode and it is mandatory there, including when the file is absent.
  Release Conductor still verifies the shared artifact, completed stage,
  inclusion of the integrated SHA and current provider facts. Existing
  `configuration.releaseArtifacts` selections continue to work.
- `integration-only` explicitly records verified integration as the project's
  entire release obligation. It makes no deployment claim.
- `external` additionally requires `publicKey` and `targets`. Use the verifier's
  Ed25519 public key as standard padded base64 of DER SubjectPublicKeyInfo.
  List 1–256 distinct, case-sensitive target names of 1–128 ASCII letters,
  digits, periods, hyphens or underscores, starting with a letter or digit.

```json
{"version":1,"repository":"example/app","branch":"main","mode":"external","publicKey":"<base64 DER public key>","targets":["host-a"]}
```

Other projects without a valid policy are blocked at `merge.prepare`. The
prepared action includes the resolved policy. Review it with the merge
authorization. If it changes, restore it or prepare and authorize a new action
before merging. No external deployment is expected at that point. A governed
merge pins its policy through completion. For a retry after policy drift,
prepare the same open PR again and explicitly authorize the new policy.
Recovery checks for an already completed merge before attempting another write.

External and integration-only projects must still contain the recorded
integration on the release branch. GateReeve reads the advertised branch tip
and checks ancestry locally when the tip advances. If the commit is missing
locally, fetch that branch and retry. A reset that loses the integration blocks
completion. A release exception is scoped to the current policy, verified
integration, latest release result, current Conductor facts and external
reading for each applicable project. A failed
target cannot inherit an exception for a missing reading, even if the failed
reading is later withdrawn. Changing policy cannot override an authorized merge.

### External verifier contract

The project's own verifier checks the running deployment independently of
GateReeve. It must establish the artifact built from the integrated commit,
verify its digest on every configured target, then sign the exact UTF-8 bytes
of a JSON object like the following (substitute real values).

```json
{
  "kind": "gatereeve/deployment/1",
  "repository": "example/app",
  "branch": "main",
  "integrationSha": "<full SHA from the integration record>",
  "artifact": "sha256:<64 lowercase hex digits>",
  "observedAt": 1790000000000,
  "status": "success",
  "targets": [
    {"name":"host-a","artifact":"sha256:<same 64 lowercase hex digits>","status":"success"}
  ]
}
```

Use the lowercase repository name. The observation time is integer Unix
milliseconds, strictly later than the integration receipt's observation time,
no later than the validating host clock and at most 15 minutes old. Synchronize
clocks. Each expected target must occur exactly once and match the successful
artifact. Keep the private signing key with the verifier. Atomically replace
`gatereeve-deployment.json` in the same Git common directory with this envelope,
using standard padded base64, the same file limits and no extra fields.

```json
{"payload":"<base64 of those exact bytes>","signature":"<base64 of their Ed25519 signature>"}
```

The verifier must withdraw or replace its snapshot when deployment state
changes. GateReeve trusts that mechanism and the local operator. It reads
signed snapshots and does not contact hosts itself. A change unknown to the
verifier can remain undetected within the freshness window.

### Recover an integrated run

Use a version with project policy support in the original workspace. Check
`status` for the current candidate and verified integration on the release
branch of each repository. Preserve existing approvals, integration records
and finalization proof. Older integrations without a policy pin can use the
operator's policy now. For external projects obtain a fresh signed reading of
the existing deployment. Do not merge or deploy again.

1. Run `gate.execute` with `{"gates":["release"]}`. Check for PASS and inspect
   the per-repository modes. If evidence was replaced or expired, use a fresh
   operation ID to collect the replacement. Reuse and final validation require
   unchanged current evidence.
2. Refresh missing finalization checks, decide follow-ups and run
   `gate.execute` with `{"gates":["retention"]}`. Keep the evidence local.
3. Run `milestone.check` with `{"name":"completion"}`. Resolve outstanding
   obligations before `milestone.pass` with the same name. If a snapshot
   changes or expires during this sequence, refresh the reading and repeat
   from step 1.

## Enforcement coverage

Protected merge and milestone adapters consult the core and deny unavailable
checks. Milestone checks bind the checked run and journal revision; a concurrent
state change requires a fresh check. Protected merge keeps the same candidate
and authority state through hosted waiting and the write, and its integration
observation cannot be attributed to a replacement candidate. Arbitrary shell writes
and GitHub actions outside these adapters are not claimed to be intercepted.

**Merge guard (best-effort).** Both packages configure a PreToolUse guard on
shell tool calls. It denies, with a reason:

- `gh pr merge` in any form, including `--auto`, `-R`/`--repo`, absolute or
  relative executable paths, environment prefixes and `sudo`/`env`/`command`/
  `exec`/`timeout`/`xargs` wrappers, and `gh alias set` for it;
- `gh api` calls to `repos/{owner}/{repo}/pulls/{n}/merge` with any method other
  than an explicit `GET`/`HEAD`, and GraphQL `mergePullRequest`/
  `enablePullRequestAutoMerge` mutations given inline;
- `git push` that would update a configured integration or release branch of any
  configured repository: explicit refspecs (`main`, `+main`, `HEAD:main`,
  `refs/heads/main`, `:main`, `--delete`), `--all`/`--mirror`, matching globs, and
  an implicit destination or `HEAD` while on that branch, and the matching
  refspec `:` or `+:` (it may update every protected branch). `--tags` with no
  other refspec pushes only tags and is allowed; with a protected refspec it is
  denied. An unconfigured Git workspace names no protected branch; the
  configuration `run.start` writes protects the default branch. Protection is
  read from the repository the push acts on (below).

It follows quoting, `&&`/`||`/`;`/`|`/`&`/newline chains (each command of a chain
is checked), subshells, `$(...)` (including heredoc bodies inside it), backticks,
`bash -c`/`sh -c`, `eval`, `env -S` and shell heredocs, and leaves quoted text
(for example a commit message mentioning `gh pr merge`) and unrelated commands
alone.

*Coverage list: the repository a push acts on.* This is what spec AC7/R10
require (amended 2026-11-17). The repository is the directory Git runs in or,
when set, the Git directory (`--git-dir` over a `GIT_DIR=` prefix; a `.git`
directory stands for its parent). A work tree (`--work-tree`, `GIT_WORK_TREE`)
selects only the checkout. The directory starts at the hook's directory and
follows, in order:

- literal `cd`/`pushd` commands earlier in a plain top-level sequence joined by
  `;`, `&&` or newlines. A `cd` is assumed to succeed, except that a command
  right after `cd … ||` runs where the shell was. A `cd` after `&&` may not run,
  so a later push (after `;`) is checked both where it would run with and
  without it. `cd` in a pipeline, in the background or behind a wrapper such as
  `env`/`sudo` changes nothing;
- `env -C`/`--chdir` and `sudo -D`/`--chdir` wrappers, then each
  `git -C dir`/`-Cdir`. These and a `GIT_DIR=` prefix carry into `bash -c`,
  `eval` and `env -S` scripts. `env -S` splits its string into arguments (not
  shell syntax) and appends the remaining ones. `env -u GIT_DIR`/`--unset`/`-i`,
  `exec -c`, and `sudo` (unless `-E`/`--preserve-env`) or `doas`, drop the
  prefix. Wrapper options are read as the wrappers read them (clustered short
  options, unique long-option abbreviations); `pushd -n` and `popd -n` only edit
  the directory stack.

A push is checked in every directory it could act on, and denied if any of them
protects its destination. One with more possible directories than the guard
tracks is denied. Where the guard cannot name the directory, it admits the push
rather than deny an unrelated one.

*Best-effort limits (outside AC7/R10).*

- Directory or environment changes inside subshells, conditionals, loops,
  `case`, brace groups, functions or `eval`. Inside a `( … )` subshell the plain
  sequence rules above are applied until it ends; elsewhere the change is not
  followed, and afterwards a push that does not name an absolute directory or
  Git directory is admitted.
- Shell-variable state across commands (`export`/assignments/`unset` of
  `GIT_DIR`) is not followed. After a `GIT_DIR` assignment, a push without its
  own `--git-dir` or prefix is admitted.
- `env -S` escape sequences beyond quotes, `\_`, `\n` and `\t` are not
  interpreted.
- An option of `env`, `sudo`, `doas`, `exec`, `cd`, `pushd` or `popd` that the
  guard does not model (including `sudo -i`/`--login` and a `sudo` chroot)
  makes the directory and `GIT_DIR` unknown; the push is admitted unless it
  names an absolute directory or Git directory after it.
- `sudo`/`doas` environment policy beyond the defaults above is not modelled.
- A `cd` target or `GIT_DIR` value built from variables, `~`, `CDPATH`, `cd -`,
  a directory-stack entry or `popd` is not resolved (the directory becomes
  unknown).
- Scripts, aliases defined outside `gh`, shell functions, `source`d files,
  earlier tool calls, variables naming commands, request bodies from files and
  other clients are not seen.
- Commands assembled from substitutions (for example `$(echo gh) pr merge`) and
  scripts fed to a shell on standard input (`echo 'gh pr merge 1' | bash`) are not
  recognized.
- A missing, unreadable or malformed workspace configuration names no protected
  branch, so push denial is off there (merge denial still applies).

GitHub branch protection is the real enforcement. Merges go through `merge.prepare` and
`merge.execute`; a recognized merge is denied even when the milestone is eligible,
because the shell command is not bound to the prepared action.

**Recovery entry points.** Every denial and every `status` recovery action or
message names only entry points present in the current installation: the bundled
`resources/protocol/plugin-adapter.js` (`node <adapter> --request-file
<request.json>`, or `node <adapter> status --cwd <dir>`), and the `gatereeve` CLI
only when it is found on `PATH`. An adapter inside a packaged desktop archive is
not offered. `status` reports what it found in `entryPoints` and gives each
action an `entryPoint` (`cli`, `adapter` or `none`) and, for the adapter, a
`request` skeleton.

**SessionStart** is guidance in both native packages. It reports run state from
`status` rather than prescribing the full workflow: with no run, the built-in
defaults and the up-front "full or light?" question; for a run, its rigor,
autonomy, phase and blockers and a pointer to the light-run procedure
(`resources/commands/light-run.md`) or the full workflow; for a delegated run,
also the delegation scope and hand-back triggers. It repeats `status`
`workspace.message`: with no run, that `run.start` writes the workspace
configuration (or that an existing one names another feature); for a run without
one, that delivery needs `workspace.configure`. If status cannot be read it emits a
short safe message with the defaults, the question and the run-start
configuration rule.

Manifest and handler-subprocess tests verify deny responses and routing to the
protected action. Actual native-host plugin activation, matcher dispatch and
interception remain unverified; the coverage matrix labels this explicitly. Do not add
per-commit gates. Desktop observes current proof and
provides commands; refreshing it never launches evaluators.

Hosted merge checks watch required checks first. If GitHub CLI reports the exact
empty-required-checks or no-checks diagnostic, the protected action queries and
watches all reported checks instead. An exact no-checks response from this
unfiltered query permits proceeding without hosted CI; the integration receipt
records `hostedChecks` as `required`, `reported` or `none` ("no CI checks", never
passing CI). Only the protected merge supplies that observation. Failed checks and
operational errors still block. This observes the currently reported check set,
not future checks, and does not bypass GitHub branch protection. The fallback
retains final source/target, gate and authority revalidation and PR-state cleanup.

When review, spec or Judge execution omits consumed references, the core selects the latest
applicable Verification result; a current FAIL still blocks. Explicit references
remain available for deliberate evidence selection. The CLI `read` command inspects
advertised result/artifact identities, and `evaluate --configuration` accepts full
runner assumptions without hand-authoring a protocol envelope.

Implementation authority pins approved design/spec commitments. Plan and issue
breakdown edits remain ordinary work; each approval still retains the plan/issue
bytes that were presented. Reconciliation rechecks the current plan, issue and
tracker coverage at the feature level before acceptance.

Runner execution uses the resolved controlled environment described in
[Delivery execution contract](DELIVERY-EXECUTION.md). Only effective inputs affect
applicability; incidental agent variables do not. Source-only reviews do not inherit
runner assumptions. Completed checks establish coverage obligations. Replacement
coverage is qualified by the existing independent acceptance review, preserving
prior failures. A renamed or narrower check cannot hide uncovered behavior.

Relevant open findings are included automatically. `history` can add affected
closed findings and `claims` names asserted fixes and rebuttals; PASS requires supported
dispositions for open/claimed findings. The CLI accepts `--claims`,
`--message-id` and `--conversation-id` for these optional inputs.

#### Fix claims and sweep records

Each claim is `{findingId, claim, disposition, sweep?}` (at most 128). The
`disposition` is `fixed` (the implementer changed code to fix the finding) or
`disputed` (a rebuttal: not a defect, or intentionally unchanged). A `fixed`
claim must carry a sweep record and a `disputed` claim must not:

```json
{"findingId":"codex/R-1","claim":"Both readers now use parseRound.","disposition":"fixed",
 "sweep":{"class":"Round numbers parsed ad hoc","search":"rg -n 'round' src/","sites":[{"path":"app/src/a.js","line":12},{"path":"app/src/b.js","line":40}],
  "fix":"parseRound in app/src/round.js is the single source","test":"round.test.js covers every reader","dependents":"status and publish read rounds; both tests pass"}}
```

All six sweep fields are required: `class`, `search`, `fix`, `test` and
`dependents` are nonempty text of at most 4096 characters, and `sites` lists 1
to 256 `{path, line}` entries (path at most 1024 characters, line a positive
integer). One site with the search that proved it is valid. Unknown keys are
refused. `gate.execute` and `review.execute` refuse an invalid claim before any
reviewer starts, naming the field (for example `claims[0].sweep.search`), and
record nothing. GateReeve checks presence and shape only; reviewers verify truth.

A boundary review's canonical input carries `sweepRecords: {format: "sweep-record/1",
guide, records}` whenever records exist: the records of this execution's
retained `fixed` claims plus those in the inputs of earlier boundary reviews of
revisions in the same open review scope. Each record has `findingId`, `classId`
(from the claimed finding in retained history), `round` (the round that received
the claim; null outside the round policy) and the six sweep fields. Records with
equal content are carried once; a finding claimed fixed again in a later round
keeps both records. An amendment preserves the sweep records. Once the
scope closes (slice integration, split or redesign), they no longer apply to a later scope of the
same name that reviews the same revision (its epoch differs). The guide tells reviewers to verify
each record, to report a missed site with the record's `classId`, and that such
a finding is a regression of the previous fix (see Round policy). GateReeve never
changes a reviewer's `blocking` flag; the regression status applies when the pair
is qualified.

#### Prompt size and repair evidence

The display limit is 524,288 JavaScript string characters measured on the
formatted request, including instructions, schema and evidence metadata.
An existing fit keeps the original presentation and history selection.
If indexing prior reports alone is insufficient, the sealed reviewer view
includes the complete original `claims` and `sweepRecords` in read-only
`history/repairs.json`. A missing set of sweep records is represented by
`null`. The `review-repairs/1` inventory gives the file, canonical digest,
record count and claim count. It appears in `sweepRecords`, or in `claims`
for a file containing only disputed claims.

In the compact view, a site groups successive entries for one path into a
`lines` array in the original order, including repetitions. A current record
can name its exact sweep by zero-based `claimIndex`. If that still exceeds
the bound, the request points directly to the file. Read the originals and
verify every record under the original guide. Review duties, coverage,
dispositions, self-validation and evidence identity are unchanged.
An unreadable required file precludes a passing assessment.

Before reserving a new pair, GateReeve checks the fit for both initial
requests on their common baseline. An invalid provider-specific input such
as a delta prior from the other provider rejects the entire request at this
stage. Neither peer starts. Correct the input before resubmitting. Ordinary
packet-assembly contract refusals still produce per-peer results. Sizing
does not persist provisional full gate inputs. A recovery must fit before the extra
job starts. A size refusal reports the measured length and limit. Check
large planning and verification inputs. Keep the required evidence intact.
A size refusal grants no retry or change in scope. For an existing reserved
pair inspect the current recovery options before taking further action.

Git symlinks are captured as target text and gitlinks as pinned-commit metadata;
neither is followed during capture or exposed as a live symlink. Recognized
lifecycle records must use regular non-executable files; executable, symlink or
Gitlink lifecycle records fail capture instead of leaking history or hiding code. Reviewers see
the entry kinds and must assess separately selected submodule contents or state
coverage limits. Canonical requirement/store symlinks remain rejected.

Resume of an unsupported active contract or damaged journal publishes an
immutable successor activation pointing to a fresh run, retaining the original
pointer and journal bytes. It grants no authority from unqualified historical
state. Packet inventory is regenerated whenever applicable results change.

Closed findings with changed or uncertain applicability are supplied automatically.
The evaluator identifies affected closures and provides their dispositions;
`historyAssessment.carryForwardReason` can justify carrying the remainder as a
batch, without enumerating unaffected IDs again. No relevance assertion from the
implementer substitutes for this independent assessment. Historical reports from
unselected repositories are rejected before export; expand the explicitly declared
scope when that prior proof is needed.

Reviewer verdicts separate substance from bookkeeping. GateReeve computes, from
the supplied history, the earlier findings that need a disposition and gives
them to each reviewer as `dispositionsRequired` (reason `open`, `claimed` or
`reconsider`). The structured-output schema is built per request: dispositions
and `historyAssessment.affected` enumerate the finding IDs that request
disclosed. In `historyAssessment.affected`, an ID disclosed anywhere in the
supplied history (including inside an earlier UNAVAILABLE result) that is not
required, and repeated IDs, are dropped and recorded under `normalized`. A
disposition for a disclosed ID that is not required is kept as given.

GateReeve corrects a verdict automatically only where the answer follows from
the verdict itself, and records each correction under `normalized` with its
`rule` (and `field`, `id`, `original` where they apply). On a new verdict:

| Rule | Correction |
| --- | --- |
| `prose-unwrapped` | The review-gate output was not JSON as a whole but held exactly one balanced JSON object, which is used. None or several stay malformed JSON. Recorded on every result of the execution. Planning reviews and analysis, which cannot record it, parse as before |
| `unknown-property` | A property the verdict schema does not define, at any level of a verdict or in the `{verdicts}` envelope, is removed before validation (`field` is its path) |
| `pass-with-blocking-finding` | A PASS reporting a blocking finding that is not low, or marking an earlier blocking finding `present`, is recorded as FAIL (`original.outcome` PASS) |
| `present-non-blocking` | On a PASS, a required (claimed) earlier finding that does not block (`blocking: false`, or low) carries `present` |
| `disposition-not-disclosed` | A consolidated-review disposition naming an ID disclosed nowhere (supplied history, claims or the verdict's own findings) is dropped |
| `claim-not-retained` | An implementer claim naming a finding no retained review reports is dropped before the reviewer starts, recorded on every result of the execution; the reviewer runs without it |
| `peer-not-assessed` | On a selection-tagged review PASS, an open or claimed earlier finding that the other provider of the selection raised (by its recorded `findingProvenance`) and that the verdict gives no disposition row is recorded with a GateReeve-authored `not-assessed` disposition. `not-assessed` is not in the reviewer schema and closes nothing: the finding stays open in every ledger and the member stays unreconciled for it until it is disposed |
| `low-never-blocks`, `low-only-fail`, `duplicate-disposition`, `duplicate-affected`, `affected-not-required`, `affected-not-disclosed` | As described below and above |

Anything that changes meaning goes back to the reviewer through the repair turn
with the exact field path, and is never guessed: a missing or invalid required
field (for example `review.findings[0].blocking is required`), a missing
supported disposition for an open or claimed finding on a PASS (except a
peer's finding with no row at all, recorded `not-assessed` above), an open finding
carried as `unaffected` (`dispositions[i]`), a PASS with a criterion that is not
PASS (`criteria[i]`), a duplicate disposition with a different status, and an
ID disclosed nowhere in an assessed `historyAssessment.affected` list. Every
UNAVAILABLE result the verdict contract rejected records a stable
`rejectionRule` (for example `schema-required`, `missing-disposition`,
`open-carried-unaffected`, `repair-substance`, `malformed-json`). The metrics
projection stores one `verdict-normalization` observation per rule per result
with its `count`, and one `verdict-rejection` observation per rejected result,
carrying only the rule and count.

Every finding carries `severity` (`high`, `medium` or `low`, defined by its
`failureScenario`), a `classId` and a one-line `classStatement`. Reviewers judge
likelihood before consequence: a scenario is realistic when it arises in ordinary
use within the handled conditions, with no one acting unusually; one that needs two or more independent uncommon conditions at
once is low whatever its consequence, and the failure scenario names those
conditions. The stated failure model is the `Failure model` section of the
requirement basis (`spec.md`, or `brief.md` in a light run): a finding whose
trigger lies outside its handled conditions is low, a failure of its own
detect-and-refuse behaviour is in the model, and without the section nothing is
low merely for lying outside a model. Planning reviewers apply the same rules and
also judge whether a stated model has an obvious gap. These are reviewer
instructions; GateReeve does not re-rate findings. Low findings
never block; a low finding marked blocking is recorded non-blocking under
`normalized`. A historical finding still present but now rated low takes the
`present-low` disposition, which no longer blocks. Findings retained from
earlier contracts read as `unrated` and block exactly as recorded. A FAIL with
no blocking finding other than low ones (non-blocking findings of any severity
may accompany them) is recorded as PASS (`normalized` rule `low-only-fail`)
only when every criterion, responsibility and coverage decision already passes,
coverage is complete, the mandate passes or is not assessed, and the verdict
then satisfies every PASS check. Otherwise the reviewer's FAIL stands and is
never rewritten over another failure; a FAIL left without a material finding
still needs reviewer clarification before adjudication. When paired
reviewers rate one class differently, the pair records the higher rating
(`severities` on the boundary review).

A reviewer contract error triggers exactly one automatic format-repair turn
with the same reviewer, for either provider, given the validation error. The
repair is judged by substance identity: outcome, mandate assessment, findings with
severity and evidence, criterion outcomes, coverage completeness and
limitations, coverage decisions, dispositions and responsibility outcomes. Text
that depends on a repaired field may change, and a field the original omitted
may be supplied, including a disposition for an ID the original omitted; a
stated disposition keeps its status. A repair may return FAIL where the
original said PASS only when the verdict itself shows the blocking finding: the
original reported it, or a disposition the repair supplied marks an earlier
blocking finding `present`. A repair that still fails or changes substance is
UNAVAILABLE.
**Self-validation (issue #142).** A reviewer can check its verdict against
this contract before it answers. For an adapter that declares the capability
(both local adapters do), GateReeve writes the check's context (gates,
candidate criteria and source paths, delta paths, history results, claims,
closures to reconsider, coverage claims, mandate, repair original, provider
and selection) to `validation/context.json` in the reviewer view before it is
sealed, sets `packet.selfValidation`, and gives the adapter the launch of a
stdio MCP server, `protocol/current/verdict-check-server.js`, with one tool,
`validate_verdict` (annotated read-only, idempotent, closed world). The tool
runs `checkReviewOutput`, the same function the execution records with
(`checkReviewVerdicts`), and reports per gate whether the verdict is valid,
the first contract error with its field path (the text a repair turn would
receive), the outcome GateReeve would record and the correction rules it
would record; an envelope error is reported once. It never changes the
verdict. The server is launched under Node's permission model
(`--permission`, read access only to the protocol resources and its context
file; no write, child-process, worker, addon or WASI permission), so a write
or spawn would be refused at runtime; it opens no network connection and
answers only on standard output. Under Electron's Node mode, which takes no
permission flags, the launch sets only `ELECTRON_RUN_AS_NODE` (the desktop
does not run reviews). The Claude Code adapter keeps `--restricted`,
`--strict-mcp-config` and `--tools Read,Glob,Grep`; its `--mcp-config` names
only this server, and `mcp__gatereeve__validate_verdict` joins the stage
agent's tools and `--allowedTools`. The Codex adapter keeps
`--sandbox read-only` and adds only `mcp_servers.gatereeve` (its command,
arguments and environment, which turns the server's metrics off). Receipts record
`isolation.selfValidation`. Other adapters run exactly as before, and the
recorded verdict is still checked and repaired as above.

Repair turns share the round's baseline and are not rounds. Every UNAVAILABLE
result carries one `unavailableReason`: `contract`, `malformed-json`,
`provider-error`, `timeout`, `missing-evidence` or `other`.

### Paired review outcomes

`review.execute` checks its preconditions once before the round starts. Without a
current passing verification of the candidate (none, or the latest current one is
FAIL or UNAVAILABLE) it refuses with error code `VERIFICATION_REQUIRED`, naming the
order `candidate.prepare` → `gate.execute ["verification"]` → `review.execute`.
The refusal appends no event, starts no reviewer and counts no round, so the same
`operationId` can be retried after verification. An individual
`gate.execute ["review"]` refuses the same way.

Each `BOUNDARY_REVIEWED` outcome row has one `status`, and every row that is not
`completed` carries a `reason`:

| Status | Meaning |
| --- | --- |
| `completed` | The reviewer returned a validated PASS or FAIL |
| `refused` | This execution launched no reviewer process: a precondition stopped it before the provider started (for example planning lint or adapter preparation before spawn), an earlier execution of the job is uncertain or already claimed, or a retained result for unchanged inputs was reused (`reused: true`, with its `results`) |
| `provider-failed` | The provider failed (`provider-error`, `timeout`, `other`), or the execution failed after the reviewer launched |
| `verdict-rejected` | The verdict failed the contract, JSON or schema (`contract`, `malformed-json`) |
| `could-not-assess` | The reviewer itself returned UNAVAILABLE (`missing-evidence`) |

Each row lists its `attempts` in order, one per execution: `kind`
(`initial`, `transient-retry` or `repair`), `status`, `results`, the
provider `tokens` and the execution's `durationMs`. An attempt that launched
nothing or reused a retained result has null usage and duration; unknown
usage is null, never zero. Each review execution receipt records its
`attempt`, and the metrics projection stores every review result's `attempt`,
`durationMs` and `tokens` on its result observation (not on its finding or
disposition rows), so repair turns and retries are attributed.

A row describes the reviewer across its attempts in the round (first attempt,
transient retry, repair turn): it is `refused` only when no attempt launched a
reviewer, and otherwise follows the latest attempt that did. The local adapters
report the reviewer process spawn, so a failure before spawn is a refusal; behind
an idle-inhibitor wrapper the reviewer reports its own start through a stderr
marker, confirmed by reviewer output or by an exit that is not an exec failure
(126 or 127), so neither the wrapper's spawn nor a failed exec is a launch. For another adapter,
invoking its stage is the launch. A round whose
outcomes are all `refused` is not counted, and a round recorded with
`roundCharge: "substantive"` is counted only when some row is `completed` or
`could-not-assess` (see Round charging). A provider-failure result records
`providerFailure: {category}`; a `transient-service-failure` is retried once
automatically under its own operation identity on the round baseline, and is not
a new round. Rejections name the offending field path or finding/claim ID.
Events recorded before these statuses keep their `completed`/`unavailable` values
and count exactly as before.

### Review progress and retained activity

While a reviewer runs, its standard output is appended as it arrives to
`progress/<job>.<provider>.jsonl` in the run store (a planning review uses its
operation ID as the job). The file starts with a
`gatereeve.progress/1` header line naming the job, provider, model, stage and
start time. It holds the provider's stdout unchanged, then an `exited` line
when the provider process ends, and a trailer line with the final outcome. A
GateReeve line always starts on its own line. When a review starts, finished
progress files whose trailer is older than 24 hours are removed. The progress
folder is scratch for the human: nothing reads it for proof, retention never
depends on it, and it is never part of a reviewer's view or packet. Claude Code
reviewers run with `--output-format stream-json --verbose`; the verdict, context
ID, usage and cost come from the stream's last `type: result` event, and a
stream without one is malformed output.

`review.progress` (CLI `gatereeve review watch [--job <id>] [--follow]
[--json]`) lists review jobs the journal records as started and attempts with
a complete progress header. An empty or incomplete file alone does not establish
an attempt. Without `job` it lists the attempts not yet in a final
state, or else the newest launch (attempts started within 60 seconds of the
newest). Each row gives provider, model, elapsed time, files read (Claude:
distinct `Read` paths; Codex: commands run), the last tool call (at most 120
characters), tokens when the stream reports them, and a state: `starting`,
`running`, `self-validating`, `finished, validating`, `done: <outcome>` or
`progress unavailable` (a journal job whose outcome is recorded but whose
progress file is missing or has no trailer). An incomplete last line is ignored;
non-JSON and unknown lines are counted and change nothing. `--follow` redraws
every 2 seconds until every listed attempt is in a final state.

Every launched review attempt (initial, repair, delta, boundary, individual or
planning; whatever its ending) retains a `review-activity/1` JSON object. It
references, as content-addressed objects in `objects/`, the exact prompt the
adapter wrote to the provider's standard input, the instructions, the input
packet, the output schema and the raw stdout stream, plus the adapter receipt
and output when the attempt got that far. It also records the provider, stage
and byte counts. A review result or planning-review record references it from
its `activity` field, never from `artifacts`, so it is never copied into a later
reviewer's evidence. A planning review that fails after launch still fails as
before and writes no `PLANNING_REVIEWED` event, so planning rounds and
delegated decisions read as before; its activity is referenced from a
`planning-review` record marked `failedAttempt: true` (outcome UNAVAILABLE),
linked from the journal by an `artifact` observation. An attempt refused before launch retains no activity. Records
written before this change have no `activity` and read, qualify and count as
before. `read` kind `activity` rebuilds a review from the database and `objects/`
alone: it returns the retained prompt, instructions, input, schema, output and
stream, the stream's JSON lines as `events` and its other non-empty lines as
`unparsed`, and checks the receipt's instruction, input and output digests. A
missing or corrupt object fails naming it. The provider output limit is 64 MiB
per attempt (stdout and stderr together), the run store's object limit; output
up to the limit is kept. A failed provider run's category is read from stderr
and the stream's error and result events only, never from tool calls or the
text the reviewer read.

### Run stores (issue #173)

A run store is never committed: it lives outside every checkout, under
`GATEREEVE_RUN_STORE_ROOT`, or else `~/.local/share/gatereeve/run-stores`, on
every OS. `RUN-STORES.md` is the full on-disk contract.

- **Resolution.** A store is named by the SHA-256 of the workspace's repository
  key (its normalized remote URL) and the feature ID. Worktrees of one checkout
  on one host therefore share a feature's store and current run. Hosts never
  share a store.
- **Creation.** `run.start` and a fresh `run.resume-current` create the store,
  staged, with its `origin.json`. Nothing is written under the worktree's
  `.gatereeve-current/`. A write never creates a missing store.
- **Migration.** A store written before this change, in
  `docs/issues/<featureId>/.gatereeve-current/`, is read in place by `status`,
  `read` and `review.progress`. The first write, or `gatereeve store migrate`,
  moves it to the root: by rename, or by a verified copy across devices. Its
  tracked `.gitignore` stays. An old store whose key the root already holds is
  a conflict: writes from that worktree are refused, and nothing is merged.
- **Status.** `status` reports
  `runStore: {root, storeKey, directory, location: "root" | "legacy" | null, conflict}`.
- **Cleanup.** `gatereeve store sweep` removes a store only with a current
  harvest receipt, with the human's per-store confirmation, and once its run is
  complete or it has been idle for 30 days.

### Complete review packets

A full-rigor review packet carries the documents the pinned `spec.md`
incorporates by reference (issue #142). The global Definition of Done is
`protocol/DEFINITION-OF-DONE.md`, shipped with the protocol; a spec containing
the phrase "global Definition of Done" (any case or whitespace; the spec
template's sentence) incorporates it. Relative Markdown links in `spec.md`
to feature-home files the packet does not already carry are incorporated
too. Each document is captured into the execution input (`incorporated`, also
part of the reuse comparison) and written to `incorporated/gatereeve/` or
`incorporated/feature/<path>` in the reviewer view; `packet.incorporated`
lists them. A link that cannot be included (missing, outside the feature
home, a hidden or workflow-record path, not a regular file, over 256 KiB, or
past 16 documents) is a non-blocking note there. External links are never
fetched. Reviewers treat a missing document as a note, not by itself a reason
for UNAVAILABLE, and fail a selected criterion that cannot be judged without
it.

A rubric row whose criterion text starts with `After merge:` is checked only
after merge (release, deployment or live acceptance). `candidate.prepare`
refuses to select it, and a FEATURE candidate covers every row that is not so
marked. The packet lists such rows in `afterMergeCriteria`, and reviewers do
not score them or report them as limitations, findings or UNAVAILABLE.
Completion does not assess them; the planning parser is unchanged.

Missing historical evidence is recorded in `historyGaps` and shown in status and
desktop. It never qualifies proof. Fresh full evidence can replace its current
role without recreating lost bytes; available old finding facts are labeled as
context only, with lost provenance visible. A fresh execution records the gaps
it observed in its immutable input. Current qualified references still require
complete integrity. Provider failures expose structured causes and remedies,
not raw provider stdout/stderr.

### Follow-up records

A follow-up tracks a finding that did not block, or a pre-existing condition a
gate reported, to a recorded decision before Completion (issue #148). Format
`follow-up/1`; the record extends the fix-claim vocabulary (`findingId`,
`classId`, `class`):

```json
{"format":"follow-up/1","id":"fu-<12 hex of sha256(dedupKey)>","dedupKey":"review:<result hash>:<finding id>","repository":"app",
 "origin":{"kind":"review","result":"<hash>","findingId":"codex/F3","provider":"codex","model":"…","reviewScope":"slice","round":4},
 "finding":{"findingId":"codex/F3","classId":"…","class":"<classStatement>","criterion":"R2","path":"app/src/x.js","severity":"medium","failureScenario":"…"},
 "reason":"low|reviewer-non-blocking|demoted|pre-existing","status":"undecided|accepted-risk|new-work|rejected|fixed","decision":null}
```

- **Review follow-ups** are derived on read from the run's retained `review`
  results; nothing is written on the reviewer path. Reviewers reuse local
  finding IDs for different defects across rounds, so an ID alone is not a
  finding (issues #243, #244): a raise continues an earlier finding only when
  the same report gives that ID a `present` or `present-low` disposition and
  the `classId` and `path` match (each compared when both findings carry it).
  Every other raise, including one in a report that resolves the ID or gives
  it no disposition, is its own finding with that report as origin. A
  disposition targets the latest finding with that ID raised by a report in
  the disposing report's supplied `history`, or, when none of them raised it,
  the latest raised before it. A `present-low` disposition with no re-raise
  of its own keeps its target open as a low, non-blocking follow-up. Each
  derived record lists the `reports` that raised it. A finding with a
  severity is a follow-up when its latest report did not block under the
  raise-time rule (the round schedule with that report's round, regression
  paths and sweep records; the metrics projection uses the same rule). The
  first raising result is the origin; `reason` is `low` for a low finding,
  else `reviewer-non-blocking` when the reviewer's flag is false, else
  `demoted`. Its repository is the configured alias its path starts with,
  else the raising candidate's first repository. Rounds are judged as in
  qualification: a `resolved` disposition with no perspective of that round
  still marking it present (or continuing it as above) makes the follow-up
  `fixed`; `unsupported` changes nothing; a later `present` or continuation
  reopens it as `undecided`, and decisions recorded before the reopening no
  longer count. Findings without a severity (earlier contracts) are never
  follow-ups.
- **Not waivers.** A finding whose latest report blocked is never a
  follow-up, whatever closed it: a waiver records how a gate was closed, an
  adjudication records accepted residual risk on blocking findings, and a
  follow-up records a decision on a finding that never (or no longer)
  blocked.
- **Non-review origins** call `recordFollowUps(core, {origin: {kind}, findings})`
  (`follow-ups.js`), which appends one `FOLLOW_UP_RECORDED` event per new
  dedup key and returns each input finding's ID in order. Origin
  `dependency-scan` takes findings of exactly `repository` (configured
  alias), `manifest`, `vulnId`, `package`, `version`, `severity`
  (`low|medium|high|critical`) and `title`; the dedup key is
  `dependency-scan:<repository>:<manifest>:<vulnId>:<package>@<version>`, and
  the record's origin carries those fields with `preExisting: true`. The same
  key twice in one run is one record; across runs the filed issue's marker
  deduplicates.
- **Decisions** (`followup.decide`): a later `human-confirmed` decision
  supersedes earlier ones; a `policy-default` decision applies only to
  `undecided` records without a current human decision and lists the rest as
  skipped. The defaults: low `accept-risk`; medium `new-work`; a
  `preExisting` record `new-work` at every severity; a review high has no
  default. The agent may record `policy-default` alone under `mandated` or
  `goal` autonomy; otherwise it must cite the human's "accept the defaults"
  answer in `authority.instruction` and `authority.context`. It is never
  reported as human-confirmed; `status.followUps.defaults` lists every
  current one.
- **New work.** Before writing, every `new-work` decision of the call files
  through `gh` in the follow-up's repository: it reuses an open issue whose
  body carries `gatereeve-follow-up:<sha256 of dedupKey>`, else creates one
  with that marker. One failed call records nothing for the whole decision;
  a retry reuses the issues already created. Issue text uses
  repository-relative fields only, and its free text has absolute and home
  paths, the workspace root, feature home and repository paths replaced by
  `<path>` and the host name, run ID, workspace folder name (unless it is
  the repository's own name), other repository aliases and the repository's
  `followUpRedactions` workspace setting replaced by `<redacted>`. A
  repository without a GitHub remote records `{kind: "seed"}`.
- **Enforcement.** `milestone.check completion` reports undecided and
  unavailable follow-ups; `merge` reports an undecided non-`preExisting`
  high (`open high follow-up`) when the candidate targets the release branch
  (a FEATURE candidate, or integration equal to release). Under goal
  autonomy `goal.terminal` is not `ready-pr` while a follow-up is undecided,
  and an undecided high asks for `goal.park` (without `pr` in a
  Warren-managed workload). In hosted delivery the agent applies the policy
  defaults before publishing the ready summary; in a Warren-managed workload
  the host applies them during finalization. Follow-up events make a
  published ready record stale. Light runs follow the same rules.
- **Surfaces.** `status.followUps` (records, counts, undecided, open highs,
  defaults, next step); the `review.publish` summary lists every follow-up
  with its status, authority kind and issue link; `follow-ups.md` is
  committed with the feature documents. Both public surfaces apply the
  issue-text redaction to every record's free text, carry no feature ID, and
  report unreadable review records as a count with the list marked
  incomplete, never as "none". A filed issue appears as `#N` in the PR
  summary of its own repository and as its URL elsewhere (always in
  `follow-ups.md`, where `#N` does not link), unless the URL contains a
  `followUpRedactions` name, when it reads `issue N (repository name
  withheld)` (no `#`, which GitHub would link in the wrong repository); `follow-ups.md` is
  regenerated by every decision and by `followup.render` (a failed
  regeneration is reported in the result, never undoes the decision). A
  decision changes the published summary, so publish again before asking for
  merge authorization. The Completion
  `MILESTONE` record retains the final list. A run started by this version
  records `STARTED.followUps: 1`, which the metrics projection reads
  (PERFORMANCE.md).

## Source and retained-record classification

The canonical feature home and `docs/issues/<feature>/` reserve lifecycle Markdown,
journals, current retained objects and recognized report artifacts as record data.
Review/advisory/verification directories can retain narrative logs and captures; JSON
requires a recognized typed workflow envelope. This classification keeps history
out of base/head/target exports and permits untracked record continuation. It grants
no passage or evidence validity: current proof still needs validated retained references.
Arbitrary executable files, configuration and unknown/malformed JSON remain application
source, including beneath record-looking directories.
In the current feature's own folder (issue #236), Markdown is reserved only
when it is a workflow record: a lifecycle document (`interview.md`,
`design.md`, `spec.md`, `plan.md`, `issues.md`, `tracker.md`, `scratchpad.md`,
`decisions.md`, `completion-report.md`, `brief.md`), `follow-ups.md`, a
recognized report (including `pattern-status.md` and
`learning-recommendations.md`), or a file under `.gatereeve-current/` or a
review/advisory/verification/evidence area. Any other Markdown file there
(a report, an evidence note) is a deliverable and application source: it is
in the reviewed candidate, its changes make a new revision (a new round, no
reuse of Verification), and an uncommitted one is dirty source whose refusal
names it. Other features' folders keep all their Markdown as history. A
candidate prepared under the earlier classification whose feature folder held
such a file fails its pinned-manifest check; prepare a fresh candidate. Executable file modes and Git
symlinks are never silently classified as narrative evidence.

For a merge candidate, `base` preserves the original cumulative feature review range.
`target` separately pins the proposed integration/release tip (default: `base`). Its
retained bytes enter the review input, applicability identity and delta changed-path
coverage. A target change needs refreshed interaction proof. Merge preparation rejects
a live target different from this assessed pin; human authorization and execution bind
the exact current target commit as well as the reviewed source and method.

Combined decisions retain a pending instruction before validation/continuation work.
Pending records grant no requested action; status exposes them and an identical retry
reconciles one completed decision. Failed spec and reconciliation checks retain exact
inputs and diagnostics with FAIL or UNAVAILABLE without granting passage. Runner
applicability binds the effective controlled environment; execution receives that frozen environment. Private comparisons use a local HMAC key, and retained logs redact named inherited additions.

Provider structured-value digests use canonical JSON key order with array order preserved. Raw strings and bytes retain their exact-byte digest. Retained provider output therefore validates against the original receipt after storage round-trips; older digest contracts require fresh evaluation.

Current/8 stores activation, ordered events, jobs, decisions and structured
history in one authoritative `workflow.sqlite.current-8` in the feature's run
store (issue #173). SQLite transactions replace mirrored file journals.
Each contract has its own database. Earlier databases (current/7:
`workflow.sqlite.current-7`; current/6: `workflow.sqlite`) are never written or migrated; a later contract opens them
read-only only to link their activation as provenance on explicit resumption. A
read-only open of a WAL-mode database may create ignored `-wal`/`-shm` sidecars.
Retained evidence artifacts stay files; the database records their references.
The SQLite file and WAL/SHM sidecars must remain untracked. Each issue/topic
branch/worktree owns its workflow database; replacement threads share that
workflow, while other workflows are isolated. Reporting uses a separate shared
user-local metrics database and cannot grant workflow authority.

A missing database grants no recovered approval. Explicitly start/resume a fresh
run with observed human approvals and surviving documents; no old event replay.
Old active runtime files remain untouched on upgrade and require explicit resume
into current/8. Unchanged planning can carry only through observed approvals.
No distributed sync, automatic authority reconstruction or general reset is added.
Use `database.inspect`, `database.history`, CLI `database`, and `workflow.observe`
(`workflow-note <file>`) for bounded inspection and agent memory. Observation
kinds: strategy, friction, escaped-defect, disposition, artifact; they grant no
passage. Findings and independent dispositions are also recorded automatically.

**Escaped defects.** Record a defect found after an earlier run or PR let it
through as an `escaped-defect` note in the run that fixes it. To link the fix to
its origin, give `fixId` (the fix PR or commit), `links` (origin references such
as `run:<runId>`, `candidate:<hash>`, `owner/repo#12` or
`finding:<result-hash>:<finding-id>` for the review finding that let it through),
`linkBasis` and the observed human `authority`. A `finding:` link to a demoted
finding is counted by the convergence measures (PERFORMANCE.md, Convergence
measures):

```json
{"kind":"escaped-defect","fixId":"owner/repo#31","reason":"Export returned 41","links":["owner/repo#12"],"linkBasis":"agent-proposed","authority":{"kind":"human-confirmed","instruction":"Yes, #12 introduced it.","context":"Agent proposed origin #12 from blame of the changed line"}}
```

- `human-stated`: the human named the origin ("this fixes a bug from #12");
  record it with that statement as authority.
- `agent-proposed`: you proposed candidate origins (for example by blaming the
  changed lines against recent runs). Ask the human; record only the origins they
  confirm, with the confirmation as authority. An unconfirmed proposal is refused
  and never stored; do not record it as a link.

A note without `links` needs neither. Origin links are reporting data only; the
authority text stays in the journal and is not projected into metrics.

Outcome publication first appends a durable journal marker, then the service
cache and terminal event. A late concurrent completion therefore invalidates a
milestone's checked journal revision even if the process stops between those
steps. Retry restores the original cache/results from the marker. A passing
assessment must have started after relevant negative evidence; finishing later
cannot substitute for having reviewed the finding. Fresh proof after unknown
work likewise means started afterward, and any later original outcome remains
visible and subject to normal reconciliation.

Evaluator qualification uses the explicit `high-capability-v1` profile. Actual
configured reasoning must meet at least `high`, and descriptor, request and
receipt must agree. Unknown effort/profile values fail closed. Qualification is
checked again when reusing retained evidence, including consumed and historical
support. Effort ordering is a protocol contract, not a claim about model-family
quality. Provider usage totals remain null for any metric missing a contribution;
known zero is retained as zero.

Configured repository paths must identify actual Git working-tree roots when
source or retained candidate proof is admitted. Subdirectories are rejected,
not silently widened; linked worktree roots remain valid. Full-tree capture
prevents review scope from omitting enclosing source.

Default reviewer context includes relevant criterion-only failures and required
coverage limits across review gates, selected per repository scope and criterion.
A new substantive cross-gate failure can invalidate older proof; a transport
failure alone cannot. Another gate's finding remains that gate's obligation.
Relevant history that spans unselected repositories requires a matching declared
scope before export. Matching unsupported activation copies, or either surviving
copy, remain opaque resume provenance; differing copies remain a conflict.

Root CHECKPOINT.md and the documented direct-child .checkpoints/CHECKPOINT-*.md
and .handoffs/HANDOFF-*.md session records (including case aliases) are excluded at every source endpoint.
Arbitrary files in those directories remain source; reserved nonregular or executable
entries reject. Retained candidates are rechecked against this isolation policy.
Prior reports with incompatible source become labeled context only, without exporting
that source or qualifying as delta/current proof. Fresh full review can replace their
current role; original bytes stay retained locally.

Unsupported activation records use their exact bytes as opaque provenance, including
root/successor records with different fields. Current runId and previous-reference
schema checks apply only to current-contract records. Conflicting mirrors still block;
explicit resume preserves historical bytes and grants no inherited approval.

## Workspace configuration

Delivery uses the workspace configuration (`.agentic-workflow.json`, see
WORKSPACE-CONTEXT.md); there is no configuration-free delivery path.

- **Written at run start.** In the Git fallback, `run.start` observes the GitHub
  remote and the repository's default branch (`gh api --method GET
  repos/{owner}/{repo}`, non-admin) and writes, atomically and never over an
  existing file, `{schemaVersion: 1, featureId: <current branch>, repositories:
  {repository: {path: ".", remote, integrationBranch: <default>, releaseBranch:
  <default>, featureBaseSha}}}`, then adds
  `/.agentic-workflow.json` to the repository's local `info/exclude`. The feature
  home does not move. `featureBaseSha` is the merge base of `HEAD` with
  `refs/remotes/<remote>/<default>`, else `refs/heads/<default>` (no fetch), so
  FEATURE scope works straight after `run.start`; when neither resolves it is
  omitted and `observed.featureBase` carries the reason. `STARTED.workspace`
  records `{status: "created", observed, configuration, file, exclude}` and
  retains the bytes. Integration equal to release means only per-PR human merges.
- **Not written** (no GitHub remote, an unobservable or unusable default branch,
  a run started on the default branch, or a delegated start): the run starts and
  `STARTED.workspace` records `{status: "unconfigured", reason}`.
- **Existing, same feature** (the current branch is the configured feature, one of
  its delivery branches `<featureId>-NN-<description>`, or its distinct integration
  branch): used unchanged, recorded as `{status: "configured", match}`.
- **Existing, different feature:** `run.start` fails before creating any feature
  home (`details.kind: workspace-feature-mismatch`). It continues only with the
  human's instruction: `workspace.confirmFeature` naming the configured feature
  (recorded as `match: human-confirmed`), or `workspace.replace` (a
  single-repository configuration at the repository root is replaced by a minimal
  one for the current branch, recorded as `{status: "replaced", previous,
  authority}` with the previous bytes retained). A replacement whose target feature
  already has a run is refused before writing.
- **Fresh resumption:** `run.resume-current` with nothing retained to resume in
  the resolved feature home starts a fresh run and follows all of the above
  (recorded with `operation: run.resume-current`). Resuming a current run or a
  retained activation is unchanged: no check, no write, and `workspace` is refused.
- **Existing run without configuration:** `workspace.configure` applies the same
  rules and records `WORKSPACE_CONFIGURED`. `merge.prepare` without branch
  configuration fails naming it through an available entry point.

A configuration written for a request that then fails without recording it is
removed again. `status` reports `workspace: {mode, configPath, configured,
recorded, message}` (and, for a configured workspace, whether the current branch
belongs to it) and offers a `configure-workspace` action for an unconfigured run.

## Delivery procedures

`commands/pr-boundary.md` states the requirements every review boundary shares.
How a qualified candidate is delivered depends on the run's recorded mode, and
the core reports it: `status`, `snapshot` and `next` carry `delivery` (null with
no current run). The agent follows the procedure it names and never chooses the
mode itself.

- `mode`: `local-slice`, `hosted`, `warren-managed`, `unsupported`, or null
  with no pinned candidate (then `reason` says so). `scope` is the candidate's.
- `basis`: `sliceDelivery` (the recorded policy; runs that predate it replay as
  `hosted`), `managed` and `managedBy` (`binding` for a recorded
  `WARREN_ADMITTED`; `bootstrap-grant` for a run admitted before the binding
  existed, recognised by the bootstrap's own Goal grant operation
  `warren-goal-<admission>`), `executable` (whether this caller runs inside the
  scoped admitted workload) and, for a managed run, `workflowId` (from the
  binding, or derived from the approval-bound issue snapshot exactly as
  admission derives it).
- `procedure` and `requirements`: `{id, path, absolutePath}`, the path relative
  to the resources root and the absolute path only when this installation ships
  the file (the Desktop projection ships no `commands/`). `procedures` names
  the procedure for each scope.
- Selection: a `SLICE` under local slice delivery → `delivery-local-slice.md`
  (managed or not); in a managed run, a `SLICE` under hosted slice delivery or
  a multi-repository `FEATURE` → `unsupported` with a reason; otherwise a
  managed run → `delivery-warren-managed.md`, a standalone run →
  `delivery-hosted.md`.
- `next`: `{step, label, operation, entryPoint, command, input?, request?,
  humanInput?, variants?, actor?, commands?, repositories?, verification?,
  missing?}`. `input` is the exact operation input and `request` the bundled
  adapter request; `humanInput` lists the input fields only the human supplies
  (their words and context), shown as placeholders; `variants` offers the
  `SLICE` and `FEATURE` `candidate.prepare` inputs (a SLICE from the latest
  hosted integration or local checkpoint, a hosted SLICE against the
  integration branch and a FEATURE from the feature base against the release
  branch, each as the local remote-tracking ref last saw it; a scope whose
  hosted target is not known locally is not offered, since an omitted target
  would default to the base); `ci-failed` names the repair candidate, which
  keeps the failed candidate's repositories, bases, targets and criteria and
  moves only the head; a `ci` Verification counts as a repository's push only
  when its run is on that repository's exact candidate head; `actor: human` marks a step for the human;
  `verification` is the `ci` step's Verification operation. Derived from recorded events and local
  Git refs only, never the network. Steps: `prepare`; `requirements` (the
  acceptance items still missing other than hosted CI, with the operation for
  the first in the protocol's order: readiness, Verification with its
  code-health check, reviewer selection, the paired review, other gates); local slice `accept` (supervised, for the human), `integrate`,
  `next-slice`; hosted `push` (the named command also updates the
  remote-tracking ref it reads), `ci` (an idempotent ensure-open-PR command per
  repository, then the `ci` Verification), `ci-failed`, `publish`,
  `follow-ups` (a goal run decides them before publishing), `park` (a goal run
  with an open high follow-up, which has no default), `ready` (goal
  endpoint), `authorize`, `merge`, `next-slice` or `complete`; Warren-managed
  `park` (an open high follow-up, before handoff), `handoff`,
  `await-delivery`, `ready`, or `host` outside the workload;
  `unsupported` (no command); `parked` (no command) while a park is recorded. For a multi-repository candidate the overall
  step is the earliest any repository has not finished, `repositories` lists
  each repository's own step and commands, and a later recorded step for a
  repository (its `ci` Verification, `REVIEW_PUBLISHED`, an `authorize-merge`
  naming it, its integration) supersedes earlier ones. Only an `authorize-merge`
  the records still qualify (a current decision, a delegation in force, a
  standing grant neither revoked nor expired; `merge.execute` re-observes the
  target and protection live) and that names the published PR counts, and it implies publication only when no publication was
  ever recorded for the candidate; a publication stops counting after any event
  that changes the published summary other than acceptance and merge
  authority.

SessionStart names the procedures from `status.delivery`; without the field it
says the core does not report the procedure and to update GateReeve before
delivery.

## Delivery targets and release merges

### Outside merges

A PR merged on GitHub directly, not through `merge.prepare`/`merge.execute`,
is recorded with `integration.reconcile {repository, number, reason}` (CLI
`gatereeve reconcile-merge --number N --source-repository <alias> --reason
<text>`; issue #199). It reads the PR with `gh pr view`, fetches the base
branch and `refs/pull/<n>/head`, and records `OUTSIDE_MERGE_RECORDED` with the
PR number and URL, head branch and SHA, base branch, merge commit and time, the
candidate (or `null`), `candidateHead` (`equal`, `contains`, `unrelated` or
`null`), `supersedes`, the delivery (`scope` and each repository's release
branch), `governed: false`, the reason and the observation time. No authority
is needed: the record claims no quality and never counts as acceptance, merge
authorization or integration proof.

- **Refusals.** The PR must be merged with a merge commit, from the
  repository's current branch in the same GitHub repository (not a fork),
  into a configured integration or release branch, and, with a candidate,
  into its delivery target (SLICE: integration; FEATURE: release). The merge
  commit must be on the fetched base. It must have merged after the run
  started and after that repository's last delivery record (`INTEGRATED`,
  `LOCAL_SLICE_INTEGRATED` or an earlier outside record), and the repository
  and number must not be reconciled already. The repository must be
  configured and, with a candidate, one of its repositories. A local-delivery
  SLICE (use `slice.integrate`), a paused or complete run, and a `gh` or Git
  failure refuse.
- **Governed integrations.** Only the protected merge writes `hostedChecks`
  into `INTEGRATED`. A current candidate with such a record is refused. Any
  other `INTEGRATED` record of the current candidate (a manual
  `integration.observe` after a merge on GitHub, or the protected merge's
  recovery path, which cannot tell who merged) is named in `supersedes`;
  status then reports that repository as merged outside.
- **Close or move on.** Only merges of the current delivery count: outside
  records of the current candidate (or, with none pinned, those made with
  none) and governed `INTEGRATED` records of the current candidate. After
  each `INTEGRATED` and `OUTSIDE_MERGE_RECORDED`, a delivery with no candidate
  or a FEATURE candidate whose every repository has a counted merge into its
  own release branch, at least one of them outside, closes the run: phase
  `COMPLETE` and `closure {kind: "outside-merge", governed: false, event,
  merges}`, owned source cleanup as after completion, and no completion
  milestone. Status, hosted `next` (step `closed`), the completion check and
  the Desktop notification say the run closed through an outside, ungoverned
  merge. Otherwise the run stays open: in hosted delivery a merged repository
  is `done` and the others keep their own steps, and a SLICE whose
  repositories are all merged moves on to the next slice, past any earlier
  CI failure. Hosted progression uses the closure's rule: once the delivery
  has an outside merge, an `INTEGRATED` without `hostedChecks` is not a merge
  GateReeve governed, and `next` reports step `reconcile` (the
  `reconcile-merge` command, its reason and any unknown PR number named in
  `humanInput`) for that repository. While other repositories still deliver,
  a merged repository's checkout must stay at its candidate head (the live
  candidate check reads it): `next` reports step `restore` with the checkout
  command if it moved. A goal FEATURE's ready state needs the published
  summary only on repositories not merged outside, and an outside record, like
  `INTEGRATED`, voids the goal-ready record and current publications. If a
  merged repository's pinned head can no longer qualify (for example it was
  rebased before its exact-head CI), the remaining repositories cannot
  qualify that candidate either: record their merges with `reconcile-merge`
  too, or prepare a candidate of the remaining repositories. A closed run stays closed:
  `integration.observe` refuses it. Once every repository of the slice is
  merged, an outside merge closes the slice review scope as a governed
  integration does, and the next slice
  starts from the repository's latest merge commit (governed or outside).

### Local slice checkpoints

New runs default to `sliceDelivery: local`; an explicit `hosted` selection
retains the established slice PR path. Historical STARTED events without the
selector replay as hosted; resume cannot change a recorded policy. This is
independent of rigor and autonomy. A new local SLICE requires the checked-out
feature or distinct feature integration branch, not a release, development
or unrelated branch; first base/target is configured `featureBaseSha`, and
later base/target is that repository's previous accepted checkpoint. The
head must be a distinct descendant commit. Candidate currentness includes
its exact commit IDs for local slices, even if another commit has the same
tree. The existing qualification machinery for local checks, paired review,
dependency policy and packet is retained; only the hosted-CI requirement is
deferred for local SLICE. No hosted CI result is invented. Current mandatory
proof is required, including eligible recorded autonomous review adjudication
but not a waiver in place of verification. Supervised integration requires
explicit candidate acceptance; unattended integration uses the recorded grant
and re-observes release protection. The operation records a checkpoint on
the current branch without merging, changing a commit, or pushing. Resulting
identity, base/head, authority and receipt appear in status and `slice.read`.
Do not open/publish/merge intermediate PRs in this mode; `slice.integrate`
is the protected local boundary. The next slice may start from that recorded
head. An optional `slice.tag` creates an annotated `gatereeve/slice/...` tag;
`slice.backup` is an explicit separately authorized exact-head, non-forced
push to an existing, observably unprotected feature branch (check repository CI trigger policy before authorizing). An absent remote branch has no verified protection state; establish it separately before backup.
Neither ref nor tag substitutes for GateReeve's retained acceptance receipt.
An exact operation-ID replay of a recorded checkpoint or reference returns the
historical event only after re-closing the checkpoint receipt; it does not
write or claim a refreshed remote observation.
Hosted slices and final FEATURE PRs retain existing hosted CI and release
protection requirements.

Each repository configures an `integrationBranch` and a `releaseBranch` (default:
the integration branch). When they differ, scope is bound to target at
`merge.prepare`, and again wherever an authorization binds the prepared action:

- a `SLICE` candidate's PR runs from a slice branch into the integration branch;
- only the `FEATURE` candidate's PR whose head is the integration branch itself and
  whose base is the release branch may target the release branch (the final PR);
- every other pairing is rejected, naming the allowed pairing.

When the branches are the same, every PR targets the release branch and no
standing or delegated merge authority exists for that repository.

**Release merges, any rigor.** A merge into the release branch needs a human
`authorize-merge` from a per-PR instruction ("merge #N"), bound through the
prepared action to that PR's number, head, base and method. With it, the agent
runs `merge.execute`, which keeps every protected-merge safeguard. Light runs use
the same path. No standing grant authorizes a release merge.

**Review summary on the PR.** For hosted delivery, in both rigors (a Warren-managed
workload's host publishes it after delivery), before the PR is presented for human
review or merge authorization, run `review.publish`. It renders the latest
qualifying `review` result (PASS or FAIL) for the current candidate and writes it
between `<!-- gatereeve:review-summary:start -->` and
`<!-- gatereeve:review-summary:end -->` in the PR description, replacing an
earlier section and keeping the author's description. The visible assessment
names the head, verdicts, focus, residual and inherent ratings, specialist
needs, credible consequences, activation risks, limitations and gate findings.
Expandable evidence shows the original reviews, requirement and decision
records, local checks, mitigations, score trace and advisory mutation result.
Long supporting sections use verified GitHub comments. Essentials must fit.
The immutable packet and publication receipt replace generated HTML. Recheck
the receipt, head, managed text, linked comments and misleading favorable
labels before protected use. Missing labels alone produce a warning. Repeat
publication after any changed review or failed write. Select an open PR.
Write the managed section before changing labels for any rating. When a
different head is observed, withdraw stale readiness before editing the PR
or validating a park. Check the last published head even if a newly prepared
candidate already matches the live head. A confirmed publication mismatch
withdraws readiness even if the commit is unchanged. A temporary read failure
blocks protected use until a successful retry and preserves the last receipt.
This includes a failed read before any publication write. A write with an
uncertain outcome still requires reconciliation. Confirmed closure withdraws
the matching readiness record without editing the closed PR.
On a push before the first Warren publication checkpoint, the active host
requires the matching publication marker before removing stale content
and labels. Passive observations remain read-only.

**Risk evidence v1.** A PR-bound candidate retains one inventory per repository,
including base policy and its digest. A local slice keeps the ordinary schema.
Each selected provider independently supplies a JSON string in `verdict.risk`
or null. The packet describes the report and scenario fields. Invalid optional
evidence yields unknown without rewriting correctness. The initial pair receives
no suggested rating. Delta reviews account for earlier scenario IDs. Only
specific verified safeguards in pinned source or passing local proof can
reduce the relevant dimension. A failed rerun revokes receipt credit. Keep
previously observed receipt IDs as evidence of what reviewers considered,
including their specialist requests. A failed guard regains credit only
after the same repository, command and arguments pass locally. A run
confined to a sibling cannot revoke unrelated proof. A deleted file or
pinned symlink blob can ground a scenario but cannot prove an active
guard. Never follow the link. Validate each reviewer against its own inputs
before combining distinct checks and captures for display. With no scenarios,
calculate low only for two independent high-confidence empty judgments.
Otherwise the empty calculation is unknown. Link a finding and its follow-up
by report and finding identity so the visible narrative appears once.
Hosted CI gives no assessment credit.
Retain local coverage gaps by repository before applying hosted delivery
credit. A rejected replacement precludes expedited review in the repositories
of both checks. If the scope is unknown, apply the rejection to all PRs.
A partial dependency scan can establish an introduction on a successfully
scanned manifest. A complete rerun must cover that manifest with the same
scanner and configuration to confirm the repair. An unrelated scanner can
change independently.

`review.publish` accepts optional `groups`, an array of
`{repository, ids: ["openai/a", "anthropic/b"], reason}` pairs. Use only for
the same cause, consumer and harm. Keep other scenarios separate. Store both
originals. Compare causes as well as effects for disagreement. Within each
group use the highest exposure on each axis and consider every active
modifier explanation, counting each axis and distinct reason at most once.
Compare explanations without regard to case or differences in whitespace,
both within a report and across reviewers. Score each exposure separately
and use the greatest credible risk. Show the source rule for code health
regressions and confirmed repairs, even when their counts match.
The recommendation is advisory and never grants authorization.

A local check may supply `visuals`, each with `path` relative to the repository,
`scenario`, `viewport`, `caption`, `revision` (base or head), `reviewedForSharing:
true` and `approvedDigest` (sha256 of the inspected derivative). Keep captures
in an ignored location. Choose a fresh output path absent before the check.
The reviewer can inspect each approved file in the sealed evidence directory.
Preserve each frame position in the receipt, including repeated images.
Reuse confirmed attachments by digest even when new uploads are unavailable.
Only exact retained bytes can be uploaded. Bind the first attachment edit
to the observed PR branch and head so a racing push can invalidate the
draft before the first receipt exists. Preserve confirmed public revision
IDs, current and reused receipt hashes and follow-up IDs when redacting
private run names. Validate repository paths before encoding each segment
for source links, including bracketed parameters and route groups. Missing
GitHub CLI attachment capability leaves a visible gap and upgrade guidance.

`risk.observe` reads GitHub reviews for retained publications on this run.
Pass an assessment `id` with optional `feedback` (overclassified or
underclassified), `reason` and measured `activeMs` to append a correction.
Report the first subsequent same-head approval or change request relative to
first verified publication. Preserve missing activity and incremental cost as
null. Corrections leave the original report and authority unchanged.

**External blockers.** When GitHub refuses an authorized merge because of a hosting
rule (for example a required approving review the author cannot give, or a base
branch policy) and the PR is observed still open at the authorized head, the
protected merge reports an external blocker. The result fails with error code
`EXTERNAL_BLOCKER` and details `{kind: "external-blocker", blocker:
"required-review"|"branch-policy", gateFailure: false, ...}`; the run records a
`MERGE_BLOCKED` event shown as `status.externalBlocker` (history in
`externalBlockers`) and a snapshot blocker; `delivery.resume` returns status
`external-blocker` with next action `human`. Gate proof, acceptance and
authorization are unchanged. An open PR stays open and ready (draft status is
never restored). After the
rule is satisfied on the host, run `merge.execute` again; a new candidate or
integration clears the current blocker. Any other merge error keeps its original
failure.

## Scoped standing authorization

An explicit human instruction may authorize unattended acceptance alone, or
acceptance plus merging the feature's slice PRs into a distinct integration
branch. “Work overnight” alone
does not imply merge or deployment permission. Record the actual instruction
once with `human.decide`, kind `authorize-standing`, subject the current
commitment hash, and an explicit `scope` such as:

```json
{
  "actions": ["accept", "authorize-merge"],
  "candidateScopes": ["SLICE"],
  "repositories": [{
    "alias": "product", "headPrefix": "tb-example-feature", "baseBranch": "tb-example-feature",
    "methods": ["merge"]
  }],
  "expiresAt": null
}
```

For acceptance only, use `actions: ["accept"]` and omit `methods`. Prefixes match
the exact branch or hyphen-delimited subsequent delivery branches. Each target
must already be configured as the integration branch: a grant naming the release
branch is rejected, and with integration equal to release no grant exists. Grants
recorded before this rule are retained and reported in status with
`namesReleaseBranch: true` and an inactive reason; they authorize neither
acceptance nor merge. `expiresAt` is a UTC timestamp or explicit `null`
meaning this feature run, not indefinite authority across runs. The core binds
current implementation approval, approved requirements and repository
configuration/remote identities. Scope is never inferred from an agent's label.
Resolved requests retain their original discovery location and repository selection.
Before passage, the core resolves them again and rejects changed configuration,
including a removed, malformed or newly nearer workspace file. Harmless JSON
formatting, repository map ordering and external task labels do not invalidate
authority. A running operation never silently switches to the new workspace.

Once all required gates have current PASS evidence, use `authorization.apply`
with `{ "grant": "sha256:<recorded grant event hash>" }`. For a permitted merge,
include `action` from `merge.prepare`. Application records exact candidate
acceptance and, if requested, exact PR/head/target/method authorization with the
original grant reference. It performs no merge. Then use `merge.execute`; its
existing live source/target, hosted checks, direction and integration safeguards
remain mandatory. This supports intermediate slice PRs into the integration
branch; the final PR into the release branch always needs a per-PR human
`authorize-merge`.
Completion still requires whole-feature evidence, actual integration, required
finalization/release observations and retention. Deployment/publishing permission
is separate and cannot be added to this grant's supported actions.

No standing application can substitute a waiver for a required PASS. Explicit
human candidate exceptions remain separate. Revoke with `human.decide`, kind
`revoke-standing`, subject the grant event hash and the actual instruction.
Expiry, revocation, changed approval/requirements, repository/remote drift and
out-of-scope delivery block further use, including already prepared merges.
Pause blocks use; continuing preserves only still-valid authority. Repeat the
same operation ID and input after interruption; the journal retains the original
application. Status exposes grants, scope and inactive reasons. PRs stay open
(a draft or ready for review; draft status is no precondition). Closed-PR
delivery is retired: a configuration with `keepPullRequestsClosed: true` is
refused, a retained `false` is ignored, and recorded identities (prepared
actions, candidate repositories, standing scopes) keep the value `false` so
evidence recorded before the retirement still matches.

A default-open merge marks a draft PR ready, because GitHub cannot merge a
draft. If the merge then aborts, the PR stays open and ready; draft status is
never restored, and a later authorized retry accepts the ready PR. Host-discovered Git is honored by grant and
protected action reads. Acceptance scope includes the assessed target branch;
verified integration on that same branch preserves prior acceptance for completion.


## Dual boundary review and autonomous authority (current/8)

In either rigor, acceptance requires both selected provider perspectives. Each
independently assesses code, requirements, evidence, scope and findings against
the same pinned source and applicable Verification. Light uses the brief; full
uses selected approved criteria for a slice and every criterion for a feature.
Initial assessments run concurrently in isolated read-only views without the
peer's initial output. An interrupted round can recover its delayed peer against
the frozen baseline without rerunning the completed peer. A completed round with
an unavailable peer needs a new blind round to establish independence. Retain
both results, including failed/unavailable ones.

Before local planning or boundary review, use `review.discover` on the execution
host (CLI `gatereeve review discover codex --json` or
`gatereeve review discover claude-code --json`). Record the executable and
version as the observation source. Codex supplies model and effort options.
Claude Code reports `models: null`, so establish its model options separately.
A catalog listing alone cannot establish account access. GateReeve checks
the selected Codex model and effort again before admission and uses the
same launcher and environment for execution. Both local providers are checked
before a new pair starts. Resolve any mismatch before trying again.

At the first boundary, the agent discovers available native providers/models and
reasoning options and records its decision with `review.select`. Prefer capable
standard/daily-driver models at high effort, honor explicit developer model
instructions and label inferred model classes as agent judgment. Version names
are data, not built-in defaults. Set ordered preferences under the workflow
repository alias in `.agentic-workflow.json`, for example:

```json
{
  "reviewerPreferences": {
    "codex": [{ "model": "gpt-6.2-sol", "reasoningEffort": "high" }],
    "claude-code": [{ "model": "claude-opus-5-5", "reasoningEffort": "high" }]
  },
  "mutationAdvisory": { "packages": ["packages/domain"], "timeoutMs": 900000 }
}
```

Discover the configured candidates and submit the first eligible observed choice
for each provider. If the list is empty or exhausted, choose an eligible model
from the same provider using current discovery and record the rationale. A
contract-invalid or malformed verdict triggers at most one repair turn per
reviewer per round, for either provider, using the same model and effort; a
transient provider failure gets one automatic retry first (see Paired review
outcomes).

**Format repair (#167, #135).** Every reviewer entry point repairs a
contract-invalid or malformed answer at most once, with the same provider,
model, effort and inputs, and keeps the original attempt retained:

- `review.execute`: one repair turn per reviewer per round, as above.
- `gate.execute` of reviewer gates (role `independent` or `assessment`, with
  or without `reviewerSelection`) without an explicit `repair`: one repair
  execution per invalid verdict, under an operation identity derived from
  the call's. A verdict whose original was retained is repaired with
  `{gates: [gate], repair: <result>}`; when no verdict was parseable the
  whole request runs once more; an invalid gate without a retained verdict
  beside parseable peers runs once more on its own. Runner gates and an
  explicit `repair` are unchanged.
- `planning.review`: when the output fails the planning contract or cannot
  be parsed, one repair attempt whose packet adds `repair: {original,
  diagnostic, rule}` (`original` is `null` for unparseable output). The
  planning instructions and output schema are unchanged. A parseable
  original's outcome and each valid stated finding field are kept; omitted
  or invalid ones may be supplied. A planning PASS that reports a blocking
  finding is not repairable. The recorded review names the failed first
  attempt in `repairOf`. Under a managed Warren workload the repair retains
  its own `WARREN_REVIEW_INTENT` (`attempt: "repair"`, `repair: {original,
  diagnostic}`), from which the host rebuilds the request.

A repair keeps the verdict outcome GateReeve records for the original's own
content. The mandate assessment may be supplied when the original omitted
it, and a stated one may reword its `evidence`, but a valid stated
`outcome` is kept and a stated assessment is never removed.

**Round charging.** A review round is charged only for a substantive
result: a contract-valid reviewer verdict, whatever its outcome (a
reviewer-reported UNAVAILABLE is recorded with reason `missing-evidence`).
A planning review counts its round after a valid output, just before
`PLANNING_REVIEWED`; a review (alone or in a pair) counts
it after its verdicts are checked. Provider failures, timeouts and verdicts
still invalid after the repair charge nothing, and a repair or retry of the
same revision never adds a round. A `BOUNDARY_REVIEWED` recorded with
`roundCharge: "substantive"` counts only when an outcome row is `completed`
or `could-not-assess`; earlier events, including `ROUND_COUNTED` recorded at
launch, replay as before. The round 6 check still runs before any reviewer
launches.

Reuse the pair within the run; replace it only
for availability changes or developer direction, identifying the previous
selection and reason. Autonomous mode may choose an available comparably capable
replacement; changing user-pinned choices in other modes needs developer
direction. A missing second provider remains a blocker. Discovery does not prove
successful native execution. The main thread and planning-review model policy
are unchanged.

`review.execute` coordinates native assessments and `boundaryReviews` qualifies
the latest applicable result independently for each selected perspective. A
coordinated initial round must establish independence for the selection before
individual assessments can qualify as follow-ups. Until then, withhold earlier
reports from this selection and same-source reports from the selected models,
including unmarked serial seed reviews. Explicit peer history, peer-finding
claims and delta priors cannot bypass the initial isolation. Withheld material
findings remain obligations: after the blind initial pass they require actual
follow-up reconciliation, rather than disappearing from a clean report. Unknown
finding IDs cannot acquire a closure without being disclosed to the reviewer.
`REVIEW_ROUND_STARTED` retains
the pre-round state; replay uses that history baseline while reconnecting to
current job records, so an interrupted initial peer cannot inherit the first
answer or relaunch a completed assessment. The packet retains the initial
receipts and baseline as well as the current perspectives. An
individual `gate.execute` remains useful for a targeted perspective, but cannot
stand in for the pair. Per-provider delta priors must retain their own provider
perspective. Findings receive provider-specific identities and original-ID
provenance. Rebuttals are claims until evaluated or legitimately adjudicated.
Supervised/delegated modes require material clearance from both reviewers; on
persistent dispute, record the evidence/reason and return control to the human
(`run.set-dial autonomy supervised`, actor agent, under delegation). Rounds
follow the round policy above, with its round 6 hand-back (in a goal run, its
goal round continuation up to round 10). Do not endlessly retry
unchanged disputed claims.

`mandated` (formerly `autonomous`) is a third explicit per-run choice, independent of rigor. Defaults
remain full/supervised. Grant it only from an observed human instruction bound to
the named run and recorded `mandate: {goal, constraints}`. At run start the mandate
belongs to the autonomy choice; in `run.set-dial` it is a top-level input. The
original human goal and explicit constraints are retained in the grant event,
separate from mutable planning files. Release protection is required as for
delegation. Only the human grants or replaces this authority.

A planning reviewer in autonomous mode receives the fixed mandate and granting
instruction and must return `mandateAssessment: {outcome, evidence}`. Overall PASS
requires explicit mandate compliance. An `autonomous-evaluator` planning decision
cites the current grant in `delegation` and qualifying review event in
`evaluation`. It covers approve-design, authorize-implementation and in-mandate
amendments (with previousSubject and optional authorize-implementation action).
Amendments retain old/new commitments and refresh affected evidence instead of
causing routine human handback. Changing the mandate requires the human. A light
tripwire raises rigor and refreshes full planning within the retained mandate.

Autonomous boundary reviewers likewise assess mandate compliance. The agent may
record candidate/pair-bound adjudication for every remaining material finding,
including an evidence-backed rebuttal or accepted residual risk. Record reviewer
positions, rationale, retained evidence, remaining risk and a diminishing-returns
stopping reason when used. Unanimous approval is not required; both complete
assessments are. Original FAIL/UNAVAILABLE never becomes reviewer PASS.

Every responsibility and selected criterion must reach a complete PASS or FAIL
conclusion before adjudication; UNAVAILABLE conclusions remain incomplete even
inside an overall FAIL. Open historical findings need explicit reconciliation,
and delta coverage must include changed paths and interactions.
Open findings on requirements and planning documents persist across later
negative reports just as repository findings do. If original output is lost,
surviving findings may enter fresh review as historical context with retained
repository, criterion, source and reviewer scope. This context is ordered at its
original journal position and never substitutes for missing execution proof.
Fresh review must independently reconcile it; qualification does not require a
nonexistent context input or reconstruct the missing output.
Missing or invalid assessments, uncovered required scope, missing verification,
rejected coverage replacements, evidence-integrity failure and unknown mandate
compliance are not adjudicable. A completed negative scope/mandate opinion may
receive an explicit `mandateRebuttal` addressing the retained goal and every
constraint with evidence. A claimed mandate violation must be rebutted as
unsupported, never accepted as a known violation. Failed mandatory checks still
block acceptance. A stop reason alone never grants passage. Candidate, pair,
selection, grant or mandate changes invalidate affected adjudication.

Protected SLICE delivery into a distinct integration branch may apply autonomous
authority when mandatory proof and any eligible adjudication qualify and the
current summary is published. Final release-branch merge always needs the
per-PR human instruction; deployment remains separately authorized. The
unattended endpoint is a ready final PR (in a Warren-managed workload, the host's
acknowledgement of the handoff), not fabricated post-merge completion.
External blockers may prevent completion; exhaust authorized alternatives and
report them truthfully rather than bypassing protections or changing the goal.

Current/8 uses its own database. Current/7 records remain unchanged and supply
activation provenance on explicit resumption, never an invented second review or
a new autonomous grant. CLI, desktop and published summaries retain both models,
receipts, original verdicts and any separately recorded accepted risk.


An autonomous planning authority may include `judgment` when settling a completed
negative independent planning assessment: `reason`, `mandateRebuttal` (goalEvidence
and every fixed constraint by index/evidence), complete material-finding
`dispositions`, retained `evidence` references and optional `stopReason`. The
original assessment must be complete (PASS or FAIL, never UNAVAILABLE). Its
original FAIL stays FAIL in evaluation and publication; the authority basis is
`autonomous-judgment`, not a manufactured planning PASS. Unsupported mandate
claims require explicit counterevidence and unsupported dispositions, rather than
acceptance of a known violation. Binary specification validation and all other
mandatory factual obligations still apply. Delegated mode still requires the
independent planning PASS; it cannot use autonomous judgment.

Existing explicitly scoped human gate-exception authority remains separate from
unattended adjudication. Human exceptions retain original UNAVAILABLE/FAIL and
never claim two reviews occurred. A finding-specific exception cannot silently
cover a missing peer. Autonomous judgment itself cannot waive mandatory facts.

## Goal autonomy (current/8)

`goal` is the fourth autonomy value. It carries exactly the autonomous
authority of `mandated`: the same human grant (observed instruction, named
`runId`, fixed `mandate: {goal, constraints}`, observed release protection),
`autonomous-evaluator` planning decisions, adjudication, in-mandate amendments
without hand-back, SLICE integration delivery and tripwire escalation. Checks
that admit delegated or autonomous authority still admit `delegated`. On top of
that authority, `goal` adds attendance rules for a human who is not watching.

- **Status.** `status.goal` reports:
  - `condition`: the text handed to the harness-native goal and the Stop hook;
  - `terminal`: `ready-pr`, `parked` or `null`;
  - `reason`;
  - `decisions`: the agent decision entries.

  `parked` takes precedence over `ready-pr`. `ready-pr` requires all of the
  following:
  - the acceptance milestone qualifies for the current FEATURE candidate;
  - every follow-up is decided (in hosted delivery the agent applies the
    policy defaults; in a Warren-managed workload the host applies them
    during finalization; an open high follow-up has no default, so the run
    parks; see Follow-up records);
  - `review.publish` recorded the current summary on an open, unmerged PR
    whose head is the candidate head (`GOAL_READY`), draft or ready for
    review, for every repository of the candidate (`GOAL_READY` is recorded
    only once each has a current publication).
- **No-ask.** The PreToolUse hook denies the harness question tools
  (`AskUserQuestion`, `request_user_input`) in a goal run without an active
  park. The agent answers the question itself and records an
  `Answered by: agent` entry with the options considered and its
  reversibility: in `interview.md` during planning, and in `scratchpad.md`
  afterwards. The guard fails open when the state is unreadable.
- **One decision record.** Every interview and decision entry carries
  **Answered by:** `human | agent`.
  - Agent entries from `interview.md`, `scratchpad.md` and `decisions.md` go to
    the planning-review and boundary-review inputs (`agentDecisions`), each
    with a rule to assess them against the mandate.
  - `review.publish` lists them under "Decisions made for you".
  - In a goal run `interview.md` is pinned at the latest `approve-design` or
    amendment. A differing record blocks the implementation and acceptance
    milestones until an amendment pins it. A goal grant never re-pins.
  - A returning human confirms an agent entry (its provenance becomes
    `human`) or overrides it with a superseding human entry.
- **Persistence.** Where the harness offers a native goal, arm it with
  `goal.condition` (Claude Code `set_goal`, Codex `create_goal`). Both
  platforms also register a Stop hook. It blocks the turn from ending while
  `goal.terminal` is `null`, and admits the stop after 3 consecutive blocks with
  no new protocol event (the stall valve). It fails open.
- **Park.** At a real blocker the agent advances as far as it can and keeps an
  open PR (draft or ready for review) whose description lists every blocker. It then records
  `goal.park`, pauses the native goal, and asks through the harness question
  tool. A human `run.continue` (CLI `gatereeve run continue <file>`) clears the
  park, and the run stays `goal` with its implementation authorization. Never
  clear a park by changing autonomy: leaving goal drops the authority the run
  was working under (issue #230).
  Leaving goal autonomy also clears it. In a Warren-managed workload (see
  Delivery procedures) the park names no PR: the agent records `goal.park`
  without `pr`, the host reads the question back from the checkpoint, and the
  agent ends without claiming delivery.
- **Park record.** Every park carries one machine-readable question
  (`question`):
  - `question`: one or two sentences, at most 500 characters.
  - `reasonClass`: `authority`, `judgment`, `clarification` or `external`.
  - `options`: 1 to 4 entries `{id, label, consequences, authorizes}`, where
    `authorizes` is a grant fragment of kind `remedy {text, ci?}`, `retry`,
    `accept-risk {followUps}` or `new-work {followUps}`.
  - `recommended: {option, reason}`.
  - Optional `context.followsQuestion`, which a clarification park uses to
    name the earlier question it follows.

  GateReeve adds the standard options Direction, Amend the requirements,
  Handle in T3 and Cancel, so a question has at most 8. The recorded `record`
  adds `parkId`, `context` (blockers, evidence, PR, run ID) and
  `classifiedBy: agent`. Warren hosts build the same record for host-side
  handbacks (`classifiedBy: host`); a human may later reclassify a park as a
  `false-block`.
- **Testing permission.** A goal grant covers the test methods needed to prove
  the change, even where project files say to ask first. Each method used is
  listed where the delivery procedure publishes the change: the PR description
  in hosted delivery, the agent's final report in a Warren-managed workload
  (the host writes the PR). Production, data deletion and harness or
  system approval prompts are excluded.
- **Endpoint.** Success is a ready, unmerged final PR. In a Warren-managed
  workload the agent's part ends at the host's acknowledgement of its
  `warren handoff`; the host pushes, opens the PR, qualifies hosted CI and
  publishes. The release merge still needs the per-PR human instruction, and
  deployment remains separately authorized.

Grant a goal run with the `goal` skill. For a new run, it creates a fresh
topic branch, starts the run and raises it. For an existing run, including
after a human-led interview, it only raises: no branch, no rigor change, and
it continues from the current phase.

**Grant-time setup check (#231).** Before the grant, and before a new Warren
dispatch (a replay of an admitted workflow was checked at its first
dispatch and is not re-checked), `resources/protocol/grant-check.js --cwd
<repo>` (Warren dispatch calls the same module, `current/grant-setup.js`)
reports what the repository
lacks for acceptance, so the human answers it in the grant instead of the run
parking later. It is read-only and outside the protocol operations. Blocking
gaps (exit 1):
- no committed `.habit-hooks/config.toml` and
  `.habit-hooks/gatereeve/config.toml` at the checked commit, with no opt-out
  recorded on the run or named by the host policy file;
- Actions disabled, or the Actions setting or workflow states unreadable;
- no committed top-level `.github/workflows` file whose `on:` names
  `pull_request` or `pull_request_target`, or none that GitHub lists as
  `active` (each disabled or unlisted one is named).

Every gap is reported together. Non-blocking gaps: a referenced secret (other
than `GITHUB_TOKEN`) missing from the repository, organization and environment
secrets, and a disabled pull-request workflow while another is active. An
unreadable secret listing (other than the 404 or 422 a user-owned repository
gives for organization secrets) is a warning, not a gap. Each gap carries its
remedies and grant options, and a code-health gap carries a `run.start`
`codeHealth` fragment and a host policy-file `codeHealthOptOut` snippet. A
goal grant records the answer: the `run.start` opt-out, or (standalone only)
accepted local CI in the mandate constraints. Warren dispatch refuses any
blocking gap; a hosted-CI gap has no policy override there.

**Warren dispatch model (warren#7).** Every new Warren admission pins an
explicit `model`: the operator grant's `model`, else the host policy file's
`model`, else `claude-opus-5-5`. Each workload request sends it as Warren's
`modelOverride`. A replay keeps its admitted model; an admission recorded
before the pin carries none and sends none.

**Warren coordinator bound and lease handoff (#247).** The host coordinator's
`--timeout-seconds` bounds only its own waits: for the workload's workspace,
and, after the workload ends, a fresh window for delivery, hosted CI and
finalization. It never bounds a live workload. The workload's two lease files
(`checkpoint.json`, `review.json`) belong to the writer the host ledger
records as active. No coordinator removes them while that writer is active,
and the coordinator that observes the writer has ended removes them. A
coordinator that stops while its writer is live hands off: on a handled error
it stops serving, releases its lock, keeps the lease files and reports
`controller-handoff` without a handback; a crash or signal leaves the files
and a dead-PID lock. The sweep restarts a controller whose lock is missing or
dead. The successor settles the lease directory: it adopts the active
writer's leases and replaces each file atomically, removes the leases of
ended writers and its own interrupted temporary files, and refuses any other
entry. Inside the workload, checkpoint and native-review transport calls retry
for up to 15 minutes, re-reading the lease file, only when the request cannot
have reached a host (a missing lease file, a refused connection, or a 401
under a token the lease file has since replaced). The new lease must name the
same workflow and writer.

**Warren sandbox mount preflight (#249).** Before every dispatch reserves or
sends a workload, initial or continuation, the host reads the Warren
project's `localPath` and its `burrow.toml` `[sandbox] read_only_paths` with
Warren's local-runtime rules. The package root, the Node executable and its
real path, and the lease directory must each equal or lie inside a listed
path that exists. Otherwise dispatch fails with `Warren sandbox cannot see`,
naming each missing path and the file to edit; nothing is reserved or spent.
Only Warren's local runtime is supported.

## Coordinator reports and steer governance (issues #264, #267)

**Report target.** `run.start` takes an optional `report: {target, title?}`
and `report.target` sets, replaces or clears it later. A target is
`t3:<threadId>` (1-200 of letters, digits, `:`, `.`, `_`, `-`) or
`warren:<coordinatorId>` (`crd_` plus 12 of Warren's base32 characters); the
title is 1-120 characters without control characters. Anything else is
refused before anything is written. The target is routing, not authority.

**Report states.** `status`/`next` carry `delivery.report` (null without a
target) listing every report state that currently holds, from recorded state
only, each keyed by its exact occurrence and holding only while its
condition holds: `blocked` (external merge blocker, delegation hand-back,
pause, delivery step `unsupported`), `failed` (delivery step `ci-failed`),
`parked` (a recorded park, until `run.continue`), `question` (an unanswered
`decision.ask`, or a delivery step other than `authorize` whose actor is the
human), `ready-pr` (`goal.terminal` `ready-pr`, or the human's `authorize`
step, until a repository merges), `merged` (the FEATURE candidate integrated,
until completion) and `done` (completion recorded, or an outside-merge
closure). Each report's message has five lines: the title (else the feature
ID), `STATE: <state>`, a summary, `NEEDS: <…>` and the PR line
(`PR: <github URL> head <SHA>`, `PR: #<n> (no GitHub remote)`, or
`PR: none recorded`). The title, summary and NEEDS carry no filesystem path,
URL, IP address, dotted host name or secret pattern: each is replaced by a
placeholder.

**Sending.** For a `t3:` target a report is due until `REPORTED` records its
key for that target, so a changed target receives it again. While one is due,
`delivery.next` is a `report` step for the first due report (order:
`blocked`, `failed`, `parked`, `question`, `ready-pr`, `merged`, `done`) with
the message, the thread ID and the `report.record` input, keeping the
displaced step as `then`. The agent sends the message with its host's thread
tool; GateReeve calls no T3 tool. The Stop hook blocks the turn from ending,
in any autonomy, while a `t3:` report is due (with the usual stall valve).
`REPORTED` and `REPORT_TARGET_SET` never make a published goal summary stale.

**Warren targets.** A `warren:` report is never sent or recorded; its step
only confirms whether Warren holds the state. `next` keeps its step and
carries the holding reports in a `report` field (`action: "none"`): `held:
true` once the run's Warren binding records the same coordinator (the
coordinator reads `warren runs --parent` and `warren wait --parent`), or
`held: false` before dispatch. A bound run whose binding names another
coordinator gets a `report` step for the human.

**Dispatch tags.** Every Warren workload request sends top-level
`workflowId`. The operator grant may name `coordinatorId` (a pre-dispatch
grant policy): the admission pins it (an admission without one keeps its
identity), replays keep the admitted value, `warren bootstrap` carries it,
`warren.bind` records it, and every request sends it. Before admission,
dispatch refuses a prepared run whose report target is `t3:` (a workload
cannot send it) or `warren:` without the same coordinator in the grant.
A coordinator-tagged dispatch refuses before the POST unless Warren
advertises `capabilities.coordinators` and returns the coordinator, and
afterwards unless Warren's run carries the coordinator tag and (when it has
the key) the workflow tag; a reconciled run is checked the same way.

**Steer governance.** When the host connects a workload it reads that run's
Warren steers (`GET /runs/:id/steers`; none from a Warren whose run has no
`workflowId` key; a read failure or a foreign workflow tag stops the
connection) and passes them in the bootstrap scope; `warren bootstrap`
records them with `steer.observe`. The agent assesses each delivered steer
with `steer.assess` before acting on it; until every delivered steer is
assessed, acceptance misses it and `next` is a `steer` step. Assessments join
the agent decision entries the planning and boundary reviewers assess against
the mandate (with the verbatim body) and the goal-ready record binds, so a
boundary pair recorded before an assessment stops qualifying until a new pair
assesses it; the published PR summary lists document entries only. A
`scope-change` assessment is never applied: acceptance misses it and `next`
names `goal.park` until a park recorded after it is cleared by the human's
`run.continue`. Before authorizing delivery, the host reads every workload
run of the workflow and its steers again and refuses delivery when a delivered
steer was not observed unchanged (same ID, kind and body, trailing whitespace
aside), is not assessed, or is an unanswered scope change, or when a run or
steer carries another workflow's tag.
