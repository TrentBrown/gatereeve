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
