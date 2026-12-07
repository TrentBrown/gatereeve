# Interview - tb-finalize-resumed-retry

**Feature start:** 2026-12-07
**Status:** closed 2026-12-07

Design record for #260: Warren host finalization refuses its own `RESUMED`
event after a delivered-PR Retry answer. Part of the Warren autonomy program
(#219); it blocks the #233 Stage B live proof. This is a goal run: Trent's
instruction "start #260" was relayed by his manager thread, with the task
brief naming the files, the fail-closed requirement and the tests. The agent
answered every question below from the issue and the code at `91cecdcf`
(`main`).

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and **Reversibility:**.

## Context at interview start

- Branch `tb-finalize-resumed-retry` at `91cecdcf`, equal to `origin/main`.
- Parallel work: #255 (branch `tb-coordinator-transient-retry`) changes
  `github-issues.js` and `validation-scope.js` and adds `github-read.js` under
  `plugin-src/shared/resources/protocol/current/`. This feature does not touch
  them.
- **The live failure (#260).** A park on an already delivered PR was answered
  Retry. `resumeDelivered` (`warren-sweep-host.js`) starts no workload and
  records an effect with `deliveredRetry: true` and the answer's
  `human-confirmed` authority ("its run.continue is recorded at host
  finalization"). `finalizeWarrenHost` (`warren-finalize.js:263-265`) then runs
  `run.continue` for every `parkRetryContinuations(lifecycle)` entry, which
  appends `RESUMED {authority}`, and flushes the restored store into a host
  final checkpoint. `retainWarrenHostFinalCheckpoint`
  (`warren-checkpoint.js:349-351`) allows only `JOB_STARTED`,
  `JOB_OUTCOME_READY`, `JOB_FINISHED`, `FOLLOW_UP_DECIDED`, `MILESTONE`,
  `REVIEW_PUBLISHED` and `GOAL_READY` in the host suffix, so it throws
  "Unapproved host finalization event: RESUMED". The flush happens before
  verification, so every later finalization fails the same way.
- **The follow-up answer path** (`warren-finalize.js:274-283`). After
  acceptance qualifies, a park answered Accept risk or New work runs
  `run.continue` (operation `<op>-park-continue-<park tag>`) and then
  `followup.decide` with the answer's `human-confirmed` authority. The host
  suffix check refuses that `RESUMED`, and it would also refuse the
  `FOLLOW_UP_DECIDED`: only `policy-default` authority is accepted there.
- **Why the `RESUMED` is needed.** `RESUMED` clears `state.park` and
  `state.paused` in the core reducer. Where a workload's `goal.park` left a
  `PARKED` event in the checkpoint, goal status stays `parked` without the
  `RESUMED`, and `parked` takes precedence over `ready-pr`. The answer's
  `run.continue` is also the run's own record of the human answer (#224 R5).
- **Tests on `main`.** `parkRetryContinuations` and `parkFollowUpAnswer` are
  unit-tested on plain objects (`warren-sweep-robustness.test.js`,
  `warren-answer-path.test.js`). The host checkpoint seam is exercised with a
  real ledger and store in `current-code-health.test.js` ("Warren final CI
  retains…"), but no test runs a park answer through host finalization.

## 1. Is the follow-up answer path the same defect?

- **Question:** The brief says `warren-finalize.js:278` looks like the same
  defect. Is it, and should this feature fix it?
- **Answer:** Yes, and it is broader. Its `RESUMED` is refused exactly like
  the Retry one, and its `FOLLOW_UP_DECIDED` with human authority is refused
  by the policy-default-only rule. So a human Accept risk or New work answer
  on a delivered PR can never finalize either. Both are fixed here.
- **Answered by:** agent
- **Options:** (a) fix only the Retry `RESUMED`; (b) fix both `RESUMED`
  events; (c) fix both `RESUMED` events and the human `FOLLOW_UP_DECIDED`.
- **Reversibility:** reversible; each acceptance rule is a separate,
  tested branch.
- **Decision:** (c). Fixing (b) alone would move the follow-up path's failure
  one event later.

## 2. Allow the events in the host suffix, or record the continuation another way?

- **Question:** Should the host suffix accept these events, or should the
  deferred continuation be recorded somewhere else?
- **Answer:** Accept them, each bound to a recorded park answer. The
  alternatives are worse: the continuation must be in the run's own event
  history, because goal status reads `state.park` from it; recording it in
  the workload is impossible for a delivered PR (no workload starts); and
  skipping it leaves the run `parked`.
- **Answered by:** agent
- **Options:** (a) accept bound `RESUMED`/human `FOLLOW_UP_DECIDED` events in
  `retainWarrenHostFinalCheckpoint`; (b) record the continuation as a host
  ledger fact and teach goal status to read it; (c) skip the `RESUMED`
  and clear the park some other way in the core.
- **Reversibility:** reversible; the allowlist rule is local to the host
  checkpoint validator.
- **Decision:** (a).

## 3. What makes a host `RESUMED` acceptable?

- **Question:** What exactly must match for a `RESUMED` in the host suffix to
  be accepted, so the check stays fail-closed?
- **Answer:** The host's own lifecycle ledger is the authority source; the
  restored checkpoint is not. A `RESUMED` is accepted only when its operation
  ID is the expected continuation ID of an answered park in the ledger whose
  effect is a delivered Retry (`deliveredRetry` with authority) or a
  follow-up answer (`accept-risk`/`new-work` with authority), and its payload
  is exactly `{authority}` with that park's recorded authority. Anything
  else, including a `RESUMED` with a different authority, an unknown
  operation ID, or one for a park with no recorded answer effect, is refused
  with the existing "Unapproved host finalization event: RESUMED" message.
- **Answered by:** agent
- **Options:** (a) authority match only; (b) operation ID and authority
  match against the ledger's answered parks; (c) accept any `human-confirmed`
  `RESUMED`.
- **Reversibility:** reversible.
- **Decision:** (b). (c) would let a restored checkpoint fabricate a
  continuation; (a) does not tie the event to the operation finalization runs.

## 4. Which operation ID does the follow-up continuation use?

- **Question:** The follow-up `run.continue` uses `<op>-park-continue-<tag>`,
  where `<op>` is the host verification operation and changes between
  finalization attempts. How is it bound?
- **Answer:** Give it a stable ID, `park-followup-continue-<park tag>`, the
  same shape as the Retry one (`park-retry-continue-<park tag>`). Then both
  are derived from the ledger alone, and a repeated finalization replays the
  same operation. No earlier host checkpoint can contain the old ID, because
  every flush that carried it was refused.
- **Answered by:** agent
- **Options:** (a) stable ID; (b) keep `<op>-park-continue-<tag>` and match
  only its suffix.
- **Reversibility:** reversible.
- **Decision:** (a).

## 5. What makes a human `FOLLOW_UP_DECIDED` acceptable?

- **Question:** How is a human-authority follow-up decision in the host
  suffix bound to the answer?
- **Answer:** Its authority must equal the authority of the latest answered
  follow-up park in the ledger (the same park `parkFollowUpAnswer` returns),
  every decision row must use that answer's decision kind and name a
  follow-up the answer lists, and it must carry a positive PR number (as the
  policy-default rule already requires). Policy-default decisions keep their
  current rule unchanged.
- **Answered by:** agent
- **Options:** (a) authority, decision kind and IDs bound to the answer;
  (b) authority only; (c) any `human-confirmed` authority.
- **Reversibility:** reversible.
- **Decision:** (a).

## 6. What proves the fix?

- **Question:** What tests reproduce the live failure and prove the fix
  stays fail-closed?
- **Answer:** Move the park-answer steps of `finalizeWarrenHost` into one
  exported function that finalization calls, and test it with the real core,
  a real lifecycle ledger whose park records go through the real
  `recordPark`/`recordAnswer`/`recordEffect`, and the real
  `retainWarrenHostFinalCheckpoint` publication, as the existing code-health
  host test does. The tests show: a delivered Retry continuation publishes
  and clears the run's park; the follow-up answer path publishes its
  `RESUMED` and human `FOLLOW_UP_DECIDED`; and an unauthorized `RESUMED`
  (wrong authority, unknown operation ID, or no answered park) and an
  unbound human follow-up decision are still refused. The same tests fail on
  `main` with "Unapproved host finalization event: RESUMED". A full
  `finalizeWarrenHost` run needs a live PR, hosted CI and archived source
  bundles; it is not reproduced end to end.
- **Answered by:** agent
- **Options:** (a) function-level test with the real core, ledger and host
  checkpoint seam; (b) a full `finalizeWarrenHost` fixture with faked GitHub
  and source archives; (c) unit tests of the validator on synthetic events.
- **Reversibility:** reversible.
- **Decision:** (a). (b) would fake most of what it touches; (c) would not
  show the events finalization actually writes.

## 7. Does any contract, documentation or release step change?

- **Question:** Does this change the protocol contract, review contract or
  documentation?
- **Answer:** No. No operation, event shape or evaluator instruction
  changes. Host finalization behaviour is not described in `PROTOCOL.md`.
  Release (rc.43, together with #255) is out of scope for this run.
- **Answered by:** agent
- **Options:** (a) code and tests only; (b) also document the host suffix
  rules in `PROTOCOL.md`.
- **Reversibility:** reversible.
- **Decision:** (a).
