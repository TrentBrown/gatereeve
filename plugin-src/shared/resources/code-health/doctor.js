// `code-health doctor`: readiness of a repository's code-health setup, for
// workflow-doctor (spec AC7). It inspects; it never installs anything.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git, parseToml, resolveTool, run, Unavailable } from './process.js';
import { GATEREEVE_SMELLS, PLUGIN } from './run.js';
import { pluginVersions } from './tools.js';

// The tools each Habit Hooks 1.5.0 plugin's enabled sensors need.
const SENSOR_TOOLS = {
  typescript: [['eslint', 'node-module', 'eslint'], ['knip', 'node-module', 'knip'], ['comment', 'node-module', 'ts-morph']],
  python: [['ruff', 'command', 'ruff'], ['deptry', 'command', 'deptry']],
  generic: [['jscpd', 'command', 'jscpd']],
};
const INSTALL = {
  eslint: 'npm install --save-dev eslint typescript typescript-eslint', knip: 'npm install --save-dev knip', 'ts-morph': 'npm install --save-dev ts-morph',
  ruff: 'pip install ruff', deptry: 'pip install deptry', jscpd: 'npm install --save-dev jscpd',
};

const entry = (id, status, message, remedy = null) => ({ id: `code-health-${id}`, status, message, ...(remedy ? { remedy } : {}) });

async function nodeModule(root, name) {
  return existsSync(join(root, 'node_modules', name, 'package.json'));
}

async function eslintThresholds(root, env) {
  const eslint = await resolveTool('eslint', { root, env });
  if (!eslint) return null;
  const tracked = (await git(root, ['ls-files', '-z'])).split('\0').find(path => /\.(?:[cm]?[jt]sx?)$/.test(path) && !/(^|\/)(test|tests|fixtures)\//.test(path));
  if (!tracked) return null;
  const result = await run(eslint, ['--print-config', tracked], { cwd: root, env, timeoutMs: 120000 });
  if (result.code !== 0) return null;
  try {
    const rules = JSON.parse(result.stdout).rules ?? {};
    const limit = value => (Array.isArray(value) ? (typeof value[1] === 'number' ? value[1] : value[1]?.max ?? null) : null);
    return `functionLines=${limit(rules['max-lines-per-function'])} parameters=${limit(rules['max-params'])} complexity=${limit(rules.complexity)} depth=${limit(rules['max-depth'])} fileLines=${limit(rules['max-lines'])}`;
  } catch {
    return null;
  }
}

async function ruffThresholds(root) {
  for (const [path, prefix] of [['ruff.toml', []], ['.ruff.toml', []], ['pyproject.toml', ['tool', 'ruff']]]) {
    if (!existsSync(join(root, path))) continue;
    const parsed = prefix.reduce((value, key) => value?.[key], await parseToml(await readFile(join(root, path), 'utf8')));
    if (!parsed) continue;
    const lint = parsed.lint ?? parsed;
    return `${path}: complexity=${lint.mccabe?.['max-complexity'] ?? 'unset'} parameters=${lint.pylint?.['max-args'] ?? 'unset'} statements=${lint.pylint?.['max-statements'] ?? 'unset'}`;
  }
  return null;
}

export async function doctorCodeHealth({ cwd = process.cwd(), env = process.env } = {}) {
  const checks = [];
  let root;
  try {
    root = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    return [entry('repository', 'fail', `${cwd} is not a Git repository`, 'Run workflow-doctor with --repository <checkout>')];
  }
  const configPath = join(root, '.habit-hooks', 'config.toml');
  if (!existsSync(configPath)) {
    return [entry('config', 'fail', 'Code health is not set up: .habit-hooks/config.toml is missing',
      'Run `gatereeve code-health init --preset moderate`, or ask a human to opt the run out (human.decide kind opt-out-code-health)')];
  }
  let config;
  try {
    config = await parseToml(await readFile(configPath, 'utf8'));
    checks.push(entry('config', 'pass', 'Habit Hooks configuration found (.habit-hooks/config.toml)'));
  } catch (error) {
    return [entry('config', 'fail', error instanceof Unavailable ? error.message : String(error), 'Fix the TOML syntax; the change needs human approval')];
  }

  const sensors = await resolveTool('habit-sensors', { root, env });
  checks.push(sensors ? entry('habit-sensors', 'pass', `habit-sensors: ${sensors}`)
    : entry('habit-sensors', 'fail', 'habit-sensors is not installed (project .venv or PATH)', 'pip install habit-hooks (or pipx/uvx), so habit-sensors is on PATH or in .venv'));
  const mapper = sensors ? await resolveTool('habit-mapper', { root, override: join(dirname(sensors), 'habit-mapper'), env }) : null;
  if (sensors) checks.push(mapper ? entry('habit-mapper', 'pass', `habit-mapper: ${mapper}`) : entry('habit-mapper', 'fail', 'habit-mapper is missing next to habit-sensors', 'Reinstall habit-hooks'));

  const installed = sensors ? await pluginVersions(sensors, env) : null;
  const plugins = config.plugins ?? [];
  for (const plugin of plugins) {
    const vendored = existsSync(join(root, '.habit-hooks', plugin, 'config.toml'));
    const distribution = `habit-hooks-${plugin}`;
    if (vendored) checks.push(entry(`plugin-${plugin}`, 'pass', `Habit Hooks plugin ${plugin}: vendored in .habit-hooks/${plugin}/`));
    else if (installed?.[distribution]) checks.push(entry(`plugin-${plugin}`, 'pass', `Habit Hooks plugin ${plugin}: ${distribution} ${installed[distribution]}`));
    else checks.push(entry(`plugin-${plugin}`, 'fail', `Habit Hooks plugin ${plugin} is not installed`, `pip install ${distribution}`));
  }
  const problems = [];
  if (!plugins.includes(PLUGIN)) problems.push(`plugins does not include "${PLUGIN}"`);
  if (!existsSync(join(root, '.habit-hooks', PLUGIN, 'config.toml'))) problems.push(`.habit-hooks/${PLUGIN}/ is missing`);
  for (const smell of GATEREEVE_SMELLS) {
    if (config.smells?.[smell]?.severity !== 'enforced' || config.smells?.[smell]?.disabled === true) problems.push(`${smell} is not enforced`);
  }
  checks.push(problems.length ? entry('gatereeve-plugin', 'fail', `GateReeve plugin not configured: ${problems.join('; ')}`, 'Run `gatereeve code-health init --preset moderate`')
    : entry('gatereeve-plugin', 'pass', 'GateReeve plugin configured; floating/misused Promise and swallowed-exception smells are enforced'));

  const tools = [...plugins.flatMap(plugin => SENSOR_TOOLS[plugin] ?? [])];
  if (plugins.includes(PLUGIN)) {
    const vendored = join(root, '.habit-hooks', PLUGIN, 'config.toml');
    try {
      if ((await parseToml(await readFile(vendored, 'utf8'))).sensors?.includes('ruff-s110')) tools.push(['ruff-s110', 'command', 'ruff']);
    } catch { /* reported by the plugin check */ }
  }
  const seen = new Set();
  for (const [sensor, kind, tool] of tools) {
    if (config.sensors?.[sensor]?.disabled === true || seen.has(tool)) continue;
    seen.add(tool);
    const present = kind === 'node-module' ? await nodeModule(root, tool) : Boolean(await resolveTool(tool, { root, env }));
    checks.push(present ? entry(`tool-${tool}`, 'pass', `${tool} is installed (needed by sensor ${sensor})`)
      : entry(`tool-${tool}`, 'fail', `${tool} is missing (needed by sensor ${sensor})`, INSTALL[tool] ?? `Install ${tool}`));
  }
  const eslint = await eslintThresholds(root, env).catch(() => null);
  const ruff = await ruffThresholds(root).catch(() => null);
  checks.push(entry('thresholds', 'info', `Effective thresholds: ${[eslint && `ESLint ${eslint}`, ruff && `Ruff ${ruff}`].filter(Boolean).join('; ') || 'not determinable (no ESLint or Ruff configuration resolved)'}`));
  return checks;
}
