# Pr Boundary

Read `<plugin-root>/resources/PROTOCOL.md` for the current operation/input contract.

This file states what every review boundary requires, in every delivery mode.
How the candidate is then delivered depends on the run's recorded mode: follow
the procedure that `next` (or `status`) names in `delivery.procedure`, and run
the command in `delivery.next`. Never choose the mode yourself.

- `delivery-local-slice.md`: a `SLICE` under local slice delivery;
- `delivery-hosted.md`: a standalone hosted `SLICE` or final `FEATURE`;
- `delivery-warren-managed.md`: a `FEATURE` inside a Warren-managed workload.

## Requirements in every mode

Prepare a pinned candidate from clean application source and current approved
requirements. Declare readiness explicitly; this launches no evaluator. Choose
the order of focused checks and independent reviews. `review` consumes actual
Verification and assesses code, every criterion, CI/local alternative scope,
project rules, material decisions and all relevant findings in each of two
fresh provider contexts. Use review.select and review.execute for the required
pair; request additional review only when risk or uncertainty warrants it.
Context, packet and retention are checked automatically at their milestone.

Run `gate.execute ["dependency-scan"]` on each prepared candidate before
acceptance. It blocks Python advisories and high or critical npm vulnerabilities the branch
introduced. Python scans cover static `pyproject.toml` runtime pins only and
require Python 3.11+ and pip-audit (see PROTOCOL.md). After changing an npm
manifest or lockfile, scan the working tree with
vulnicide (`vulnicide deps build --target <dir>`,
`vulnicide deps explain --target <dir>`) and fix with the remediate-vuln skill
before moving on. The npm scanner needs vulnicide 1.3.0 or later and an authenticated
Snyk CLI. A repository's base-branch `.gatereeve/dependency-scan.json` may
decline it or exclude dev dependencies, with a reason.

Reuse qualifying proof or request targeted independent delta review covering
changed code and interactions. Preserve original failures and supported
findings. Run review rounds on local commits: each round consumes local
Verification with receipts on the candidate tree for the focused tests of
every changed area and every affected suite. Follow the round policy
(PROTOCOL.md): from round 4 only high findings and medium regressions of the
previous fix block, and at round 6 stop for the human. A goal run continues through rounds 6 to 10 while its open
blocking findings go down (goal round continuation, recorded as
`ROUND_CONTINUATION`); when the policy hands back it records `goal.park`,
without `pr` in a Warren-managed workload. From round 5 in a goal run, if a
reviewer is UNAVAILABLE, re-review the same candidate before changing the
source while attempts remain. Before fixes, check the scope in
`status.rounds`. A human continue covers one next round. Rounds 11 and 12
each need separate approval. At 12 only bounded recovery of the unfinished
same revision is available. If blocked, preserve the branch, evidence and
findings. Stop before another repair or review and present the scope prompt
to stop, split or redesign. A clean final result can still qualify.

Include a `purpose: "code-health"` check in each round's Verification when the
recorded run requires it; the core runs the wrapper (PROTOCOL.md, Code
health). FAIL or UNAVAILABLE keeps the round from qualifying until fixed,
approved or waived by the authorized human. Whether code health is proven
again after the reviews depends on the delivery mode; the procedure says how.

Pattern review is optional. Request its gate explicitly when active rules need
a dedicated assessment. Validate packet reference closure.
`milestone.check/pass` acceptance enforces required proof or scoped
exceptions. Acceptance needs candidate-specific human acceptance or applicable
recorded unattended authority (a standing grant, delegation or goal/mandated
authority). A standing grant never waives a gate. A light run's tripwire hits
stop for the human under supervision.

Use `delivery.resume` to advance eligible steps under existing authority and
reconnect work. The round policy is the only remediation-round limit; no
evidence-commit requirement applies.

Autonomous authority may qualify eligible residual risk separately from
original review outcomes. It is mandate-bound, never substitutes for a missing
reviewer or mandatory verification, and never authorizes the final release
merge.

## Delivery

Follow the procedure `next` names. If `delivery.mode` is null, no candidate is
pinned yet: `delivery.procedures` names the procedure each scope will use. If
it is `unsupported`, `delivery.reason` says why; do not deliver that
candidate.
