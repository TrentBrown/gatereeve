# Decisions - tb-self-healing-acceptance

**Feature start:** 2026-12-04

Permanent record of decisions promoted from `scratchpad.md`. Design-phase
decisions (human Q1–Q5 from the #219 walkthrough, agent Q6–Q12) are in
[interview.md](interview.md) and the approved [design](design.md).

## S1 — #216 takes option B

- **Answered by:** agent
- **Decision:** Option B. Warren admission already refuses dispatch when
  code-health is required and its setup is missing at the prepared commit,
  unless an opt-out was recorded before dispatch (interview Q6), so `extend`
  refuses `codeHealthOptOut` and the unwired recorder is removed.
- **Options:** option A (apply the flag from `extend` before leases); option B.
- **Reversibility:** Reversible; option A can be added later.

## S2 — Findings-scoped review waivers need a complete pair (incidental fix)

- **Answered by:** agent
- **Decision:** A pair with a member lacking a completed (PASS or FAIL)
  assessment is never findings-waivable, even when the other member's FAIL
  makes the pair FAIL. A #214 part 1 regression test found that matching a
  waiver against the FAIL member's findings would otherwise cover an
  unavailable perspective; the same gap already existed for newly raised
  findings. PROTOCOL.md already said a finding-specific exception cannot
  cover a missing peer.
- **Options:** keep the old matching; refuse incomplete pairs.
- **Reversibility:** Reversible; stricter only.

## S3 — Retained extension grants carrying codeHealthOptOut

- **Answered by:** agent
- **Decision:** Extensions with the key are refused, including a replay of an
  extension recorded before this change. A retained grant keeps its bytes and
  is never applied; the opt-out belongs before dispatch.
- **Options:** let exact replays through; refuse.
- **Reversibility:** Reversible.

## S4 — Hosted-set helpers in their own module

- **Answered by:** agent
- **Decision:** `hostedSetIdentity`, `latestHostedSet` and
  `recordLatestHostedSet` live in `warren-hosted-sets.js` (re-exported by
  `warren-lifecycle.js`) so the lifecycle module stays within the
  code-health line limit; status uses the same `latestHostedSet` projection.
- **Options:** grow `warren-lifecycle.js` past its limit; new module.
- **Reversibility:** Reversible.
