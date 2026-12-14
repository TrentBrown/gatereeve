# Interview - tb-telemetry-convergence

**Feature start:** 2026-12-13
**Status:** complete

## D1
**Question:** Which part of the telemetry mandate belongs here?
**Answer:** GateReeve issue #201 identifies ways a recorded review can give a misleading evaluation. Main already tests separate pairs, latest-scope waivers and missing status. Recheck each.
**Answered by:** agent
**Options:** Repair reporting against retained evidence, or change collection and replay all runs.
**Decision:** Fix reporting and snapshot combination in one PR. Keep the archive, approval rules and live store untouched. The earlier #35 merge was separate.
**Reversibility:** Revert the code and regenerate reports from the same observations.

## D2
**Question:** Which date owns a review spanning a cutoff?
**Answer:** The earliest recorded event belonging to that round, including its result or counter. A window includes the whole round or none of it.
**Answered by:** agent
**Options:** Filter each row independently, anchor to pair completion, or anchor to the start.
**Decision:** Use the first event and inclusive bounds for both ends. Follow result references within each project, source and workflow. Keep unrelated observations on their own clocks. Separate repeated slice numbers and avoid guessing when a link is missing.
**Reversibility:** A reporting change only. Running an unfiltered query still exposes every observation.

## D3
**Question:** Can a waiver close an older scope?
**Answer:** Respect an explicit scope when available. The existing decision projection normally records only gates. Its fallback is the latest reviewed instance in that workflow at decision time.
**Answered by:** agent
**Options:** Close all open scopes, infer the latest after filtering, or resolve one target before filtering.
**Decision:** Resolve a single eligible target from unfiltered project history. Never move a waiver onto a different scope after filtering. Keep incomplete legacy evidence visible.
**Reversibility:** Recompute from retained decision rows.

## D4
**Question:** What makes overlapping snapshots safe to combine?
**Answer:** A strictly richer replay with compatible data can replace an earlier row independent of input order. Incompatible observations must still fail.
**Answered by:** agent
**Options:** Last writer wins, reject all differences, or allow a verified projection upgrade.
**Decision:** Use existing convergence replay fields, preserve fixed inputs, test both orders and retain conflict detection.
**Reversibility:** Discard the derived snapshot and rerun with the original inputs.

The remaining uncertainty is how much legacy history can be linked. Missing evidence must never manufacture a pass.
