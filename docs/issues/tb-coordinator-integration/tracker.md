# Branch Tracker - tb-coordinator-integration

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-08

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Report target | IN REVIEW | - | coordinator-*.test.js |
| R2 | Report states and keys | IN REVIEW | - | coordinator-*.test.js |
| R3 | Message and report step | IN REVIEW | - | coordinator-*.test.js |
| R4 | report.record | IN REVIEW | - | coordinator-*.test.js |
| R5 | Warren confirmation | IN REVIEW | - | coordinator-*.test.js |
| R6 | Stop-hook backstop | IN REVIEW | - | coordinator-*.test.js |
| R7 | Dispatch tags | IN REVIEW | - | coordinator-*.test.js |
| R8 | Steer records and assessment | IN REVIEW | - | coordinator-*.test.js |
| R9 | Acceptance blockers | IN REVIEW | - | coordinator-*.test.js |
| R10 | Host steer check | IN REVIEW | - | coordinator-*.test.js |
| R11 | Workload instruction | IN REVIEW | - | coordinator-*.test.js |
| R12 | Model unchanged | IN REVIEW | - | grant-setup.test.js; red-before-fix.sh |
| R13 | Documentation | IN REVIEW | - | documents.sh; staging-check.sh |
| R14 | Ready PR | IN REVIEW | - | pr-state.sh; process.sh (PR #275) |

## Log

- 2026-12-08: run started (full, goal). Design reviews 1-5 (Codex
  gpt-6-sol, high), all FAIL; findings answered in interview entries 16-24;
  round 5 settled by autonomous judgment (approve-design).
- 2026-12-08: spec reviews 1-5 (Codex gpt-6-sol, high); mandate PASS from
  round 2 on; findings answered in scratchpad S1-S5; implementation
  authorized after round 5 (one non-blocking medium). Implementation, tests,
  documents and evidence receipts written; code health PASS.

## Review Log

- 2026-12-08 round 1 (Codex gpt-6-sol, Claude Opus 5.5; both high): both
  FAIL. Fixed: an outside-merge closure now reports `merged` (codex/F1);
  tests added for `report.record` refusals and the goal-run Stop hook
  (claude-code/F1, F2); the CLI passes a blank or orphaned report title on
  to be refused (claude-code/F3); this tracker updated (codex/F2). Issue
  statuses in `issues.md` stay as authorized: that file is an implementation
  commitment, and editing it would void the authorization; the PR and this
  tracker record progress.

Append pull-request review boundary entries here.
- 2026-12-08 round 2: Claude Opus 5.5 PASS (one low: `report target` with no
  argument cleared the target; now refused). Codex FAIL: an `ssh://` GitHub
  remote lost the PR link (fixed); tests added for each state's full message,
  the reconcile-path tag check and the remaining steer-record refusals.
- 2026-12-09 round 3: Claude Opus 5.5 PASS (one low: SSH over port 443 via
  ssh.github.com). Codex FAIL on one medium: an explicit-port SSH remote
  (`ssh://git@github.com:22/...`). Both remote forms are now recognized and
  tested.
- 2026-12-09 round 4: both PASS. Hosted CI on that head failed one test on
  every Linux job: the Stop-hook message named `report record --key` only when
  the gatereeve CLI is on PATH. The message now names `report.record` and its
  exact input in every installation; the test passes with and without the
  CLI on PATH.
