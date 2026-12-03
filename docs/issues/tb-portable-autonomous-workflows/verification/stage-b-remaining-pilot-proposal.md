# Remaining Stage B qualification — proposed controlled pilot (not yet approved)

This is an isolated validation fixture, not a second GateReeve feature or
product branch. Use the same existing private arithmetic test repository,
protected main, existing Playpen Warren test project and the current
GateReeve Stage B implementation. Do not mutate Pilot A's already-qualified
unmerged PR #2 or its topic. Do not merge any pilot PR or create an external
resource.

## Proposed design/specification

### Hosted CI failure and remediation (one new synthetic issue/topic)

The feature is a named export double(a) in math.mjs. It returns 2*a for a
JavaScript safe integer whose result is a safe integer; invalid operands
and unsafe results throw RangeError. Existing add stays unchanged. Add
focused tests for signed operands, zero, the safe boundary, invalid inputs
and overflow. Use the existing Node test command and existing protected
target/required Pilot tests job.

The controlled fixture extends that job with a narrowly named readiness
marker check. On the first locally converged candidate the marker is
intentionally absent, solely to demonstrate a real hosted CI failure.
This staged condition is explicitly part of the approved pilot scope;
the first local independent reviewers must not claim hosted CI passed.
The continuation is allowed only after the host observes the exact
completed failed attempt and the exact named failing job/step on the
same first delivered SHA. Add only the harmless readiness marker for
the changed remedy, preserving the function, tests and CI check, then
reverify and independently review the changed candidate. Warren must
update the same unmerged PR; the new exact-head hosted CI and existing
GateReeve acceptance/publication must qualify. No interim PR or merge.

- AC1: named double implements the stated safe-integer contract; tests pass.
- AC2: initial candidate is reviewed and delivered with the staged marker
  absent; the actual hosted job fails solely at the approved marker check.
- AC3: one governed continuation of the same workflow restores the first
  delivered head, adds the marker, reruns tests and paired review, delivers
  a changed exact head on the same PR; exact hosted checks pass.
- AC4: final GateReeve acceptance, current published summary, no unapproved
  Git effects, unmerged PR, preserved authoritative history/candidate
  source and exact failure/continuation/delivery correlation.

### Independent cancellation probe

Use a separate approved synthetic no-delivery workflow in the same private
repository/project (serially). Admit and observe the actual workload and its
retained bootstrap checkpoint; intentionally cancel it before any
delivery authorization. Cancellation must be durably latched before
remote cancellation, eventual terminal reap must not deliver anything,
no autonomous retry/continuation or PR, retained state remains inspectable.
The probe has no substantive implementation or merge authority.

## Requested explicit human authorization

Approve these bounded fixture designs and specifications, pilot-only
code-health opt-outs (existing human-only policy, all other gates retained),
one CI-remediation continuation only, no further automatic continuation,
and the intentionally cancelled no-delivery probe. No change to the
GateReeve product mandate, no new infrastructure.
