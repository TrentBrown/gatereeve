// Questions answered by the Python that runs habit-sensors: which Habit Hooks
// plugins are installed, and which tools a plugin outside GateReeve's sensor
// table declares.
import { existsSync } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { run } from './process.js';

const PLUGIN_VERSIONS = 'import importlib.metadata as m, json\nprint(json.dumps({d.metadata["Name"]: d.version for d in m.distributions() if (d.metadata["Name"] or "").lower().startswith("habit-hooks")}, sort_keys=True))';

async function firstLine(path) {
  const handle = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(512), 0, 512, 0);
    return buffer.subarray(0, bytesRead).toString('utf8').split('\n')[0];
  } finally {
    await handle.close();
  }
}

// The Python that runs habit-sensors: GATEREEVE_HABIT_PYTHON, the script's
// python shebang, or the interpreter installed beside it (a venv or pipx
// launcher that is not itself a Python script).
async function habitPython(sensors, env) {
  if (env.GATEREEVE_HABIT_PYTHON) return [env.GATEREEVE_HABIT_PYTHON];
  try {
    const line = await firstLine(sensors);
    if (line.startsWith('#!') && /python/.test(line)) {
      const interpreter = line.slice(2).trim().split(/\s+/);
      return interpreter[0].endsWith('/env') ? interpreter.slice(1) : interpreter;
    }
  } catch {
    return null;
  }
  for (const name of ['python3', 'python']) {
    const sibling = join(dirname(sensors), name);
    if (existsSync(sibling)) return [sibling];
  }
  return null;
}

// Habit Hooks plugins are Python distributions installed beside habit-sensors;
// its own interpreter reports their versions. Not -I, which hides user-site
// installs, and not -P, which Python 3.10 lacks: the working directory is a
// fresh empty temporary directory, so nothing can be imported from it.
async function habitQuery(sensors, env, script, ...argv) {
  const interpreter = await habitPython(sensors, env);
  if (!interpreter) return null;
  const [command, ...args] = interpreter;
  const cwd = await mkdtemp(join(tmpdir(), 'gatereeve-habit-python-'));
  try {
    const result = await run(command, [...args, '-c', script, ...argv], { cwd, env, timeoutMs: 60000 });
    return result.code === 0 ? JSON.parse(result.stdout) : null;
  } catch {
    return null;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export async function pluginVersions(sensors, env) {
  const parsed = await habitQuery(sensors, env, PLUGIN_VERSIONS);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}

// For a plugin GateReeve has no sensor table for (a custom vendored or
// installed one), Habit Hooks itself says which tools the plugin declares and
// which of them cannot be reached: the detectors its own init reports.
const DECLARED_DETECTORS = 'import json, sys\nfrom pathlib import Path\nfrom habit_hooks.config import declared_detectors\nfrom habit_hooks.missing_tools import missing_tools\nroot = Path(sys.argv[2])\nout = []\nfor plugin in json.loads(sys.argv[1]):\n    declared = declared_detectors([plugin], root)\n    absent = {(d.name, d.kind) for d in missing_tools(declared, root)}\n    out += [{"plugin": plugin, "name": d.name, "kind": d.kind, "install": d.install, "missing": (d.name, d.kind) in absent} for d in declared]\nprint(json.dumps(out))';

export async function declaredDetectors(sensors, env, plugins, root) {
  const parsed = await habitQuery(sensors, env, DECLARED_DETECTORS, JSON.stringify(plugins), root);
  return Array.isArray(parsed) && parsed.every(item => item && typeof item.name === 'string' && item.name && typeof item.plugin === 'string') ? parsed : null;
}
