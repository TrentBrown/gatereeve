# Interview - tb-python-dependency-scan

**Feature start:** 2026-12-14
**Status:** complete

## D1
**Question:** Which recommended work belongs here?
**Answer:** The coordinator relayed Trent’s “Go ahead and merge #288 and proceed with your recommended next steps with full rigor and goal autonomy.” #288 has landed. The recommendation includes addressing repeated npm-only waivers on Thresher packaging changes.
**Answered by:** agent
**Options:** Expand the built-in dependency gate, or attach manual audit notes.
**Decision:** Add Python receipts to the same candidate-bound gate. Keep PR formatting and descriptions with #289 and leave the PR unmerged.
**Reversibility:** Revert the scanner changes. Preserve past results.

## D2
**Question:** What does a Python scan cover?
**Answer:** Direct static runtime pins in changed pyproject.toml files, including a console-script edit with unchanged pins. Thresher also has a build-only setuptools range.
**Answered by:** agent
**Options:** Resolve the whole project, skip unchanged pins, or audit explicit runtime pins with named exclusions.
**Decision:** Audit explicit runtime pins. Exclude build tools and transitives visibly. Refuse incomplete inputs including optional dependencies and dependency groups. Preserve the existing base-only decline. Do not execute source or install packages.
**Reversibility:** Extend the supported grammar in a later policy version.

## D3
**Question:** How should an advisory without a severity be treated?
**Answer:** pip-audit does not supply reliable severity. Hiding a finding would weaken the gate.
**Answered by:** agent
**Options:** Assume low severity, enrich through a second service, or block each introduced advisory.
**Decision:** Block each new Python advisory by manifest, advisory and normalized package. Report severity as unknown. Compare against exact base evidence. Leave npm rules unchanged.
**Reversibility:** A future policy can consume verified severity data.

## D4
**Question:** Which evidence can follow a changed head?
**Answer:** Only a fresh complete scan with the same effective inputs, under the existing 24-hour limit.
**Answered by:** agent
**Options:** Reuse by head alone, disable reuse, or bind both sets of inputs and re-decide.
**Decision:** Preserve original receipt references, probe tool versions and bind normalized pins on both sides. Recompute the current result. No waiver follows a head.
**Reversibility:** Force rescan bypasses reuse.
