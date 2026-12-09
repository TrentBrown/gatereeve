import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { chmod, copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { root, runStep } from './helpers/workflow-step.js';

const fixture = (name) => resolve(root, 'cli/test/fixtures/trust-jobs', `${name}.json`);
const TAG = 'v0.1.0-rc.47';

// Runs the discover job's later-run collection step and then its outputs
// step, each separately with only its own declared env, against a stub gh.
async function restartDecision({ runIds, runsFail = false, jobs = {}, runs }) {
  const temp = await mkdtemp(join(tmpdir(), 'conductor-restart-'));
  const bin = join(temp, 'bin');
  const stub = join(temp, 'stub');
  await mkdir(bin);
  await mkdir(stub);
  for (const [id, name] of Object.entries(jobs)) await copyFile(fixture(name), join(stub, `${id}.json`));
  const listed = runs ?? runIds.map((id) => ({ id, display_title: `Release Conductor resume ${id === 50 ? 'v0.1.0-rc.46' : TAG}`, run_attempt: 1 }));
  await writeFile(join(stub, 'runs.json'), JSON.stringify([{ total_count: listed.length, workflow_runs: listed }]));
  await writeFile(join(bin, 'gh'), [
    '#!/bin/bash',
    'if [[ "$*" == *"/workflows/release-conductor.yml/runs?"* ]]; then',
    '  [[ "$STUB_RUNS_FAIL" == 1 ]] && exit 1',
    '  cat "$STUB_DIR/runs.json"; exit 0',
    'fi',
    'if [[ "$*" =~ /runs/([0-9]+)/jobs\\?filter=all ]]; then',
    '  file="$STUB_DIR/${BASH_REMATCH[1]}.json"; [[ -f "$file" ]] || exit 1; cat "$file"; exit 0',
    'fi',
    'echo "unexpected gh $*" >&2; exit 2',
  ].join('\n'));
  await chmod(join(bin, 'gh'), 0o755);
  await mkdir(join(temp, 'release-conductor-discovery'));
  await writeFile(join(temp, 'release-conductor-discovery', 'latest-chain.json'), JSON.stringify([
    { stage: 'INITIALIZED', condition: 'ready', failure: null, run: { id: '100' } },
    { stage: 'TRUST_PENDING', condition: 'ready', failure: null, run: { id: '100' } },
    { stage: 'TRUST_PENDING', condition: 'failed', failure: { code: 'TRUST_PRESUBMISSION_FAILED', message: 'm', retryable: true }, run: { id: '100' } },
  ]));
  const output = join(temp, 'output');
  await writeFile(output, '');
  const runner = {
    bin,
    defaults: {
      GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '300', GITHUB_RUN_ATTEMPT: '1', RUNNER_TEMP: temp,
      STUB_RUNS_FAIL: runsFail ? '1' : '0', STUB_DIR: stub,
    },
  };
  const expressions = { 'runner.temp': temp, 'inputs.tag': TAG, 'github.token': 'token' };
  const step = { workflow: 'release-conductor.yml', job: 'discover', expressions, runner };
  await runStep({ ...step, marker: 'name: Collect every conductor attempt for the tag since the latest state' });
  await runStep({ ...step, marker: '- id: outputs', stopAt: "node -e '" });
  return (await readFile(output, 'utf8')).trim();
}

test('R3 discover allows a restart when every attempt since the failure ran no notarization', async () => {
  assert.equal(await restartDecision({ runIds: [300, 100, 50], jobs: { 100: 'rc43-signing-timestamp' } }), 'trust_restart=true');
  assert.equal(await restartDecision({ runIds: [300, 200, 100], jobs: { 100: 'rc43-signing-timestamp', 200: 'rc41-source-acceptance' } }), 'trust_restart=true');
});

test('R3 discover refuses a restart after a later, unrecorded attempt that started notarization', async () => {
  assert.equal(await restartDecision({ runIds: [300, 200, 100], jobs: { 100: 'rc43-signing-timestamp', 200: 'rc45-trusted' } }), 'trust_restart=false');
});

test('R3 discover refuses a restart when a successful run listing omits the failure\'s own run or is malformed', async () => {
  assert.equal(await restartDecision({ runIds: [300, 200], jobs: { 200: 'rc41-source-acceptance' } }), 'trust_restart=false');
  const jobs = { 100: 'rc43-signing-timestamp' };
  const run = (id, title = `Release Conductor resume ${TAG}`) => ({ id, display_title: title, run_attempt: 1 });
  assert.equal(await restartDecision({ runs: [run(200, ' '), run(100)], jobs }), 'trust_restart=false', 'a blank title');
  assert.equal(await restartDecision({ runs: [run(100), run(100)], jobs }), 'trust_restart=false', 'a duplicated run');
  assert.equal(await restartDecision({ runs: [run(200, 'Release Conductor'), run(100)], jobs }), 'trust_restart=false', 'a title that names no tag');
});

test('R3 discover refuses a restart when the run or job listings cannot be read', async () => {
  assert.equal(await restartDecision({ runIds: [300, 100], runsFail: true, jobs: { 100: 'rc43-signing-timestamp' } }), 'trust_restart=false');
  assert.equal(await restartDecision({ runIds: [300, 200, 100], jobs: { 100: 'rc43-signing-timestamp' } }), 'trust_restart=false');
});

test('R3 each discover step declares every variable its script reads', async () => {
  // runStep gives a step only its declared env; an undeclared RELEASE_TAG or
  // CHAIN stops the step under `set -u`, which the tests above would show.
  const source = await readFile(resolve(root, '.github/workflows/release-conductor.yml'), 'utf8');
  const outputs = source.slice(source.indexOf('      - id: outputs\n'), source.indexOf('  trust-pending:\n'));
  for (const name of ['CHAIN', 'DISCOVERY', 'LATER', 'RELEASE_TAG']) assert.match(outputs, new RegExp(`\\n {10}${name}: `, 'u'));
});
