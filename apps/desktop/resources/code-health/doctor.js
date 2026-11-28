// `code-health doctor`: readiness of a repository's code-health setup, for
// workflow-doctor (spec AC7). It inspects; it never installs anything.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git, parseToml, resolveTool, run, Unavailable } from './process.js';
import { GATEREEVE_SMELLS, PLUGIN } from './run.js';
import { pluginVersions, sensorToolStatus } from './tools.js';

const entry = (id, status, message, remedy = null) => ({ id: `code-health-${id}`, status, message, ...(remedy ? { remedy } : {}) });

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
  // The wrapper's overrides apply here too (CH-S4R2-03).
  const sensors = await resolveTool('habit-sensors', { root, override: env.GATEREEVE_HABIT_SENSORS, env });
  if (!sensors) return { sensors: null, checks: [entry('habit-sensors', 'fail', 'habit-sensors is not installed (project .venv or PATH)', 'pip install habit-hooks (or pipx/uvx), so habit-sensors is on PATH or in .venv')] };
  const mapper = await resolveTool('habit-mapper', { root, override: env.GATEREEVE_HABIT_MAPPER ?? join(dirname(sensors), 'habit-mapper'), env });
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

async function toolChecks(root, config, env, sensors) {
  let status;
  try {
    status = await sensorToolStatus({ root, head: null, config, env, sensors });
  } catch (error) {
    return [entry('tools', 'fail', `The sensor tools could not be inspected: ${error.message ?? error}`, 'Check the Habit Hooks installation, then rerun the doctor')];
  }
  const checks = status.rows.map(row => row.present ? entry(`tool-${row.tool}`, 'pass', `${row.tool} is installed (needed by sensor ${row.sensor})`)
    : entry(`tool-${row.tool}`, 'fail', `${row.tool} is missing (needed by sensor ${row.sensor})`, row.install));
  if (status.declared === null) {
    checks.push(entry('tools-declared', 'fail', `The tools declared by plugin ${status.unknown.join(', ')} cannot be checked (Habit Hooks could not report them)`, 'Install habit-hooks so habit-sensors is on PATH or in .venv'));
  } else {
    for (const detector of status.declared) {
      checks.push(detector.missing ? entry(`tool-${detector.name}`, 'fail', `${detector.name} is missing (declared by plugin ${detector.plugin})`, detector.install ?? `Install ${detector.name}`)
        : entry(`tool-${detector.name}`, 'pass', `${detector.name} is installed (declared by plugin ${detector.plugin})`));
    }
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
    ...await toolChecks(root, config, env, hooks.sensors),
    await thresholdCheck(root, env),
  ];
}
