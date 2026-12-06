---
name: workflow-pr-boundary
description: "Run the software workflow review boundary process. Use when a local slice checkpoint, a hosted PR (draft or ready) or a Warren-managed handoff is ready for review; when reconciling issues.md and tracker.md; when running scoped verification; or when moving issues to in-review."
---

# Pr Boundary

Resolve `<plugin-root>` as the parent of `skills/` from this file's real path.
Read `<plugin-root>/resources/PROTOCOL.md` and follow
`<plugin-root>/resources/commands/pr-boundary.md` for the requirements every
boundary shares. For delivery, follow the procedure that `next` (or `status`)
names in `delivery.procedure`; never choose the mode yourself.
Use the current core for status, execution and milestone passage. The model
chooses work order within the authorized phase; no per-commit gate or automatic
readiness review applies. Preserve actual evidence and observed human authority.
