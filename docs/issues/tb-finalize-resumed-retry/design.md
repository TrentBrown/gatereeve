# Design - tb-finalize-resumed-retry

**Status:** draft

Synthesized from `interview.md` (entries 1-7, all answered by the agent
under Trent's goal grant). Issue: #260. Program: #219. Blocks: #233.

## Problem

Warren host finalization records a park answer's deferred `run.continue` in
the run's checkpoint, then refuses the event it just wrote:

- A Retry answered on a park of an already delivered PR starts no workload.
  `finalizeWarrenHost` runs the answer's `run.continue` (event `RESUMED`) and
  flushes it into a host final checkpoint. `retainWarrenHostFinalCheckpoint`
  does not allow `RESUMED` in the host suffix and throws
  "Unapproved host finalization event: RESUMED". The flush comes before
  verification, so every later attempt fails the same way, and the run parks
  again. This is what stopped the #233 live proof.
- The follow-up answer path (Accept risk or New work on a delivered PR) has
  the same defect twice: its `RESUMED` is refused, and so is its
  `FOLLOW_UP_DECIDED`, because the host suffix only accepts policy-default
  follow-up decisions.

## Intent

- A delivered-PR Retry answer finalizes: its `RESUMED` is published in the
  host final checkpoint, and the run's park is cleared.
- A delivered-PR follow-up answer finalizes: its `RESUMED` and its
  human-authority `FOLLOW_UP_DECIDED` are published.
- Host finalization stays fail-closed: a `RESUMED` or human follow-up
  decision that is not bound to an answered park recorded in the host's
  lifecycle ledger is still refused.

## Chosen shape

1. **Ledger-derived continuations.** One pure function derives, from the
   host lifecycle ledger alone, the continuations host finalization may
   record: for each answered park whose effect is a delivered Retry
   (`deliveredRetry` with authority), operation `park-retry-continue-<tag>`;
   for the latest answered follow-up park (`accept-risk`/`new-work` effect
   with authority), operation `park-followup-continue-<tag>`. Each carries the
   park's recorded authority. `<tag>` stays `parkId.slice(7, 23)`.
2. **Finalization uses them.** The park-answer steps of `finalizeWarrenHost`
   move into one exported function. It records each Retry continuation before
   verification (as today), and, after acceptance qualifies, the follow-up
   continuation and `followup.decide` for that answer's still-undecided
   follow-ups. The follow-up continuation's operation ID becomes the stable
   `park-followup-continue-<tag>` (entry 4); the `followup.decide`
   operation ID and inputs are unchanged.
3. **The host suffix validator binds them.** `retainWarrenHostFinalCheckpoint`
   additionally accepts:
   - `RESUMED` whose operation ID is one of the ledger-derived continuation
     IDs and whose payload is exactly `{authority}` with that continuation's
     authority;
   - `FOLLOW_UP_DECIDED` with `human-confirmed` authority equal to the latest
     answered follow-up park's authority, where every decision row uses the
     answer's decision kind and names a follow-up the answer lists, with a
     positive PR number.
   Every other event and authority keeps today's refusal and messages.
4. **Tests.** A new test file drives the exported function with the real
   core and a real lifecycle ledger (park records written by the real park
   ledger functions), then publishes through the real host checkpoint seam.
   It covers the Retry path to a published checkpoint with the park cleared,
   the follow-up path, and the refusals: a `RESUMED` with another authority,
   an unknown operation ID, a park without an answer effect, and a human
   follow-up decision not bound to the answer. A shared helper builds the
   delivered host ledger fixture that the code-health host test already
   builds inline.

## Alternatives considered

- **Record the continuation outside the run** (a host ledger fact read by
  goal status): rejected. Goal status reads `state.park` from the run's event
  history, and the answer must appear in that history (#224 R5).
- **Skip the `RESUMED`:** rejected. The run would stay `parked` where a
  workload's `goal.park` is in the checkpoint, and the human answer would
  leave no record in the run.
- **Accept any human-confirmed `RESUMED`:** rejected. A restored checkpoint
  could then fabricate a continuation the human never gave.
- **Match the old follow-up operation ID by suffix:** rejected in favour of a
  stable ID derived from the ledger alone.

## Constraints

- Do not touch `github-issues.js`, `validation-scope.js` or `github-read.js`
  (parallel #255).
- No change to operations, event shapes, the evaluator instruction or the
  protocol contract version.
- New files stay under 200 lines; every new `cli/test/*.test.js` starts with
  `import './helpers/private-scratch.js';`.
- No merge, release, deploy, Playpen or remote-host change.

## Open risks

- The tests stop at the host checkpoint seam. A full `finalizeWarrenHost`
  run (live PR, hosted CI, archived source bundles) is proved only by the
  #233 live run after release.
- A park answered with a Retry whose effect predates the `authority` field
  is not continued (unchanged behaviour of `parkRetryContinuations`).

## Changes
