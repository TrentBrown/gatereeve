# Interview - tb-lifecycle-gaps

**Feature start:** 2026-12-07
**Status:** closed 2026-12-07

Design record for four GateReeve lifecycle gaps: #199 (a run whose PR was
merged outside GateReeve), #198 (pending jobs with no owner record), and the
follow-ups #243 and #244 (both recorded against `delivery-hosted.js`). Part of
the Warren autonomy program tracked in #219. This is a goal run: Trent
approved it ("Yes, start all three"), and goal runs do the interview, design,
spec and plan themselves. The agent answered every question below from the
issues, the retained #220 run record and the code at `af50e462` (`main`,
rc.42).

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**. An `agent` entry also records **Options:** and **Reversibility:**.

## Context at interview start

- Branch `tb-lifecycle-gaps` at `af50e462`, equal to `origin/main`.
- PR #252 (`tb-park-rate-reducers`) is open. It changes `core.js`,
  `execution.js`, `round-policy.js`, `round-continuation.js`,
  `goal-continuation-rule.js`, `rubric-lifecycle.js`, `planning.js`,
  `evidence.js`, `boundary-review.js`, `delegation.js`,
  `cli/src/commands/current.js` and the generated `desktop-projection.json`
  and `workflow-inventory.json`.
- **#243 and #244 as recorded.** Both name `delivery-hosted.js`, criterion R2
  and a medium severity. #243's title is "Next-step command rendering drops
  required operation inputs", #244's is "Historical publication and readiness
  are mistaken for current qualified presentation". Both failure scenarios
  instead say that consuming the local alternative before a summary-section
  receipt exists leaves "amended R9" unqualified.
- **What the #220 run record shows.** The retained reviewer reports of the
  #220 run (`tb-mode-selected-delivery-guidance`, PR #223, merged) contain:
  - round 1, `codex/F1`: class `lost-command-parameters` ("Next-step command
    rendering drops required operation inputs"), high, blocking, R2, path
    `delivery-hosted.js`;
  - round 1, `codex/F3`: class `stale-delivery-record` ("Historical
    publication and readiness are mistaken…"), high, blocking, R2, same path;
  - later rounds: `codex/F1`, `codex/F3` and `codex/F4` reused for other
    classes, among them `missing-bound-summary-verification` (medium,
    non-blocking, R9, path
    `docs/issues/tb-mode-selected-delivery-guidance/verification/pr-state.mjs`),
    whose scenario is the "summary-section receipt" text above.
  Across the 43 retained review reports of that run, `codex/F1` names 14
  different classes and `claude-code/F1` 10.
- **Follow-up derivation.** `deriveReviewRecords` (`follow-ups.js`) keeps one
  row per finding `id`. A later report that reuses the ID overwrites the row's
  `latest` finding and its `blocked` flag, while the class, criterion and path
  stay those of the first raise. So the blocking round-1 findings (excluded
  from follow-ups) became non-blocking rows carrying the later finding's
  scenario and severity. That is how #243 and #244 were filed.
- **The title concerns on `main`.** `executeMergeRow` renders
  `--method <authorized method>` and the input carries `method`; `cliRow`
  keeps the adapter `request`; `perRepository` keeps each row's `input` and
  `request`. `cli/test/current-delivery-guidance.test.js:149-172` covers a
  squash authorization and an adapter-only installation. Publications are
  cleared by every summary-affecting event (`core.js` reducer, line 224), and
  the same test file covers a stale publication (`next.step` `publish`,
  lines 153-155). `goalSteps` follows `state.goal.terminal`.
- **Outside merges (#199).** `integration.observe` (`actions.js`) verifies the
  reviewed candidate content on a configured branch and records `INTEGRATED`
  with no record of governance, so a PR merged on GitHub directly is either
  recorded as if governed (when its content matches the candidate) or cannot
  be recorded at all. Nothing ends the run: `COMPLETE` needs the completion
  milestone, which needs human acceptance and gate proof.
- **Ownerless jobs (#198).** `abandonJob` (`core.js`) refuses a job without
  `owner` ("The job predates owner records; its process cannot be verified
  gone"). `JOB_STARTED` has carried `owner {processId, processStartedAt}`
  since spec AC13 of an earlier feature. An unfinished, unabandoned job blocks
  source cleanup, Warren delivery and acceptance proof of its gates.

## 1. Are #243 and #244 real defects in `delivery-hosted.js` on current `main`?

- **Question:** Do the reported concerns still exist in
  `delivery-hosted.js`, and what should happen to the two issues?
- **Answer:** No. Both titles describe #220 round-1 findings that were fixed
  and tested before #223 merged (see Context). The failure scenario is a
  different finding about #220's own evidence script, settled when #223's R9
  passed with a summary-section receipt; it is not a code defect. The real
  defect is in follow-up derivation, which merged unrelated findings that
  shared an ID. That defect is still on `main` and will keep filing
  misleading follow-ups.
- **Answered by:** agent
- **Options:** (a) close both now as already fixed, with no code change;
  (b) fix the follow-up identity defect that produced them, and close both
  through this feature's PR with the evidence; (c) treat the "summary-section"
  scenario as a delivery-guidance defect and change `delivery-hosted.js`.
- **Reversibility:** reversible; closed issues can be reopened.
- **Decision:** (b), with the closing timing replaced by entry 12. Comment on each issue with the evidence (title concern
  fixed and tested; scenario was #220-specific evidence; real cause is the
  derivation defect), and close both when this PR merges ("Closes"). No
  change to `delivery-hosted.js` for them. Option (c) has no defect to fix:
  publication already follows acceptance, and evidence ordering belongs to
  each run's spec.

## 2. What identifies one finding across review reports?

- **Question:** When a later report raises an ID an earlier report used, when
  is it the same finding?
- **Answer:** Retained IDs are already namespaced by provider (`codex/F1`),
  so collisions are across rounds of one provider. Reviewers reuse local IDs
  for new defects, so the ID alone is not an identity. Every current finding
  carries a required `classId`.
- **Answered by:** agent
- **Options:** (a) ID and `classId` both match (fall back to the ID alone when
  either finding has no `classId`, as in older contracts); (b) continue a row
  only when the report's supplied history disclosed the ID; (c) key every
  report's findings separately.
- **Reversibility:** reversible; derivation is a pure function of retained
  reports.
- **Decision:** (a), replaced by entry 16 (ID, class and path). A raise with the same ID and class continues the row
  (its latest finding, blocking flag and re-report). A raise with the same ID
  and a different class starts a new row whose origin is that report, so its
  dedup key is `review:<that report>:<id>`. (b) fails because a reviewer given
  history can still reuse `F1` for a new defect; (c) would file a duplicate
  follow-up for every carried-forward finding.

## 3. Which row does a disposition close or reopen?

- **Question:** Dispositions (`present`, `resolved`) name only an ID. Which
  row do they apply to once an ID can map to several rows?
- **Answer:** A reviewer disposes of the findings it was shown, which are the
  most recent raises of each ID before its report.
- **Answered by:** agent
- **Options:** (a) the most recent row with that ID raised before the
  disposing report; (b) every row with that ID.
- **Reversibility:** reversible.
- **Decision:** (a), replaced by entry 27.

## 4. What happens to follow-ups already recorded?

- **Question:** Should the change rewrite recorded `FOLLOW_UP_RECORDED`
  events or filed issues?
- **Answer:** Recorded events are history. Rewriting them would break the
  dedup markers in filed issues.
- **Answered by:** agent
- **Options:** (a) leave recorded events and issues as they are; derive new
  rows only where the corrected rule finds them; (b) add a repair operation.
- **Reversibility:** reversible.
- **Decision:** (a). A run that already recorded a merged row may now also
  derive the split-off row as a new follow-up; that is the honest outcome.

## 5. How is an outside merge recorded (#199)?

- **Question:** Extend `integration.observe`, or add an operation?
- **Answer:** `integration.observe` proves reviewed content and its record
  reads as governed delivery. An outside merge needs a record of the PR that
  merged, marked ungoverned, whether or not its content matches a candidate.
- **Answered by:** agent
- **Options:** (a) a new operation `integration.reconcile` (CLI
  `reconcile-merge --number N --source-repository <alias> --reason <text>`)
  that records `OUTSIDE_MERGE_RECORDED`; (b) a flag on `integration.observe`.
- **Reversibility:** reversible before release; afterwards the event type is
  journal format.
- **Decision:** (a). The operation is in the delivery category, like the other
  `integration.*` operations.

## 6. What does the operation verify?

- **Question:** What must be observed before the record is written?
- **Answer:** From `gh pr view <n>`: the PR is `MERGED` with a merge commit,
  its head branch is the repository's current delivery branch, and its base is
  the configured integration or release branch. After fetching that base, the
  merge commit is an ancestor of the remote-tracking base ref ("merge commit
  on the integration branch"). The repository is a configured one of the run,
  and no governed integration (`INTEGRATED`) or earlier outside merge is
  recorded for it on the current candidate.
- **Answered by:** agent
- **Options:** (a) PR state, head branch, base and ancestry; (b) also prove the
  reviewed candidate content on the base with the merge guard.
- **Reversibility:** reversible.
- **Decision:** (a), extended by entries 13 and 14 (as replaced by 17 and 18), plus a plain record of whether the PR's merged head equals
  the pinned candidate head (`candidateHead: true | false`, or no candidate).
  No content proof: an outside merge is reported as ungoverned whatever it
  contains, and a content proof would read as qualification.

## 7. Does recording an outside merge need human authority?

- **Question:** Who may record it?
- **Answer:** It records an observable fact (the PR merged) and claims no
  quality. The program rule is to escalate only for judgment.
- **Answered by:** agent
- **Options:** (a) any actor, with a required `reason`; (b) human-confirmed
  authority only.
- **Reversibility:** reversible.
- **Decision:** (a). The record carries `governed: false`, the reason, the
  observed PR and the observation time. It never counts as acceptance,
  authorization or integration proof.

## 8. Does the run move on or close?

- **Question:** What state does the run reach after the record?
- **Answer:** A PR into the release branch (a final FEATURE PR, or any PR when
  integration and release are the same branch) ends the feature's delivery. A
  SLICE PR into a distinct integration branch ends only that slice.
- **Answered by:** agent
- **Options:** (a) release-branch merge: close the run (phase `COMPLETE` with
  `closure: {kind: "outside-merge", governed: false}`, no completion
  milestone), once every repository of the run is merged (governed or
  outside); integration-branch merge: the run moves on and `next` prepares the
  next slice; (b) add a new terminal phase `CLOSED`; (c) never change the
  phase, only report.
- **Reversibility:** reversible before release.
- **Decision:** (a), with the closing predicate replaced by entry 15. `COMPLETE` already stops every later operation, so the
  closed run cannot be reused by mistake. (b) would need every
  "after completion" guard, the phase list and the Desktop projection to learn
  a new phase. (c) leaves the run open for ever, which is the reported defect.
  Status, the completion check and the Desktop notification state that the
  run closed through an outside, ungoverned merge, and no completion milestone
  or completion metric is recorded.

## 9. How is an ownerless job abandoned (#198)?

- **Question:** What lets `job.abandon` accept a job with no owner record?
- **Answer:** Without an owner the process cannot be proven gone. Such jobs
  can only come from versions older than owner records, so age is a sound
  proxy, and the issue asks for explicit human confirmation.
- **Answered by:** agent
- **Options:** (a) `job.abandon` takes an optional human-confirmed
  `authority`; for an ownerless job it is required, and the job must have
  started at least 24 hours before (its `JOB_STARTED` time); (b) expire
  ownerless jobs automatically after an age limit; (c) accept any authority
  kind.
- **Reversibility:** reversible.
- **Decision:** (a). The other refusals stay: unknown, finished, abandoned,
  delivery jobs and jobs with a retained outcome. A job with an owner keeps
  the process check, and `authority` cannot replace it. The `JOB_ABANDONED`
  record adds `owner: null`, `authority`, `startedAt` and
  `basis: "ownerless-age"`. The CLI gains `--instruction` and
  `--instruction-context` on `abandon-job`. 24 hours exceeds the longest
  local verification run (about 2 hours).

## 10. How do we keep clear of PR #252?

- **Question:** Several required edits land in files #252 changes.
- **Answer:** The logic can live in new modules; `core.js` and
  `cli/src/commands/current.js` only need dispatch, reducer and option lines.
- **Answered by:** agent
- **Options:** (a) new modules (`outside-merge.js`, `job-abandon.js`) with
  small edits to `core.js` and `current.js`; (b) put the logic in `core.js`.
- **Reversibility:** reversible.
- **Decision:** (a). If #252 merges first, merge `main`, regenerate the
  generated files and move `featureBaseSha`.

## 11. Does the review contract change?

- **Question:** Do these changes alter evaluator instruction text or the
  review contract version?
- **Answer:** No reviewer instruction text changes. New event types are
  additive journal records.
- **Answered by:** agent
- **Options:** (a) no review contract bump; (b) bump it.
- **Reversibility:** reversible.
- **Decision:** (a). Keep `REVIEW_CONTRACT_VERSION` as on `main`. An older
  installed CLI cannot read a journal that holds the new events; that is the
  usual cost of a new event type and is stated in the PR.

## Design review 1 (Codex, FAIL) and the questions it raised

The first independent design review (`planning.review`, Codex gpt-6.2-sol,
result `sha256:968f9f77…`) failed with five findings. Entries 12-16 answer
them; each earlier decision they change names the entry that changes it.

## 12. When are #243 and #244 closed? (review F5; replaces part of entry 1)

- **Question:** The goal says an already-fixed issue is commented with the
  evidence and closed, and the run ends at an unmerged PR. Does closing them
  through the PR satisfy that?
- **Answer:** No. Merging is outside this run, so "Closes" on the PR would
  leave both issues open at the endpoint. Their title concerns are fixed on
  `main` today, independently of this feature.
- **Answered by:** agent
- **Options:** (a) comment with the evidence and close both now; the PR
  references them and fixes the derivation defect that filed them; (b) keep
  them open until the PR merges.
- **Reversibility:** reversible; a closed issue can be reopened.
- **Decision:** (a). Entry 1's "close both when this PR merges" is replaced:
  each issue gets a comment naming the fixed title concern with its tests,
  the #220-specific scenario, and the root cause this feature fixes, and is
  closed as completed before the PR is marked ready. The PR body says
  "Refs #243, #244".

## 13. Which merged PR belongs to the current delivery? (review F1; extends entry 6)

- **Question:** A delivery branch can be reused for successive slices. How is
  an older merged PR from the same branch refused?
- **Answer:** Three facts tie a PR to the current delivery: it merged after the
  run started, it is not a PR this run already recorded, and (with a pinned
  candidate) it contains the candidate.
- **Answered by:** agent
- **Options:** (a) refuse when the PR's `mergedAt` is before the run's
  `STARTED` time, when its number is already recorded by an outside merge or a
  governed integration of this run, or when a candidate is pinned and the
  candidate head is not an ancestor of (or equal to) the PR's merged head
  (`refs/pull/<n>/head`, fetched); (b) require the merged head to equal the
  candidate head exactly.
- **Reversibility:** reversible.
- **Decision:** (a), replaced by entry 18. `candidateHead` is recorded as `true` when the merged head
  equals the candidate head and `false` when it only contains it. (b) would
  refuse the common outside merge of a branch with a later commit (for
  example a reviewer's suggestion applied on GitHub).

## 14. What if `integration.observe` already recorded the outside merge? (review F2; extends entry 6)

- **Question:** A user who recovered an outside merge with
  `integration.observe` has an `INTEGRATED` record. Can that run still be
  reconciled?
- **Answer:** An `INTEGRATED` record is governed only when GateReeve
  authorized the merge: it carries `hostedChecks` (written only by the
  protected merge) or a qualifying `authorize-merge` decision exists for its
  candidate. Any other `INTEGRATED` record is an observation of a merge
  GateReeve did not perform.
- **Answered by:** agent
- **Options:** (a) refuse only when the existing `INTEGRATED` record is
  governed by that test; otherwise record the outside merge, which then
  marks that repository's integration as ungoverned in status and in the
  closure; (b) always refuse.
- **Reversibility:** reversible.
- **Decision:** (a), with the governed test replaced by entry 17. The earlier `INTEGRATED` record is kept (history is
  never rewritten); the outside record names it (`supersedes`), and status
  reports the repository as merged outside, ungoverned.

## 15. When does the run close? (review F3; replaces entry 8's predicate)

- **Question:** With several repositories and distinct integration and release
  branches, which merges close the run?
- **Answer:** Only release-branch merges end delivery, and only for a final
  FEATURE candidate or a run with no candidate.
- **Answered by:** agent
- **Options:** (a) close when the candidate is absent or of scope FEATURE, and
  every repository of the run has a merge into its own release branch,
  governed (`INTEGRATED` on the release branch) or outside; otherwise the run
  stays open and moves on; (b) entry 8's "every repository merged" predicate.
- **Reversibility:** reversible.
- **Decision:** (a), evaluated after every merge record (entry 19). A SLICE candidate's outside merge never closes the run,
  even when integration equals release; it moves on to the next slice like a
  governed slice merge.

## 16. What identifies one finding across reports? (review F4; replaces entry 2's rule)

- **Question:** A class can recur at different code locations under the same
  ID. Is ID plus class enough?
- **Answer:** No. The finding's path is the location reviewers report, and it
  separates recurrences of a class.
- **Answered by:** agent
- **Options:** (a) ID, `classId` and `path` all match (each compared only when
  both findings carry it); (b) ID and `classId` only; (c) also require the
  report's supplied history to disclose the ID.
- **Reversibility:** reversible.
- **Decision:** (a), replaced by entry 20. A carried-forward finding keeps its ID, class and file
  path, so it stays one follow-up; a new defect reusing an ID differs in class
  or path and becomes its own. (c) would split carried-forward findings in
  fresh full rounds without history (for example after a `main` merge) into
  duplicate issues.

## Design review 2 (Codex, FAIL) and the questions it raised

The second design review (Codex gpt-6.2-sol) failed with five findings.
Entries 17-21 answer them; each earlier decision they change names the entry
that changes it.

## 17. What makes an existing integration governed? (review 2 F1; replaces entry 14's test)

- **Question:** Entry 14 counted an `INTEGRATED` record as governed when a
  qualifying `authorize-merge` existed. Authorization is permission, not
  execution. What proves GateReeve performed the merge?
- **Answer:** Only `merge.execute` writes `hostedChecks` into `INTEGRATED`,
  and `merge.execute` first records `ACTION_CLAIMED` with the PR action and
  its operation.
- **Answered by:** agent
- **Options:** (a) governed when the `INTEGRATED` record carries
  `hostedChecks`, or its operation is the operation of a `merge.execute`
  `ACTION_CLAIMED` for the same repository and PR (the recovery path);
  (b) entry 14's authorization test.
- **Reversibility:** reversible.
- **Decision:** (a), replaced by entry 26. Any other `INTEGRATED` record (for example one written by
  a manual `integration.observe` after a merge on GitHub) can be superseded by
  an outside record. A governed merge whose post-merge observation failed and
  was later recorded by hand would also count as outside; that errs toward
  under-claiming governance and needs an explicit `integration.reconcile`.

## 18. How is the current delivery identified without the candidate's ancestry? (review 2 F2 and F3; replaces entry 13)

- **Question:** A rebased branch no longer contains the pinned candidate head,
  and PR numbers repeat across repositories. What ties a merged PR to the
  current delivery?
- **Answer:** Per repository, the current delivery is whatever merged after the
  repository's last recorded delivery (or the run's start).
- **Answered by:** agent
- **Options:** (a) refuse a PR whose `mergedAt` is earlier than the latest of
  the run's `STARTED` time and the repository's last recorded `INTEGRATED`,
  `LOCAL_SLICE_INTEGRATED` or `OUTSIDE_MERGE_RECORDED`; refuse a
  `(repository, number)` pair already recorded; record the candidate relation
  without requiring it; (b) entry 13's ancestry requirement.
- **Reversibility:** reversible.
- **Decision:** (a), with the cutoff refined by entry 22. `candidateHead` becomes `"equal"`, `"contains"` or
  `"unrelated"` (or `null` without a candidate), from the fetched
  `refs/pull/<n>/head`; an unrelated head (for example after a rebase) is
  recorded, not refused, because the merge is reported as ungoverned in any
  case. Duplicates are keyed by repository and number, never number alone.

## 19. Which events close the run? (review 2 F4; extends entry 15)

- **Question:** If one repository merges outside first and the last one later
  through `merge.execute`, what closes the run?
- **Answer:** Closure is a property of the recorded merges, so it is evaluated
  after every merge record, not only after the outside one.
- **Answered by:** agent
- **Options:** (a) the reducer evaluates entry 15's predicate after each
  `INTEGRATED` and `OUTSIDE_MERGE_RECORDED` event and closes the run when it
  holds with at least one outside merge; (b) close only on the outside record.
- **Reversibility:** reversible.
- **Decision:** (a), counting only current-delivery merges (entry 23). The outside record no longer carries `closesRun`; status
  reports the closure and the event that closed it.

## 20. What identifies one finding across reports? (review 2 F5; replaces entry 16)

- **Question:** Two different defects of the same class in the same file can
  share a reused ID. What proves a raise is the earlier finding?
- **Answer:** Only that the reviewer was shown the earlier finding and raised
  it again. Review inputs record the reports supplied as `history`.
- **Answered by:** agent
- **Options:** (a) a raise continues a row only when ID, `classId` and `path`
  match (each compared when both carry it) and the raising report's supplied
  `history` includes a report that raised that row; otherwise it is a new
  row; (b) entry 16 (no history requirement); (c) every raise is a new row.
- **Reversibility:** reversible.
- **Decision:** (a), replaced by entry 24. A disposition applies to the most recent row with that
  ID raised by a report in the disposing report's history (falling back to
  the most recent row raised before it when the report has no history). A
  fresh round without history that re-finds an earlier defect produces a
  separate follow-up describing exactly what that round reported; duplicates
  are visible at the follow-up decision, where a human or the policy can
  reject one. (c) would split every carried-forward finding.

## 21. Does the review contract or the derived record shape change? (check after review 2)

- **Question:** Do entries 17-20 change any recorded format beyond the new
  event?
- **Answer:** Follow-up records keep their shape and dedup key form; only which
  report is the origin of a row changes. `JOB_ABANDONED` and
  `OUTSIDE_MERGE_RECORDED` are the only payload changes.
- **Answered by:** agent
- **Options:** (a) no further format change; (b) version the follow-up format.
- **Reversibility:** reversible.
- **Decision:** (a).

## Design review 3 (Codex, FAIL; mandate PASS) and the questions it raised

The third design review (Codex gpt-6.2-sol) passed the mandate assessment and
failed with three findings. Entries 22-24 answer them.

## 22. Does superseding an observation conflict with the current-delivery cutoff? (review 3 F1; refines entry 18)

- **Question:** The PR an ungoverned `INTEGRATED` record observed merged before
  that record. Entry 18's cutoff would refuse the very PR entry 17 lets the
  outside record supersede.
- **Answer:** The superseded record is not an earlier delivery; it is the same
  delivery, recorded the wrong way.
- **Answered by:** agent
- **Options:** (a) the cutoff and duplicate checks ignore the ungoverned
  `INTEGRATED` record of the repository's current candidate that the outside
  record supersedes; every other record still counts; (b) drop the cutoff.
- **Reversibility:** reversible.
- **Decision:** (a). The cutoff is the latest of the run's `STARTED` time and
  the repository's last `INTEGRATED` (other than the one being superseded),
  `LOCAL_SLICE_INTEGRATED` or `OUTSIDE_MERGE_RECORDED`. An ungoverned
  `INTEGRATED` record carries no PR number, so the duplicate check (outside
  records by repository and number) does not see it.

## 23. Which merges count toward closure? (review 3 F2; refines entries 15 and 19)

- **Question:** A repository's earlier slice merge into a branch that is also
  the release branch could satisfy "has a merge into its release branch"
  during a later FEATURE delivery.
- **Answer:** Closure must be judged on the current delivery only.
- **Answered by:** agent
- **Options:** (a) count only merge records of the current candidate (an
  `INTEGRATED` whose `candidate.hash` is the current candidate's and an
  outside record whose `candidate` is the current candidate), or, with no
  candidate pinned, only outside records made with no candidate; (b) count
  every merge record of the run.
- **Reversibility:** reversible.
- **Decision:** (a), with the target branch rule of entry 25. The closure predicate becomes: the run has no candidate or
  a FEATURE candidate; every repository of that delivery (the candidate's
  repositories, or every configured repository without a candidate) has a
  current-delivery merge into its own release branch, governed and not
  superseded, or outside; and at least one of them is outside. A candidate
  change after an outside record leaves that record out of the new
  delivery's predicate.

## 24. What proves a raise is the earlier finding? (review 3 F3; replaces entry 20)

- **Question:** A reviewer shown an earlier finding can still reuse its ID,
  class and file for a different defect. Disclosure shows awareness, not
  identity. What does?
- **Answer:** The reviewer's own statement. A report given history disposes of
  earlier IDs: `present` or `present-low` says the earlier finding still
  applies; `resolved`, `unsupported` or `unaffected` says it does not.
- **Answered by:** agent
- **Options:** (a) a raise continues a row only when the same report states a
  `present` or `present-low` disposition for that ID and the ID, `classId` and
  `path` match (each compared when both carry it); every other raise is a new
  row; (b) entry 20 (history disclosure); (c) every raise is a new row.
- **Reversibility:** reversible.
- **Decision:** (a), with the disposition target replaced by entry 27. A report that resolves `F1` and raises a new `F1` gets a
  new row. A report that raises `F1` without any disposition for it gets a new
  row too. A disposition applies to the most recent row with that ID raised
  before the disposing report (dispositions name only IDs the report's history
  disclosed). Duplicates from fresh rounds are accepted as in entry 20.

## Design review 4 (Codex, FAIL; mandate PASS) and the questions it raised

The fourth design review (Codex gpt-6.2-sol) passed the mandate and failed
with three findings. Entries 25-27 answer them.

## 25. Which branch must an outside merge target? (review 4 F1; refines entries 6 and 15)

- **Question:** A SLICE PR merged outside into the release branch, while the
  integration branch is distinct, would let the run move on without the
  integration the slice needs.
- **Answer:** A merge counts for a delivery only when it reached that
  delivery's target, the same target the hosted `next` uses: the integration
  branch for a SLICE, the release branch for a FEATURE.
- **Answered by:** agent
- **Options:** (a) with a pinned candidate, refuse a PR whose base is not the
  candidate's target branch (SLICE: integration; FEATURE: release), naming
  both branches; with no candidate, accept either configured branch, and
  only release-branch merges count toward closure; (b) record any configured
  base and judge later.
- **Reversibility:** reversible.
- **Decision:** (a). When integration equals release the two targets are the
  same branch, so nothing changes for single-branch repositories.

## 26. What proves GateReeve performed a merge? (review 4 F2; replaces entry 17's test)

- **Question:** The protected merge claims its action before merging, so a
  claim followed by a recovery observation does not prove GateReeve merged:
  the human may have merged on GitHub after the claimed attempt stopped.
- **Answer:** Only the protected merge's own post-merge observation, written
  right after its own successful `gh pr merge`, carries `hostedChecks`.
- **Answered by:** agent
- **Options:** (a) governed iff the `INTEGRATED` record carries `hostedChecks`;
  every other `INTEGRATED` record (a manual `integration.observe`, or the
  protected merge's recovery path) can be superseded by an outside record;
  (b) entry 17's claim test.
- **Reversibility:** reversible.
- **Decision:** (a). The under-claim risk of entry 17 now also covers a
  recovered protected merge; it is accepted for the same reason: reconciling
  is explicit, and it errs toward reporting less governance.

## 27. Which row does a disposition target? (review 4 F3; replaces the disposition rule of entries 3 and 24)

- **Question:** With IDs reused across rounds, the most recent row with an ID
  may not be the finding the disposing reviewer was shown.
- **Answer:** A reviewer disposes of findings disclosed by its own supplied
  history, so the target is found there.
- **Answered by:** agent
- **Options:** (a) a disposition (and entry 24's `present` continuation)
  targets the most recent row with that ID raised by a report in the
  disposing report's supplied `history`; if none of its history reports
  raised the ID (for example an older report with no recorded history), the
  most recent row with that ID raised before it; (b) the globally most recent
  row.
- **Reversibility:** reversible.
- **Decision:** (a).
