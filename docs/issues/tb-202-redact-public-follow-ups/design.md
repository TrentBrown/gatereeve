# Design — Public follow-up redaction (#202)

## Problem

A configured name such as Example Corp can appear as example-corp in a GitHub URL. Literal checks miss it. An absolute path outside the checkout such as `/volume/Example Folder/notes draft.txt` can also disclose private text after the first space.

## Intent

Withhold both forms on public follow-up surfaces while retaining safe issue numbers, links and repository-relative locations.

## Chosen shape

Extend the shared follow-up redactor in the canonical workflow resources. Derive case-insensitive literal and whitespace-to-hyphen variants for configured exclusions. Preserve existing scopes for text and workspace-wide URL checks. Use the same withholding rule for cross-repository PR backlinks and issue references. Preserve same-repository shorthand and safe URLs. Clarify the stale inline description and document the added matching behavior briefly.

Mask absolute and home paths, including drive and network paths, before substitutions can split a spaced path into separate pieces. Handle clear quoting and line boundaries. Preserve validated relative fields and structured references. Keep retained records, target selection and issue deduplication unchanged. Keep the tracked desktop copy in sync per repository practice.

## Alternatives considered

Partial URL replacement breaks navigation. Guessing file extensions misses directories and extensionless names. Looking up local files would depend on the publishing host and expose private data.

## Constraints

Use synthetic fixtures with a fake GitHub host and inspect rendered issues, Markdown and PR output. Keep the existing publication and review protocols. No migration or release changes.

## Open risks

An unquoted path has no universal terminator. Favor privacy within an ambiguous line and verify surrounding text at unambiguous boundaries. Exercise Markdown transformations, literal matching, near misses and unchanged safe links. Scope excludes arbitrary encodings and inferring unconfigured private words.
