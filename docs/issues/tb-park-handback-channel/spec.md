# Spec - tb-park-handback-channel

**Feature:** `tb-park-handback-channel`
**Created:** 2026-12-04
**Issue:** #224 (program #219, P1)
**Design:** `design.md` (approved 2026-12-04). Agent decisions S0–S9 are in `scratchpad.md`.

## Summary

When this branch is complete, a GateReeve run that parks produces a structured question. On a Warren host, a one-shot `gatereeve warren sweep` does five things:
- posts the question to the Warren questions inbox, to the GitHub issue or PR, and to the human by Slack DM, exactly once per channel;
- turns the human's answer into recorded human authority and resumes the workflow from its checkpoint;
- cancels on withdrawal;
- restarts dead controllers;
- sends a daily digest.

A minimal host policy file pre-authorizes known kinds of authority questions at dispatch. Each authority answer that a policy-file kind can express (design Change C1) shows a paste-ready policy snippet that would have pre-authorized it.

### Scope of this run and its sibling runs

Decision S7 splits the work across three repositories:

| Repository | Run | Delivers |
|---|---|---|
| GateReeve | this run | park record, sweep, channels, answer translation, `warren answer`, policy file, snippets, protocol and docs. Owns the Warren API contract (AC5). |
| Warren fork | sibling run `tb-park-handback-channel` in `TrentBrown/warren` | the questions inbox implementing the AC5 contract, plus its console pages |
| Fleet | sibling run `tb-park-handback-channel` in `TrentBrown/fleet` | the Dagu job running the sweep on Playpen |

Rows R1–R14, R18, R20 and R21 are this run's acceptance. R15 (contract) and R19 (Warren console) are cross-repo proof, gathered against the Warren sibling PR head. R16–R17 are post-merge rows.

## Definition of Done

The global Definition of Done applies. In addition:
- Protocol changes stay identical across `plugin-src/shared/resources/protocol/current`, the CLI stage and `apps/desktop/resources` (parity test green).
- `PROTOCOL.md`, the `goal` skill and `USER-GUIDE.md` (Warren operator section) describe the new inputs, the commands and the policy file.

## Failure model

Handled conditions:
- **Hosts:** a single Warren host (Playpen) with one host config, one lifecycle ledger and up to 50 workflows in the ledger, as in #213.
- **Sweep runs:** a sweep may be started up to once a minute, killed at any point, or overlap a running coordinator. Overlapping sweeps are prevented by Dagu `overlap_policy: skip` and by a sweep lock file.
- **Channel failures:** each channel can fail on its own:
  - Warren unreachable, or lacking the `questions` capability;
  - `gh` failing or rate-limited;
  - Slack returning `ok:false`, timing out, or not configured.
- **Answers:** an answer can arrive within 0 seconds or after weeks. A late answer may follow a release-target advance.
- **Withdrawal and policy:** a question can be withdrawn instead of answered. The policy file can be absent, valid, or invalid.

Outside the model, the feature detects and refuses with a clear error, never a silent best effort:
- **Invalid policy file:** malformed, with unknown keys, not private, or over 64 KiB. Dispatch refuses it and names the file and key. The policy is never partly applied. The sweep never reads the live policy file: it uses each workflow's dispatch snapshot, so a bad edit after dispatch can't block a dispatched workflow.
- **Inconsistent answers:** a question whose recorded answer disagrees with the ledger's park, for example a different checkpoint or workflow. The sweep records `answer-rejected` with the reason, posts the reason to the question as an outcome, and does not dispatch.
- **Multiple Warren instances,** or a host config naming a different instance than the workflow's admission: refused with the existing instance-mismatch error.
- **A park in a non-goal run:** `goal.park` refuses as today.

## Acceptance Criteria

- **AC1. Structured park record.**
  - Every new park produces one record with these fields:
    - `parkId`, a stable digest;
    - `question`, 1–2 sentences, at most 500 characters;
    - `context`: blockers, evidence links, issue/PR, run ID, checkpoint ID;
    - `options`: 1–8 entries, each `{id, label, consequences, authorizes}`, where `authorizes` is one grant fragment from the fragment table below. At most 4 come from the cause row or the agent, and the rest are the standard options;
    - `recommended`: an option ID plus a reason;
    - `reasonClass` and `classifiedBy`.
  - **In-workload parks:** `goal.park` requires `question` (with `reasonClass` from `authority | judgment | clarification | external`) in every goal run. Inside a managed Warren workload it accepts no `pr`. Outside one it still requires the open PR listing every blocker.
  - **Standalone (T3) parks:** `goal.park` outside Warren records the full record in `PARKED`: `parkId` (digest of run ID, event sequence and question), `context` (blockers, evidence, the PR, run ID), the agent's options, `recommended`, `reasonClass` and `classifiedBy: agent`. `status.goal.park` shows it.
  - **Agent options:** an agent's `goal.park` question carries 1–4 options. Each has an `authorizes` fragment of kind `remedy`, `retry`, `accept-risk` or `new-work`.
  - **Host parks:** the host builds the record from the in-workload `PARKED` question when the checkpoint holds an unresolved one. Otherwise it uses the handback-cause table below, with `classifiedBy: host`.
- **AC2. Sweep notices and notifies.**
  - `gatereeve warren sweep --host-config <path>` visits each non-terminal workflow in the ledger once per invocation, within a time budget (default 240 seconds). It visits workflows not reached by the previous sweep first. When the budget runs out it stops starting new work, records `sweep-incomplete` and exits nonzero.
  - For each new park it posts:
    - the question to the Warren inbox;
    - a GitHub comment to the workflow's PR if one exists, else its issue. The comment renders the park record and @-mentions the repository owner.
      - When the inbox post succeeded in the same or an earlier sweep, the comment links the inbox question.
      - Otherwise it shows the fallback `gatereeve warren answer` command for each option.
      - The inbox is posted before the comment within a sweep. A comment already posted without a link is not edited when a later sweep's inbox post succeeds.
    - one Slack DM line linking the inbox question page, or the GitHub comment when the inbox is unavailable.
  - Each channel's result is recorded in the ledger per posted question: the `parkId`, or `parkId#n` for an AC3 replacement. At most one post per channel per posted question is made across repeated sweeps. A park therefore gets one set of posts plus one set per replacement, and at most 3 replacements. Only failed channels are retried, under the S9 limits.
  - A Slack or GitHub failure never changes workflow state.
- **AC3. Answer to resume.**
  - The sweep translates each newly answered question as follows:

    | Answer | Effect |
    |---|---|
    | Option with an `extend-allowance` fragment | the existing allowance extension |
    | `remedy` fragment, or direction (free-text note on the "Direction" option) | a continuation whose remedy is the note or fragment text |
    | `accept-risk` fragment | a human `followup.decide` (`accept-risk`) for the named high follow-ups, then a continuation |
    | `new-work` fragment | a human `followup.decide` (`new-work`) for the named follow-ups, then a continuation |
    | `retry` fragment | a continuation with no remedy beyond "retry after the recorded external failure" |
    | `cancel` | the existing cancel path |
    | `handle-in-t3` | closes the question; the workflow stays parked |
    | Amendment | AC4 |

  - **Run state:** each resuming effect first records a human `run.continue` in the checkpoint, which clears the in-workload park.
  - **Authority:** each effect carries `human-confirmed` authority. Its instruction is the chosen option label plus the note, verbatim. Its context names the question ID, answer revision, `answeredAt`, Warren instance and `actor: operator`. This applies to the effects the sweep records, including the `run.continue` before an amendment continuation. The `amend` decision the continuation agent records later (AC4) uses the note alone as its instruction.
  - **Late answers:** a stale answer after release-target drift first runs the existing target refresh. It never causes a new park merely for being stale.
  - **Closing:** after acting, the sweep posts an outcome to the question and a follow-up GitHub comment giving the answer, its effect, the verbatim note and the snippet when AC7 calls for one. Then it starts a detached `coordinate --recover-controller`.
- **AC4. Amendment answers.**
  - **Continuation:** the continuation receives the verbatim note, the question ID and the answer revision.
  - **First check:** the continuation prompt tells the agent to check that the amendment is clear enough before changing the spec. If it isn't, the agent parks again with a `clarification` question that has options, and with `context.followsQuestion` set to the earlier question ID. The host links the new park record to the earlier question.
  - **Recording:** otherwise the agent records `human.decide amend` with `human-confirmed` authority. Its instruction is the verbatim note and its context is the question ID and answer revision. The agent restates the change as a spec diff in the spec's `## Changes` section.
  - **Visibility:**
    - The published review summary gains a "Requirements changed mid-run by human answer" section listing each such amendment: its note, question link and the spec diff reference.
    - The diff only exists after the continuation records the `amend`. So when a later sweep first observes, in the checkpoint, an `amend` decision whose context names the question, it posts one "amendment recorded" GitHub comment with that diff, recorded as a notification. It also appends the diff as a question outcome.
- **AC5. Warren questions contract (owned here, implemented in the Warren sibling run).**
  - **Instance:** `GET /instance` advertises `capabilities.questions: true`.
  - **Create:** `POST /questions`. The body is `{projectId, runId?, externalKey, title, body, options[{id,label,description?,noteRequired?}], recommendedOptionId?, labels?[{id,label}], links[{label,url}]}`. `labels` are optional checkboxes the answerer may tick; Warren treats them as opaque. The call needs an operator token and is idempotent on `externalKey`. It returns `{question:{id,state:"open",...}}`.
  - **Read:** `GET /questions?state=&projectId=` and `GET /questions/:id`. Both are operator reads.
  - **Answer:** `POST /questions/:id/answer` with `{optionId, note?, labels?[]}`. `labels` must be IDs declared on the question, or the call returns 422. A note matching a secret pattern returns 422 naming the pattern class (not the value), leaves the question open, and stores nothing; the console shows the error. The patterns are private-key blocks, `xox*` Slack tokens, `ghp_`/`gho_`/`github_pat_` GitHub tokens, `AKIA` AWS keys, `sk-` API keys, and `Bearer` credentials. The same 422 applies to withdraw and outcome bodies. The `gatereeve warren answer` CLI applies the same patterns before recording. Only an open question can be answered; otherwise it returns 409. An unknown `optionId`, or a missing or blank note for an option with `noteRequired: true`, returns 422 and leaves the question open. GateReeve posts `noteRequired: true` for `direction` and `amend` options.
  - **Withdraw:** `POST /questions/:id/withdraw` with `{by: "console"|"controller", note?}`. Only an open question can be withdrawn; otherwise it returns 409.
  - **Outcome:** `POST /questions/:id/outcome` with `{key, body, links[]}`. It is append-only and accepted in every state (open, answered or withdrawn). It is idempotent on `(question, key)`: a repeat with the same key returns the existing outcome, and a different body under the same key returns 409. GateReeve uses the keys `answer`, `amendment` and `rejection-<n>`, so a sweep killed after posting and before recording the post creates no duplicate.
  - **Response fields:** responses carry `state` (`open|answered|withdrawn`), `answer{optionId,note,labels,revision,answeredAt}`, `withdrawal{by,note,at}` and `outcomes[]`.
  - **Warren run state is unchanged:** no paused state.
  - GateReeve's client uses exactly these routes and degrades to "inbox unavailable" when the capability is absent.
- **AC6. Policy file.**
  - **Location and validation:** an optional host-config key `policyFile` names a private JSON file (0600, single link, at most 64 KiB) with exact keys:
    - `schemaVersion: 1`;
    - `authority {instruction, context}`;
    - optional `continuationAllowance {autoExtendBy, maxTotal}`;
    - optional `codeHealthOptOut {repositories: ["owner/name"]}`;
    - optional `ciRemedies [{repository, failedJob, failedStep, remedy}]`.
  - **Snapshot:** dispatch snapshots the policy digest and content into the ledger outside the admission identity. Later file edits, valid or invalid, do not affect a dispatched workflow. The sweep and coordinator read only the snapshot.
  - **Precedence:** an explicit per-run input for the same kind and scope wins: the grant allowance, `--ci-remedy-policy`, or a recorded opt-out or decision. The policy fills only unset kinds and never narrows or revokes an explicit grant.
    - **Allowance:** the grant's `continuationAllowance` is the initial allowance. The policy's `continuationAllowance` is a different kind: standing authority to extend after exhaustion. Both apply.
    - **Auto-extension:** at exhaustion, the sweep extends by `autoExtendBy` while the new total stays at most `maxTotal`. It never lowers an allowance, does nothing when the current allowance already meets `maxTotal`, and stops when a human extension or a park answer has already extended past the exhaustion.
  - **What each kind does:**
    - `codeHealthOptOut` is recorded as a human `opt-out-code-health` on the prepared run before admission, citing the policy authority and digest (#216 option B).
    - `continuationAllowance` auto-extends an allowance-exhausted park by `autoExtendBy`, up to `maxTotal`, instead of posting a question.
    - `ciRemedies` behave as `--ci-remedy-policy` for matching repository/job/step failures.
  - **Low follow-ups:** accept-risk is already the built-in default, so the policy has no key for it (S6).
- **AC7. Snippets and the fallback answer path.**
  - **Snippets:** design Change C1 limits snippets to authority answers with a policy-file kind. After an answer whose option authorizes `extend-allowance`, or `remedy` with a CI job/step, the question outcome and the GitHub follow-up comment contain a fenced JSON policy snippet. The snippet is valid against the AC6 schema and would have pre-authorized the same effect. Direction, amendment, stop, retry, `accept-risk` and `new-work` answers produce no snippet.
  - **High follow-ups:** accept-risk or new-work on high follow-ups gets no snippet, because PROTOCOL forbids a default decision for highs (C1).
  - **No code-health answers:** code-health opt-out is only a pre-dispatch policy (#216 option B, S10). A mid-run code-health question is answered with direction, a remedy or "handle in T3", and gets no snippet.
  - **Fallback:** `gatereeve warren answer <workflow> --host-config <path> --option <id> [--note <text>]` records the same answer semantics without Warren. The next sweep acts on it.
    - **With the inbox:** when the inbox holds an open question for the park, the command answers it through the API. The provenance is then the Warren answer (question ID, answer revision, `answeredAt`, instance, `actor: operator`).
    - **Without the inbox:** the command records a ledger answer whose provenance is `source: cli`, the park ID, a ledger answer ID as the revision, `answeredAt`, the host OS user name, and `actor: host-operator`. The AC3 authority context carries these fields in place of the Warren ones.
    - **Inbox recovery:** when a ledger-only answer exists and the park's Warren question is still open, the next sweep that reaches Warren appends the outcome keyed `answered-elsewhere` (giving the CLI answer and its provenance). It then withdraws the question with `by: controller`, which changes no workflow state (AC8). A Warren question that was posted later for an already-answered park is withdrawn the same way.
    - **Duplicate answers:** a second answer to the same posted question, from either path, is refused. The CLI applies the same option and note validation as the inbox, before recording.
- **AC8. Withdrawal, controller recovery and digest.**
  - **Withdrawal:** a question withdrawn with `by: console` latches cancellation through the existing cancel path, with the withdrawal as authority. One withdrawn with `by: controller` changes nothing.
  - **Controller recovery:** a workflow whose Warren run is active but whose controller lock has no live owner gets one detached `coordinate --recover-controller` per sweep. A live owner is left alone.
  - **Digest:** at most once per local calendar day, one Slack DM lists, oldest first with their ages: open questions older than 24 hours, and parks marked "needs T3" after 3 rejected replacements that are still parked. With neither, no DM is sent.
  - **Retention:** park records, notifications, answers and digests are retained in the ledger and never deleted by the sweep.
  - **Verbatim means verbatim after redaction:** where this spec records a human note or option label "verbatim" (AC3 authority, AC4 amendment, continuation remedy, comments), it records the exact text after this redaction step. Each secret value is replaced by a fixed marker and nothing else changes. The ledger answer record also keeps the SHA-256 digest of the unredacted note, binding the record to the exact answer. Notes are also screened at entry (AC5), so a secret-like note is never stored in Warren.
  - **Secrets (design Constraints):** every surface GateReeve writes passes through redaction before it is written. Text a human types into Warren is screened by Warren's entry patterns (AC5); GateReeve's environment values and host paths never reach Warren except through GateReeve's own redacted writes. The surfaces are: the Warren question body and options, Warren outcomes, GitHub comments, Slack DMs and digests, ledger park, notification and answer records, and sweep stdout, stderr and detached-coordinator logs. Redaction covers the Slack bot token, the Warren token, GitHub tokens, the secret patterns in `tripwires.js`, environment-variable secret values, and private host paths (`tokenFile`, `policyFile`, the ledger and checkpoint roots).

### Handback-cause classification table (AC1)

| Host cause (current text or phase) | `reasonClass` | Default options |
|---|---|---|
| `continuation allowance exhausted` | authority | extend allowance by N (recommended N = 2); handle in T3; cancel |
| `non-remediable failure`, `repeated failure without retained progress` | judgment | remedy (direction); handle in T3; cancel |
| `blocked-ci` (no matching remedy) | authority | remedy for the failing job/step; handle in T3; cancel |
| `blocked-ci-unavailable`, `blocked-delivery`, `blocked-target`, `blocked-finalization`, `observation-timeout`, `No exact governed delivery` | external | retry (continue with no remedy); handle in T3; cancel |
| `Required follow-up decisions remain unresolved` (open highs) | authority | accept risk on the named highs; file new work and continue; handle in T3 |
| In-workload `PARKED` question | agent-proposed class | the agent's options, plus Direction, Amend requirements, Handle in T3, Cancel |

Every posted question also carries the standard options Direction, Amend requirements, Handle in T3 and Cancel, unless the row already includes them. A row never has more than 4 options of its own, so a question has at most 8.

### Grant-fragment table (AC1, AC3)

Each option's `authorizes` is exactly one of these objects, validated with exact keys:

| `kind` | Other keys | Note required |
|---|---|---|
| `extend-allowance` | `by`: integer 1–10 | no |
| `remedy` | `text`: 1–4000 characters; optional `ci {failedJob, failedStep}` | no |
| `retry` | none | no |
| `accept-risk` | `followUps`: 1–64 follow-up IDs | no |
| `new-work` | `followUps`: 1–64 follow-up IDs | no |
| `direction` | none | yes |
| `amend` | none | yes |
| `handle-in-t3` | none | no |
| `cancel` | none | no |

An answer selecting an option whose fragment requires a note, but supplying no note, is refused at entry by Warren (422) or the CLI. The sweep still rejects one as `answer-rejected` (R6) as a defence.

**Correction path after `answer-rejected`:**
- The rejected question is already answered, so the sweep does not withdraw it. It appends the rejection reason as an outcome (outcomes are allowed in every state), then posts a replacement question for the same park.
- Replacements are new notifications keyed `parkId#n`. The GitHub comment and Slack DM say it replaces the earlier question.
- After 3 replacements for one park, the sweep stops re-asking and lists the park in the daily digest as "needs T3".

## Rubric

A row that can only be checked after merge (release, deployment or live acceptance) starts its criterion with `After merge:`. Boundary reviews leave such rows out.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | `goal.park` takes the structured question (AC1) | A goal run in a managed workload records `PARKED` with a schema-valid `question` and no `pr`. A non-managed goal run still requires the PR, and its `PARKED` event and `status.goal.park` carry `parkId`, context (blockers, evidence, PR, run ID) and `recommended`. A missing or invalid `question`, or a class outside the four agent classes, is refused naming the field. | One of the pass conditions is unmet, including: park without question accepted, managed park requires PR, an invalid class accepted, or a standalone `PARKED` missing `parkId`, context or `recommended` | `node:test` core cases; PROTOCOL.md and goal skill diff |
| R2 | The host builds park records from the cause table (AC1) | For each host-cause row (every row except the in-workload `PARKED` row), a fixture handback yields a record with the listed `reasonClass` and `classifiedBy: host`. The record has a non-empty `question` of at most 500 characters, `context` with the blockers, run ID, checkpoint ID and issue or PR, and `recommended` naming one of its options with a reason. Its 1–8 options each have an `authorizes` fragment valid against the fragment table, and its `parkId` is stable across 2 rebuilds. An agent question with 5 options, or a fragment with an unknown key, is refused. An unresolved checkpoint `PARKED` question takes precedence, with `classifiedBy: agent`. | One of the pass conditions is unmet, including: missing row, a record missing the question, context or recommendation, unstable ID, an over-limit agent question accepted, or agent question ignored | `cli/test` unit cases |
| R3 | Each channel posts at most once per posted question (AC2) | Across 3 consecutive sweeps on one park, the ledger shows one post per channel. The normal GitHub comment contains the question, context blockers, every option label and the recommended option, and @-mentions the repository owner. When the inbox post succeeded first, the comment links that inbox question's page. With GitHub failing on sweep 1, sweep 2 posts only GitHub. Slack `uncertain` is not retried, and Slack `failed` is retried at most 3 times. | One of the pass conditions is unmet, including: duplicate post, a successful channel retried, a retry outside the S9 limits, or a normal comment missing the question, blockers, an option label, the recommendation or the mention | sweep tests with fake Warren, `gh` and Slack transports |
| R4 | Channel failures leave workflow state unchanged (AC2) | With Slack and GitHub both failing, the workflow lifecycle (phase, blocker, handback, revision) is byte-identical before and after the sweep, apart from notification records. With the inbox unavailable, the GitHub comment shows the fallback answer command instead of an inbox link, and the Slack line links the GitHub comment. | One of the pass conditions is unmet, including: state changed, or sweep aborted on a channel failure | sweep tests |
| R5 | Answers translate to recorded human authority and resume (AC3) | For each AC3 answer kind (for an amendment, the sweep's `run.continue`; the agent's `amend` is R8), the ledger and checkpoint show the expected effect: extension record, continuation reservation with remedy text, `FOLLOW_UP_DECIDED` (accept-risk or new-work), cancel latch, or closed question with the workflow still parked. Each has `human-confirmed` authority quoting the option label and note verbatim, with question and answer provenance in context. A `run.continue` precedes each resumption. A sweep killed after a Warren outcome post and before recording it creates no second outcome on the next sweep (the outcome key). For each kind, exactly one answer outcome and one answer follow-up comment are posted, giving the answer, its effect and the verbatim note, and no further answer outcome or answer comment on later sweeps. The amendment kind also gets the separate "amendment recorded" outcome and comment checked in R8. | One of the pass conditions is unmet, including: wrong effect, paraphrased instruction, missing provenance, a missing `run.continue`, or a missing or duplicate answer outcome or follow-up comment | sweep and operator tests on a real lifecycle ledger and a fixture checkpoint |
| R6 | The sweep refuses inconsistent answers (failure model) | An answer naming a different checkpoint or workflow, an unknown option, or a note-required option without a note records `answer-rejected`, posts a reason outcome, and reserves no dispatch. It then appends the reason as an outcome to the answered question (no withdrawal) and posts one replacement (`parkId#n`), up to 3, after which the park is listed as "needs T3" in the digest. The CLI refuses a note-required option without a note before recording. | One of the pass conditions is unmet, including: dispatch, silent ignore, a missing or extra replacement, a fourth replacement, or a missing "needs T3" digest entry | sweep test |
| R7 | Late answers refresh the target first (AC3) | With target drift recorded after the park, a late option answer runs the existing target refresh before its own effect and records no new park for staleness. | One of the pass conditions is unmet, including: new park, or effect applied on a stale target | operator test |
| R8 | The amendment path keeps the note verbatim (AC4) | The continuation remedy includes the verbatim note and its IDs. An `amend` decision whose instruction is the note and whose context holds the IDs is accepted. The published review summary lists it under "Requirements changed mid-run by human answer" with the note and question link. A sweep after the `amend` is checkpointed posts exactly one "amendment recorded" comment with the diff, and none on later sweeps. The continuation prompt for an amendment answer contains the clarity-first instruction. A `clarification` `goal.park` with `context.followsQuestion` yields a new park record linked to the earlier question, and no `amend` is recorded. | One of the pass conditions is unmet, including: paraphrase, missing section, missing IDs, or a missing or duplicate amendment comment | core/publication tests; controller prompt test |
| R9 | The policy file validates (AC6) | A valid file loads. Each of these is refused with a message naming the file and key: an unknown key, wrong schemaVersion, mode other than 0600, a hard link, over 64 KiB, or malformed JSON. Dispatch refuses an invalid file before any effect. A sweep with an invalid live file and a valid dispatch snapshot acts on the snapshot. | One of the pass conditions is unmet, including: partial apply, unnamed error, or the sweep reading the live file | `cli/test` cases |
| R10 | The policy is snapshotted at dispatch and precedence holds (AC6) | Dispatch records the policy digest and content outside `admissionId` (the admission identity is unchanged with and without a policy). Editing the file after dispatch changes nothing for that workflow. An explicit grant allowance or `--ci-remedy-policy` wins over a policy entry of the same kind and scope. | One of the pass conditions is unmet, including: identity change, live re-read, or policy overriding explicit input | lifecycle and operator tests |
| R11 | The policy kinds take effect (AC6) | `codeHealthOptOut` records a human `opt-out-code-health` on the prepared run before admission, so admission no longer refuses missing setup. With a grant allowance of 2 and policy `{autoExtendBy: 2, maxTotal: 6}`, exhaustion auto-extends to 4 and then 6 instead of posting, then parks. A grant allowance of 6 gets no auto-extension. `ciRemedies` triggers the automatic CI continuation for a matching failure. | One of the pass conditions is unmet, including: a kind ignored, exceeds `maxTotal`, or applied to the wrong repository | admission, operator and sweep tests |
| R12 | Snippets appear only for authority answers (AC7) | For `extend-allowance` and CI `remedy` answers, the outcome and follow-up comment carry a JSON snippet. The snippet validates against the AC6 schema, and the AC6 loader applied to it pre-authorizes the same effect. Direction, amendment, stop, retry, `accept-risk` and `new-work` answers carry none. | One of the pass conditions is unmet, including: missing, invalid or extra snippet | sweep tests |
| R13 | The `warren answer` fallback matches inbox semantics (AC7) | The CLI answer yields the same ledger effects as an inbox answer for each AC3 kind. With the inbox holding the question, it is answered through the API and carries Warren provenance. Without the inbox, the authority context carries the `source: cli` provenance fields. Invalid option IDs and a second answer to the same park are refused. After a ledger-only answer, a later sweep with Warren reachable posts the `answered-elsewhere` outcome and withdraws the still-open question with `by: controller`, leaving workflow state unchanged. | One of the pass conditions is unmet, including: divergent effect, or invalid option accepted | CLI tests |
| R14 | Withdrawal, controller recovery and digest work (AC8) | A console withdrawal latches cancel through the existing cancel path, with `human-confirmed` authority whose context names the question ID, the withdrawal time, the Warren instance and `actor: operator`, and whose instruction is the withdrawal note, or "withdrawn in Warren inbox" when there is none. A controller withdrawal changes nothing. A dead controller gets exactly one detached `coordinate --recover-controller` per sweep, and a live one none. The digest is sent at most once per calendar day. It lists open questions over 24 hours and still-parked "needs T3" parks, oldest first, and is skipped when there are neither. Records are retained. | One of the pass conditions is unmet, including: one of the listed behaviours missing or duplicated | sweep tests with an injected clock and process spawner |
| R15 | The GateReeve questions client matches the Warren contract (AC5) | A contract test runs GateReeve's client against a real local Warren server (`:memory:` SQLite) built from the Warren sibling PR head. It covers capability discovery, create (with idempotent repeat), list and get, answer (409 on a non-open question; 422 on an unknown option, a missing required note, or a secret-pattern note, leaving it open with nothing stored, which a following GET confirms), withdraw, and outcome. The client degrades to "inbox unavailable" against a server without the capability. | One of the pass conditions is unmet, including: a contract mismatch, or a crash without the capability | contract-test receipt naming the Warren commit |
| R18 | The sweep covers the ledger within its budget (AC2, failure model) | With 50 non-terminal workflows and fast fake channels, one sweep processes all 50 within the budget. With channels made slow enough to exhaust an injected budget after k workflows, the sweep stops starting work, records `sweep-incomplete` naming the remaining count, and exits nonzero. The next sweep starts with the unvisited workflows first. | One of the pass conditions is unmet, including: a workflow silently skipped, budget overrun, or the same workflows starved across sweeps | sweep tests with an injected clock |
| R19 | The Warren console answers questions on phone and desktop (design §4) | On the Warren sibling PR head, the "Needs input" list shows open questions with their ages. The question page shows the body, the options with the recommended one marked, a note field, Answer and Withdraw, and outcomes after answering. Answering and withdrawing change the state through the AC5 routes. Empty, loading and error states render. These are shown at phone (390 px) and desktop widths, light and dark. | One of the pass conditions is unmet, including: a missing element, a failed action, or a broken layout at phone width | the Warren PR's `ui-visual` CI check plus browser-automation screenshots and an answer/withdraw run against a local Warren server |
| R20 | The human can reclassify a park as a GateReeve false block (design D2, S3) | Every posted question declares the label `false-block` ("This park was a GateReeve false block"). An answer carrying it records `reclassifiedAs: false-block` with the answer provenance on the park record, keeps the original `reasonClass`, and still applies the chosen option's effect. The CLI fallback accepts `--label false-block` with the same result. `status --json` shows both classes. | One of the pass conditions is unmet, including: the label is missing, the original class is overwritten, or the effect is skipped | sweep and CLI tests; contract test of labels |
| R21 | No secret reaches a published or stored park surface (AC8 secrets) | With fixture secrets seeded into blockers, failure reasons, notes and the environment (a Slack token, the Warren token, a GitHub token, an AWS-style key, and the `tokenFile` and `policyFile` paths), a full park → notify → answer → amendment-recorded → digest cycle captures every surface listed in AC8. A scan finds none of the seeded values, and redaction markers appear where they were. Recorded authority instructions equal the redacted note exactly, and the ledger answer holds the digest of the unredacted note. A secret-pattern note is refused by the CLI before recording, and by Warren (checked in R15) before storing. | One of the pass conditions is unmet, including: a seeded value appears on a surface | sweep test capturing the fake Warren, `gh` and Slack request bodies, the ledger rows and the logs |
| R16 | After merge: Playpen runs the sweep under Dagu | The Fleet DAG is installed on Playpen and `dagu validate` passes. A first scheduled sweep exits 0 with every workflow processed and no secrets in the log. | One of the pass conditions is unmet, including: validation failure, sweep error, or secret in log | Dagu run log, redacted |
| R17 | After merge: live round trip | A deliberately parked test workflow on Playpen produces an inbox question, GitHub comment and Slack DM within 10 minutes. An inbox answer resumes it from its checkpoint within 10 minutes, without other intervention. | One of the pass conditions is unmet, including: a channel missing, or resume needing manual steps | ledger records, comment URL, DM timestamp |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.
