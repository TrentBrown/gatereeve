# Decision Scratchpad - tb-mode-selected-delivery-guidance

**Feature start:** 2026-12-04

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S1 - Round-5 design findings resolved in the spec

- **Context:** The fifth design review (mandate PASS; scheduled PASS) left two
  medium findings on D26's push observation.
- **Decision:** spec AC2 makes the named push command also run
  `git update-ref` for the remote-tracking ref, and treats a recorded later
  step for a repository (ci Verification, publication, authorize-merge,
  integration) as past `push`.
- **Answered by:** agent
- **Alternatives:** a sixth design round (the round policy hands round 6 back
  to the human); network observation in `status`.
- **Reversibility:** Reversible; one rule in the progress function.

## S2 - Recorded identities keep `keepPullRequestsClosed: false`

- **Context:** The candidate repository identity, the standing-authorization
  scope and the prepared merge action all record `keepPullRequestsClosed` /
  `keepClosed`. Their identities bind existing candidates, grants and
  authorizations.
- **Decision:** After the #209 retirement these records keep the key at a
  fixed `false`, so evidence recorded before the upgrade still matches.
  Nothing reads the value.
- **Answered by:** agent
- **Alternatives:** drop the key (every in-flight candidate, standing grant and
  merge authorization would go stale on upgrade).
- **Reversibility:** The key can be dropped in a later contract version.
