# Stage A controlled native-provider pilot

Executed by the T3 Code host agent against a disposable local Git repository and staged GateReeve candidate resources. The repository contains a hosted-CI workflow marker but no hosted PR or CI run was invoked. Synthetic fixture authority is used only for this test repository; no real release permission was invented. The providers were actual Codex CLI 0.172.0 (`gpt-6.2-sol`, high) and Claude Code 2.1.333 (`sonnet`, high).

## First attempt (retained, not a PASS)

Both actual providers completed; Codex FAIL identified the old reviewer instruction requiring a hosted CI plan, Claude PASS recognized local deferral. Acceptance correctly refused. The local-only instruction/packet contract was corrected; hosted and FEATURE instructions remain byte-identical. The negative attempt is preserved.

## Second attempt: two accepted slices

| Slice | Base | Head | Checkpoint | Receipt |
|---|---|---|---|---|
| 1 | `691c150dfd984c2e3d2245d79c321613e07f4afe` | `58301b5c44ac54016c1eb8120e5d84e6a3ee1659` | `sha256:35fdf660bb0521227ceb828eded5e5374f733d80f8f8e342e5b4a6ea8c21673c` | `sha256:29c8d51f45203f51cfbc8691b868e6e5db7e8dbe78936a5564893d24116c1258` |
| 2 | `58301b5c44ac54016c1eb8120e5d84e6a3ee1659` | `a2ae500a198412b89e44cca846a12631c45bb295` | `sha256:45a5ff21d78d12c10906bcf7c3d51d5a9ff4727de59ca3b29276b813c1d58cda` | `sha256:9b171522b321eb0afb255e3c4b1013e5c2acc7794cede06a9c1c0ec0e28c9ab2` |

Both acceptance checks had zero missing obligations: context, paired review, verification, dependency-scan and packet each PASS. Two separate candidate-bound local test runs covered the whole supported input domain and prior behavior. The second base equals the first accepted head. Native provider result identities:

- Slice 1: `sha256:24cf9157599004b719b5ea52f2936c11066d740cd00c6a806fe595daf509d534`, `sha256:b8964f8e45870b1637ab9e94c6221d37877ff2ab0965c6f1443bc75e28a25d8a` (both PASS).
- Slice 2: `sha256:af89050e6a49432e5a64fde696224160bf6d0b154192ab1aa0930b319b31e5a5`, `sha256:fcea82619211d66508958bdec7b479b55bf7a3d3cece3a140da734a22d384bb2` (both PASS).

Both annotated tags were observed at exact reviewed commits. No intermediate PR, no hosted CI claims, no release merge. Hosted path compatibility is separately exercised by controlled GitHub transport/real Git fixtures; comparative **live hosted** elapsed-time observations remain unmeasured, so no speed claim is made.

## Retention

Original test workspaces and run stores remain available on the host; also copied the run-store database/objects, local fixture Git history, request/result JSON, script and log to the private durable qualification archive `~/.local/share/gatereeve/qualification-pilots/tb-portable-autonomous-workflows/2026-12-01-stage-a/{attempt-1,attempt-2}`. This is separate from the product Git checkout and is not a new workflow authority. The archive preserves original paths as evidence; it is not a claim that a relocated store can resume unchanged.

The Stage A candidate verification includes `verify-native-pilot.py` against attempt-2. It verifies the stored object digests, required outcomes, exact base/head and tag chain, actual provider receipts and their isolation and policy fields, and emits a bounded evidence record into the candidate runner receipt. It reads the retained pilot rather than claiming a fresh execution.
