# Spec — Public follow-up redaction (#202)

## Summary

Prevent private terms and pieces of absolute paths from escaping through rendered follow-ups.

## Definition of Done

The global Definition of Done in the software development workflow applies.

## Failure model

Handled conditions include valid follow-up records, workspace exclusions, GitHub owner and repository components and single-line raw or quoted paths with spaces outside or inside configured roots. Examples include POSIX, home-relative, drive and UNC paths with ordinary directory and leaf names. A matching quote or backtick, a line break or the field boundary can delimit a path. Ambiguous trailing prose may be hidden. Existing token boundaries and term scopes apply. This does not infer unlisted names, decode obfuscation or parse arbitrary shell expressions or multiline filenames. Invalid configuration still fails validation with an error. Ambiguous path endings must favor withholding over releasing a partial path.

## Acceptance Criteria

- **AC1.** Configured multi-word names and their case-insensitive whitespace-to-hyphen forms are masked in follow-up free text on filed issues, generated Markdown and PR summaries.
- **AC2.** A workspace exclusion matching a slug in an issue URL or cross-repository PR backlink withholds the entire link, retaining the number without a misleading autolink.
- **AC3.** Within the failure model, paths containing spaces are masked through the leaf on the three public surfaces. Quoted paths preserve clearly following prose and masking stops at line boundaries.
- **AC4.** Keep unlisted URLs verbatim, same-repository PR references as `#N`, unrelated longer words and safe relative locations unchanged, and the original tracking URL and deduplication marker intact.

## Rubric

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 term masking | Literal and mixed-case slug examples become redaction placeholders in issue, Markdown and summary text | A spelling leaks or its placeholder is missing | Synthetic publication tests |
| R2 | AC2 link withholding | Matching URLs become `issue N (repository name withheld)` or `PR N (repository name withheld)` with the original number and no link | A reference differs, disappears, changes number or exposes a link | Fake issue filing and rendered reference assertions |
| R3 | AC3 spaced paths | Spaced directories and leaves vanish in issue, Markdown and summary text, with clear boundaries respected | A path component or fragment leaks or separate quoted or next-line context is lost | Synthetic path matrix and rendered output tests |
| R4 | AC4 positive controls | Unlisted URLs, longer words, safe relative locations, stored URLs and the original marker are unchanged and same-repository shorthand is exactly `#N` | A listed control changes or disappears | Follow-up and publication regression suites |
