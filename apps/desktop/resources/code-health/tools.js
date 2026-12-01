// Which tools the configured plugins need, and whether each is reachable
// (design §4). Tool identity lives in versions.js, Habit Hooks queries in
// habit.js; both are re-exported here for the wrapper's callers.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { declaredDetectors, pluginVersions } from './habit.js';
import { parseToml, resolveTool } from './process.js';
import { readCommitted } from './scope.js';

export { pluginVersions } from './habit.js';
export { toolVersions, WRAPPER_VERSION, wrapperSource } from './versions.js';

// The tool each Habit Hooks 1.5.0 plugin sensor needs, and how to install it.
export const SENSOR_TOOLS = Object.freeze({
  typescript: [['eslint', 'node-module', 'eslint'], ['knip', 'node-module', 'knip'], ['comment', 'node-module', 'ts-morph']],
  python: [['ruff', 'command', 'ruff'], ['deptry', 'command', 'deptry']],
  generic: [['jscpd', 'command', 'jscpd']],
  gatereeve: [['ruff-s110', 'command', 'ruff']],
});
export const INSTALL = Object.freeze({
  eslint: 'npm install --save-dev eslint typescript typescript-eslint', knip: 'npm install --save-dev knip', 'ts-morph': 'npm install --save-dev ts-morph',
  ruff: 'pip install ruff', deptry: 'pip install deptry', jscpd: 'npm install --save-dev jscpd',
});

// A vendored plugin's sensors at a commit, or in the working files when head
// is null (the doctor runs before the setup is committed; S4R2-DOCTOR-1).
async function vendoredSensors(root, head, plugin) {
  const path = `.habit-hooks/${plugin}/config.toml`;
  const text = head === null ? await readFile(join(root, path), 'utf8').catch(() => null) : await readCommitted(root, head, path);
  if (text === null) return null;
  try {
    const sensors = (await parseToml(text)).sensors ?? [];
    return Array.isArray(sensors) && sensors.every(name => typeof name === 'string') ? sensors : MALFORMED;
  } catch {
    return MALFORMED;
  }
}

// A vendored plugin config that cannot be read declares nothing GateReeve can
// check: the run is UNAVAILABLE, never a plugin with no sensors (codex/F22).
const MALFORMED = Symbol('malformed');

// Which plugins GateReeve's sensor table fully describes. A plugin without a
// table, or a vendored copy declaring a sensor the table does not know, may
// run any external analyser: it is asked of Habit Hooks instead (CH-R9-01).
export async function pluginCoverage({ root, head, config }) {
  const tools = [], unknown = [], vendoredPlugins = new Map();
  for (const plugin of config.plugins ?? []) {
    const vendored = await vendoredSensors(root, head, plugin);
    vendoredPlugins.set(plugin, vendored);
    if (vendored === MALFORMED) {
      unknown.push(plugin);
      continue;
    }
    const table = SENSOR_TOOLS[plugin];
    const known = table && (vendored === null || vendored.every(sensor => table.some(([name]) => name === sensor)));
    if (known) tools.push(...table.filter(([sensor]) => vendored === null || vendored.includes(sensor)));
    else unknown.push(plugin);
  }
  return { tools, unknown, vendored: vendoredPlugins };
}

// The cache key can only name analysers GateReeve knows how to identify: with
// any plugin it cannot fully describe, the base is always recomputed rather
// than reused under a key that cannot see an upgrade (round 8 codex/F16).
export const identifiable = async options => (await pluginCoverage(options)).unknown.length === 0;

// Every configured plugin and every enabled sensor's tool, checked before any
// run, so a missing piece is UNAVAILABLE even when nothing is in scope.
export async function missingTooling({ root, head, config, env, sensors }) {
  const missing = [];
  const installed = await pluginVersions(sensors, env);
  // Unknown plugin inventory is not "everything installed": the run cannot
  // prove its plugins, and cached baselines could not be keyed by them.
  if (!installed) missing.push('the Habit Hooks plugin inventory (could not find the Python that runs habit-sensors; set GATEREEVE_HABIT_PYTHON to it)');
  const { tools, unknown, vendored } = await pluginCoverage({ root, head, config });
  for (const plugin of config.plugins ?? []) {
    if (vendored.get(plugin) === MALFORMED) missing.push(`a readable .habit-hooks/${plugin}/config.toml (its \`sensors\` list could not be read)`);
    if (vendored.get(plugin) === null && installed && !installed[`habit-hooks-${plugin}`]) missing.push(`Habit Hooks plugin ${plugin} (pip install habit-hooks-${plugin})`);
  }
  // A plugin GateReeve cannot fully describe is asked of Habit Hooks; an
  // answer it cannot give is UNAVAILABLE, never "nothing missing" (F15).
  if (unknown.length && installed) {
    const declared = await declaredDetectors(sensors, env, unknown, root);
    if (!declared) missing.push(`the tools declared by plugin ${unknown.join(', ')} (Habit Hooks could not report them)`);
    else for (const detector of declared.filter(item => item.missing)) missing.push(`${detector.name}, declared by plugin ${detector.plugin} (${detector.install ?? `install ${detector.name}`})`);
  }
  for (const row of await tableTools({ root, config, env, tools })) {
    if (!row.present) missing.push(`${row.tool}, needed by sensor ${row.sensor} (${row.install})`);
  }
  return missing;
}

// Each enabled table sensor's tool and whether it is reachable. A node module
// may be a root dependency or only resolvable as a command (.venv/bin,
// node_modules/.bin, PATH), as Habit Hooks accepts.
async function tableTools({ root, config, env, tools }) {
  const rows = [], seen = new Set();
  for (const [sensor, kind, tool] of tools) {
    if (config.sensors?.[sensor]?.disabled === true || seen.has(tool)) continue;
    seen.add(tool);
    const present = (kind === 'node-module' && existsSync(join(root, 'node_modules', tool, 'package.json')))
      || Boolean(await resolveTool(tool, { root, env }));
    rows.push({ tool, sensor, present, install: INSTALL[tool] ?? `install ${tool}` });
  }
  return rows;
}

// What the doctor reports: the same tool lookup the wrapper runs, so the two
// never disagree (S4-DOCTOR-1/2). Plugins GateReeve's table cannot describe
// are asked of Habit Hooks; `declared` is null when it cannot answer.
export async function sensorToolStatus({ root, head, config, env, sensors }) {
  const { tools, unknown } = await pluginCoverage({ root, head, config });
  const rows = await tableTools({ root, config, env, tools });
  const declared = unknown.length && sensors ? await declaredDetectors(sensors, env, unknown, root) : [];
  return { rows, unknown, declared: unknown.length && !sensors ? null : declared };
}
