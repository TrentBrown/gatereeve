# Decision Scratchpad - tb-gatereeve-desktop-redesign

**Feature start:** 2026-12-30

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## [1] Serve a local browser bundle and refresh on authenticated requests

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Replace the transport and presentation independently. No changes to store formats.

**Blast Radius:** apps/web

Use Lit for escaped templates and stable DOM, esbuild for local assets, and short authenticated reads over a private socket. Keep a separate per-operator preference file and derive evidence on the host.

**Triggered by:** Keep the visual study responsive without distributing credentials or a workflow replica.

**Alternatives considered:**
A streamed SPA with a separate database or a fork of the Electron shell.

## [2] Trust only a private ingress and render documents locally

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** A new ingress adapter or a broader local renderer can replace either part without changing source evidence.

**Blast Radius:** Web ingress, service setup and reader

Use a Unix socket in an owner-only directory behind independently authenticated ingress. Restrict the browser to local assets. Render simple diagram edges as text elements and retain the source for unsupported syntax. Withhold raw trace streams.

**Triggered by:** Untrusted documents and a single Tailscale operator under AC1

**Alternatives considered:**
Loopback HTTP with forwarded browser claims or a full remote diagram renderer.

## [3] Bind observations to charged rounds and retained evidence

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** The observer derives this projection on read and writes no workflow facts.

**Blast Radius:** Core read projection and Web history

Join assessment history by scope, epoch, charged round and revision. Keep retained finding identities, matched document hashes and source receipts. Leave missing proof unknown.

**Triggered by:** A real Core fixture counts a revision before the paired verdict arrives

**Alternatives considered:**
Match by event timestamp, latest working copy or finding title.

## [4] Separate historical evidence, current qualification and browser disclosure

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Rebuild the observer and staged protocol from a prior revision. No changes to authority, journal format, hosting or stored workflow facts.

**Blast Radius:** Core read projections and the private Web observer

Core projects attention, transitions, gate obligations and convergence. A live check qualifies the current candidate. Historical rounds retain their own gate policy and observed exceptions. Disputed evidence cannot prove a repair. Web selects fields and classifies complete document records before rendering or clipping excerpts. Sensitive headers govern whole tables, while a credential in a single ordinary row affects only that row. Keep all output private.

**Triggered by:** Round 9 found conflicting dispositions, later policy changing historical obligations and credential values detached from field names.

**Alternatives considered:**
Per-view permission checks, assuming the newest slice is active, and independent per-line masking.

## [5] Separate review policy, later decisions and readiness changes

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Rebuild the projections and browser bundle at the previous revision. No journal migration, permission change or deployment is involved.

**Blast Radius:** Core observation and Web display of retained records

Inspect every credential-bearing record before clipping. Preserve explanatory text separately from assigned values. Snapshot gate policy at the reviewed revision and collect acceptance evidence only within its candidate and authority window. Keep original dissent visible when Core adjudicates it. Show the event that retired readiness even when another operation has the same destination. Keep pending human completion decisions visible after archival.

**Triggered by:** Round 10 found disclosures beyond the first field and disagreement between historical evidence, Core readiness and operator attention.

**Alternatives considered:**
Use the scope closing policy for every round, collapse all transitions by endpoint, or assume every merged feature is complete.

## [6] Preserve context across document sections and workflow histories

[x] **Promote**

**Answered by:** agent

**Confidence:** HIGH

**Reversibility:** Rebuild the observer and its staged protocol at the previous revision. No changes to journal format, access, delivery rules or stored evidence.

**Blast Radius:** GateReeve Web server, Core read projections and browser navigation

Treat Markdown credential labels as section boundaries before excerpting documents or findings. Preserve ordinary rubric text. Use class and path evidence to distinguish reused finding IDs. Bind retained adjudication to the actual review results, selection and grant. Show historical obligations on each attempt, represent partial delivery and changes in authority, and leave focused reading for the latest investigation when the operator returns to live.

**Triggered by:** Round 11 found a seeded multiword passphrase in both response paths and conflicting historical displays.

**Alternatives considered:**
Mask one token at a time, use local IDs alone, or infer completed delivery from a single merge.
