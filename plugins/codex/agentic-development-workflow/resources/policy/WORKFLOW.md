# Software development workflow

GateReeve preserves a planning backbone and enforces required milestone gates.
Load `<plugin-root>/resources/PROTOCOL.md` for current operations. The protocol core is authoritative
for passage; a prose statement cannot replace missing evidence or authorization.

## Run dials

Every run has `rigor` (`full | light`) and `autonomy` (`supervised | delegated | mandated | goal`; `autonomous` is the retired alias of `mandated`),
defaulting to `full`/`supervised`; no configuration changes them. When no run
exists, ask the human "full or light?" before non-trivial work and record the
answer as the explicit rigor choice. This document describes full rigor. A light
run follows `<plugin-root>/resources/commands/light-run.md` instead of the planning
backbone below. SessionStart reports the current dials, phase and blockers; it is
guidance, not enforcement.

## Planning backbone

Interview the user on material design decisions, one question at a time where
needed. Maintain `interview.md`; synthesize `design.md` when the interview ends.
Obtain explicit design approval before drafting `spec.md`. Derive observable AC
and a binary rubric. The global Definition of Done that specs incorporate is
`resources/protocol/DEFINITION-OF-DONE.md`; a rubric row that can only be
checked after merge starts its criterion with `After merge:` and is left out
of boundary review. Review semantic consistency and feasible evidence boundaries,
then validate its extracted identities and references. Produce useful `plan.md` steps
and `issues.md` work/status records. Trace coverage at feature level; supporting
tasks do not each need artificial rubric mappings. Existing independent reviews
assess completeness, testability and material decision dispositions. Record the user's implementation
approval against the exact current design/spec/plan/issues commitments.

Use the trusted workspace resolver. A parent folder may own shared documents for
several nested repositories without being a Git repository. Git tracking of
requirements/evidence is optional. Never create a repository or change ignore
policy to satisfy a gate. Preserve source control for the application itself.

## Authorized work

Within the authorized phase the model chooses execution order, batching, tests,
remediation and delegation consistent with user/host instructions. Readiness does
not launch review. Explicit execution requests do. Review rounds follow the round
policy (PROTOCOL.md): rounds 1-3 block non-low findings, rounds 4-5 only high
findings and medium regressions of the previous fix, and round 6 hands back to the
human. A goal run first continues through round 10 while its open blocking
findings go down; when that stops, or past round 10, it parks (a
Warren-managed workload parks without a PR and ends). A human continuation
permits one next round. Check `status.rounds` before repairs. Rounds 11 and 12
need separate decisions. At 12 preserve evidence and stop if blocked, with a
human choice to stop, split or redesign. Iterate rounds on local commits with local Verification.
Delivery follows the procedure that `next` (or `status`) names in
`delivery.procedure`, with the command for the next step in `delivery.next`.
The core chooses it from the run's recorded state, never the agent:
`delivery-local-slice.md` for a `SLICE` under local slice delivery (the
default for new runs: `slice.integrate`, no intermediate PR or hosted CI),
`delivery-hosted.md` for a standalone hosted `SLICE` or final `FEATURE` (push
once after the reviews qualify, then exact-head hosted CI, one paired delta
round after a CI failure) and `delivery-warren-managed.md` inside a recorded
Warren admission (the host delivers after `warren handoff`).
`commands/pr-boundary.md` holds the requirements every mode shares. Change
approach when repeating a failure and respect human stop rules.
Keep issues, tracker and decision notes useful without generating ceremony on
each commit. Ordinary commits do not require milestone passage.

After changing a dependency manifest or lockfile (`package.json`,
`package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`), scan
the working tree with vulnicide before moving on. In the manifest directory, run
`vulnicide deps build --target <dir>` and `vulnicide deps explain --target <dir>`.
Fix any high or critical finding with the remediate-vuln skill, so the
acceptance `dependency-scan` gate holds no surprises.

Required acceptance uses source/context, actual Verification, two fresh
independent cross-provider acceptance assessments (`review`), the dependency
scan (`dependency-scan`) and packet integrity. The scan blocks Python advisories
and high or critical npm vulnerabilities the branch
introduced. Direct pinned Python runtime scans need Python 3.11+ and pip-audit.
The npm scanner needs vulnicide 1.3.0 or later and an authenticated Snyk CLI on
the host. A repository may decline the scan or exclude
dev dependencies, with a reason, in `.gatereeve/dependency-scan.json` on its base
branch. A branch can't change that for itself. Each assessment
covers code, approved requirements, evidence/CI scope, project rules, material
decisions, findings/fixes and the human explanation. Separate code/spec/Judge
sessions are supplemental choices. Whiteboard remains opt-in. Use actual runner
receipts and fresh evaluator execution, never implementer-authored PASS records.

The test pyramid guides agent decisions: quick focused checks early, broader
checks when changed behavior requires them, actual broad CI scope or an explicitly
assessed local alternative at acceptance. Agents may depart from this heuristic.
Encourage additional independent models for consequential changes, uncertainty,
repeated misses or divergent conclusions; do not run them automatically each round.
Batch supported findings before returning. Record strategy, rerun reasons, fixes
and friction in workflow memory during existing work, without a new approval gate.

Reuse exact qualifying proof while its relevant inputs remain equivalent. An
independent delta can supplement earlier proof only with changed-scope and
interaction coverage. Reviewers receive bounded prior findings and labeled claims;
they still search for new defects. Preserve original failures and limits. Unknown
scope needs fresh/wider evidence. Generate mechanical records through operations.

## Milestones and authority

- Begin implementation: approved design, validated spec, plan/issues and current
  implementation authority.
- Enter human acceptance: all required current gate proof or authorized scoped
  exceptions, plus validated retained review packet.
- Merge: current acceptance and expressly authorized exact source/target action,
  either directly approved or derived from a valid scoped standing merge grant.
  Scope is bound to target: slice PRs into the integration branch, and only the
  final PR from the integration branch into the release branch. A release-branch
  merge always needs a per-PR human `authorize-merge`, in any rigor; the agent may
  then execute it through the protected merge. Respect branch-direction policy;
  never reopen a closed PR to help a reviewer.
- PR presentation: for hosted delivery, in both rigors, publish the current
  independent review summary on the PR with `review.publish` before presenting it
  for human review or merge authorization. Authorization is refused without it.
  In a Warren-managed workload the host publishes it after delivery.
- Merge path: never merge with a shell `gh pr merge` or `gh api` merge call, or
  `git push` to the integration or release branch. The PreToolUse guard denies the
  common forms and names the installed entry points (bundled adapter, or the CLI
  when on `PATH`); it is best-effort, and GitHub branch protection is the real
  enforcement.
- External blockers: a hosting rule that refuses an authorized merge (for example
  a required review the author cannot give) is reported as an external blocker,
  not a gate failure. Report it to the human; retry after it is resolved.
- Completion: whole-feature acceptance, actual integration, required finalization
  proof, verified local evidence retention and a decision on every follow-up
  (non-blocking review findings and pre-existing conditions; PROTOCOL.md,
  Follow-up records). The defaults are one human answer; a goal run in hosted
  delivery applies them before its endpoint and parks on an open high. In a
  Warren-managed workload the host applies them during finalization, and the
  agent parks without a PR on an open high before its handoff.

When presenting a decision question to the human, record it first with
`decision.ask` so the wait is measured. Record one concrete human decision with its actual quote/context and available
provenance. It may cover multiple expressly named actions. Do not ask again for
the same unchanged authorization. Waivers retain FAIL/UNAVAILABLE and accepted
risk separately. Amendments retain old/new requirements and refresh affected
proof. The latest amendment supersedes old direct approvals even after a byte rollback. Explanation exceptions require an explicit policy amendment; enabled Whiteboard ordinarily requires an explicit non-behavioral classification with retained evidence. Integrity, truth and authority cannot be waived. Merge/deploy/release
permission must be explicit; implementation approval does not imply them.

## Current resumption and reporting

Resume old work through `run.resume-current` using preserved documents and observed
approvals. Old runtime files stay intact as historical context; no old interpreter,
automatic converter or re-interview of unchanged planning is used. Missing authority
or unsupported evidence is reported precisely and refreshed under current rules.

Record decisions in scratchpad/decisions and checkpoint after milestones or before
context loss. Checkpoints are resumption aids, not extra phases. At a review
boundary, report actual build/lint/tests/runtime verification, rubric outcomes,
accepted exceptions and remaining limits. Do not claim completion with unfinished
scope. Install/publish/merge retains its separate authorization.

Use real-project experience to improve the workflow. Report available elapsed
execution time, token/cost data, friction, escaped defects and rework honestly;
unknown metrics are unknown. No benchmark threshold, pilot or extra audit gate is
required before adopting the current protocol.

On a run that fixes a defect an earlier run or PR let through, record an
`escaped-defect` note linking the fix to its origin (PROTOCOL.md, Escaped
defects). When the human names the origin, record it as `human-stated`. Otherwise
propose likely origins (for example by blaming the changed lines against recent
runs), ask, and record only the origins the human confirms as `agent-proposed`.
Never record an unconfirmed proposal, and never present a lack of escaped-defect
records as evidence that light or delegated work is safe.

## Standing permission for unattended delivery

Record explicit acceptance-only or acceptance-plus-merge permission through
`human.decide` (`authorize-standing`) with the scope in PROTOCOL.md. Apply it
per candidate through `authorization.apply` only after all required gates PASS.
It can cover slice PRs into a distinct integration branch without repeating the
same human question. It never covers the release branch: the final PR needs a
per-PR human instruction, and with integration equal to release no standing grant
exists.
Keep merge permission explicit and deployment separately authorized. Revocation,
expiry and changed scope invalidate further use. PRs stay open, draft or ready for
review; draft status is never a precondition. Closed-PR delivery is retired.

## Delegated autonomy

Only the human delegates, naming the run (`run.set-dial` with `runId`, or an
explicit choice at `run.start`), and only when the release branch is observed as
protected on GitHub. While delegated, `approve-design` and
`authorize-implementation` may be recorded under the `delegated-evaluator`
authority after an independent `planning.review` PASS of the design, the spec
(after `spec.validate`) or, in a light run, the brief. Such decisions are never
reported as human-confirmed. Under local slice delivery, `slice.integrate`
records a qualifying `SLICE` checkpoint with current delegated authority and
every required gate PASS; no intermediate PR or hosted CI applies. Under hosted
slice delivery, `delegation.apply` accepts and authorizes a `SLICE` PR into a
distinct integration branch with every required gate PASS and published review
summary. The final `FEATURE` PR into the release branch always needs the human. Hand back to supervised and stop for the human on a scope-changing
amendment, uncertainty (an agent hand-back is always allowed), an external merge
blocker or lost release-branch protection; GateReeve records the automatic ones.

## Light-run tripwires

Light candidates are classified for migrations/schema, auth/security, secrets,
public API and data-deletion changes (and repository rules in
`.gatereeve/tripwires.json`). Under supervision a hit stops for the human, who
raises rigor to full or records a `stay-light` decision bound to those hits; under
delegation it raises rigor to full automatically. See PROTOCOL.md (Tripwires).

Execution profiles, reuse, recovery, source/artifact acceptance and safe upgrades
follow `resources/DELIVERY-EXECUTION.md`. Status observations cannot create proof.

## Measurement during implementation and validation

For agent-selected test/build commands, use the lightweight wrapper described in
`resources/PERFORMANCE.md` (CLI `metrics run`, or the plugin-local wrapper when
CLI is absent). Choose tests freely within the authorized phase. Do not rerun
checks just to obtain metrics. Measurement failure does not block the command;
report capture gaps. Formal runner jobs are already observed and need no extra
outer wrapper. Reports are advisory and never grant gate passage or reuse.


## Paired review and autonomous convergence

Use PROTOCOL.md current/8 for the paired-review and autonomous authority contract.
Before planning and paired reviews, use review.discover on the local execution
host. Resolve provider setup failures before retrying. A setup rejection supplies
no review verdict and gives no authority to change scope or bypass a gate.
At the first governed slice or PR boundary, select two
capable daily-driver models from different providers at high supported effort.
Record selection observations/rationale with review.select, then use
review.execute for parallel initial assessments. Honor developer instructions,
reuse the pair and record justified replacements. Neither model selection
configuration nor a change of the implementing thread's model is required.
Both complete reviews are required in both rigors; fresh delta review retains
each perspective's changed-scope and interaction coverage.

In supervised/delegated mode, persistent material disagreement returns to the
human with retained evidence. Autonomous mode instead permits documented
residual-risk adjudication and an agent-judged diminishing-returns stop. It
requires an explicit named-run human mandate, independent mandate-compliance
assessment, preserved original reviewer outcomes and all other mandatory proof.
It may amend derived planning within the fixed goal/constraints without routine
human handback. It cannot rewrite the mandate, excuse missing reviews or failed
mandatory checks, or merge the final release PR without the human instruction.

## Goal autonomy

`goal` runs from the grant to a ready, unmerged PR without asking the human
(PROTOCOL.md Goal autonomy). The interview and decision records stay single.
Under `goal`, grill-me and decision records answer their own questions as
`Answered by: agent` entries, which both independent reviewers assess and the
PR lists. The harness question tools are denied until a recorded park. The
native goal, or the Stop hook, keeps the run active. For pending local
verification or independent reviews, reconnect to the existing job and use
`review.progress` or `gatereeve review watch --follow` for reviewers. For hosted
CI or review bots on an existing PR, wait with a PR watcher. Do not create an
intermediate PR to wait for local work. Blockers and the endpoint follow the
delivery procedure `next` names: in hosted delivery a real blocker gets an open PR
listing it, then `goal.park`, then a question, and a human `run.continue` resumes
the run; in a Warren-managed workload the agent records `goal.park` without a PR
(the host asks the human) and ends without claiming delivery, and the endpoint is the host's acknowledgement of the
handoff. The grant
also covers the test methods needed to prove the change, even where project
files say to ask first. List each method where the delivery procedure publishes
the change (the PR description in hosted delivery). Production, data deletion
and harness approvals are excluded. Use the `goal` skill to grant a new goal run or
to raise an existing one, for example after a human-led interview.
