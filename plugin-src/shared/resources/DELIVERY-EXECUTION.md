# Delivery execution contract

The model chooses work inside the authorized phase. GateReeve verifies identities,
declared inputs, required independent assessment and authority at milestone boundaries.
Judgments about adequate scope, coverage, decision dispositions and replacement
checks belong in existing independent reviews; do not launch an assessor per setting.

## Runner profiles

Pass a reusable JSON configuration to `evaluate --configuration`. The baseline
contains PATH, C locale, and available HOME/USER/LOGNAME/SHELL/temporary-directory
and Windows launch settings. Only named additions are inherited. Resolve once per
attempt; the same effective environment launches every declared check.

```json
{
  "environment": {
    "inherit": ["PROJECT_TEST_TOKEN"],
    "required": ["PROJECT_TEST_TOKEN"],
    "publicValues": {"NODE_ENV": "test"}
  },
  "validation": {"kind":"alternative","reason":"Example local coverage proposal","scope":"All approved changed behavior; reviewer must assess sufficiency"},
  "checks": [
    {"repository":"app","command":"npm","args":["run","build"],"purpose":"Build reviewed source","produces":["dist"]},
    {"repository":"app","command":"npm","args":["test"],"purpose":"Exercise distributed behavior","generatedInputs":[{"path":"dist","fromCheck":0}]}
  ],
  "diagnostics": {"maxBytes":65536,"maxChangedPaths":100}
}
```

For reproducible tool selection, set a nonsecret absolute search path such as
`"environment": {"publicValues": {"PATH": "/opt/project/bin:/usr/bin:/bin"}}`
that includes the required package managers and helpers. Use the same profile
when repeating checks. The implicit PATH drops absolute Codex temporary
`.codex/tmp/arg0/codex-arg0…` and `.codex/tmp/arg0-linux/codex-arg0…`
directories before both comparison and execution. For a custom `CODEX_HOME`
outside this layout, use the explicit stable PATH above. This keeps similarly
named directories in ordinary projects in scope. Other entries, duplicates
and order remain significant. To require the exact shell PATH, add `PATH` to
`inherit`. A public literal takes precedence. Neither explicit choice is filtered.
An implicit path containing only excluded helpers is refused.

A script may invoke tools beyond its first executable, so comparing only
that executable could hide a real change. This checks the declared environment
and runtime, without inspecting installed program contents. Pin the tool
installation separately and request fresh verification when it changes.

Keep secrets out of literal `publicValues` and arguments; inherit named settings instead.
Required missing values fail before launch. Environment identities use a private
local comparison key; key loss requires refreshed proof. Logs redact named inherited
additions before retention. Failed-check excerpts default to 64 KiB and changed-path lists to 100 entries, with truncation
and retained supporting references. Deeper capture can increase the limit.

Runtime/dependency trees are not traversed or fingerprinted. Installed-state
changes are not automatically detected; actual broad CI or an independently
assessed alternative provides the acceptance backstop. Explicit generated
artifacts are a separate opt-in provenance mechanism. Declared output scopes are concrete directories/files without
symlinks. A generated input uses `fromCheck` for an earlier preparation in this
attempt or `fromResult` for an applicable retained runner result. Its output must
still match the preparation receipt. A stale output hash alone is insufficient.
Reviewers assess whether these declarations cover the real execution.

## Reviews and evidence

Use two fresh cross-provider `review` perspectives for acceptance through review.select and review.execute. Additional model-diverse perspectives and
supplemental named reviews are agent choices.
Use `coverageClaims` (CLI `--coverage-claims`) with `id`, `supersedes`,
`replacements`, selected `criteria` and `reason`. References name actual results.
Independent acceptance verdicts qualify each replacement in `coverageDecisions`;
prior failures remain in history. Mechanical proof equivalence ignores receipt
timestamps, not substantive output, configuration, source or coverage changes.

The output schema enumerates selected criterion IDs. `repair` (CLI `--repair`)
names an original unvalidated result and requests independent targeted correction.
Original findings, evidence and outcome remain intact. Changed substantive
assessment requires a normal reassessment. If provider context is lost, the fresh
independent context receives the original output and pinned evidence.

## Delivery and installation

`delivery.resume` / `resume-delivery` reconnects unfinished work and advances
eligible acceptance, scoped merge and completion actions. It returns `running`,
`waiting`, `needs-attention` or `complete`, with the reason and next action. It
does not launch arbitrary reviews or grant publication permission. Protected merge
claims persist before writes; recovery observes the PR before retrying. Explicit
pause, revocation, expiry and source/target changes still block new effects.

Release preparation reuses a successful full main Plugin CI receipt for the exact
source/tree. It retains package round-trip, signing/trust and distribution checks.
A known completed Conductor artifact ID avoids repository-wide discovery. Features
share the hash-checked artifact under `.gatereeve-release-receipts`; each separately
establishes inclusion, fresh provider state and completion eligibility. Missing or
expired provider evidence remains unavailable. Retain shared proof while active
work references it; do not delete it as part of one feature's cleanup.

Recognized transport/rate-limit failures retry with backoff and a configurable
elapsed-time budget. Unknown failures, test failures and unexplained trust
rejection require investigation. Retry budgets are not remediation-round caps.

`plugin upgrade` uses native managers, an exact expected package and a persistent
receipt. Resume observes installation before retrying. Package presence, enablement
and activation are distinct. A host without a supported enable operation reports
that limitation. No upgrade operation restarts/switches active sessions. Activation
remains pending until a fresh native session is observed; an install smoke is not
that observation. Desktop updates continue through the supported signed artifact
flow and require separate switch/restart authorization for active sessions.

`run.resume-current` preserves documents/history and records observed unchanged
approvals. Its transition report explains retained versus refresh-required evidence.
It never fabricates execution under the new environment contract. The current
contract replaces the old runtime; no compatibility execution mode is provided.

Changed-child baselines retain only compressed path/identity hashes in the local
feature diagnostic cache while work remains active. They are not reviewer source
bundles or gate authority. Comparison restores and verifies the baseline after a
process restart; completion releases it once jobs and source cleanup finish.
Private settings must use named inheritance. `publicValues` explicitly declares
nonsecret literals for public receipts; the ambiguous `values` field is rejected
before input retention or launch. No per-setting human approval is required.
