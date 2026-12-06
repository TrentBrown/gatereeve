# Branch Tracker - tb-live-run-unblock

**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Issues:** [`issues.md`](issues.md)
**Created:** 2026-12-06

## Rubric Status

| # | Criterion (short) | Status | Review | Notes |
|---|-------------------|--------|----|-------|
| R1 | Active writer's leases never removed | IN REVIEW | round 5 | warren-handoff tests; Verification 13/13 |
| R2 | Serving outlives the bound; post-workload window | IN REVIEW | round 5 | warren-handoff, warren-lease-files tests |
| R3 | Handoff result and successor adoption | IN REVIEW | round 5 | warren-handoff, warren-lease-files, warren-operator tests |
| R4 | Bounded workload reconnect | IN REVIEW | round 5 | warren-lease-retry, warren-handoff tests |
| R5 | Slack two-step record | IN REVIEW | round 5 | warren-sweep-links tests |
| R6 | Console links | IN REVIEW | round 5 | warren-sweep-links, warren-operator tests |
| R7 | Mount preflight | IN REVIEW | round 5 | warren-mounts, warren-admission tests |
| R8 | Documentation | IN REVIEW | round 5 | USER-GUIDE, PROTOCOL.md, delivery-warren-managed.md |
| R9 | Definition of Done | IN REVIEW | round 5 | lint/validate/build, projection, code health PASS |
| R10 | The pull request | IN REVIEW | round 5 | PR #250 state receipt |

## Review Log

Append pull-request review boundary entries here.

- 2026-12-06: design approved by autonomous evaluator after three Codex
  design rounds (round 3 PASS, after amendment D14–D16).
- 2026-12-06: spec approved and implementation authorized after three Codex
  spec rounds (round 3 PASS).
- 2026-12-06: rebased onto `main` after #246 merged (`0e533de7`) before the
  #249 dispatch change.
- 2026-12-06: PR #250 opened ready; PR links posted on #247, #241, #248, #249
  and a status comment on #219.
- 2026-12-06: FEATURE boundary round 1 (Codex gpt-6-sol FAIL, Claude Opus 5.5
  PASS). Blocking: tracker/issues/decisions bookkeeping (R9); mandate
  UNAVAILABLE on the #246 ordering. Fixed with these updates and the
  `rebase-order.sh` receipt; the three low findings (exhausted two-step Slack
  pending, recorded loopback links, digest without a link) were also fixed.
- 2026-12-06: FEATURE boundary round 2 (Claude PASS; Codex UNAVAILABLE on R9:
  no receipt of a test failing before each fix; both found `notifyGithub`
  reusing a stored url). Fixed: the comment link is derived from the question
  ID; `red-before-fix.sh` runs each new suite and a behaviour probe per issue
  on the pre-fix base (red) and HEAD (green). Answer-path url kept (S5).
- 2026-12-06: FEATURE boundary round 3 (Claude PASS; Codex FAIL, medium on R6:
  loopback detection covered only three literal hosts, so `127.0.0.2` passed).
  Fixed in `warren-console.js`: 127.0.0.0/8, `::1`, IPv4-mapped loopback and
  `*.localhost` are all loopback for `consoleUrl` and page links. Round 3's
  low bookkeeping note (this log, S5 in decisions) is addressed here.
- 2026-12-06: FEATURE boundary round 4 (both mandates PASS; Claude PASS;
  Codex FAIL, medium on R6: `https://localhost.` with the DNS root dot was not
  treated as loopback). Fixed: trailing root dots are stripped before the
  check, and the unspecified addresses (0.0.0.0/8, `::`) are also excluded.
