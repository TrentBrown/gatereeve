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
