import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const root = resolve(import.meta.dirname, '../..');
const run = promisify(execFile);
const fixture = (name) => resolve(root, 'cli/test/fixtures/trust-jobs', `${name}.json`);

// The discover job's own scripts: the later-run collection step, then the
// outputs step up to its trust_restart line.
async function discoverScripts() {
  const source = await readFile(resolve(root, '.github/workflows/release-conductor.yml'), 'utf8');
  const script = (marker, end) => {
    const start = source.indexOf('        run: |\n', source.indexOf(marker)) + '        run: |\n'.length;
    return source.slice(start, source.indexOf(end, start)).split('\n').map((line) => line.slice(10)).join('\n');
  };
  const collect = script('name: Collect every conductor attempt for the tag since the latest state', '      - id: outputs');
  const outputs = script('      - id: outputs', "          node -e '");
  return `${collect}\n${outputs}`;
}

async function restartDecision({ runIds, runsFail = false, jobs = {} }) {
  const temp = await mkdtemp(join(tmpdir(), 'conductor-restart-'));
  const bin = join(temp, 'bin');
  const stub = join(temp, 'stub');
  await mkdir(bin);
  await mkdir(stub);
  for (const [id, name] of Object.entries(jobs)) await copyFile(fixture(name), join(stub, `${id}.json`));
  const runs = runIds.map((id) => ({ id, display_title: `Release Conductor resume ${id === 50 ? 'v0.1.0-rc.46' : 'v0.1.0-rc.47'}` }));
  await writeFile(join(stub, 'runs.json'), JSON.stringify([{ total_count: runs.length, workflow_runs: runs }]));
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
  const chain = join(temp, 'chain.json');
  await writeFile(chain, JSON.stringify([
    { stage: 'INITIALIZED', condition: 'ready', failure: null, run: { id: '100' } },
    { stage: 'TRUST_PENDING', condition: 'ready', failure: null, run: { id: '100' } },
    { stage: 'TRUST_PENDING', condition: 'failed', failure: { code: 'TRUST_PRESUBMISSION_FAILED', message: 'm', retryable: true }, run: { id: '100' } },
  ]));
  const output = join(temp, 'output');
  await writeFile(output, '');
  await run('/bin/bash', ['-c', await discoverScripts()], {
    cwd: root,
    env: {
      PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_RUN_ID: '300', CHAIN: chain, LATER: join(temp, 'later'), RELEASE_TAG: 'v0.1.0-rc.47',
      STUB_RUNS_FAIL: runsFail ? '1' : '0', STUB_DIR: stub,
    },
  });
  return (await readFile(output, 'utf8')).trim();
}

test('R3 discover allows a restart when every attempt since the failure ran no notarization', async () => {
  assert.equal(await restartDecision({ runIds: [300, 100, 50], jobs: { 100: 'rc43-signing-timestamp' } }), 'trust_restart=true');
  assert.equal(await restartDecision({ runIds: [300, 200, 100], jobs: { 100: 'rc43-signing-timestamp', 200: 'rc41-source-acceptance' } }), 'trust_restart=true');
});

test('R3 discover refuses a restart after a later, unrecorded attempt that started notarization', async () => {
  assert.equal(await restartDecision({ runIds: [300, 200, 100], jobs: { 100: 'rc43-signing-timestamp', 200: 'rc45-trusted' } }), 'trust_restart=false');
});

test('R3 discover refuses a restart when a successful run listing omits the failure\'s own run', async () => {
  assert.equal(await restartDecision({ runIds: [300, 200], jobs: { 200: 'rc41-source-acceptance' } }), 'trust_restart=false');
});

test('R3 discover refuses a restart when the run or job listings cannot be read', async () => {
  assert.equal(await restartDecision({ runIds: [300, 100], runsFail: true, jobs: { 100: 'rc43-signing-timestamp' } }), 'trust_restart=false');
  assert.equal(await restartDecision({ runIds: [300, 200, 100], jobs: { 100: 'rc43-signing-timestamp' } }), 'trust_restart=false');
});
