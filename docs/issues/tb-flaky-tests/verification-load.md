# Load proof - tb-flaky-tests

Verification evidence for spec AC6 (rubric R6), plus the recorded one-off
runs that R2, R3, R4 and R7 cite. The scripts are in [`load-proof/`](load-proof/).
"Final source" means the feature's code at or after b6b36cc0. `run.js`, the
three test files and the harness have not changed since that commit.

## Environments

| Name | Where | OS / kernel | Node / libuv | CPUs | Stress |
|---|---|---|---|---|---|
| **Mac** | the developer's laptop | macOS 26.5.2 (Darwin 25.5.0), arm64 | 24.15.0 / 1.51.0 (no io_uring) | 14 | 42 `yes` processes (3 per core) |
| **Container** | local Docker, overlay filesystem | Debian bookworm, linuxkit 6.12.54, aarch64 | 24.23.0 / 1.52.1 | 14 | `stress-ng --cpu 14` (1 per core) |
| **Hosted** | GitHub-hosted `ubuntu-24.04` runner | Ubuntu 24.04, kernel 7.0.0-10xx (aws/azure) | 24.22.3 / 1.52.1 | 4 | `stress-ng --cpu $(nproc)` (1 per core) |

The Hosted jobs ran from the temporary workflow
([`load-proof/flake-load-proof.yml.txt`](load-proof/flake-load-proof.yml.txt))
on the never-merged branch `tb-flaky-tests-load-proof` (scratchpad S1):

- run [47552848324](https://github.com/TrentBrown/gatereeve/actions/runs/47552848324)
  (control, trigger arm, mitigated arm, first #184 and full-suite pass);
- run [47554387711](https://github.com/TrentBrown/gatereeve/actions/runs/47554387711)
  (final-source pass of the #184 loops and the full suite).

## AC6 thresholds

| Loop | Environment | Command | Iterations | Failures | Threshold | Result |
|---|---|---|---|---|---|---|
| (a) #184 race, unfixed baseline | Mac | `node load-proof/wrapper-race.mjs <repo> 400 16` on `main` 4a5e87c3 | 400 | **53 orphans** (wrapper ended by SIGTERM, child alive) | recorded | baseline |
| (a) #184 race, fix | Mac | `node load-proof/wrapper-race.mjs <repo> 400 16` ×2, then 800 | 800 + 800 | 0 orphans | ≥ 800, 0 orphans | **PASS** |
| (a′) #184 race, fix (extra) | Hosted | `wrapper-race.mjs <repo> 800 16` | 800 | 0 orphans | not required | PASS |
| (b) `performance.test.js`, final | Mac | `load-proof/mac-loops.sh`: `node cli/scripts/isolated-test.js cli/test/performance.test.js` | 50 | 0 | ≥ 50, 0 failures, no hang | **PASS** |
| (b) `performance.test.js`, final | Hosted (run 47554387711) | same command | 50 | 0 | ≥ 50, 0 failures, no hang | **PASS** |
| (c) R5, current code, final | Container | `load-proof/loop-r5.sh 200 current 14` | 200 | 0 | ≥ 200, 0 failures | **PASS** |
| (c) R5, pre-#213 strict control, final | Container | `load-proof/loop-r5.sh 200 strict 14` | 200 | **5**, each `worker … exited 3: … Unsafe workflow database sidecar` | ≥ 1 failure with that message | **PASS** |
| (c) R5, first pass (pre-diagnostics test) | Container | as above | 200 + 200 | current 0, strict 2 | recorded | consistent |
| (d) libuv positive control | Hosted (run 47552848324) | `node docs/libuv-abort-repro.mjs`, 10 runs, ≤ 120 s each | 10 | **10 of 10 aborted** (`churn exited: code=null signal=SIGABRT`) | ≥ 1 abort | **PASS** |
| (d) trigger arm (background `lsof -nP -F0fDin` ×2) | Hosted | `load-proof/loop-files.sh trigger 5 1 <3 files>` | 5 | PENDING | recorded | PENDING |
| (d) mitigated arm, 4 jobs × 5 | Hosted | `load-proof/loop-files.sh mitigated-N 5 0 <3 files>` | 20 per file | PENDING | ≥ 20 per file, 0 signal deaths | PENDING |
| (e) full CLI suite ×2, final | Hosted (run 47554387711) | `npm test --prefix cli -- --test-concurrency=2` | 2 | PENDING | no target failure, no signal death | PENDING |

The three files in (d) are `cli/test/current-core.test.js`,
`cli/test/current-delivery-targets.test.js` and
`cli/test/current-delegation.test.js`.

The local container did not reproduce the libuv abort: 0 of 3 control runs
aborted on linuxkit 6.12. That is why (d) runs on Hosted (scratchpad S1).

## Recorded one-off runs

### R2: gated drivers against the unfixed `run.js`

`run.js` was temporarily replaced with the `origin/main` (4a5e87c3) version:

- **Pre-spawn driver:** `{ outcome: 'PASS', code: 0, signal: null }`, and the
  marker file **exists**, so the command ran after the signal. The test fails
  as intended.
- **Post-exit driver:** `{ outcome: 'PASS', code: 0, signal: null }`, so the
  signal was lost. The test fails as intended.

Both pass on the fix.

### R3: a deliberately leaking wrapper

In a variant of `run.js`, the wrapper never forwards and exits on the signal.
The SIGTERM case of "wrapper forwards termination and preserves terminal
signal" failed after 5.1 s with `wrapped child 18595 survived its wrapper's
termination (orphaned, holding the test's pipes)`, and did not hang.
Afterwards PID 18595 was not alive, and no wrapper or child process was left.

### R4: R5 names its refusal

A failure from the final strict control, quoted from the container log:

```
✖ R5: 2 linked worktrees share 1 store and run; 2 concurrent processes append 40 new events with an intact chain (2902.730502ms)
  Error: worker two exited 3: Unsafe workflow database sidecar
```

Before this change, the same failure read only `worker two exited 3`.

### R7: scope check

`node docs/issues/tb-flaky-tests/load-proof/scope-check.mjs` passes when
`outside` is empty. It runs in Verification. The diff against the merge base
(4a5e87c3) touches only:
- `plugin-src/shared/resources/performance/run.js` and its desktop copy;
- `cli/test/performance.test.js`;
- `cli/test/run-store-lifecycle.test.js`;
- `cli/test/helpers/isolated-tests.js`;
- `cli/test/test-shards.test.js`;
- `docs/libuv-abort.md`;
- this folder.

None of them is in #223's or #225's file list.

Review of the test diffs:
- **`performance.test.js`:** the replaced termination test keeps its SIGTERM
  ending and `CANCELLED` record assertions and now runs for three signals.
  Every other test in the file is unchanged.
- **`run-store-lifecycle.test.js`:** only the R5 worker's stderr handling
  changes. Its refusal counting and the chain assertions are unchanged.
- **`test-shards.test.js`:** the existing assertions are unchanged. One
  fixture path and one test are added.
