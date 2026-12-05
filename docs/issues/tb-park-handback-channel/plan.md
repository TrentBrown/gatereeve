# Plan - tb-park-handback-channel

**Feature:** `tb-park-handback-channel`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-12-04

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.
- `scratchpad.md` S0–S9 record the agent decisions taken while specifying.

## Strategy

The GateReeve work lives in the protocol modules under `plugin-src/shared/resources/protocol/current/`, so the desktop and CLI copies stay byte-identical. New logic goes into small new modules rather than growing `warren-operator.js`:

| Module | Purpose |
|---|---|
| `warren-park.js` | Park record schema, the cause table and `parkId` |
| `warren-policy.js` | Policy file loading, validation, snapshot, precedence and snippets |
| `warren-questions.js` | Warren questions client and the channel transports for Warren, GitHub comments and Slack |
| `warren-sweep.js` | Sweep orchestration, the notification ledger, answer translation, withdrawal, recovery and digest |

Existing modules change only at their seams:

| Module | Change |
|---|---|
| `goal.js` / `core.js` | `goal.park` `question`, and the managed no-PR park |
| `warren-lifecycle.js` | `list()`, plus `policy-snapshot`, `park-recorded`, `notification`, `answer` and `digest` records through the existing idempotent `change()` |
| `warren-operator.js` | Host-config `policyFile`; dispatch applies the policy; coordinate consults the dispatch snapshot (never the live file) for CI remedies and the auto-extension; `blockedHandback` records the park record |
| `warren-controller.js` | The continuation prompt carries the answer, and the workload agent is told to use `goal.park` with a question |
| `publication.js` | The "Requirements changed mid-run by human answer" section |
| `cli/src/commands/warren.js` | `sweep` and `answer` subcommands |

### Testing

- Every behaviour is tested with `node:test` against a real lifecycle ledger in private scratch. Warren, `gh`, Slack, the clock and the process spawner are injected, following the existing coordinator tests.
- One contract test runs the real questions client against a real local Warren server built from the Warren sibling PR head (R15). It is a named Verification check with stable arguments; the Warren commit is recorded in the receipt, not the arguments.

### Sequencing and dependencies

- **Base:** start on `main` at 6f83ea4f.
- **#222 (P0-1, #216 option B):** it touches `warren-operator.js`, `warren-lifecycle.js` and `warren-controller.js`. Merge `main` into this branch once #222 merges, before the final candidate, and refresh `featureBaseSha` as the memory note on moving `main` describes.
  - The policy's code-health opt-out only needs the pre-dispatch opt-out check, which is already on `main` (`warren-admission.js:127-131`). So nothing waits on #222 except the conflict-free merge.
- **The Warren sibling run** starts after this run's implementation authorization. It runs in a `tb-park-handback-channel` worktree of `TrentBrown/warren`, with its own full-rigor planning restating AC5. GateReeve unit tests use a fake client, so the GateReeve slices don't wait on it. Only R15 does.
- **The Fleet sibling run** comes last. Its DAG names a released `gatereeve` binary path, so it follows the GateReeve release containing `warren sweep`. Installing on Playpen (R16, R17) is a separately authorized deployment, outside this goal grant.

### Local slices (sliceDelivery: local)

| Slice | Steps |
|---|---|
| Slice A | P1–P2 |
| Slice B | P3–P4 |
| Slice C | P5–P7 |
| Slice D | P8–P10 |
| Then | the FEATURE candidate and one GateReeve PR |

## Steps

- **P1.** Park record module (`warren-park.js`): question schema validation, the cause table from the spec, stable `parkId` (digest of workflow, checkpoint, cause and question), the grant-fragment kinds exactly as in the spec's fragment table (`extend-allowance`, `remedy`, `retry`, `accept-risk`, `new-work`, `direction`, `amend`, `handle-in-t3`, `cancel`) and the standard options. **Advances:** R2.
- **P2.** `goal.park` `question` input: required in goal runs, four agent classes, no `pr` inside a managed workload (`runtime.warrenCheckpoint` present). Status shows the question. Update PROTOCOL.md (Goal autonomy, operations table), the goal skill and the Warren controller prompt line on blockers. Stage the protocol copies. **Advances:** R1.
- **P3.** Lifecycle ledger additions:
  - `list()` of workflows;
  - park record, notification, answer, answer-rejected and digest records;
  - a host-side record when the checkpoint `PARKED` question is unresolved.
  - `blockedHandback` and the coordinate park paths record the park record next to the existing `handback`, keeping its fields.

  **Advances:** R2, R14 (retention).
- **P4.** Policy file (`warren-policy.js`):
  - Validation: exact keys, private file, 64 KiB.
  - Host-config `policyFile` key, and the dispatch snapshot outside `admissionId`.
  - Precedence over the grant allowance and `--ci-remedy-policy`.
  - Code-health opt-out recorded on the prepared run before admission.
  - Auto-extension at allowance exhaustion, up to `maxTotal`, and CI remedies matched by repository/job/step.
  - Snippet generation, round-tripping through the loader.

  **Advances:** R9, R10, R11, R12.
- **P5.** Questions client and transports (`warren-questions.js`):
  - A Warren client for the AC5 routes, using `warren-api.js` transport rules (HTTPS or loopback, no redirects, timeouts, idempotency key = `parkId`) and capability discovery.
  - GitHub comment through a narrow `gh api` allow-list: list comments with the marker search, then post.
  - Slack `chat.postMessage` modelled on Fleet's `SlackNotifier`: token from the environment through the request body, never argv; `not-configured`, `failed` and `uncertain` receipts.
  - Comment, DM and digest rendering, with redaction through the existing redactor.

  **Advances:** R3, R4, R15.
- **P6.** Sweep (`warren-sweep.js` plus the `gatereeve warren sweep` command):
  - a sweep lock;
  - a time budget;
  - a per-workflow loop over `list()`;
  - new-park posting per channel, with retry limits;
  - inbox-unavailable fallback links;
  - dead-controller detection through the existing lock rules, and a detached coordinator spawn;
  - the daily digest with an injected clock;
  - visiting unvisited workflows first, and recording `sweep-incomplete` when the budget runs out.

  **Advances:** R3, R4, R14, R18.
- **P7.** Answer translation:
  - the fragment kinds in the spec table map to existing effects: `extendWarrenOperator`, `continueWarrenAfterEnd`, CI and target continuations, `followup.decide`, cancel, and close;
  - checkpoint writes of `run.continue` and `followup.decide`, following the `recordWarrenCodeHealthOptOut` restore → decide → CAS-publish pattern;
  - provenance in the authority context;
  - the `false-block` label recorded as `reclassifiedAs`, keeping the original class;
  - keyed outcome posts (`answer`, `amendment`, `rejection-<n>`);
  - target refresh first for late answers;
  - `answer-rejected` on mismatch;
  - outcome post and follow-up comment with the snippet.

  **Advances:** R5, R6, R7, R12.
- **P8.** Amendment path:
  - the continuation prompt carries the verbatim note and IDs, with the clarity-first instruction;
  - `context.followsQuestion` on a clarification park links the new park record to the earlier question;
  - the publication section listing human-answer amendments, found from `amend` decisions whose context carries question provenance;
  - the sweep posts one "amendment recorded" comment and outcome once the checkpoint holds the `amend` naming the question.

  **Advances:** R8.
- **P9.** `gatereeve warren answer` CLI: the same translation input as an inbox answer, recorded in the ledger, and marks the inbox question answered when present. **Advances:** R13.
- **P10.** Warren contract test, plus docs (USER-GUIDE Warren operator section: sweep, answer, policy file, Dagu pointer). The contract test boots the Warren sibling PR head with `bun` on `:memory:` SQLite and runs the client scenarios. **Advances:** R15.

## Verification

- **Focused:** new `cli/test/warren-park.test.js`, `warren-policy.test.js`, `warren-questions.test.js`, `warren-sweep.test.js`, plus additions to `current-goal` (or the existing goal tests), `warren-lifecycle`, `warren-operator`, `warren-admission` and the publication tests.
- **Broad:** the CLI `npm test` suite and the protocol parity test, through GateReeve Verification receipts. The `code-health` and `dependency-scan` gates (no manifest change is expected).
- **Contract and console:** the R15 check, and the R19 console screenshots and answer/withdraw run, against the Warren sibling PR head.
- **Final step:** run full rubric evaluation and produce the completion report. R16–R17 are post-merge, owned by the Fleet sibling run and the deployment authorization.
