# Interview - tb-coordinator-transient-retry

**Feature start:** 2026-12-07
**Status:** closed 2026-12-07

Design record for #255: the Warren coordinator parks as "external" when one
read-only GitHub call fails transiently. Part of the Warren autonomy program
tracked in #219. This is a goal run: Trent approved it ("Retry, and start
#255"), and goal runs do the interview, design, spec and plan themselves. The
agent answered every question below from the issue, its comment and the code
at `91cecdcf` (`main`, after #250, #252 and #256 merged).

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and **Reversibility:**.

## Context at interview start

- Branch `tb-coordinator-transient-retry` at `91cecdcf`, equal to
  `origin/main`.
- **The two observed failures (#233 live run, 2026-12-07).**
  1. `gh api … repos/<pilot>/pulls?state=all&head=<owner>:<branch>&per_page=100`
     failed with `gh: Server Error (HTTP 502)` while the coordinator was
     applying the pre-approved CI remedy. That request is
     `observeTopicPullRequests` (`github-issues.js`), reached from
     `observeWarrenFinalDelivery` inside `observeAttempt`/`observeSet`, inside
     the CI-remedy `try` of `coordinateWarrenOperator`. The catch there
     (`warren-operator.js:617-627`) retries only "inventory changed during
     observation" and "not current on the complete exact-head inventory";
     everything else returns `blocked-ci-unavailable` and parks.
  2. `gh api … repos/<pilot>/commits/<head>/check-runs?filter=latest&per_page=100`
     failed with `unexpected end of JSON input` after hosted CI was already
     green. That request is `observeCommitChecks`, reached through
     `discoverWarrenHostedCi` → `observeWarrenHostedSet`. The `discover` catch
     (`warren-operator.js:579-583`) parks with "Exact-head hosted CI/check
     inventory unavailable or delivery identity changed".
- **Transports on the coordinator's path.** All GitHub reads the coordinator
  makes go through two places:
  - the default `api` of `githubIssueTracker` (`github-issues.js`):
    `JSON.parse` of `gh api --hostname github.com <path>` stdout, used by
    `observeBranch`, `observeProtection`, `observeTopicPullRequests`,
    `observeFastForward`, `observeCommitChecks` and `observeActionsRuns`;
  - `fetchValidationRun` and `paginatedItems` (`validation-scope.js`), used
    for each Actions run attempt and its jobs.
  Both issue only `gh api` GET requests (no `--method`, no fields).
- **Writes on the coordinator's path.** The Warren dispatch POST
  (`dispatchWarrenWorkflow`), ledger records, the blocked-draft PR edits
  (`publishWarrenBlockedDraft`, `gh api --method PATCH`, `gh pr ready`) and
  finalization's publication. Dispatch reserves the request in the ledger
  (`lifecycle.pending`) before it posts.
- **Event stream.** `onObserved` is the coordinator's event channel: the CLI
  prints each value as one JSON line, and the sweep runs the coordinator
  through a redacting log (`coordinate-<workflow>-<ts>.log`).
- **Tests.** `cli/test/warren-lifecycle.test.js` (741 lines) holds the
  `deliveredOperatorFixture` that drives `coordinateWarrenOperator` with
  injected observers.

## Q1. Where should a transient failure be recognized?

**Question:** Should the coordinator classify any error message that looks
transient, or should only the read transports mark their own failures?

**Answer:** The read transports mark them. `githubIssueTracker`'s default
`api` and `validation-scope.js`'s reads wrap their failures in an error that
carries `transient: true` when the failure is transient. The coordinator
retries only errors with that mark. A write (Warren dispatch, PR edit,
publication) never produces the mark, so a 5xx on a write still fails closed,
even if its message looks the same.

**Answered by:** agent

**Options:** (a) string-match the message in the coordinator's catches;
(b) mark errors at the read-only transports and retry only marked errors.

**Reversibility:** high; the mark is an extra property on a thrown error.

**Decision:** (b). It proves "read-only" by provenance rather than by
message text, which is what the mandate's first constraint asks for.

## Q2. Which failures count as transient?

**Question:** Which `gh` read failures are transient, and which stay
fail-closed?

**Answer:** Transient:
- an HTTP 5xx from GitHub (`gh` prints `HTTP 5xx`, e.g.
  `gh: Server Error (HTTP 502)`);
- a network failure: connection reset/refused/timeout, DNS lookup failure,
  TLS handshake timeout, `i/o timeout`, unexpected EOF, `error connecting to`;
- the `gh` process timing out (killed by the 30-second `execFile` timeout);
- an empty or truncated JSON body: `gh` reporting `unexpected end of JSON
  input`, or a successful `gh` exit whose stdout `JSON.parse` rejects.

Not transient (fail closed straight away): any HTTP 4xx (401, 403, 404, 422,
and also 403/429 rate limits), a missing `gh` executable, a non-JSON error
the classifier doesn't recognize, and every validation (`requireThat`) error
raised after a successful read, such as a delivery identity change.

**Answered by:** agent

**Options:** (a) also retry 403/429 rate limits; (b) treat every 4xx as
fail-closed, as the mandate says.

**Reversibility:** high; the classifier is one pure function with tests.

**Decision:** (b). A 4xx is checked first, so a message that names both a 4xx
and a 5xx-like word stays fail-closed. Rate limits stay a park; widening that
is a separate decision for Trent.

## Q3. Which coordinator catches retry?

**Question:** `coordinateWarrenOperator` has catches around
`observeBlocked`, `continueTarget`, `discover`, `finalize` and the CI-remedy
block, plus the known-unsent retry. Which should retry a transient read?

**Answer:**
- `observeBlocked` (prior delivered PR and protected target): yes. It is
  read-only.
- `discover` (exact-head CI inventory): yes. It is read-only apart from an
  idempotent ledger record of the observed PR.
- CI remedy (`observeAttempt`, then `continueCi`): yes, but only when the
  ledger shows no pending reservation after the failure. The marked error
  can only come from a read, and with nothing reserved no dispatch happened,
  so the next loop iteration re-observes from scratch and derives the same
  deterministic request identity.
- Target refresh (`continueTarget`): yes, under the same pending guard.
- `finalize`: yes (revised after design review round 1, see Q7).
- Known-unsent retry (`retryKnownUnsent`): no change. It already returns the
  non-parking `dispatch-pending` result with the original request retained.
- `serve` (workload observation through the Warren API): no change; it is not
  a GitHub read.

**Answered by:** agent

**Options:** (a) only the two catches seen in the live run; (b) every catch
whose work before the failure is read-only or guarded by the pending
reservation; (c) every catch, including finalization.

**Reversibility:** high; each site is one guarded call.

**Decision:** superseded by Q9. Round 1 chose (b) and Q7 chose (c); design
review round 2 showed that retrying whole stages can reissue writes, so Q9
moves the retry from the coordinator's catches to the single read.

## Q4. How long and how often does it retry?

**Question:** What is the retry budget and backoff?

**Answer:** Each retry site (stage) has its own count of consecutive
transient failures. A stage retries at most 5 times in a row, with backoff
5 s, 10 s, 20 s, 40 s, 60 s (doubling, capped at 60 s), about 2¼ minutes in
total. A successful pass through a stage resets that stage's count, so a later,
independent failure gets a fresh budget (revised after design review round 1,
see Q8). A retry starts only when its pause plus a 60-second observation
allowance ends before the coordinator's deadline (see Q8). The counts also
reset when a served workload ends and the deadline is extended (the existing
"own bounded window" rule). When the budget or the deadline runs out, the
coordinator parks exactly as before, and the blocker text says the failure
persisted after N transient retries.

**Answered by:** agent

**Options:** (a) retry until the deadline with a fixed pause; (b) a bounded
count of consecutive failures per stage with exponential backoff inside the
deadline; (c) a single retry; (d) one cumulative count per window.

**Reversibility:** high; constants in one module.

**Decision:** superseded by Q9, which keeps the numbers (5 retries, 5 s
doubling to 60 s) but counts them per read call rather than per stage.

## Q5. How is each retry recorded?

**Question:** Where does a retried failure show up?

**Answer:** Each retry emits one `onObserved` event
`{phase: 'transient-retry', read, attempt, limit, delayMs, error}`, where
`read` names the request (the API path without its query, or `gh pr view`)
and `error` is the first 300 characters of the message (revised by Q9: `read`
replaces the earlier `stage`). The CLI prints it as a JSON line, so it lands
in the sweep's coordinator log next to `ci-observed`. A park after exhausted
retries names the retry count in its blocker (`After N transient retries:`).

**Answered by:** agent

**Options:** (a) the `onObserved` event stream; (b) a new ledger operation.

**Reversibility:** high.

**Decision:** (a). A new ledger operation would change the lifecycle schema
for diagnostics only.

## Q6. Where does the code live, and how is it tested?

**Question:** `warren-operator.js` is already 645 lines. Where does the new
logic go, and how do the tests reproduce the live failures?

**Answer:** A new module `github-read.js` in `protocol/current` holds the
classifier, the marked error, the JSON read used by both transports, and the
in-place retry (revised by Q9). `warren-operator.js` only opens a retry
window around the coordinator. Tests:
- the classifier and the read against fake `execFile` results shaped like the
  two live failures (a `gh` exit with `gh: Server Error (HTTP 502)` on stderr;
  an empty stdout; a truncated `{"check_runs":[` body; `gh`'s own
  `unexpected end of JSON input`), plus 401/403/404/429, a missing
  executable and a timeout;
- the coordinator driven by the existing delivered fixture: a 502 from the
  topic-PR read during the CI remedy and an empty check-runs body during
  discovery each retry and then reach the same result as an undisturbed run;
  a persistent failure parks after the budget; a 4xx and an identity change
  park at once; a marked failure with a pending reservation is not retried;
  the retry events are emitted.
The delivered fixture moves into a test helper so the new test file can use
it. Each new test fails on `main` and passes on the fix.

**Answered by:** agent

**Options:** (a) add everything to `warren-operator.js` and
`warren-lifecycle.test.js`; (b) a new module and a new test file.

**Reversibility:** high.

**Decision:** (b). New files stay under the 200-line limit for new files.

## Design review round 1 (Codex, FAIL: F1-F3)

## Q7. Should finalization retry a transient read? (F1)

**Question:** The reviewer found that excluding `finalize` leaves a single
502 during finalization able to park, against the goal. Can finalization be
retried without repeating writes unsafely?

**Answer:** Yes. `finalizeWarrenHost` is built for re-entry. Each run restores
the store from the latest retained checkpoint, every core step runs under a
stable operation ID derived from the exact candidate and CI requests
(`run.continue`, the Verification gate via `warrenFinalVerificationOperation`,
`followup.decide`, `milestone.pass`, `review.publish`), and `flush` retains a
checkpoint after each. A replayed operation with the same ID and input returns
its recorded result. The remaining forge writes are idempotent:
`clearWarrenBlockedPresentation` is a no-op without a marker, `review.publish`
is idempotent, and follow-up issue creation deduplicates by marker. A human
"Retry" answer to a `blocked-finalization` park already re-runs the same
finalization through the sweep. So the coordinator retries `finalize` after a
marked read failure (stage `finalize`), which gives no authority beyond that
Retry. An unmarked error (a write failure, a refused publication, a contract
error) still parks at once. A transient failure that core records as a
non-passing Verification result, rather than throwing, still returns
`ready: false` and parks as today; the next finalization may re-execute it.

**Answered by:** agent

**Options:** (a) keep finalization out; (b) retry the whole finalization on a
marked read failure; (c) retry only the reads inside finalization.

**Reversibility:** high; one guarded call.

**Decision:** superseded by Q9, which chooses (c): design review round 2
showed that idempotence does not prove a write is never reissued.

## Q8. How is the deadline kept, and what is "persistent"? (F2, F3)

**Question:** The reviewer found that a retried observation could start just
before the deadline and run past it (F2), and that a window-wide count could
park a fresh, independent failure that was never retried (F3).

**Answer:**
- **Deadline (F2).** A retry starts only when its pause plus a 60-second
  observation allowance ends before the deadline. Each `gh` read is bounded by
  its 30-second timeout. When less time remains, the coordinator parks at once
  with the "persisted" blocker instead of starting an observation it cannot
  finish. The deadline is still checked before every loop iteration, as today.
- **Persistence (F3).** "Persistent" means 5 consecutive transient failures of
  the same stage. Each stage keeps its own count and a successful pass through
  that stage resets it (Q4).

**Answered by:** agent

**Options:** deadline: (a) pause only; (b) pause plus an observation
allowance; (c) abort an observation at the deadline. Persistence: (a) one
count per window; (b) consecutive per stage, reset on success.

**Reversibility:** high.

**Decision:** superseded by Q9: design review round 2 showed that a fixed
allowance does not bound an observation made of several reads.

## Design review round 2 (Codex, FAIL: F1-F3)

## Q9. Retry the stage, or retry the read? (F1-F3 of round 2)

**Question:** Round 2 found that retrying all of finalization can reissue an
earlier write (F1), that a fixed 60-second allowance does not bound an
observation made of several reads (F2), and that a transient failure inside
finalization's core Verification is recorded as a non-passing result rather
than thrown, so a stage-level retry never sees it (F3). What shape answers all
three?

**Answer:** Retry the single failed read, in place, and nothing else.
- `github-read.js` exposes `retriedRead(read, label)`. Inside a coordinator
  retry window it reissues `read` after a marked transient failure, at most 5
  times, with backoff 5 s, 10 s, 20 s, 40 s, 60 s. A reissue starts only if
  its pause plus the read's own timeout (30 s for `gh api` reads) ends before
  the window's deadline, and each reissued read is also cut off at the
  deadline. Every `gh` read is one process bounded by its timeout, so a
  retried read can never run past the coordinator's deadline (F2).
- `readGitHubJson` and `readGitHubLines` use it, so every GitHub read through
  `githubIssueTracker`'s default `api` and through `fetchValidationRun` /
  `paginatedItems` retries in place. Finalization's read-only `gh` adapter
  (`warrenPublicationGithub`: `gh api` GETs, `gh pr view`, the deduplicated
  `gh issue list`) uses it too. Its writes (`PATCH` of the PR body,
  `gh issue create`) and every Warren dispatch go through other paths and are
  never reissued (F1).
- The window is carried with `AsyncLocalStorage`. `coordinateWarrenOperator`
  opens it around its whole body, with the coordinator's current deadline,
  `wait` and `onObserved`. So the retry also reaches reads made inside core's
  Verification during finalization (`fetchValidationRun`), before core could
  record a non-passing result (F3), and reads inside `continueCi`,
  `continueTarget` and dispatch, without plumbing a parameter through every
  observer. Outside a window (preparation, admission, other CLI commands)
  reads are marked but not retried, so their behaviour is unchanged.
- The coordinator's catches are unchanged. When a read still fails after its
  retries, its error reaches the same catch and parks exactly as before; the
  message starts `After N transient retries:`.
- "Persistent" means one read call failing 6 times in a row (first try plus 5
  retries). A later, independent read starts with a fresh budget.

**Answered by:** agent

**Options:** (a) stage-level retries in the coordinator's catches (rounds 1
and 2); (b) in-place retry of the single read, with the window passed as a
parameter through every observer; (c) in-place retry with the window carried
by `AsyncLocalStorage`.

**Reversibility:** high; one new module, a wrapper around the coordinator and
three transports switched to it.

**Decision:** (c). Only a read is ever reissued, each retry is bounded by the
deadline exactly, and the retry reaches every GitHub read the coordinator
makes, including inside core and finalization.
