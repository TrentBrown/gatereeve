# Decisions - tb-pr-risk-correctness

**Feature start:** 2026-12-20

See [interview](interview.md) for D1 through D4, including options and reversibility.

## D5 — Resume focused disclosure repairs

**Answered by:** human

After round five Trent selected “Resume focused repairs and allow required CI test packaging” for [draft PR #312](https://github.com/TrentBrown/gatereeve/pull/312). This permits the existing mandatory CI package and runtime checks. Separate Desktop builds, release, merge and rollout stay excluded. The repair covers copied identifiers and encoded issue mentions. Another review requires its own decision on the verified revision.
