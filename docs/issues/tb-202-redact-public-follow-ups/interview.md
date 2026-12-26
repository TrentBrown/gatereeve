# Interview — Public follow-up redaction

**Status:** settled for #202

### D1 — Which spellings should be private?

**Question:** How should a multi-word exclusion match a repository slug?
**Answer:** Include the case-insensitive hyphenated spelling with whitespace runs collapsed, alongside the literal. Keep existing term boundaries and configuration scope.
**Answered by:** agent
**Options:** Literal only, add the hyphen form, or fuzzy matching across punctuation.
**Reversibility:** Matching can change without migration. A published leak is hard to reverse.
**Decision:** Add the hyphen form to public text and reference checks, including backlinks. Keep safe links useful.

### D2 — Where does an absolute path end?

**Question:** What should happen when spaces could be part of a filename?
**Answer:** Treat spaces in directory and leaf names as private. Keep clear surrounding delimiters and separate lines. In ambiguous unquoted prose prefer withholding more of the same line to leaking a suffix.
**Answered by:** agent
**Options:** Guess from filename extensions, require quotes, or mask conservatively through a clear boundary.
**Reversibility:** The display heuristic can be refined later. Original records remain local.
**Decision:** Use conservative masking for raw and quoted paths. Keep validated repository-relative fields and structured public references separate.
