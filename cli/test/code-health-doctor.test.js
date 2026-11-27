import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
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
