// `code-health doctor`: readiness of a repository's code-health setup, for
// workflow-doctor (spec AC7). It inspects; it never installs anything.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git, parseToml, resolveTool, run, Unavailable } from './process.js';
import { GATEREEVE_SMELLS, PLUGIN } from './run.js';
import { INSTALL, pluginVersions, SENSOR_TOOLS } from './tools.js';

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

async function repositoryRoot(cwd) {
  try {
    return (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    return null;
  }
}

// The configuration, or the single failing check that stops the inspection.
async function loadConfig(root) {
  const path = join(root, '.habit-hooks', 'config.toml');
  if (!existsSync(path)) {
    return { stop: entry('config', 'fail', 'Code health is not set up: .habit-hooks/config.toml is missing',
      'Run `gatereeve code-health init --preset moderate`, or ask a human to opt the run out (human.decide kind opt-out-code-health)') };
  }
  try {
    return { config: await parseToml(await readFile(path, 'utf8')) };
  } catch (error) {
    return { stop: entry('config', 'fail', error instanceof Unavailable ? error.message : String(error), 'Fix the TOML syntax; the change needs human approval') };
  }
}

async function habitHooks(root, env) {
  const sensors = await resolveTool('habit-sensors', { root, env });
  if (!sensors) return { sensors: null, checks: [entry('habit-sensors', 'fail', 'habit-sensors is not installed (project .venv or PATH)', 'pip install habit-hooks (or pipx/uvx), so habit-sensors is on PATH or in .venv')] };
  const mapper = await resolveTool('habit-mapper', { root, override: join(dirname(sensors), 'habit-mapper'), env });
  return { sensors, checks: [
    entry('habit-sensors', 'pass', `habit-sensors: ${sensors}`),
    mapper ? entry('habit-mapper', 'pass', `habit-mapper: ${mapper}`) : entry('habit-mapper', 'fail', 'habit-mapper is missing next to habit-sensors', 'Reinstall habit-hooks'),
  ] };
}

function pluginCheck(root, plugin, installed) {
  const distribution = `habit-hooks-${plugin}`;
  if (existsSync(join(root, '.habit-hooks', plugin, 'config.toml'))) return entry(`plugin-${plugin}`, 'pass', `Habit Hooks plugin ${plugin}: vendored in .habit-hooks/${plugin}/`);
  if (installed?.[distribution]) return entry(`plugin-${plugin}`, 'pass', `Habit Hooks plugin ${plugin}: ${distribution} ${installed[distribution]}`);
  return entry(`plugin-${plugin}`, 'fail', `Habit Hooks plugin ${plugin} is not installed`, `pip install ${distribution}`);
}

function gatereeveCheck(root, config) {
  const problems = [];
  if (!(config.plugins ?? []).includes(PLUGIN)) problems.push(`plugins does not include "${PLUGIN}"`);
  if (!existsSync(join(root, '.habit-hooks', PLUGIN, 'config.toml'))) problems.push(`.habit-hooks/${PLUGIN}/ is missing`);
  for (const smell of GATEREEVE_SMELLS) {
    const declared = config.smells?.[smell];
    if (declared?.severity !== 'enforced' || declared?.disabled === true) problems.push(`${smell} is not enforced`);
  }
  return problems.length ? entry('gatereeve-plugin', 'fail', `GateReeve plugin not configured: ${problems.join('; ')}`, 'Run `gatereeve code-health init --preset moderate`')
    : entry('gatereeve-plugin', 'pass', 'GateReeve plugin configured; floating/misused Promise and swallowed-exception smells are enforced');
}

async function vendoredSensorTools(root, plugins) {
  if (!plugins.includes(PLUGIN)) return [];
  try {
    const vendored = await parseToml(await readFile(join(root, '.habit-hooks', PLUGIN, 'config.toml'), 'utf8'));
    return vendored.sensors?.includes('ruff-s110') ? [['ruff-s110', 'command', 'ruff']] : [];
  } catch {
    return []; // reported by the plugin check
  }
}

async function toolChecks(root, config, env) {
  const plugins = config.plugins ?? [];
  // The vendored GateReeve plugin's sensors come from its own config.
  const tools = [...plugins.filter(plugin => plugin !== PLUGIN).flatMap(plugin => SENSOR_TOOLS[plugin] ?? []), ...await vendoredSensorTools(root, plugins)];
  const seen = new Set();
  const checks = [];
  for (const [sensor, kind, tool] of tools) {
    if (config.sensors?.[sensor]?.disabled === true || seen.has(tool)) continue;
    seen.add(tool);
    const present = kind === 'node-module' ? await nodeModule(root, tool) : Boolean(await resolveTool(tool, { root, env }));
    checks.push(present ? entry(`tool-${tool}`, 'pass', `${tool} is installed (needed by sensor ${sensor})`)
      : entry(`tool-${tool}`, 'fail', `${tool} is missing (needed by sensor ${sensor})`, INSTALL[tool] ?? `Install ${tool}`));
  }
  return checks;
}

async function thresholdCheck(root, env) {
  const eslint = await eslintThresholds(root, env).catch(() => null);
  const ruff = await ruffThresholds(root).catch(() => null);
  const found = [eslint && `ESLint ${eslint}`, ruff && `Ruff ${ruff}`].filter(Boolean).join('; ');
  return entry('thresholds', 'info', `Effective thresholds: ${found || 'not determinable (no ESLint or Ruff configuration resolved)'}`);
}

export async function doctorCodeHealth({ cwd = process.cwd(), env = process.env } = {}) {
  const root = await repositoryRoot(cwd);
  if (!root) return [entry('repository', 'fail', `${cwd} is not a Git repository`, 'Run workflow-doctor with --repository <checkout>')];
  const { config, stop } = await loadConfig(root);
  if (stop) return [stop];
  const hooks = await habitHooks(root, env);
  const installed = hooks.sensors ? await pluginVersions(hooks.sensors, env) : null;
  return [
    entry('config', 'pass', 'Habit Hooks configuration found (.habit-hooks/config.toml)'),
    ...hooks.checks,
    ...(config.plugins ?? []).map(plugin => pluginCheck(root, plugin, installed)),
    gatereeveCheck(root, config),
    ...await toolChecks(root, config, env),
    await thresholdCheck(root, env),
  ];
}
