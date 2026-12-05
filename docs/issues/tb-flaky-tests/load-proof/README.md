# Load-proof scripts (tb-flaky-tests)

Evidence tooling for `../verification-load.md`. These are not part of the
product or the test suite.

- `wrapper-race.mjs`: the #184 scenario repeated in parallel, counting orphaned
  children (AC6 a).
- `mac-loops.sh`: the Mac loops under 42 `yes` CPU hogs (AC6 a, b).
- `container.Dockerfile`, `prepare.sh`, `loop-r5.sh`: the local Linux
  container and the #190 R5 loop, with the `strict` variant temporarily
  restoring the pre-#213 sidecar check inside the container's copy (AC6 c).
- `loop-files.sh`, `flake-load-proof.yml.txt`: the GitHub-hosted
  `ubuntu-24.04` jobs (AC6 b, d, e). The workflow ran only from the
  never-merged branch `tb-flaky-tests-load-proof`. It is stored here as text so
  it never runs from this branch.
