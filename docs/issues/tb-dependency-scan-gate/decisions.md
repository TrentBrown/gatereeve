# Decisions - tb-dependency-scan-gate

**Feature start:** 2026-11-27

Permanent record of decisions promoted from `scratchpad.md`. Interview
decisions D1-D12, D2a and M1 are in `interview.md` and `design.md`. The
entries below were made by the agent: under supervision before 2026-11-27's
mandated grant, then under that grant.

## X1 - vulnicide scans, GateReeve decides

The scanner lives in TrentBrown/vulnicide (1.3.0, `d32d4cd`). GateReeve never
runs `snyk` or parses Snyk JSON; it calls `vulnicide deps gate --json` with a
schemaVersion 1 request on stdin. The design body was rewritten to say
vulnicide throughout and re-approved by Trent (design approval 3).

## X2 - Required for new runs via a STARTED marker

`start()` records `introducedGates`; a STARTED without it is a legacy run and
gains no blocker. Test fixtures run `gate.execute ["dependency-scan"]`, which
records a no-dependency-change PASS without calling vulnicide. Rejected: the
core treating no-change as satisfied without a result (departs from the
design's receipt-based shape) (scratchpad, I-4).

## X3 - Version probe before reuse

The gate sends a zero-target `deps gate` request to learn the vulnicide and
Snyk versions without consuming a Snyk test. Rejected: taking
`scanner.version` from the previous response (can't see a Snyk upgrade), and
running `snyk --version` from the core (the core never runs snyk) (planning
review round 1).

## X4 - Reuse key is stricter than the design

Besides the design's inputs, the key includes the head `.snyk` (so branch
suppression annotations stay current) and `remoteRepoUrl` (it can change
`isPrivate`). A reuse re-decides from the retained responses against the
current plan. Only a complete fresh scan can be a reuse source, and
`reusedFrom` always names the original scan (planning review round 2;
scratchpad I-1..I-3).

## X5 - Conservative edge cases

A base `package.json` with no lockfile reads as an empty base, so head highs
count as introduced. If either side of a manifest is unavailable, nothing in
it is called introduced or fixed. `declined-by-repository` applies only when
every repository in scope declines. A PASS stays current at acceptance for
its exact candidate; the 24 h window governs reuse only (scratchpad
I-1..I-4).

## X6 - SNYK_TOKEN is part of the runner environment identity

When `SNYK_TOKEN` is set, its HMAC (never the value) is part of the runner
environment, as for every inherited variable. A rotated or unset token makes
an earlier scan stale at acceptance, so the gate has to be rerun. This is a
known limitation, documented in PROTOCOL.md (scratchpad I-4).

## X7 - One compact record and count-only metrics

The outcome row, MILESTONE row, a waiver's `observed`, the PR summary and the
explainer share one compact record and one renderer. Metrics add three count
rows (`dependency-scan-tests`, `-targets`, `-private-targets`) with no schema
change and no manifest or finding text (scratchpad I-5/I-6).

## X8 - The public exemption doesn't hold yet

The live check showed that GateReeve's own scans report `isPrivate: true`
even with the GitHub remote URL. The gate still records it honestly. The fix
is tracked in #175 and probably belongs to wave 5 item 2 (registering the
project with `snyk monitor`) (scratchpad, AC8).
