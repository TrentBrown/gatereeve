# Decision Scratchpad - tb-release-reliability

**Feature start:** 2026-12-08

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

Design-phase decisions are interview entries 1-9 (`interview.md`).

## 2026-12-08 — Spec reviews 1-5 (Codex gpt-6.2-sol)

Reviews 1-4 failed on evidence gaps (each was closed by tightening the
rubric); review 5 passed with no findings. Design review 1's low finding
D-001 (evidence from earlier run attempts) is answered in AC2 and AC3.

### 10 — Only a first run attempt can be pre-submission (design review D-001)

**Question:** How does the classifier avoid treating a later attempt's step
record as proof when an earlier attempt of the same run may have submitted?
**Answer:** It reads only the current attempt's jobs and classifies a
failure as pre-submission only in attempt 1. The prepare workflow already
refuses generic reruns of `desktop-trust`. Separately, `trust_restart` is
refused once any state in the chain recorded `TRUST_PHASE_FAILED`, so no
restart follows possible Apple evidence from an earlier run.
**Answered by:** agent
**Options:** (a) attempt 1 plus the chain rule; (b) read every attempt's
jobs; (c) ignore attempts.
**Reversibility:** reversible.
**Decision:** (a). (b) adds API calls without adding safety, because a
later attempt is refused outright.

## 2026-12-08 — Implementation

### 11 — Classifier is stricter than the spec's minimum

**Question:** What should the classifier do with a `desktop-trust` job that
isn't `completed`, or whose `steps` field is missing?
**Answer:** Neither is pre-submission. Both are malformed or unexpected
evidence, so they fall back to `TRUST_PHASE_FAILED` (fail-closed). Tests
cover both.
**Answered by:** agent
**Options:** treat a missing `steps` as no steps; or treat it as not
pre-submission.
**Reversibility:** reversible.
**Decision:** Not pre-submission.

### 12 — Real GitHub job listings as test fixtures

**Question:** Which fixtures prove the job and step names match GitHub's
real reporting?
**Answer:** Trimmed copies (name, status, conclusion, steps only) of the
real attempt-1 job listings of the rc.43 start run (signing failure), the
rc.41 start run (source-acceptance failure) and the rc.45 start run (trusted
success), read with `gh api`. They confirm the job name `prepare-trust /
desktop-trust` and the notarize step name. They contain no secrets.
**Answered by:** agent
**Options:** synthetic fixtures only; real listings.
**Reversibility:** reversible.
**Decision:** Real listings, plus synthetic edge cases.

### 13 — Finalization accepts an existing local tag only at the pinned commit

**Question:** What if the finalize checkout already has the release tag (for
example after the publication tag surface ran and a later finalization is
retried)?
**Answer:** The step reuses it only when it resolves to the pinned source
commit, and otherwise fails. It never moves or pushes a tag.
**Answered by:** agent
**Options:** always create (fails if it exists); reuse if equal; force.
**Reversibility:** reversible.
**Decision:** Reuse if equal, otherwise fail.

### 14 — Shared hosted-publication test fixture

**Question:** How do the CLI package tests get a trusted schema-v2 lifecycle?
**Answer:** The existing fixture in `hosted-publication-v2.test.js` moved
unchanged into `cli/test/helpers/hosted-publication-fixture.js`, and both
test files import it.
**Answered by:** agent
**Options:** duplicate the fixture; move it to a helper.
**Reversibility:** reversible.
**Decision:** Move it.

### 15 — A failed `record-failure` job is a pre-existing gap, left as a follow-up

**Question:** If `record-failure` itself fails (for example the artifact
listing request fails under `set -e`), the latest state stays a non-failed
TRUST_PENDING. Resume would then run `prepare-trust` again even after a
submission. Fix it here?
**Answer:** No. This predates the change; today's artifact listing already
has it. The new jobs request can't cause it, because its failure is caught.
Fixing it changes how the conductor treats a missing failure record, which
is outside #265's scope. It is recorded as a follow-up.
**Answered by:** agent
**Options:** fix here; follow-up issue.
**Reversibility:** reversible.
**Decision:** Follow-up issue.

## 2026-12-08 — Boundary round 1 (Codex FAIL, Claude FAIL)

### 16 — A restart also checks every conductor attempt since the failure (codex/REV-001)

**Question:** A cancelled conductor run records no state. Say a restarted
trust run starts notarization and is then cancelled. The latest state is
still the earlier `TRUST_PRESUBMISSION_FAILED`, so another resume could
rebuild and submit again. How is that closed?
**Answer:** `discover` reads GitHub's job record (`jobs?filter=all`, every
attempt) of every conductor run for the tag from the latest state's run on,
excluding the current run. `trust_restart` is `true` only when every
`prepare-trust / desktop-trust` job in them ran no step or skipped the
notarize step. An unreadable run listing or job listing refuses the
restart. A non-failed TRUST_PENDING left by a cancelled first run is
today's behaviour and is unchanged (decision 15).
**Answered by:** agent
**Options:** (a) scan later attempts at discovery; (b) record an
attempt-start checkpoint before a restart (the state schema forbids a
non-failure repeat of a stage, so this needs a schema change); (c) also
record cancelled phases in `record-failure` (best effort only, because a
cancelled run may not run it).
**Reversibility:** reversible.
**Decision:** (a). It needs no schema change and reads GitHub's own
record, which a cancellation can't skip.

### 17 — Pinned sources from before #271 finalize without the tarball (claude-code/RV-1)

**Question:** The finalize workflow comes from the dispatch ref, but it runs
the pinned source's CLI. A source from before this change has no
`--cli-package` option, so finalization would fail, and that would burn
the RC. What happens instead?
**Answer:** The finalize job detects
`cli/src/plugin/cli-release-package.js` in the pinned checkout. Only then
does it pack and pass `--cli-package`. Otherwise it finalizes exactly as
before, with a notice, and hosts pack by hand (RELEASING.md).
**Answered by:** agent
**Options:** detect the module; parse `finalize-hosted --help`; fail.
**Reversibility:** reversible.
**Decision:** Detect the module. It ships with the option in the same
change.

### 18 — Malformed trust job entries prove nothing (codex/REV-002)

**Question:** Which job entries count as evidence?
**Answer:** A trust job counts only when it is `completed` and has a string
`conclusion` and a `steps` array. A job with no steps also needs a
conclusion of `skipped`, `failure` or `cancelled`. In a job that ran steps,
every step needs a string name and conclusion, and its one notarize step
must be `skipped`. Anything else is not pre-submission.
**Answered by:** agent
**Options:** as above; or accept any zero-step job.
**Reversibility:** reversible.
**Decision:** As above.

## 2026-12-08 — Boundary round 2 (Codex FAIL, Claude PASS)

### 19 — Restart evidence must be complete and well formed (codex/REV-005, codex/REV-006, claude-code/RV2-L1)

**Question:** Round 2 found that a listing GitHub returned successfully but
incompletely, or a stepful trust job with an unknown conclusion, could
still read as "no notarization". How is missing evidence kept distinct
from proof?
**Answer:** Four rules close it:
- Every job in a listing must be well formed, and every completed job's
  and step's conclusion must be `success`, `failure`, `cancelled` or
  `skipped`. A trust job that ran steps proves pre-submission only when it
  failed or was cancelled.
- A jobs listing must contain exactly GitHub's `total_count` of jobs.
- The restart guard requires the failure's own run in the listing, holding
  its trust job. Runs are listed newest first, so finding it shows every
  later run was listed too.
- Any marker for a missing or unreadable listing refuses the restart.

**Answered by:** agent
**Options:** these completeness checks; or refuse every restart when any
later run exists.
**Reversibility:** reversible.
**Decision:** The completeness checks. Refusing every restart would
bring back burned RCs after an ordinary second pre-submission failure.

## 2026-12-08 — Boundary round 3 (Codex FAIL, Claude PASS)

### 20 — The restart guard validates all of its evidence itself (codex/REV-007, codex/REV-008)

**Question:** Round 3 found more shapes that slipped past the evidence
checks: unknown job statuses, blank names, totals checked only on the first
page, and a run listing projected by the shell before any validation. How
is this closed once rather than case by case?
**Answer:** The evidence predicates now live in
`cli/scripts/trust-evidence.js` and validate everything:
- Every job and step needs a non-empty name and a known status. A completed
  entry needs a known conclusion (`success`, `failure`, `cancelled`,
  `skipped`, `timed_out`); any other entry has none.
- A notarize step that started fails the check in any job, whatever that
  job's name.
- Every page must carry the same `total_count`, and the entries must add up
  to it.
- The classifier reads the raw run listing itself. It validates each run's
  id and title, and selects this tag's runs from the failure's run on
  (`select`, which the workflow uses to fetch job listings). Then
  `restart` requires a valid listing for every selected run.

Unknown values anywhere prove nothing, so classification falls back to
`TRUST_PHASE_FAILED` and the restart is refused.
**Answered by:** agent
**Options:** strict validation of all evidence in one module; patch each
reported shape.
**Reversibility:** reversible.
**Decision:** Strict validation in one module.

## 2026-12-09 — Boundary round 4 (Codex FAIL, Claude FAIL)

### 21 — Step tests run each workflow step with only its own env (codex/REV-009, claude-code/RV4-1, codex/REV-010, codex/REV-011)

**Question:** Round 4 found that the discover `outputs` step read
`RELEASE_TAG` without declaring it. Every resume would have stopped. The
step test hid it by running two steps in one shell with a shared
environment. Codex also found that a completed job with an unfinished step,
blank run titles and duplicate ids still passed. How is each closed, and
the test gap with them?
**Answer:**
- The `outputs` step declares `RELEASE_TAG`.
- A shared test helper (`cli/test/helpers/workflow-step.js`) runs any
  workflow step the way Actions does: its own `run:` script, only its
  declared `env:` and the runner's default variables. Both step tests use
  it, so an undeclared variable now fails the test. The new test fails on
  the previous workflow and passes on the fix.
- Evidence also needs a completed job's steps to be completed, a positive
  integer id on every job and run, unique ids in every listing, and a
  non-blank run title.
- An independent fail-open audit ran before round 5.

**Answered by:** agent
**Options:** per-step env isolation in tests; or a static lint of
variables against step env.
**Reversibility:** reversible.
**Decision:** Per-step isolation. It executes the real script, so it also
catches variables used indirectly.

### 22 — Pre-round-5 audit: recovery jobs, run-listing cap, older re-runs

**Question:** An independent fail-open audit before round 5 found no way to
reach a restart without proof. It did raise three hardening points. Which
are taken?
**Answer:** All three:
- Trust recovery can also submit to Apple, so a run with any
  `recover-trust` job that ran a step refuses the restart. A contract test
  pins that only the prepare and trust-recovery workflows can submit, and
  that only `prepare-trust` and `recover-trust` call them.
- The run listing drops its `event=` filter. GitHub caps filtered
  listings at 1,000 results, which would refuse every restart forever. The
  conductor has only the `workflow_dispatch` trigger, so the filter adds
  nothing.
- A re-run keeps its old run id, so runs of the tag with
  `run_attempt > 1` are also selected, whatever their id. Every run needs
  a positive `run_attempt`.

**Answered by:** agent
**Options:** take them; or leave them as follow-ups, since today's
`recover-trust` gate and the rerun guard already prevent each.
**Reversibility:** reversible.
**Decision:** Take them, so the evidence rule does not rely on guards
elsewhere.

## 2026-12-09 — Re-pinned round 6 (Claude PASS, Codex FAIL on codex/REV-012)

### 23 — Conductor run titles must match the run-name template (codex/REV-012, #282)

**Question:** `main` moved, and the candidate was re-pinned to its tip.
That re-pinned round was round 6, where adjudication is refused. Codex
repeated REV-012, which was adjudicated as unsupported in round 5. How does
the run reach a qualifying review?
**Answer:** Take the defense in depth filed as #282. `readRuns` refuses the
whole listing when any conductor run's title doesn't match
`^Release Conductor (start|resume) \S+$`. All 87 recorded runs match it,
so the rule refuses nothing real. The round-6 hand-back still needs the
human's decision before another round.
**Answered by:** agent
**Options:** fix it now; or wait for the human decision and adjudicate
again (refused from round 6).
**Reversibility:** reversible.
**Decision:** Fix it now.
