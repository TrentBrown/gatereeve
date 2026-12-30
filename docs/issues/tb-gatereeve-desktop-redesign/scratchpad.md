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
