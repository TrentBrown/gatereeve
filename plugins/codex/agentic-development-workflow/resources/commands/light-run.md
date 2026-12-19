# Light Run Procedure

Use this procedure only when the current run's `status` reports
`dials.rigor: light`, or when the human has just answered "light" to the
up-front "full or light?" question. Read
`<plugin-root>/resources/PROTOCOL.md` (Run dials, Light rigor, Tripwires,
Delegated autonomy, Delivery targets) for the exact operation inputs. Do not load the full planning procedures
(design, spec-draft, spec-validate, plan, branch-bootstrap) for a light run.

## 1. Choose and start

- Light is an explicit per-run human choice. No configuration makes a run light,
  and "forgot to choose" means full.
- Start the run with `run.start` and
  `rigor: {value: "light", authority: <the human's observed instruction>, reason}`.
  Autonomy stays `supervised` unless the human explicitly grants delegated or autonomous authority for this run. New runs default to `sliceDelivery: local`; choose `hosted` explicitly for intermediate PRs. Resumption preserves the recorded policy.
- Delivery needs a workspace configuration. In a repository with a GitHub remote
  and no `.agentic-workflow.json`, `run.start` writes a minimal one (this branch as
  the feature, the default branch as integration and release, excluded locally) and
  `status` `workspace` reports it. If `run.start` stops because an existing
  configuration names another feature, stop and ask the human: record their answer
  as `workspace: {confirmFeature: <that featureId>, authority}` or
  `workspace: {replace: true, authority}`. Never pick one yourself.
- A full run never becomes light. To work light after starting full, start a new
  light run on a new topic branch and feature home; the old run and its evidence
  stay retained.

## 2. Write the brief

`brief.md` in the feature home is the run's only planning commitment. It needs
these headings (content is the agent's; GateReeve checks the structure):

```markdown
# Brief - <featureId>

## Goal
What the change must achieve, in observable terms.

## Scope
What is in and out: files, behavior, interfaces.

## Findings log
- Dated notes on discoveries, decisions and scope questions during the run.
```

Optionally add a `## Failure model` section (the handled conditions, and what
happens outside them). There is no lint on it. Reviewers rate a finding whose
trigger lies outside a stated model as low; without the section, nothing is
low merely for lying outside a model.

No interview, design, spec, plan, issues or spec validation is required.

## 3. Get implementation authority

**Supervised.** Show the brief to the human and wait. Record their explicit
confirmation as `human.decide` kind `authorize-implementation` against the
brief-derived subject from `status` `commitments`. Appending to the findings log
keeps that authority (the subject stays the authorized one). Any other change to
the brief invalidates it: show the changed brief and record a new authorization
before continuing. `amend` is not used in a light run. If the run was delegated, a
human re-authorization of a brief changed outside its findings log also returns
the run to supervised.

**Delegated** (only when the human delegated this run by name). Run
`planning.review` with `artifact: "brief"` in a fresh independent context. On
PASS, record `authorize-implementation` with authority
`{kind: "delegated-evaluator", delegation: <status delegation.event>, evaluation: <the PLANNING_REVIEWED event>}`.
A FAIL means fix the brief and review again, or hand back. Updating the findings
log keeps the authorization; any other change to the brief (preamble, goal, scope, sub-headings or other sections) is a scope
change that hands control back to the human. After any hand-back, stop: a human
`authorize-implementation` is needed before more implementation, candidates or
gates.

## 4. Implement and keep the findings log

Work freely within the authorized phase. Keep the findings log current. If the
work turns out to need design or specification (risky schema, auth, public API or
data-deletion changes, or a scope the brief does not cover), raise rigor with
`run.set-dial` `{dial: "rigor", value: "full", reason}`; then backfill interview,
design, spec, plan and issues and follow the full workflow.

**Tripwires.** `candidate.prepare` classifies the change (migrations/schema,
auth/security, secrets, public API, data deletion, plus the repository's
`.gatereeve/tripwires.json`), and acceptance checks it again. The result's
`tripwires` and `status` `tripwires` list the hits.

- Supervised: a hit blocks acceptance. Stop and show the hits to the human. Either
  raise rigor to full, or record their explicit decision to stay light as
  `human.decide` kind `stay-light` with `subject` = `status` `tripwires.subject`
  and their reason. Never record stay-light on your own judgment. A later
  candidate with new hits needs a new decision.
- Delegated: a hit raises rigor to full automatically. Continue with the full
  workflow (delegated planning still needs independent planning review PASSes).

## 5. Acceptance

Light acceptance requires the same gates as full: `context`, `review`,
`verification`, `dependency-scan` and `packet`, and `retention` at completion.

- Prepare the candidate with `criteria: ["brief"]` (no rubric IDs).
- Run `verification` with real checks. Record provenance honestly: agent-run
  receipts, hosted CI on the exact head, or none. "No CI checks" is never green CI.
  When the recorded run requires code health, include a `purpose: "code-health"`
  check in each round's Verification, for local and hosted slices; for hosted
  SLICE or final FEATURE include it in the final `ci` Verification as well.
  Follow PROTOCOL.md (Code health); no new exception is implied by local delivery.
- Select two different providers with `review.select` and run `review.execute` in two fresh, independent contexts in parallel. It assesses code defects and
  interactions, verification sufficiency and scope against the brief's goal and
  scope. `spec`, `judge`, `reconcile` and `triage` are refused for a brief-based
  candidate; `code`, `pattern` and `explanation` remain available.
- Run `gate.execute ["dependency-scan"]` on the prepared candidate. With no
  dependency manifest changed it passes without calling a scanner. Static
  pyproject.toml runtime pins need Python 3.11+ and pip-audit. npm needs
  vulnicide 1.3.0 or later and an authenticated Snyk CLI. While
  implementing, after an npm manifest or lockfile change, scan the working tree
  first (`vulnicide deps build --target <dir>`, then
  `vulnicide deps explain --target <dir>`) and fix high or critical findings
  with the remediate-vuln skill. On a FAIL, follow the next step the result
  names, then rerun the gate. An UNAVAILABLE scan needs a human whole-gate
  waiver, and a FAIL needs one naming each finding. A delegated or goal run
  can't accept either.
- Light reviewers hold documentation and operations prose to a "good enough"
  bar: a finding about it blocks only when a reader following the text as
  written reaches a wrong or unsafe outcome (a wrong command, flag, path or
  value; a missing warning before a destructive or irreversible step; a
  contradiction with the shipped code or the brief). Wording, style,
  structure, narrower restatements and suggestions to document more are low.
  Documentation the brief asks for is still a requirement.
- Delivery follows the procedure that `next` (or `status`) names in
  `delivery.procedure`, with the command for the next step in `delivery.next`;
  the core chooses it from the run's recorded state, never the agent. Light runs
  use the same procedures as full runs:
  - `delivery-local-slice.md` for a `SLICE` under local slice delivery:
    candidate-specific human `accept` when supervised, or qualifying recorded
    unattended authority and current mandatory proof, then `slice.integrate`;
    no intermediate PR, hosted CI, `review.publish` or `merge.prepare`. Do not
    waive mandatory proof.
  - `delivery-hosted.md` for a standalone hosted SLICE or final FEATURE:
    `review.publish` before presenting the PR, the hosted CI policy, the human's
    `accept` when supervised, and for a delegated `SLICE` PR into a distinct
    integration branch with every required gate PASS, `merge.prepare` then
    `delegation.apply`. A `FEATURE` PR, release-branch target or gate failure
    requires the applicable human decision.
  - `delivery-warren-managed.md` inside a recorded Warren admission: the host
    delivers after `warren handoff`.

## 6. Merge (hosted delivery only)

If `merge.prepare` reports that the workspace has no configuration, run the
`workspace.configure` operation it names (or ask the human to write the file when
the repository has no GitHub remote).

Merges go through `merge.prepare` and `merge.execute`, never a shell
`gh pr merge`, `gh api` merge call or `git push` to the integration or release
branch (the PreToolUse guard denies the common forms on a best-effort basis). A
release-branch merge needs a per-PR human instruction ("merge #N") recorded as
`authorize-merge`; the agent then runs `merge.execute`. A hosting-rule refusal is
an external blocker to report to the human, not a gate failure.

## 7. Delegation hand-back

Under delegation, stop and hand control back to the human when any trigger fires.
GateReeve records the hand-back itself for an amendment or brief scope change, an
external merge blocker and observed loss of release-branch protection. When you
are uncertain, hand back yourself with `run.set-dial`
`{dial: "autonomy", value: "supervised", actor: "agent", reason}`; that is always
allowed. Only the human can delegate again.


## Autonomous light runs

An explicit autonomous named-run grant retains the original human goal and
constraints. Independent brief planning review must assess that mandate before
`autonomous-evaluator` authorization. In-mandate brief changes require fresh
independent assessment and renewed authority without routine human handback;
the agent cannot change the mandate. Tripwires escalate to full with the mandate
preserved. Both complete provider perspectives remain required. Eligible dissent
may receive a separately recorded autonomous adjudication and diminishing-returns
stop; missing reviews, failed mandatory checks and mandate violations still
block. Final release merge remains separately authorized. See PROTOCOL.md.
