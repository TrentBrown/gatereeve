import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { root, runStep } from './helpers/workflow-step.js';

const fixture = (name) => resolve(root, 'cli/test/fixtures/trust-jobs', `${name}.json`);
const TAG = 'v0.1.0-rc.47';

async function mockHistory(temp, { runIds, jobs = {}, runs, runPages }) {
  const bin = join(temp, 'bin');
  const stub = join(temp, 'stub');
  await mkdir(bin);
  await mkdir(stub);
  for (const [id, source] of Object.entries(jobs)) {
    const pages = typeof source === 'string' ? JSON.parse(await readFile(fixture(source), 'utf8')) : structuredClone(source);
    for (const page of pages) {
      page.jobs = page.jobs.map((job) => ({ run_id: Number(id), run_attempt: 1, ...job }));
    }
    await writeFile(join(stub, `${id}.json`), JSON.stringify(pages));
  }
  const listed = runs ?? runIds.map((id) => ({
    id, display_title: `Release Conductor resume ${id === 50 ? 'v0.1.0-rc.46' : TAG}`,
    run_attempt: 1, status: id === 300 ? 'in_progress' : 'completed',
  }));
  await writeFile(join(stub, 'runs.json'), JSON.stringify(runPages ?? [{ total_count: listed.length, workflow_runs: listed }]));
  await writeFile(join(bin, 'gh'), [
    '#!/bin/bash',
    '[[ "$*" == *"--paginate --slurp"* ]] || exit 2',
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
  return { bin, stub };
}

// Runs the discover job's history collection step and then its outputs
// step, each separately with only its own declared env, against a stub gh.
async function restartDecision({ runsFail = false, waiting = false, attempt = 1, ...history }) {
  const temp = await mkdtemp(join(tmpdir(), 'conductor-restart-'));
  const { bin, stub } = await mockHistory(temp, history);
  await mkdir(join(temp, 'release-conductor-discovery'));
  const chain = [
    { stage: 'INITIALIZED', condition: 'ready', failure: null, run: { id: '100', attempt: 1 } },
    { stage: 'TRUST_PENDING', condition: 'waiting', failure: null, run: { id: '100', attempt: 1 } },
  ];
  if (!waiting) chain.push({
    stage: 'TRUST_PENDING', condition: 'failed', failure: { code: 'TRUST_PRESUBMISSION_FAILED', message: 'm', retryable: true }, run: { id: '100' },
  });
  await writeFile(join(temp, 'release-conductor-discovery', 'latest-chain.json'), JSON.stringify(chain));
  const output = join(temp, 'output');
  await writeFile(output, '');
  const runner = {
    bin,
    defaults: {
      GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '300', GITHUB_RUN_ATTEMPT: String(attempt), RUNNER_TEMP: temp,
      STUB_RUNS_FAIL: runsFail ? '1' : '0', STUB_DIR: stub,
    },
  };
  const expressions = { 'runner.temp': temp, 'inputs.tag': TAG, 'github.token': 'token' };
  const step = { workflow: 'release-conductor.yml', job: 'discover', expressions, runner };
  await runStep({ ...step, marker: 'name: Collect conductor attempts for trust restart' });
  await runStep({ ...step, marker: '- id: outputs', stopAt: "node -e '" });
  return (await readFile(output, 'utf8')).trim();
}

const investigate = { code: 1, stderr: /Investigate conductor attempts and Apple submission history/u };

test('waiting after failed recording checks every same-tag run, including older and unrecorded runs', async () => {
  const jobs = { 100: 'rc43-signing-timestamp', 90: 'rc41-source-acceptance', 200: 'rc41-source-acceptance' };
  const options = { waiting: true, runIds: [300, 200, 100, 90, 50], jobs };
  assert.equal(await restartDecision(options), 'trust_restart=true');
  for (const id of [90, 100, 200]) {
    await assert.rejects(restartDecision({ ...options, jobs: { ...jobs, [id]: 'rc45-trusted' } }), investigate);
  }
  await assert.rejects(restartDecision({ ...options, attempt: 2 }), investigate);
  await assert.rejects(restartDecision({ ...options, runsFail: true }), investigate);
  await assert.rejects(restartDecision({ ...options, runIds: [300, 200] }), investigate);
  await assert.rejects(restartDecision({ ...options, jobs: { 100: jobs[100] } }), investigate);
});

test('waiting requires complete pages with evidence for each advertised attempt', async () => {
  const run = { id: 100, display_title: `Release Conductor start ${TAG}`, run_attempt: 2, status: 'completed' };
  const skipped = { id: 1, name: 'prepare-trust / desktop-trust', status: 'completed', conclusion: 'skipped', steps: [] };
  const first = { total_count: 2, jobs: [skipped] };
  const second = { total_count: 2, jobs: [{ ...skipped, id: 2, run_attempt: 2 }] };
  const options = { waiting: true, runs: [run], jobs: { 100: [first, second] } };
  assert.equal(await restartDecision(options), 'trust_restart=true');
  await assert.rejects(restartDecision({ ...options, runs: [{ ...run, status: 'in_progress' }] }), investigate);
  await assert.rejects(restartDecision({ ...options, runPages: [{ total_count: 2, workflow_runs: [run] }] }), investigate);
  await assert.rejects(restartDecision({ ...options, jobs: { 100: [first] } }), investigate);
  await assert.rejects(restartDecision({ ...options, jobs: { 100: [{ ...first, total_count: 1 }] } }), investigate);
  await assert.rejects(restartDecision({ ...options, jobs: { 100: [{ ...second, total_count: 1 }] } }), investigate);
});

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
