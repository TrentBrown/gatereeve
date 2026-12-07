# Decisions - tb-workflow-release-repin

**Feature start:** 2026-12-07

Permanent record of decisions promoted from `scratchpad.md`.

Promoted at the first review boundary (2026-12-07). Each decision's full
record (question, options, reversibility) is in `interview.md` or
`scratchpad.md`; all were answered by the agent under the goal grant.

- **DEC-1 — Re-pin, not cancel-and-redispatch.** A host can move a parked or
  ended workflow to a newer package with an explicit, recorded human grant;
  nothing re-pins implicitly (interview 1, 4).
- **DEC-2 — The admission stays immutable.** The re-pin is a ledger
  operation beside the admission: `packagePin`, `packagePins` history, and
  the current `verification.package`/`.native` replaced. Every runtime
  package comparison uses the effective pin; dispatch keeps comparing the
  admission (interview 2, 3, 6).
- **DEC-3 — Forward only.** The new version must be strictly newer under
  SemVer 2.0.0 precedence; build metadata is ignored; a rollback is a
  cancellation and new dispatch (interview 13; scratchpad, build metadata).
- **DEC-4 — The native pair is re-qualified, with the same models.** Adapter
  code ships in the package, so the re-pin re-qualifies both reviewers under
  the new package and refuses a changed reviewer pair (interview 5).
- **DEC-5 — The operation identity binds the grant only.** A retry
  re-observes and replays; the receipt keeps the grant and the resulting
  state with the new verification (scratchpad, spec review 2).
- **DEC-6 — Issue content, not `updatedAt`.** Preparation and admission
  compare identity, repository, title, body and state, and keep the recorded
  snapshot; `github-issues.js` is unchanged (interview 8).
- **DEC-7 — In-memory proof refresh at every caller.** A stale binding is
  current when the current validator derives the same substantive facts from
  the same bytes; warnings may differ; nothing is recorded (interview 9, 14).
- **DEC-8 — One PR, nothing dropped or split** (interview 10).
- **DEC-9 — The CLI takes an injectable operator loader for tests**
  (scratchpad, testing the CLI command).
