---
name: pr-explainer
description: Give a source-linked explanation of a PR, branch diff, commit range, or local changes for an engineering reviewer. Use for a source-linked walkthrough with appropriate visuals and existing test evidence.
---

# PR Explainer

Prepare an experienced engineer unfamiliar with this area to examine the change. Explain its purpose, resulting behavior, mechanism, supporting evidence, and where to look closely. Lead with the GitHub PR and leave approval to the reader.

## Establish what is being explained

Resolve the requested repository and comparison before drawing conclusions. Read the PR's stated base/head and intent, or resolve the supplied Git refs. Read the full scoped diff and relevant surrounding code. Do not check out another branch, stash changes, or edit the source to investigate it.

Record full base/head identities. For local work, include the relevant staged, unstaged, and untracked changes and identify the reviewed working-tree snapshot, not merely HEAD. If scope or source identity is unresolved, clarify it rather than silently comparing a different change.

Use supplied design, plan, spec, issue, and decision records to establish intent and the part this PR delivers. Investigate directly relevant context; do not turn this into a repository audit. Missing supporting documents are a visible gap, not a reason to invent requirements or refuse an otherwise explainable change. Label inferred intent and rationale.

For a governed PR use [the invocation contract](references/invocation-contract.md).
Explain the change in the conversation using the [review outline](references/artifact.md)
and [visual evidence guidance](references/visual-evidence.md). Distinguish
observations from inference and link to the relevant files at the reviewed
revision. Ordinary use needs no GateReeve run.
