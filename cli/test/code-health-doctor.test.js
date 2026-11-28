import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { doctorCodeHealth } from '../../plugin-src/shared/resources/code-health/doctor.js';
import { initCodeHealth } from '../../plugin-src/shared/resources/code-health/init.js';
import { commit, fakeTools, gitIn, write } from './helpers/code-health-fixture.js';

const tools = fakeTools();
test.after(() => rmSync(tools.directory, { recursive: true, force: true }));

function repository(files) {
  const root = mkdtempSync(join(tmpdir(), 'gatereeve-code-health-doctor-'));
  gitIn(root, 'init', '-q', '-b', 'main');
  write(root, files);
  commit(root, 'project');
  return root;
}
const byId = checks => Object.fromEntries(checks.map(item => [item.id, item]));

test('doctor fails a repository that is not set up and names both ways forward', async () => {
  const checks = await doctorCodeHealth({ cwd: repository({ 'a.js': 'x\n' }), env: { PATH: '/nonexistent' } });
  assert.equal(checks.length, 1);
  assert.equal(checks[0].status, 'fail');
  assert.match(checks[0].remedy, /code-health init --preset moderate/);
  assert.match(checks[0].remedy, /opt-out-code-health/);
});

test('doctor reports each missing piece with its install command and never installs', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n', 'tool/run.py': 'print(1)\n' });
  await initCodeHealth({ cwd: root, preset: 'moderate' });
  const before = gitIn(root, 'status', '--porcelain');
  const missing = byId(await doctorCodeHealth({ cwd: root, env: { PATH: '/nonexistent' } }));
  assert.equal(missing['code-health-config'].status, 'pass');
  assert.equal(missing['code-health-habit-sensors'].status, 'fail');
  assert.match(missing['code-health-habit-sensors'].remedy, /pip install habit-hooks/);
  assert.equal(missing['code-health-plugin-gatereeve'].status, 'pass', 'the vendored plugin needs no install');
  assert.equal(missing['code-health-plugin-python'].status, 'fail');
  assert.match(missing['code-health-plugin-python'].remedy, /pip install habit-hooks-python/);
  assert.equal(missing['code-health-gatereeve-plugin'].status, 'pass');
  assert.equal(missing['code-health-tool-ruff'].status, 'fail');
  assert.match(missing['code-health-tool-eslint'].remedy, /npm install --save-dev eslint/);
  assert.equal(missing['code-health-tool-jscpd'], undefined, 'a disabled sensor needs no tool');
  assert.equal(missing['code-health-thresholds'].status, 'info');
  assert.equal(gitIn(root, 'status', '--porcelain'), before, 'doctor changes nothing');

  const present = byId(await doctorCodeHealth({ cwd: root, env: { PATH: [tools.directory, tools.eslintDirectory].join(delimiter) } }));
  assert.equal(present['code-health-habit-sensors'].status, 'pass');
  assert.equal(present['code-health-habit-mapper'].status, 'pass');
  assert.match(present['code-health-thresholds'].message, /Ruff ruff\.toml: complexity=15 parameters=5 statements=40/);
});

test('doctor flags a GateReeve plugin whose smells are not enforced', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n' });
  await initCodeHealth({ cwd: root, preset: 'moderate' });
  write(root, { '.habit-hooks/config.toml': 'plugins = ["typescript", "generic"]\n' });
  const checks = byId(await doctorCodeHealth({ cwd: root, env: { PATH: '/nonexistent' } }));
  assert.equal(checks['code-health-gatereeve-plugin'].status, 'fail');
  assert.match(checks['code-health-gatereeve-plugin'].message, /not enforced/);
});

test('doctor accepts ESLint and knip resolved as commands, as the wrapper does (S4-DOCTOR-2)', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n' });
  await initCodeHealth({ cwd: root, preset: 'moderate' });
  write(tools.eslintDirectory, { knip: '#!/bin/sh\nexit 0\n' });
  chmodSync(join(tools.eslintDirectory, 'knip'), 0o755);
  const checks = byId(await doctorCodeHealth({ cwd: root, env: { PATH: [tools.directory, tools.eslintDirectory].join(delimiter) } }));
  assert.equal(checks['code-health-tool-eslint'].status, 'pass', 'no root node_modules/eslint, but eslint is on PATH');
  assert.equal(checks['code-health-tool-knip'].status, 'pass');
});

test('doctor checks the tools a plugin outside the table declares (S4-DOCTOR-1)', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n', '.habit-hooks/config.toml': 'plugins = ["custom"]\n' });
  const detectors = JSON.stringify([{ plugin: 'custom', name: 'semgrep', kind: 'command', install: 'pip install semgrep', missing: true },
    { plugin: 'custom', name: 'shellcheck', kind: 'command', install: null, missing: false }]);
  // The fake Python is a node script, so node must be on PATH.
  const PATH = [tools.directory, dirname(process.execPath)].join(delimiter);
  const checks = byId(await doctorCodeHealth({ cwd: root, env: { PATH, FAKE_DETECTORS: detectors } }));
  assert.equal(checks['code-health-tool-semgrep'].status, 'fail');
  assert.equal(checks['code-health-tool-semgrep'].remedy, 'pip install semgrep');
  assert.equal(checks['code-health-tool-shellcheck'].status, 'pass');
  const unknown = byId(await doctorCodeHealth({ cwd: root, env: { PATH, FAKE_DETECTORS_MODE: 'fail' } }));
  assert.equal(unknown['code-health-tools-declared'].status, 'fail', 'an unanswerable plugin is never reported ready');
});

test('`code-health doctor --cwd <repo> --json` prints the doctor entries workflow-doctor reads (CH-S4R1-02)', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n' });
  const cli = fileURLToPath(new URL('../../plugin-src/shared/resources/code-health/cli.js', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'doctor', '--cwd', root, '--json'], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } });
  const entries = JSON.parse(result.stdout);
  assert.ok(Array.isArray(entries), result.stderr);
  assert.deepEqual(entries.map(item => [item.id, item.status]), [['code-health-config', 'fail']], 'an unconfigured repository is one failing entry');
  write(root, { '.habit-hooks/config.toml': 'plugins = ["gatereeve"]\n' });
  const configured = JSON.parse(spawnSync(process.execPath, [cli, 'doctor', '--cwd', root, '--json'], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } }).stdout);
  assert.equal(configured.find(item => item.id === 'code-health-config').status, 'pass');
  assert.equal(configured.find(item => item.id === 'code-health-habit-sensors').status, 'fail');
});

test('doctor reads an uncommitted vendored plugin, so a sensor added before commit is checked (S4R2-DOCTOR-1)', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n' });
  await initCodeHealth({ cwd: root, preset: 'moderate' });
  commit(root, 'setup');
  write(root, { '.habit-hooks/gatereeve/config.toml': 'sensors = ["ruff-s110", "semgrep-check"]\ntransformers = []\n' });
  const detectors = JSON.stringify([{ plugin: 'gatereeve', name: 'semgrep', kind: 'command', install: 'pip install semgrep', missing: true }]);
  const PATH = [tools.directory, dirname(process.execPath)].join(delimiter);
  const checks = byId(await doctorCodeHealth({ cwd: root, env: { PATH, FAKE_DETECTORS: detectors } }));
  assert.equal(checks['code-health-tool-semgrep']?.status, 'fail', 'the working copy\'s new sensor is asked of Habit Hooks');
});

test('doctor honours GATEREEVE_HABIT_SENSORS and GATEREEVE_HABIT_MAPPER as the wrapper does (CH-S4R2-03)', async () => {
  const root = repository({ 'src/app.js': 'export const a = 1;\n' });
  await initCodeHealth({ cwd: root, preset: 'moderate' });
  const checks = byId(await doctorCodeHealth({ cwd: root, env: { PATH: '/usr/bin:/bin', GATEREEVE_HABIT_SENSORS: tools.sensors, GATEREEVE_HABIT_MAPPER: tools.mapper } }));
  assert.equal(checks['code-health-habit-sensors'].status, 'pass');
  assert.equal(checks['code-health-habit-mapper'].status, 'pass');
});
