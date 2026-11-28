# Plan - tb-dependency-scan-gate

**Feature:** `tb-dependency-scan-gate`
**Spec:** [`spec.md`](spec.md)
**Design:** [`design.md`](design.md)
**Interview:** [`interview.md`](interview.md)
**Created:** 2026-11-27

## Inputs

- `spec.md` controls scope, required behavior, and rubric mapping.
- `design.md` supplies the chosen architecture, constraints, and boundaries.
- `interview.md` supplies supporting examples, rationale, references, and edge cases.
- `scratchpad.md` records vulnicide 1.3.0 contract behaviour the request must honour.

## Strategy

Pure logic first, then the executable gate (registered but not yet required),
then make it required, then reporting and docs. Each step keeps
`GIT_CONFIG_GLOBAL=/dev/null npm test --prefix cli` green and restages the
desktop protocol copy when `plugin-src` protocol or storage files change.
Tests use a `core.runtime.vulnicide` stub (precedent: `runtime.mutineer`), plus
one absolute-path shebang stub that records stdin.

## Steps

- **P1. Stdin for runner processes.** `storage/scratch.js`
  `runScratchCommand` gains an `input` option (stdin piped, EPIPE tolerated);
  `execution.js` `runCheckProcess` forwards it. **Advances:** R3.
- **P2. `dependency-scan.js` pure logic.** Constants (declaration path, 24 h
  reuse, minimum vulnicide 1.3.0, fixed check `vulnicide deps gate --json`),
  base-read declaration parsing, touched npm manifest planning (both
  "doesn't count" rules, missing lockfile, unsupported ecosystems), request
  building, response validation, the base/head verdict (introduced,
  pre-existing present or fixed, branch suppression), and the reuse key.
  **Advances:** R2, R3, R4, R5.
- **P3. Executable gate, registered but not required.** `GATES` entry with
  an `introduced` marker; `enabled()` honours `state.introducedGates`, which
  STARTED does not record yet. `execution.js` dispatches `dependency-scan` to
  `executeDependencyScan`: fixed built-in configuration (refuses supplied
  checks), scratch materialisation from git objects with policies outside
  target dirs, a version probe (a zero-target `deps gate` request, which
  returns `tool.version` and `scanner.version` and consumes no Snyk test),
  24 h reuse keyed on both probed versions and the head `.snyk` or `forceRescan`, stdin
  call, clean checkout before and after, blocking findings with stable ids.
  `qualifyResult` gets a dependency-scan branch. CLI `--force-rescan`.
  **Advances:** R3, R4, R5, R6.
- **P4. Make it required.** `start()` records `introducedGates`; `inspect`
  and `resume` use `enabled()`. Test fixtures run the gate before `packet`.
  New tests for blocking, legacy runs, fixed identity, waivers, verification
  still required, delegated and goal refusal. **Advances:** R1.
- **P5. Reporting.** `review.publish` summary section, explainer section,
  milestone outcome row, metrics (`testsConsumed`, private targets), FAIL
  next-step text. **Advances:** R7.
- **P6. Docs, guidance, packaging.** PROTOCOL.md, WORKFLOW.md, light-run.md,
  pr-boundary.md, software-development-workflow SKILL.md; restage desktop
  copy; plugin validate/lint/build; full suite. **Advances:** R7.
- **P7. Live check.** Install vulnicide at `d32d4cd`; run the gate on a
  scratch fixture branch adding a known-vulnerable npm package (FAIL) and
  without it (PASS); scan a GateReeve manifest and record `isPrivate` and the
  Usage counter; file a follow-up if not exempt. **Advances:** R8.

## Verification

- **Final step:** Run full rubric evaluation and produce the completion report.
