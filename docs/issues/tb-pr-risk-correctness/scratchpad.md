# Decision Scratchpad - tb-pr-risk-correctness

**Feature start:** 2026-12-20

The implementation follows D2 through D4. No change to approval or deployment authority.

## [1] Preserve required CI and exclude Desktop release work

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** No CI configuration or distribution state changes. Release and fleet operations still require separate authority.

**Blast Radius:** Hosted PR verification only

The task explicitly says “Preserve required CI, with paired assessment local.” The no-build instruction was supplied as a rollout constraint. The existing full Plugin CI workflow creates a temporary package for macOS runtime tests. Keep this test matrix. Skip standalone Desktop builds, distribution and release publication. No merge or installation is authorized here.

**Triggered by:** Round one requested clarification of package checks versus rollout scope.

**Alternatives considered:**
Dropping package validation would change the required workflow. A separate release build would exceed the rollout grant.
