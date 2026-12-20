# Design - tb-bun-text-lock

**Status:** See the dated design decision in the GateReeve run.

## Problem

The dependency gate can skip a bun.lock edit and reports a missing lock when a package.json declaration changes in a Bun-only directory. Flattening a selector can combine different resolutions used by two parents. Changes in direct development and runtime declarations also matter when the package tuples are identical.

## Intent

Accept existing single-project Bun text v1 registry graphs through GateReeve’s npm input path. Keep bun.lock authoritative and preserve the exact pinned comparison without changing the project, installed tools or external consumer.

## Chosen shape

Include Bun lock changes in directory discovery. Retain base-controlled declarations, ordinary dependency-free and unrelated edit skips, existing non-Bun lock priority and Python behavior. Reject mixed Bun and other lock formats within a scanned side, binary locks, nonregular Bun inputs, malformed or unsupported graphs on either side. Preserve empty comparisons for new manifests and genuinely absent base locks. A changed orphan Bun lock cannot prove coverage.

For each Bun side independently read bounded regular Git blobs. Parse strict UTF-8 JSON with Bun trailing commas and duplicate detection, without executing input. Match the single root workspace declaration to that side’s manifest. Support default registry tuples with exact stable releases and canonical SHA-512, scoped names, complete nested locations, ordinary and optional dependencies, peers and optional peers, binary mappings and OS/CPU restrictions. Validate a bounded subset of stable version ranges. Accept root latest as an opaque matching declaration with an explicit locked release. Reject unsupported sources, ambiguity, unresolved required or optional package edges, invalid peer placement, incompatible targets and unreachable packages. Permit absent optional peers.

Map each location to its npm node_modules path. Resolve each edge at the nearest appropriate location, retaining the edge kind, requested range and target. Derive development, optional and peer flags from reachability including shared and cyclic paths. Keep platform packages regardless of host. Materialize the matching original manifest and a deterministic package-lock v3 only in owned target scratch. Maintain separate policy paths, request identity, base versus head comparison and severity rules. Retain original per-side blob identities, conversion version and output digest in proof and reuse. Advance the policy to invalidate stale applicability and check provenance at qualification. Fail explicitly before submitting incomplete inputs.

## Alternatives considered

A Yarn selector cannot distinguish the same request resolved differently under two parents. Installing or resolving changes the evidence. A new scanner protocol would require separate tool delivery.

## Constraints

No project execution, network resolution, node_modules input, committed companion lock, live advisory query for validation, private fixtures, release or merge. Use synthetic Git histories, injected scanner responses and an independent offline npm reader to verify the graph and before/after behavior. Maintain generated desktop resources and usage guidance.

## Open risks

Bun syntax, platform encodings and peer placement beyond the tested subset require explicit refusal. A tag’s current value and the live service’s interpretation are outside offline evidence. A deterministic readback must check package identities and actual edges, including conflicting equal-range requests, optional peers, mixed reachability and a direct classification change.

## Target compatibility

Readiness also requires a private offline check against both authorized pinned revisions that motivated the work. Read only their manifest and lock blobs, apply the actual converter, then load each temporary result with npm Arborist offline. Independently compare the complete source and observed inventories by location, identity, version, integrity, requested edge, actual peer and dependency destination, optionality, platform and dev/runtime classification. Confirm the expected direct development-to-runtime transition with the unchanged package inventory. Keep only anonymous aggregate outcomes in the verification record. Exclude source bytes, paths, identifiers and private package details from shared artifacts. If either input cannot be checked or loses fidelity, repair within scope or park without claiming readiness.
