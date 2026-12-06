# Decision Scratchpad - tb-grant-setup-and-model

**Feature start:** 2026-12-06

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S1 — Implementation authorized by autonomous judgment (brief review 2)

- [ ] **Promote**
- **Answered by:** agent
- **Context:** Codex brief review 1 raised F1 (contract additions need full
  rigor) and F2 (unreadable CI facts let Warren dispatch proceed). F2 was
  fixed in the brief. Review 2 PASSed the mandate and repeated only F1.
- **Decision:** Stay light. Record `authorize-implementation` with autonomous
  judgment that F1 is unsupported: the light procedure escalates for risky
  schema, auth, public-API or data-deletion changes. These additions are
  optional, backward-compatible fields in host-private files, and Trent fixed
  light rigor in the mandate. The tripwire classifier at `candidate.prepare`
  remains the mechanical escalation path.
- **Options:** (a) stay light by judgment; (b) raise to full rigor, adding
  interview, design, spec and plan for a change Trent scoped as light; (c)
  park, which is not warranted for a procedural classification.
- **Reversibility:** Reversible. Rigor can be raised at any time, and a
  tripwire hit raises it automatically.

## S2 — Hosted-CI gaps have no policy override for Warren dispatch

- [ ] **Promote**
- **Answered by:** agent
- **Context:** #231 asks for paste-ready policy snippets for setup gaps. The
  #224 policy file has no kind that accepts local CI. Warren-managed FEATURE
  delivery requires hosted CI (PROTOCOL.md, Code health and Warren delivery).
- **Decision:** A blocking hosted-CI gap refuses Warren dispatch with its
  remedy and no snippet. For a standalone goal run the human may accept local
  CI, recorded verbatim in the mandate constraints. Only the code-health gap
  gets policy and `run.start` snippets.
- **Options:** (a) as decided; (b) add a new `localCiAccepted` policy kind,
  which would contradict Warren's hosted-CI requirement and add enforcement
  outside this scope.
- **Reversibility:** Reversible; a later policy kind can be added.

## S3 — What blocks and what only warns

- [ ] **Promote**
- **Answered by:** agent
- **Context:** #231 lists Actions enabled, required workflows present and
  secrets present. False blocks are the problem #229 measured.
- **Decision:** Block on definite gaps: no code-health setup and no opt-out;
  Actions disabled or unreadable; workflow states unreadable; no active
  committed workflow that runs on `pull_request`. Report without blocking: a
  missing referenced secret (workflows can guard optional secrets) and a
  disabled pull-request workflow while another stays active. Unverifiable
  secret listings are a warning.
- **Options:** (a) as decided; (b) block on every missing secret, which would
  refuse Warren today: its pull-request workflows reference
  `ANTHROPIC_API_KEY` (in the manually disabled `ui-design-review.yml`) and
  `AUTO_MERGE_APP_PRIVATE_KEY` (`auto-merge.yml`), neither of which the fork
  has, yet the checks acceptance relies on run; (c) warn only, which would
  miss the fork-with-Actions-disabled park.
- **Reversibility:** Reversible: a gap's `blocking` flag is one line each.

## S4 — Model pinned at admission; replays keep their admitted model

- [ ] **Promote**
- **Answered by:** agent
- **Context:** The admission identity hashes its whole input, and continuations
  rebuild requests from the admission.
- **Decision:** Resolve the model once at dispatch (grant, then policy file,
  then `claude-opus-5-5`) and pin it in the admission. A replayed dispatch
  reuses the model already admitted, so a later policy-file edit can't change
  its identity. A workflow admitted before this change keeps sending no
  `modelOverride`.
- **Options:** (a) as decided; (b) resolve per request, which lets a policy
  edit change the model mid-workflow; (c) send the default to old workflows,
  which changes their behavior without a grant.
- **Reversibility:** Reversible; old workflows can be re-dispatched with a
  grant naming the model.

## S5 — The check runs as a bundled script, not a new protocol operation

- [ ] **Promote**
- **Answered by:** agent
- **Context:** The goal skill uses the adapter for state changes. The check is
  read-only and must not touch the core operations another thread is
  changing.
- **Decision:** Ship `resources/protocol/grant-check.js` (like the bundled
  code-health wrapper) over the shared `current/grant-setup.js` module, which
  Warren dispatch also calls.
- **Options:** (a) as decided; (b) a `grant.check` adapter operation, which
  changes the operation table and contract docs in the area the other thread
  owns.
- **Reversibility:** Reversible; an operation can wrap the module later.
