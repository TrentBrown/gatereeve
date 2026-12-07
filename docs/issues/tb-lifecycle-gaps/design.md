# Design - tb-lifecycle-gaps

**Status:** draft

Synthesized from `interview.md` (entries 1-27, all answered by the agent
under Trent's goal grant; entries 12-16 answer design review 1, 17-21
design review 2, 22-24 design review 3 and 25-27 design review 4). Issues: #199, #198, #243, #244. Program: #219.

## Problem

Three GateReeve lifecycle paths have no supported way forward:

1. **Outside merges (#199).** When a feature PR is merged on GitHub directly,
   not through `merge.prepare`/`merge.execute`, the run keeps reporting an
   unmerged PR. `integration.observe` either records the merge as if it were
   governed (when the content matches the candidate) or refuses it. Nothing
   ends the run.
2. **Ownerless jobs (#198).** Jobs started before owner records existed can
   never be abandoned: `job.abandon` needs an owner to prove the process gone.
   They stay pending for ever and block source cleanup, Warren delivery and
   acceptance proof of their gates.
3. **Misattributed follow-ups (#243, #244).** Follow-up derivation treats a
   reviewer finding ID as a finding's identity. Reviewers reuse IDs across
   rounds for different defects (`codex/F1` names 14 classes in the #220 run),
   so a later non-blocking finding overwrites an earlier blocking one. The
   record then carries one finding's class, criterion and path with another's
   scenario and severity. #243 and #244 were filed that way. The concerns
   their titles name were fixed and tested in #220; their scenario was
   #220-specific evidence, settled before #223 merged. Both issues are
   commented with that evidence and closed now (entry 12); this feature
   fixes the derivation defect that filed them.

## Intent

- An outside merge is recorded as an observed, **ungoverned** fact, and the
  run either moves on (a slice into a distinct integration branch) or closes
  (the release-branch merge), visibly marked as not governed.
- A human can abandon an ownerless pending job after an age limit with an
  explicit confirmation; nothing else about job abandonment weakens.
- Follow-up records describe one finding each, so issues filed from them are
  accurate. #243 and #244 are closed with evidence.

## Chosen shape

### Outside merge reconciliation (#199)

- New operation `integration.reconcile`, input
  `{repository, number, reason}`; CLI
  `gatereeve reconcile-merge --number N --source-repository <alias> --reason <text>`.
  Delivery category. Logic in a new module `outside-merge.js`.
- It observes `gh pr view N --json number,state,mergedAt,mergeCommit,headRefName,headRefOid,baseRefName,url`
  and refuses unless: the PR is `MERGED` with a merge commit; its head branch
  is the repository's current branch; its base is the configured integration
  or release branch; after `git fetch` of that base, the merge commit is an
  ancestor of the remote-tracking base ref. The repository must be a
  configured repository of the run (one of the candidate's when a candidate is
  pinned). The run must not be `COMPLETE` or paused.
- **Current delivery only (entries 18, 22).** Per repository, it refuses a
  PR whose `mergedAt` is earlier than the latest of the run's `STARTED` time
  and that repository's last recorded `INTEGRATED` (other than the ungoverned
  record this one supersedes), `LOCAL_SLICE_INTEGRATED` or
  `OUTSIDE_MERGE_RECORDED`, and a `(repository, number)` pair already
  recorded by an outside record. The refusal names both times. It does not require the PR to contain the candidate: it fetches
  `refs/pull/<n>/head` and records the relation.
- **Target branch (entry 25).** With a pinned candidate, the PR's base must
  be the candidate's delivery target (SLICE: the integration branch; FEATURE:
  the release branch); otherwise it refuses, naming both branches. With no
  candidate either configured branch is accepted.
- **Earlier observations (entry 26).** A repository whose current candidate
  already has a *governed* integration is refused. Governed means GateReeve
  performed the merge: the `INTEGRATED` record carries `hostedChecks`, which
  only the protected merge writes right after its own successful merge. Any
  other `INTEGRATED` record (a manual `integration.observe` after a merge on
  GitHub, or the protected merge's recovery path, which cannot tell who
  merged) is superseded: the outside
  record names it in `supersedes`, and status then reports that repository as
  merged outside, ungoverned. The earlier record stays in the journal.
- It records `OUTSIDE_MERGE_RECORDED`
  `{repository, number, url, headBranch, headSha, baseBranch, mergeCommit, mergedAt, candidate, candidateHead, supersedes, governed: false, reason, observedAt}`.
  `candidate` is the pinned candidate reference or `null`; `candidateHead` is
  `"equal"` when the merged head equals the candidate head, `"contains"` when
  the candidate head is its ancestor, `"unrelated"` otherwise (for example
  after a rebase), and `null` without a candidate; `supersedes` is the hash of
  an ungoverned `INTEGRATED` record it replaces, or `null`. No authority is
  required: the record claims no quality and never counts as acceptance,
  authorization or integration proof.
- **Effect.** The reducer evaluates closure after every `INTEGRATED` and
  `OUTSIDE_MERGE_RECORDED` event (entry 19).
  - **Close (entries 15, 19, 23).** Only current-delivery merges count: an
    `INTEGRATED` whose candidate is the current candidate, an outside record
    whose `candidate` is the current candidate, or, with no candidate pinned,
    outside records made with no candidate. The run closes when it has no
    candidate or a FEATURE candidate, and every repository of that delivery
    (the candidate's repositories, or every configured repository without a
    candidate) has a current-delivery merge into its own release branch,
    governed (not superseded) or outside, with at least one outside. Then phase `COMPLETE`,
    `state.closure = {kind: "outside-merge", governed: false, event}`, where
    `event` is the record that completed the predicate. No completion
    milestone is recorded, so no completion metric counts it. Source cleanup
    runs as after completion.
  - **Move on.** Otherwise (a SLICE candidate, even when integration equals
    release; or repositories still unmerged) the run stays open. For a SLICE
    candidate whose repositories all have a current-delivery merge into the
    integration branch (governed or outside), the hosted `next` treats them as
    done and offers the next slice's `candidate.prepare`.
  - **Local slice delivery.** As `integration.observe` does, it refuses a
    SLICE candidate under local slice delivery (`slice.integrate` integrates
    those, with no PR).
- **Reporting.** `status` reports `outsideMerges` and `closure`; the hosted
  `next` reports step `closed` ("Closed by an outside, ungoverned merge") for
  a closed run; the completion check of a closed run reports
  `allowed: false` with that reason instead of checking completion evidence;
  the Desktop completion notification says the run closed through an outside,
  ungoverned merge instead of "completed its governed workflow".

### Ownerless job abandonment (#198)

- `job.abandon` accepts an optional `authority` (human-confirmed only). Logic
  moves to a new module `job-abandon.js`; `core.js` delegates to it.
- For a job with an owner record nothing changes: the process check is
  required and `authority` is refused.
- For a job without one: `authority` is required, and the job's `JOB_STARTED`
  event must be at least 24 hours old. The record adds `owner: null`,
  `authority`, `startedAt` and `basis: "ownerless-age"`.
- The existing refusals stay: unknown, finished or abandoned jobs, delivery
  jobs, and jobs with a retained outcome.
- CLI `abandon-job` gains `--instruction <quote>` and
  `--instruction-context <text>`, building the human-confirmed authority.

### Follow-up identity (#243, #244)

- In `deriveReviewRecords`, a raise continues an existing row only when the
  same report states a `present` or `present-low` disposition for that ID and
  the ID, the `classId` and the `path` all match (each compared only when both
  findings carry it) (entry 24): the reviewer itself says the earlier finding
  still applies. Any other raise, including one in a report that resolves the
  ID or gives it no disposition, starts a new row with that report as origin
  (dedup key `review:<report>:<id>`).
- A disposition (`present`, `present-low`, `resolved`, …), and the `present`
  continuation above, targets the most recent row with that ID raised by a
  report in the disposing report's supplied `history` (entry 27); when none
  of its history reports raised the ID (an older report without recorded
  history), the most recent row with that ID raised before it.
- Recorded `FOLLOW_UP_RECORDED` events and filed issues are not rewritten.
- `delivery-hosted.js` is not changed for #243/#244 (it changes only for
  #199's move-on and `closed` steps). The existing tests cited in the issue
  comments are the evidence for the title concerns.
- Per-round perspectives (pass 2 of the derivation) hold row keys instead of
  IDs, so a round's `present` or `resolved` acts on the targeted row only.

### Documents

- `PROTOCOL.md`: the operation table (`integration.reconcile`,
  `job.abandon` authority), the outside-merge and ownerless-job rules, and the
  follow-up identity rule.
- `USER-GUIDE.md` where it lists lifecycle operations.
- Generated files (inventory, CLI and Desktop projections) are regenerated,
  never edited by hand.

## Alternatives considered

- **Flag on `integration.observe`.** Rejected: its record reads as governed
  delivery and it requires a content proof an outside merge may not meet.
- **A new terminal phase `CLOSED`.** Rejected: every "after completion" guard,
  the phase list and the Desktop projection would need to learn it; `COMPLETE`
  plus an explicit `closure` record reuses those guards.
- **Human authority for outside merges.** Rejected: the record is an
  observation and claims nothing; the program rule escalates only for
  judgment.
- **Automatic expiry of ownerless jobs.** Rejected: the issue asks for explicit
  human confirmation, and an age alone cannot prove a process gone.
- **History-based finding identity.** Rejected: a reviewer given history can
  still reuse an ID for a new defect.
- **Closing #243/#244 with no change.** Rejected: the derivation defect would
  keep filing misleading issues.
- **Closing #243/#244 through the PR.** Rejected (entry 12): the run ends
  unmerged, so both would stay open at the endpoint.
- **Exact candidate head for outside merges.** Rejected (entry 13): it refuses
  the common case of a commit added on GitHub before merging.
- **ID plus class, ID, class and path, or history disclosure as finding
  identity.** Rejected (entries 16, 20, 24): a class recurs at different
  locations, even in one file, under one reused ID, and a reviewer shown a
  finding can still reuse its ID; only the reviewer's own `present`
  disposition says the finding continues.
- **Authorization or an action claim as proof of a governed merge.**
  Rejected (entries 17, 26): authorization is permission, and a claim is
  recorded before the merge runs; only `hostedChecks` show the protected merge
  itself merged.
- **Requiring the merged PR to contain the candidate.** Rejected (entry 18):
  a rebased branch would never reconcile.

## Constraints

- Goal mandate: no merge, no release or deploy, no changes on Playpen, aws-1
  or upcloud-1, no secrets in public comments.
- Stay out of the files PR #252 changes where possible: new logic in new
  modules; only dispatch, reducer and option lines in `core.js` and
  `cli/src/commands/current.js`. If #252 merges first, merge `main`,
  regenerate generated files, move `featureBaseSha`.
- Keep `REVIEW_CONTRACT_VERSION` (`gatereeve-review/2026-12-c3`); no
  evaluator instruction text changes.
- Code health: new files at most 200 lines; every new `protocol/current/*.js`
  module in the workflow inventory; every new `cli/test/*.test.js` starts with
  `import './helpers/private-scratch.js';`.
- Plugin sources and the Desktop app's bundled protocol copy stay in sync
  through the repository's build, not by hand.

## Open risks

- **Journal compatibility.** An older installed CLI cannot read a journal
  holding `OUTSIDE_MERGE_RECORDED` ("Unsupported current event"). Accepted:
  every new event type has this cost; the PR states it.
- **Closing on a partial merge.** A release-branch PR merged outside before the
  feature was finished closes the run. Accepted: further work needs a new run,
  and the record says exactly what merged.
- **Split follow-ups on in-flight runs.** Runs that already recorded a merged
  row may derive the split-off finding as an extra follow-up. Accepted: it is
  the accurate record.
- **No candidate, several repositories.** Without a pinned candidate the
  delivery is every configured repository, so a multi-repository run closes
  only after each has an outside release-branch merge recorded. A repository
  with nothing to deliver keeps such a run open; pinning a candidate that
  names only the delivered repositories avoids that. Accepted: the issue's
  case is a single repository, and closing on a partial record would be
  wrong.
- **Head branch check.** An outside merge from a branch other than the
  repository's current branch is refused. A user who switched branches must
  check out the delivery branch first; the refusal says so.
- **Pull ref availability.** The candidate relation fetches
  `refs/pull/<n>/head` from the GitHub remote. If that fetch fails the
  operation refuses rather than recording an unknown relation.
- **Clock comparison.** `mergedAt` (GitHub's clock) is compared with local
  record times. A skew of minutes could refuse a PR merged just after the run
  started; the refusal names both times.
- **Duplicate follow-ups.** A fresh round without history that re-finds an
  earlier defect, a reviewer that re-raises a finding without a `present`
  disposition, or one that reports a carried finding under a new path,
  produces a separate follow-up. Accepted: each record describes exactly
  one reported finding, and the follow-up decision can reject a duplicate; a
  merged record hides a finding.
- **Under-claimed governance.** A protected merge whose post-merge
  observation failed, or that completed through its recovery path, could be
  reconciled as outside. Accepted: it errs toward reporting less governance,
  and only an explicit `integration.reconcile` does it.

## Changes
