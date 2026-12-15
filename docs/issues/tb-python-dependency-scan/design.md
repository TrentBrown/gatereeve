# Direct Python dependency audits

## Purpose and authority

The recommended next steps after #288 include native Python support for Thresher packaging changes. This full-rigor goal covers the scanner, receipts, synthetic tests and usage guidance. The coordinator owns the rest of the program. #289 owns descriptions and PR layout. No merge, deploy, new waiver, credential change or policy exception.

## Candidate and trust boundary

Extend the built-in dependency-scan planner for changed pyproject.toml paths. Use the existing pinned Git object reader and base declaration. A reasoned scanner none still declines. The npm dev option cannot narrow Python runtime coverage. Keep other recognized unsupported manifests unavailable. Preserve independent npm results even if a Python input or tool fails and vice versa.

Parse bounded regular UTF-8 blobs with trusted isolated Python 3.11+ tomllib outside the project. Require explicit project.dependencies arrays of unique normalized names pinned with == to numeric releases. Reject malformed, missing, dynamic, marker, extra, range, wildcard, URL, path and conflicting inputs, optional or grouped dependencies and alternative dependency sources. An existing unreadable or unsupported base prevents a comparison. Deleted projects and empty lists are explicit skips when no pins need scanning. Treat an absent base as empty. Cover only direct runtime declarations. Record exclusions for build requirements (including Thresher’s setuptools range) and transitive dependencies. A script-only edit still audits the same pins, which can share one observation for equal sides.

## Execution and verdict

Use owned scratch, fixed commands, a minimal environment without credentials or project import paths, bounded output and time. Give pip-audit only freshly generated pins with strict collection, pip disabled, no dependency resolution and JSON output. The PyPI service receives package names and versions. No package installation, project execution, arbitrary index options or raw manifest, stdout, stderr or error text in Python receipts. Validate the version probe, exit semantics, complete one-to-one dependency coverage and advisory structure. Missing tooling, timeouts, skips, malformed or incomplete observations yield explicit scoped UNAVAILABLE. Preserve valid observations alongside failures. No partial clean result.

Compare advisory ID and normalized package per manifest. New Python advisories block regardless of unknown severity. Preserve pre-existing and resolved observations separately. Retain current repository, base and head, input digests, tool identity, normalized advisory evidence and bounded process receipts with the original result references on reuse. Keep npm quota and severity independent. Bump the policy to invalidate older applicability. Reuse only validated complete original evidence under 24 hours for matching effective inputs on both sides, declarations and tool versions, honoring force rescan. Qualification must require the matching scanner evidence. No waiver transfer. Keep the compact result useful for #289 without raw output.

## Verification and limits

Use synthetic Git histories and fake tools to exercise console changes, pin changes, exclusions, findings, incomplete results, source isolation, reuse, mixed failures and acceptance. Run affected checks, required code health and independent paired review through the trusted adapter. No dependency on live advisories for deterministic proof. Leave wider Python packaging formats and lock resolution for later.
