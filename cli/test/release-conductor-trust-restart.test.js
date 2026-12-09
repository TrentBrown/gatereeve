import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const root = resolve(import.meta.dirname, '../..');
const run = promisify(execFile);
const workflow = (name) => readFile(resolve(root, '.github/workflows', name), 'utf8');
function job(source, name, next) {
  const end = source.indexOf(`  ${next}:\n`);
  return source.slice(source.indexOf(`  ${name}:\n`), end === -1 ? undefined : end);
}

async function classifyStep() {
  const source = job(await workflow('release-conductor.yml'), 'record-failure', 'no-such-job');
  const start = source.indexOf('        run: |\n', source.indexOf('- id: classify')) + '        run: |\n'.length;
  const body = source.slice(start, source.indexOf('      - uses: ./.github/actions/release-conductor-record', start));
  return body.split('\n').map((line) => line.slice(10)).join('\n');
}

// Runs the workflow's own classify script with fixture expression values, a
// stub `gh` first on PATH and a temporary GITHUB_OUTPUT.
async function runClassify({ jobsFixture, jobsFail = false, artifacts, prepare = 'failure' }) {
  const temp = await mkdtemp(join(tmpdir(), 'conductor-classify-'));
  const bin = join(temp, 'bin');
  await run('mkdir', ['-p', bin]);
  await writeFile(join(bin, 'gh'), [
    '#!/bin/bash',
    'if [[ "$*" == *"/artifacts?"* ]]; then printf "%s\\n" $STUB_ARTIFACTS; exit 0; fi',
    'if [[ "$*" == *"/attempts/1/jobs?"* && "$*" == *"--slurp"* ]]; then',
    '  [[ "$STUB_JOBS_FAIL" == 1 ]] && { echo "HTTP 502" >&2; exit 1; }',
    '  cat "$STUB_JOBS"; exit 0',
    'fi',
    'echo "unexpected gh $*" >&2; exit 2',
  ].join('\n'));
  await chmod(join(bin, 'gh'), 0o755);
  const values = {
    'needs.trust-pending.outputs.artifact || needs.discover.outputs.artifact': 'state-artifact',
    "needs.trust-pending.result == 'success' && github.run_id || needs.discover.outputs.run_id": '4242',
  };
  const script = (await classifyStep()).replaceAll(/\$\{\{ (.+?) \}\}/gu, (_, expression) => values[expression] ?? 'fixture');
  const output = join(temp, 'output');
  await writeFile(output, '');
  const env = {
    PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
    GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '4242', GITHUB_RUN_ATTEMPT: '1',
    RUNNER_TEMP: temp, PREPARE_TRUST: prepare, RECOVER_TRUST: prepare === 'failure' ? 'skipped' : 'failure',
    STUB_ARTIFACTS: artifacts.join(' '), STUB_JOBS_FAIL: jobsFail ? '1' : '0',
    STUB_JOBS: resolve(root, 'cli/test/fixtures/trust-jobs', `${jobsFixture}.json`),
  };
  await run('/bin/bash', ['-c', script], { cwd: root, env });
  return Object.fromEntries((await readFile(output, 'utf8')).trim().split('\n').map((line) => {
    const index = line.indexOf('=');
    return [line.slice(0, index), line.slice(index + 1)];
  }));
}

test('R3 record-failure step: the rc.43 listing records a pre-submission restart with preparation evidence', async () => {
  const out = await runClassify({ jobsFixture: 'rc43-signing-timestamp', artifacts: ['coordinated-plugin-candidate'] });
  assert.equal(out.code, 'TRUST_PRESUBMISSION_FAILED');
  assert.equal(out.retryable, 'true');
  assert.equal(out.stage, 'TRUST_PENDING');
  assert.match(out.message, /nothing reached Apple's notary; resume restarts the trust phase under the same tag/u);
  assert.deepEqual(JSON.parse(out.evidence), { preparationArtifact: 'coordinated-plugin-candidate', preparationRunId: '4242' });
});

test('R3 record-failure step: a notarize step that ran keeps TRUST_PHASE_FAILED and today\'s retryable value', async () => {
  const both = await runClassify({ jobsFixture: 'rc45-trusted', artifacts: ['coordinated-plugin-candidate', 'coordinated-desktop-trusted'] });
  assert.deepEqual([both.code, both.retryable], ['TRUST_PHASE_FAILED', 'true']);
  assert.match(both.message, /use conductor resume for the retained state/u);
  const none = await runClassify({ jobsFixture: 'rc45-trusted', artifacts: ['coordinated-plugin-candidate'] });
  assert.deepEqual([none.code, none.retryable], ['TRUST_PHASE_FAILED', 'false']);
  const recover = await runClassify({ jobsFixture: 'rc43-signing-timestamp', artifacts: ['coordinated-desktop-trusted'], prepare: 'skipped' });
  assert.deepEqual([recover.code, recover.retryable, recover.evidence], ['TRUST_PHASE_FAILED', 'true', '{}']);
});

test('R3 record-failure step: a failed jobs request still records TRUST_PHASE_FAILED', async () => {
  for (const [artifacts, retryable] of [[['coordinated-plugin-candidate'], 'false'], [['coordinated-plugin-candidate', 'coordinated-desktop-trusted'], 'true']]) {
    const out = await runClassify({ jobsFixture: 'rc43-signing-timestamp', jobsFail: true, artifacts });
    assert.deepEqual([out.code, out.retryable, out.stage], ['TRUST_PHASE_FAILED', retryable, 'TRUST_PENDING']);
  }
});

// A small evaluator for the workflow's own `if:` expressions.
function evaluate(expression, needs) {
  const tokens = expression.replace(/^\$\{\{|\}\}$/gu, '').match(/always\(\)|needs\.[\w-]+\.(?:result|outputs\.[\w-]+)|'[^']*'|==|!=|&&|\|\||[()]/gu);
  let position = 0;
  const lookup = (path) => path.split('.').slice(1).reduce((value, key) => value?.[key], needs) ?? '';
  function primary() {
    const token = tokens[position++];
    if (token === '(') { const value = or(); position += 1; return value; }
    if (token === 'always()') return true;
    if (token.startsWith("'")) return token.slice(1, -1);
    return lookup(token);
  }
  function comparison() {
    let value = primary();
    while (tokens[position] === '==' || tokens[position] === '!=') {
      const operator = tokens[position++]; const right = primary();
      value = operator === '==' ? value === right : value !== right;
    }
    return value;
  }
  function and() { let value = comparison(); while (tokens[position] === '&&') { position += 1; const right = comparison(); value = value && right; } return value; }
  function or() { let value = and(); while (tokens[position] === '||') { position += 1; const right = and(); value = value || right; } return value; }
  const value = or();
  assert.equal(position, tokens.length);
  return Boolean(value);
}

const condition = (source) => source.match(/^ {4}if: >-\n([\s\S]+?)\n {4}\w/mu)[1].replaceAll(/\s+/gu, ' ').trim();

test('R3 resume routing: a restart-eligible pre-submission failure runs prepare-trust, never recover-trust', async () => {
  const conductor = await workflow('release-conductor.yml');
  const prepare = condition(job(conductor, 'prepare-trust', 'recover-trust'));
  const recover = condition(job(conductor, 'recover-trust', 'trusted-evidence'));
  const resume = (outputs) => ({
    'start-preflight': { result: 'skipped', outputs: {} },
    'trust-pending': { result: 'skipped', outputs: {} },
    discover: { result: 'success', outputs: { stage: 'TRUST_PENDING', ...outputs } },
  });
  const cases = [
    [{ condition: 'failed', failure_code: 'TRUST_PRESUBMISSION_FAILED', failure_retryable: 'true', trust_restart: 'true' }, true, false],
    [{ condition: 'ready', failure_code: '', failure_retryable: 'false', trust_restart: 'false' }, true, false],
    [{ condition: 'failed', failure_code: 'TRUST_PHASE_FAILED', failure_retryable: 'true', trust_restart: 'false' }, false, true],
    [{ condition: 'failed', failure_code: 'TRUST_PHASE_FAILED', failure_retryable: 'false', trust_restart: 'false' }, false, false],
    [{ condition: 'failed', failure_code: 'TRUST_PRESUBMISSION_FAILED', failure_retryable: 'true', trust_restart: 'false' }, false, false],
  ];
  for (const [outputs, runsPrepare, runsRecover] of cases) {
    assert.equal(evaluate(prepare, resume(outputs)), runsPrepare, JSON.stringify(outputs));
    assert.equal(evaluate(recover, resume(outputs)), runsRecover, JSON.stringify(outputs));
  }
  assert.equal(evaluate(prepare, { 'trust-pending': { result: 'success' }, discover: { result: 'skipped', outputs: {} } }), true);
});

test('R3 a restart reuses the dispatched tag, the pinned source and the protected trust approval', async () => {
  const conductor = await workflow('release-conductor.yml');
  const prepare = job(conductor, 'prepare-trust', 'recover-trust');
  assert.match(prepare, /uses: \.\/\.github\/workflows\/coordinated-release-prepare\.yml/u);
  assert.match(prepare, /\n {6}tag: \$\{\{ inputs\.tag \}\}\n/u);
  assert.match(prepare, /\n {6}source_commit: \$\{\{ needs\.start-preflight\.outputs\.source_commit \|\| needs\.discover\.outputs\.source_commit \}\}\n/u);
  const discover = job(conductor, 'discover', 'trust-pending');
  assert.match(discover, /failure_code: \$\{\{ steps\.outputs\.outputs\.failure_code \}\}/u);
  assert.match(discover, /trust_restart: \$\{\{ steps\.outputs\.outputs\.trust_restart \}\}/u);
  assert.match(discover, /node cli\/scripts\/classify-trust-failure\.js select --chain "\$CHAIN" --runs "\$LATER\/runs\.json"/u);
  assert.match(discover, /node cli\/scripts\/classify-trust-failure\.js restart --chain "\$CHAIN" --runs "\$LATER\/runs\.json" \\\n\s+--tag "\$RELEASE_TAG" --current-run "\$GITHUB_RUN_ID" --jobs-dir "\$LATER\/jobs" >> "\$GITHUB_OUTPUT"/u);
  assert.match(discover, /actions\/workflows\/release-conductor\.yml\/runs\?event=workflow_dispatch/u);
  assert.match(discover, /actions\/runs\/\$run_id\/jobs\?filter=all/u);
  assert.match(discover, /failure_code: status\.failure\?\.code \?\? ""/u);
  const record = job(conductor, 'record-failure', 'no-such-job');
  assert.match(record, /actions\/runs\/\$GITHUB_RUN_ID\/attempts\/\$GITHUB_RUN_ATTEMPT\/jobs/u);
  assert.match(record, /--phase "\$phase" --attempt "\$GITHUB_RUN_ATTEMPT"/u);
  assert.match(record, /evidence-json: \$\{\{ steps\.classify\.outputs\.evidence \}\}/u);
  assert.match(record, /"message":"\$\{\{ steps\.classify\.outputs\.message \}\}"/u);
  const preparation = await workflow('coordinated-release-prepare.yml');
  const resolveSource = job(preparation, 'resolve-source', 'plugin-candidate');
  assert.match(resolveSource, /ref: \$\{\{ inputs\.source_commit \}\}/u);
  assert.match(resolveSource, /test "\$\(git rev-parse HEAD\)" = "\$SOURCE_COMMIT"/u);
  assert.match(resolveSource, /git merge-base --is-ancestor "\$SOURCE_COMMIT" refs\/remotes\/origin\/main/u);
  const desktopTrust = job(preparation, 'desktop-trust', 'trusted-desktop-verification');
  assert.match(desktopTrust, /environment:\n\s+name: release-trust/u);
  assert.match(desktopTrust, /if \(process\.env\.RUN_ATTEMPT !== '1'\) throw/u);
});
