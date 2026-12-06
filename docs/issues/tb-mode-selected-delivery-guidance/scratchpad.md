# Decision Scratchpad - tb-mode-selected-delivery-guidance

**Feature start:** 2026-12-04

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S1 - Round-5 design findings resolved in the spec

- **Context:** The fifth design review (mandate PASS; scheduled PASS) left two
  medium findings on D26's push observation.
- **Decision:** spec AC2 makes the named push command also run
  `git update-ref` for the remote-tracking ref, and treats a recorded later
  step for a repository (ci Verification, publication, authorize-merge,
  integration) as past `push`.
- **Answered by:** agent
- **Alternatives:** a sixth design round (the round policy hands round 6 back
  to the human); network observation in `status`.
- **Reversibility:** Reversible; one rule in the progress function.

## S2 - Recorded identities keep `keepPullRequestsClosed: false`

- **Context:** The candidate repository identity, the standing-authorization
  scope and the prepared merge action all record `keepPullRequestsClosed` /
  `keepClosed`. Their identities bind existing candidates, grants and
  authorizations.
- **Decision:** After the #209 retirement these records keep the key at a
  fixed `false`, so evidence recorded before the upgrade still matches.
  Nothing reads the value.
- **Answered by:** agent
- **Alternatives:** drop the key (every in-flight candidate, standing grant and
  merge authorization would go stale on upgrade).
- **Reversibility:** The key can be dropped in a later contract version.

## S3 - The Warren bootstrap prompt is not changed

- **Context:** The managed agent's prompt (`managedWarrenBootstrap`) already
  says the host owns Git delivery and to hand off with `warren handoff`. It is
  part of the deterministic dispatch request identity used to reconcile a
  reserved, unresolved dispatch across restarts.
- **Decision:** Leave the prompt text unchanged. It already points the agent at
  WORKFLOW.md and PROTOCOL.md, which now direct delivery to the procedure
  `next` names; `status.delivery` carries the managed procedure and step.
- **Answered by:** agent
- **Alternatives:** add a pointer line to the prompt (would change the request
  identity of dispatches reserved before an upgrade).
- **Reversibility:** A later change can add the pointer with a versioned prompt.

## S4 - Host finalization accepts the publication record

- **Context:** Warren host finalization runs `review.publish`, which now records
  `REVIEW_PUBLISHED`. The host checkpoint validator allows only a fixed list of
  post-handoff event types.
- **Decision:** Allow `REVIEW_PUBLISHED` in host finalization, bound to the exact
  delivered candidate and commit, like `GOAL_READY`.
- **Answered by:** agent
- **Alternatives:** record the publication only outside managed workloads (a
  mode branch inside `review.publish`).
- **Reversibility:** One allow-list entry.

## S5 - Closed PRs are refused, not tolerated

- **Context:** With closed-PR delivery retired, `review.publish` used to publish
  on any closed same-repository PR whose pushed branch matched, and Python
  `pr_context` read live branch refs for closed PRs.
- **Decision:** `review.publish`, `merge.prepare` and the Python PR context
  require an open PR (draft or ready) and refuse a closed one with a clear
  message. A bootstrap check is extracted to `retiredClosedPolicyAbsent` so it
  can be tested.
- **Answered by:** agent
- **Alternatives:** keep the closed-PR read path for a PR closed by hand.
- **Reversibility:** Reversible; no data is changed.

## S6 - "First missing item" follows the protocol's order

- **Context:** Observing `next` on this run showed the acceptance milestone
  lists `review` before `verification`, but `review.execute` refuses without a
  passing Verification, so naming the review would send the agent to a refused
  command.
- **Decision:** The `requirements` step names the operation for the first
  missing item in the protocol's order (readiness, Verification with its
  code-health check, reviewer selection, the paired review, other gates), which
  is how spec AC2's "the first one" is read. PROTOCOL.md says so.
- **Answered by:** agent
- **Alternatives:** the milestone list's incidental order (names a refused
  command).
- **Reversibility:** One ordering table.

## S7 - Round-1 boundary review fixes

- **Context:** The first paired boundary review (Codex, Claude Code) found that
  hosted `next` dropped the authorized merge method and adapter requests,
  listed only the repositories acting at the overall step, kept a publication
  current after later summary-affecting events, and that SessionStart without
  `delivery` still gave mode-specific goal/delegated text; also a tripwire item
  mapped to a non-gate, post-integration source drift sent `next` back to
  `requirements`, and a `warren.bind` replay outside the workload succeeded.
- **Decision:** Fix each: merge commands carry `--method` from the authorized
  action and every row keeps its exact `input` and adapter `request`;
  `next.repositories` lists every repository with its own step; the reducer
  clears `publications` on the same events that clear `GOAL_READY`, and `ready`
  is the core's `goal.terminal`; tripwire hits are a human decision; an
  integrated candidate is past requirements; a binding replay is refused
  outside the workload. Verification adds the plugin build and the Desktop
  protocol-adapter test.
- **Answered by:** agent
- **Alternatives:** none material; each is the reviewers' scenario fixed.
- **Reversibility:** Code and tests only.
- **Accepted risk:** older readers cannot replay the two new event types
  (Claude low F4); the design's open risks already state it, and the plugin,
  CLI and Desktop ship together.

## S8 - Round-2 boundary review fixes

- **Context:** The second paired review found that an `accept` decision carrying
  `authorize-merge` was not recognised; that an authorization recorded before a
  publication went stale still implied publication; that repositories not
  acting at the overall step had no commands; that `prepare`, `accept`,
  `stay-light` and completion follow-ups named help or incomplete commands;
  and that one USER-GUIDE sentence still assumed the hosted path.
- **Decision:** Authorization is any decision that has `authorize-merge`
  (`decisionHas`). Accept and authorize decisions no longer invalidate a
  publication (they do not change the summary); every other summary-affecting
  event still does. An authorization implies publication only when no
  publication was ever recorded for the candidate (a pre-upgrade run). Every
  repository gets the commands for its own step. `prepare` names the exact
  `candidate.prepare` input: each repository's latest local checkpoint head or
  feature base, its checked-out head, and the approved rubric rows reviewed at
  the boundary (SLICE and FEATURE variants). Human decisions name the full
  command with placeholders only for the human's own words (`humanInput`).
- **Answered by:** agent
- **Alternatives:** keep help commands for agent-chosen inputs (reviewers held
  this inexact).
- **Reversibility:** Code and tests only.

## S9 - Round-3 boundary review fixes

- **Context:** The third paired review found that the `FEATURE` prepare variant
  used the latest slice checkpoint as its base (the core requires the feature
  base) and pinned no advanced target, and that any recorded authorization
  advanced to `merge`, even from a revoked or expired standing grant or for a
  different PR than the one published.
- **Decision:** A `FEATURE` variant reviews from `featureBaseSha` with the
  release branch's local remote-tracking ref as its target; a `SLICE` starts
  from the latest checkpoint. Only authorizations `qualifyingDecisions` still
  admits, and that name the published PR, advance to `merge`. A scope whose
  pins cannot be named exactly is not offered. PROTOCOL.md documents the extra
  `next` fields and the precedence rules.
- **Answered by:** agent
- **Alternatives:** none material.
- **Reversibility:** Code, tests and docs only.

## S10 - Round-4 boundary review fixes

- **Context:** The fourth paired review found that qualifying merge authority
  through `qualifyingDecisions` runs `git ls-remote` for standing grants, a
  network call in `status`; and that after a hosted SLICE merged, the next
  SLICE variant still started from the feature base with no target.
- **Decision:** Merge authority is qualified from records only (current
  decisions, a delegation in force, a standing grant neither revoked nor
  expired); `merge.execute` keeps the live target and protection checks. A
  SLICE starts from its hosted integration commit, else its local checkpoint,
  else the feature base; a hosted SLICE targets the integration branch's local
  remote-tracking ref. A Verification check now observes `delivery` on this
  run through `status` and `next` (R1 evidence).
- **Answered by:** agent
- **Alternatives:** accept the network call in status (contradicts AC2).
- **Reversibility:** Code, tests and docs only.

## S11 - Round-5 boundary review fixes and the round-6 hand-back

- **Context:** Round 5 (and its same-candidate re-run after the #219 comment and
  summary publication were made available) left medium findings in the
  `ci-failed` repair prepare (it ignored the failed candidate's base, target,
  repositories and criteria) and in hosted targets that cannot be read locally
  (the variant was offered with the target left to default). Adjudication was
  refused: Codex's evidence dimension stayed UNAVAILABLE because R9's
  publication and ready-pr steps can only exist after acceptance.
- **Decision:** A repair keeps the failed candidate's selection and moves only
  the head; a hosted variant whose target is unknown is not offered; a paused
  run's standing grant no longer reports `merge`. These fixes make a new
  candidate, which is round 6: by the round policy the goal run parks for the
  human's `review-rounds` decision.
- **Answered by:** agent
- **Alternatives:** adjudicate round 5 (refused for an UNAVAILABLE evidence
  dimension); stay on the round-5 candidate without fixing (the findings are
  real).
- **Reversibility:** Code and tests only; the park is cleared by a human
  `run.continue` with a `review-rounds` decision.

## S12 - Round-6 continuation: exact-head CI coverage and the R9 amendment

- **Context:** After Trent's `review-rounds continue`, the round-6 re-review
  found a high defect: a `ci` Verification marked a repository as pushed by
  alias alone, so content-equivalent CI from an earlier head could skip the new
  head's push. Codex also kept R9 UNAVAILABLE: R9 required the post-acceptance
  `review.publish` result and `goal.terminal ready-pr`, which no boundary
  review can see.
- **Decision:** CI counts as a repository's push only when the run's head is
  that repository's candidate head. R9 is drafted as Amendment 1 (boundary
  receipts only; publication and `ready-pr` stay the goal endpoint the core
  enforces); it needs the human's amendment approval, which the run parked to
  ask for.
- **Answered by:** agent (fix); amendment pending the human
- **Alternatives:** waive R9 (keeps a criterion no boundary can evidence).
- **Reversibility:** Code change reversible; the amendment retains the old
  wording in Changes.

## S13 - Main merged (#222); fresh round-3 review fixes

- **Context:** Main gained #222 and the PR conflicted (only the generated
  Desktop projection), so GitHub ran no CI for the head. After merging main,
  `featureBaseSha` moved to the new merge base and the fresh review (no
  history) found: managed `host`/`await-delivery` steps hard-coded the CLI
  entry point; PROTOCOL's "CI after review convergence" and SessionStart's
  goal text still stated hosted steps unconditionally; R7 wanted the literal
  "open PR (draft or ready)"; the CI plan omitted the packaged Desktop jobs.
- **Decision:** Fix each. The `host` step names no command without a CLI on
  PATH and says why; the protocol and SessionStart text are mode-qualified.
  Codex's claim that `status` observes the remote for standing grants is
  disputed: that observation is in `core.inspect` (standing authorization
  report) at the feature base, outside the `delivery` derivation AC2
  constrains, and changing it would change standalone `status` behaviour,
  which the mandate keeps unchanged.
- **Answered by:** agent
- **Reversibility:** Code and docs only.

## S14 - Round-5 fixes after the amendment

- **Context:** Round 5 found that SessionStart without `delivery` still emitted
  mode-labeled test-reporting and endpoint text, and that the goal skill's and
  WORKFLOW's follow-up park rule was unqualified for managed workloads. Both
  reviewers rated R9 unproven because no consumed Verification read the PR
  body (the summary for a head can only be published after that head's review).
- **Decision:** SessionStart states test reporting mode-free and picks the
  endpoint sentence from the reported mode (generic when absent); the follow-up
  park rule names the managed blocker report. The round sequence for the final
  candidate is: Verification without the summary receipt, review, publication
  for the head, full `ci` Verification with the summary receipt, and a
  same-round re-review.
- **Answered by:** agent
- **Reversibility:** Text and tests only.

## S15 - Round-6 wording fixes after the amendment

- **Context:** Round 6 (after Amendment 1 reset the counter) left WORKFLOW's
  round-six "a goal run parks", the USER-GUIDE's "lists them on the PR", the
  goal skill's endpoint bullet and PROTOCOL's unattended endpoint sentence
  unqualified for Warren-managed workloads. The R9 summary receipt was again
  absent from the consumed Verification by construction.
- **Decision:** Qualify each passage by mode. The scope is at round 6, so the
  next revision needs the human's `review-rounds` decision; the run parks once
  more with the planned sequence (pre-publication Verification and review,
  publication, full `ci` Verification with the summary receipt, same-round
  re-review).
- **Answered by:** agent
- **Reversibility:** Text only.

## S16 - Align managed blockers with #224's in-workload park

- **Context:** Merging `main` for PR #223 brought #224: `goal.park` now accepts
  a managed workload's park without `pr`, and the Warren bootstrap prompt tells
  the agent to record it. This branch's managed guidance said not to record
  `goal.park`.
- **Options:** (a) keep "do not park" (contradicts the merged contract);
  (b) follow #224 and amend AC6 in-mandate; (c) park for the human.
- **Decision:** (b). Spec Amendment 2, recorded as an autonomous in-mandate
  amendment after an independent spec review. The guidance in PROTOCOL.md,
  WORKFLOW.md, the goal and software-development-workflow skills,
  `pr-boundary.md`, `delivery-warren-managed.md`, SessionStart and the
  USER-GUIDE now says to park without `pr` and end.
- **Answered by:** agent
- **Reversibility:** Text only; the core behaviour comes from #224.

