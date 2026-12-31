# Scratchpad — #329

## [1] Stage only imported Desktop sources and needed documentary fixtures

[ ] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Restore the earlier image manifest without changing shipped apps or user state.

**Blast Radius:** Dockerfile.acceptance, .dockerignore and Web context test

Stage the three additional local Desktop sources and exclude generated CLI resources. Keep the small documentation fixtures used by the portable suite. Use the existing esbuild dependency to traverse local imports and a failing probe to check the regression guard.

**Triggered by:** The CLI test graph follows local imports in the packaging scripts, including dynamic imports of the macOS helpers.

**Alternatives considered:**
Copy the full Desktop package or exclude lazy packaging helpers from the graph.

