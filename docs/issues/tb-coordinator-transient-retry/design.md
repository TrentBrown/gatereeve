# Design - tb-coordinator-transient-retry

**Status:** draft

## Problem

`coordinateWarrenOperator` (`warren-operator.js`) parks a Warren workflow as
"external" when one read-only GitHub call fails transiently. In the #233 live
run on 2026-12-07 this happened twice:

- `gh: Server Error (HTTP 502)` on the topic-PR list
  (`observeTopicPullRequests`) during the pre-approved CI remedy, which
  reached the CI-remedy catch and returned `blocked-ci-unavailable`;
- `unexpected end of JSON input` on the exact-head check-runs read
  (`observeCommitChecks`) after hosted CI was green, which reached the
  `discover` catch and returned `blocked-ci-unavailable`.

Each cost a human round-trip on a park that a second read would have
avoided. The coordinator already retries one race ("inventory changed during
observation") inside its deadline; transient forge failures get no such
treatment. Under the program rule "fail closed then self-heal" (#219), only a
persistent failure should park.

## Intent

A transient failure of a read-only GitHub observation is retried within the
coordinator's existing deadline, with bounded backoff, and each retry is
visible in the coordinator's event stream. A persistent failure still parks,
as today. Nothing else changes: a 4xx, a delivery identity change, a write
failure or any unrecognized error fails closed straight away, and no write or
dispatch is ever retried.

## Chosen shape

1. **Read transports mark transient failures** (new module
   `protocol/current/github-read.js`).
   - `transientGitHubFailure(error)` is a pure classifier. Any `HTTP 4xx` makes
     it false. It is true for `HTTP 5xx`, network failures (connection
     reset/refused/timeout, DNS failure, TLS handshake timeout, `i/o timeout`,
     unexpected EOF, `error connecting to`), a `gh` process killed by its
     timeout, and `gh`'s own `unexpected end of JSON input`. Everything else,
     including a missing `gh` (`ENOENT`), is false.
   - `readGitHubJson(args)` and `readGitHubLines(args)` run one `gh api` GET
     and parse stdout. A classified failure, or a body that does not parse
     after a successful exit (empty or truncated JSON), throws
     `TransientGitHubReadError` (`transient: true`, original message kept,
     original error as `cause`); any other failure throws unchanged.
   - `githubIssueTracker`'s default `api` and `validation-scope.js`'s
     `fetchValidationRun` and `paginatedItems` use them.
2. **Only the failed read is reissued, in place.** `retriedRead(read, label)`
   issues the read. Inside a retry window it reissues it after a marked
   failure when all hold:
   - fewer than 5 retries were spent on this call;
   - the pause (5 s, 10 s, 20 s, 40 s, 60 s) plus the read's own timeout
     (30 s for `gh api` reads) ends before the window's deadline.
   Each reissued read is also cut off at the deadline, so no retried read runs
   past it. Each reissue emits one event (point 4). Otherwise it throws the
   last error, prefixed `After N transient retries:` when it retried. Outside
   a window it never retries, so preparation, admission and other commands
   behave as today apart from the mark.
3. **The coordinator opens the window.** `coordinateWarrenOperator` runs its
   whole body inside `withTransientReadRetry(window, …)`, an
   `AsyncLocalStorage` scope holding the coordinator's current deadline (kept
   current where the deadline is extended after a served workload), `wait`
   and `onObserved`. Every GitHub read the coordinator causes is covered:
   - the observers (`observeBlocked`, `discover`, `observeAttempt`,
     `observeSet`) and the reads inside `continueCi`, `continueTarget` and
     dispatch;
   - finalization: its observers, core's Verification `fetchValidationRun`
     (retried before core could record a non-passing result), and the
     read-only branches of `warrenPublicationGithub` (`gh api` GET,
     `gh pr view`, the deduplicated `gh issue list`).
   Writes go through other paths (Warren dispatch POST, ledger records, PR
   body `PATCH`, `gh pr ready`, `gh issue create`) and are never reissued.
   The coordinator's catches are unchanged: a read that still fails reaches
   the same catch and parks exactly as before.
4. **Event.** Each reissue emits
   `onObserved({phase: 'transient-retry', read, attempt, limit, delayMs,
   error})`: `read` is the API path without its query (or `gh pr view`),
   `error` the first 300 characters of the message. The CLI prints it as a
   JSON line, so it appears in the sweep's redacted coordinator log.
5. **Tests.** A new `cli/test/warren-transient-retry.test.js` covers the
   classifier and the reads with fake `execFile` results shaped like both
   live failures (`gh: Server Error (HTTP 502)`; an empty body; a truncated
   `{"check_runs":[` body; `unexpected end of JSON input`) and the fail-closed
   cases (401, 403, 404, 429, missing `gh`). It drives the coordinator through
   the delivered fixture (moved from `warren-lifecycle.test.js` into
   `cli/test/helpers/`): a 502 on the topic-PR read during the CI remedy and
   an empty check-runs body during discovery each recover to the same result
   as an undisturbed run; a transient read inside finalization recovers
   without repeating a write; a persistent failure parks after 5 retries with
   the count in its blocker; a retry that cannot finish before the deadline is
   not started; a 4xx and an identity change park at once; reads outside a
   window are not retried; the events are emitted.

## Alternatives considered

- **String-match transient-looking messages in the coordinator.** Rejected:
  it cannot tell a read from a write, so a 5xx from a write path could be
  retried. Marking at the read transports proves read-only by provenance.
- **Retry whole coordinator stages in their catches** (design rounds 1 and
  2). Rejected: retrying finalization whole can reissue a write, a fixed
  allowance cannot bound an observation made of several reads, and a failure
  that core records as a result never reaches a catch.
- **Pass the retry window as a parameter.** Rejected: it would be threaded
  through every observer, core's runtime and the finalizer;
  `AsyncLocalStorage` reaches the same reads without changing their
  signatures.
- **Retry inside `githubIssueTracker` everywhere.** Rejected: preparation,
  admission and follow-up filing have their own error handling and no
  coordinator deadline. Reads outside a window keep today's behaviour.
- **Retry until the deadline with a fixed pause.** Rejected: a 30-minute
  outage would delay the park by 30 minutes with no extra information.
- **A new ledger operation for retries.** Rejected: a schema change for
  diagnostics only; the event stream already reaches the sweep's log.

## Constraints

- Retry only read-only observations, never a write or a dispatch.
- Stay within the coordinator's existing deadline, with bounded backoff.
- A non-transient error (4xx auth or not-found, a delivery identity change)
  fails closed straight away.
- Record each retried failure in the coordinator's event stream.
- Tests reproduce a 502 and an empty or truncated JSON body; each fails on
  `main` and passes on the fix.
- New files stay under 200 lines; every new `protocol/current` module is
  listed in `plugin-src/contracts/workflow-inventory.json`; the staged
  desktop resource copy stays in sync.
- No merge, release or deploy; Playpen, aws-1 and upcloud-1 are not touched.

## Open risks

- **Rate limits.** 403/429 rate limits stay fail-closed under the mandate's
  4xx rule.
- **Classifier coverage.** `gh` error wording is not a stable API. An
  unrecognized transient error parks as today (fail closed), so the risk is
  only a missed retry, never a wrong one.
- **Abandoned reissued read.** A reissued read cut off at the deadline may
  still finish in the background; it is a read, so nothing changes, and its
  result is ignored.
- **Warren API reads.** `serve` and the Warren-client reads inside the
  observers are not GitHub reads and are not retried.

## Changes
