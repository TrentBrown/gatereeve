# Stage B controlled preflight — blocked

**Date:** 2026-12-02  
**Authority:** Trent explicitly authorized the bounded private, non-client pilot
repository, protected main, pinned GateReeve package, separate Playpen Warren
project and controlled workloads. New credential access and broader host
changes remain outside that authority.

## Established environment

- Repository: [gatereeve-warren-pilot-20261202](https://github.com/TrentBrown/gatereeve-warren-pilot-20261202), private.
- Baseline: `68a79295ca1e874e93880e79db8ee82c0422d0fa`, synthetic arithmetic code
  and one Node test. Main protected, required Pilot tests and one approval,
  enforced admins, no force push/deletion, repository auto-merge disabled.
- Warren: installed v0.19.3, `645517b673b0c6b9766bf7e1c2cebae217f598ee`.
  Dedicated project `prj_fmssckryfvjv`; registration with existing credentials
  succeeded without changing shared credentials.
- GateReeve CLI package from `9a9a3cf2d23c2d9be350d60b698f4ec3b0e84f0c`.
  Archive SHA-256 `dd2774849fdb1344fbd972a15b836c329d361179c4687a480c38a208c3a75de3`;
  lock SHA-256 `b0d4ff2badf3250c2185d5f68ed4ea84975350d8305f00ca98dd6912ace47b1b`.
  Both hashes verified on Playpen, dependencies installed with npm ci ignoring
  scripts. Only the dedicated pilot project's host-clone burrow.toml adds
  read-only package/toolchain paths. No Warren core, shared service configuration,
  credentials, existing workloads or client repositories changed.

## Actual workload observations

| Check | Run 1 | Run 2 |
|---|---|---|
| Warren Run ID | `run_9t0evr98ycjq` | `run_00k6qgd4r3w5` |
| Pinned workspace HEAD | Match | Match |
| Main Claude Code runtime | Started, Sonnet | Started, Sonnet |
| Node | Not found | v24.19.0 |
| GateReeve CLI | Not executable without Node | 0.1.0, github prepare help succeeds |
| Synthetic node test | Not executable | 1 PASS |
| Claude CLI | 2.1.333 | 2.1.333 |
| Codex executable | Not found | 0.172.0 |
| Codex login status | 127 | 1 — not confirmed authenticated |
| Package read-only | Readable, not writable | Readable, not writable |
| Toolchain read-only | Not yet provisioned | Not writable |
| Warren terminal state | succeeded | succeeded; reaped |
| Delivery | No PR | No PR |
| GateReeve admission preflight | BLOCKED | BLOCKED |

After the first workload, the dedicated pilot's read-only toolchain directory
was provisioned with copies of Node and the installed native Codex distribution,
not host authentication configuration. Node binary SHA-256
`bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12`;
Codex binary SHA-256
`ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d`.
Both actual workload probes used the exact baseline SHA, assigned workspace and
no code changes; no credential output or authentication attempt. Main was
re-observed protected and unchanged. Warren's successful terminal states only
establish runtime completion, not qualification.

## Evidence and outstanding requirements

Retained local event replay captures:
- `.checkpoints/STAGE-B-P5-PREFLIGHT-01.ndjson`, SHA-256
  `09a63d22f675ededbabe142a8365d285ebf70a908208e053e7c383e94f2890f9`.
- `.checkpoints/STAGE-B-P5-PREFLIGHT-02.ndjson`, SHA-256
  `27dbf54f584b46e69a32682a27b2a4a14f04c28a2edffc03f635c4b9866a9d5c`.

No independent evaluator receipt was obtained from Codex, and native
two-provider isolation/structured result proof has not been qualified.
The approved design requires both providers; executable presence is not enough,
and Warren main-agent success is not an independent assessment. No GateReeve
implementation workload was dispatched, and no acceptance, hosted delivery,
persistence across teardown, or Harvester correlation has been claimed.

Fresh Codex authentication inside the pilot's isolated runtime, or an approved
equivalent narrow provider capability that preserves independent evaluator
isolation, is a prerequisite. Avoid sharing the host Codex home, mounting general
host credential directories, changing shared credentials, or relaxing the
required reviewer policy. The bounded pilot authorization expressly requires
stopping at new credential access. Await the operator's direction before
proceeding. Durable workflow-scoped storage transport remains a separately
unproven prerequisite after provider qualification.
