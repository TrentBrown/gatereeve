# Static Python audits

The global Definition of Done in the software development workflow applies.
## Failure model

Handle changed regular pyproject.toml Git blobs at prepared base and head up to 256 KiB each, with an explicit static project.dependencies array of up to 128 distinct normalized ASCII package names pinned to numeric releases. Include a Thresher-shaped project with a build requirement and scripts. A new file has an empty base. Deleted files and empty pairs may skip with a reason. No inferred transitives or build requirements. Retain the existing base-only repository decline.

Outside this subset refuse malformed TOML, symlinks, oversized, missing, alternative, optional, grouped, dynamic, duplicate, unpinned, URL, path, marker and extra inputs as unavailable. Reject missing or failed tools, timeout, skipped dependencies, wrong identities, ambiguous, truncated or exit-inconsistent responses. A trusted host supplies Python with tomllib and pip-audit. API availability and the service’s advisory data are external. Fixture tests require no package downloads.

Effective Python input equality means the same repository alias and manifest path, base presence, and separately sorted base and head lists of exact numeric pins after lowercasing ASCII names, replacing each run of dots, underscores or hyphens with one hyphen and ignoring horizontal spacing around ==. Keep current commits and blob IDs for provenance. Script-only edits, ordering and metadata changes with these inputs unchanged require reuse when the other AC5 conditions hold. A mixed scan also requires unchanged npm reuse inputs.

## Acceptance Criteria

- **AC1.** A changed pyproject with unchanged pins and a new console entry receives runtime audit evidence for the candidate. Record build and transitive exclusions, decline and deletion. Compare changed pins from the pinned Git objects.
- **AC2.** Isolated scratch execution supplies only validated pins to strict pip-audit with pip and resolution disabled. Bound time and captured output. Exclude inherited credentials and project import paths. Execute no project code and retain no raw Python input, output or error text.
- **AC3.** Compare package and advisory per manifest. Block introduced Python advisories with unknown severity, report pre-existing present and fixed advisories and preserve npm policy, findings and quota in mixed projects.
- **AC4.** Unsupported or incomplete input, missing tools, failed, skipped, malformed and partial evidence yield scoped UNAVAILABLE. Preserve successful independent observations.
- **AC5.** Advance dependency-scan/1 to dependency-scan/2 and reject old applicability and receipts. Qualifying scans have matching scanner receipts. Unless forced, for age from zero to under 24 hours reuse complete original scans by effective base and head inputs, policy, declarations and tool versions with original result linkage. Recompute the candidate verdict without transferring waivers. Changed inputs, expiry or force rescan require fresh evidence.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 coverage | Script-only and pin changes use pinned inputs and state exclusions or justified skips | False coverage or unscoped skip | Git fixture tests and usage text |
| R2 | AC2 isolation | Fixed strict JSON flags with pip and resolution disabled, bounded time and output, scratch, sanitized receipts, no inherited credentials, project import paths or project execution | Missing isolation, limits, safe flags or sanitization | Process fixtures and source inspection |
| R3 | AC3 comparison | New Python advisories per manifest and package block with unknown severity, present and fixed remain distinct and npm findings, high/critical introduction rule and quota accounting stay unchanged | Missing or misclassified finding, invented severity or changed npm policy or accounting | Mixed synthetic gate tests |
| R4 | AC4 failures | Failure-model gaps cause scoped and overall UNAVAILABLE with independent results retained | Wrong verdict, missing scope or lost sibling evidence | Negative input, process and JSON tests |
| R5 | AC5 proof | Policy v2 rejects v1 applicability and proof. Unless forced, link and reuse complete original scans aged 0 to less than 24 hours matching policy, declarations, tools and both inputs. Otherwise require fresh matching receipts. Recompute verdict without waiver transfer | Old policy accepted, eligible reuse missed without force, stale, incomplete, mismatched or unlinked receipt qualifies, force ignored, prior decision copied or waiver transferred | Reuse and qualification tests |
