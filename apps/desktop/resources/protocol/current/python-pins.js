import { realpath, writeFile } from 'node:fs/promises';
import { delimiter, isAbsolute, join, sep } from 'node:path';
import { identity, requireThat } from './contracts.js';
import { withScratch } from '../../storage/scratch.js';

// Only tomllib ever sees repository bytes. Never hand pyproject.toml, a
// user-supplied requirements line or an index option to the audit process.
const PARSE = String.raw`
import configparser, json, re, sys
try:
    import tomllib
except ImportError:
    sys.exit(3)
try:
    doc = tomllib.load(sys.stdin.buffer)
except (ValueError, RecursionError):
    sys.exit(2)
project = doc.get("project")
tools = doc.get("tool", {})
if not isinstance(project, dict) or not isinstance(tools, dict):
    sys.exit(2)
# Inspect package-management settings, never arbitrary file globs or
# wheel layout keys. A private index cannot be audited against public PyPI.
resolver_keys = {
    "uv": {"index", "index-url", "extra-index-url", "find-links", "no-index",
           "sources", "workspace", "constraint-dependencies", "override-dependencies",
           "dev-dependencies", "dependency-metadata"},
    "uv.pip": {"index", "index-url", "extra-index-url", "find-links", "no-index"},
    "pixi": {"project", "workspace", "pypi-options", "dependencies", "pypi-dependencies", "feature", "target"},
    "poetry": {"source", "dependencies", "dev-dependencies", "group", "extras"},
    "pdm": {"source", "dev-dependencies", "resolution"},
    "rye": {"sources", "dev-dependencies", "workspace"},
    "setuptools": {"dynamic", "install_requires", "extras_require", "dependency_links"},
    "hatch.metadata": {"hooks"},
    "pip": {"index-url", "extra-index-url", "find-links", "no-index"},
    **{name: {"index-url", "extra-index-url", "find-links", "no-index", "constraint", "constraints"}
       for name in ("pip-tools", "pip-tools.compile", "pip-tools.sync")},
}
def active(table, keys):
    for name, value in table.items():
        key = name.replace("_", "-")
        if key not in keys:
            continue
        if (key == "no-index" and value is False) or value == [] or value == {}:
            continue
        return True
    return False
def alternative(name, keys):
    settings = tools
    for key in name.split("."):
        if not isinstance(settings, dict):
            return True
        settings = settings.get(key, {})
    return not isinstance(settings, dict) or active(settings, keys)
if ("dynamic" in project or "optional-dependencies" in project or
    "dependency-groups" in doc or
    any(alternative(name, keys) for name, keys in resolver_keys.items())):
    sys.exit(2)
# Read only structured environment options, never run commands or
# evaluate substitutions. Hatch overrides can use strings or arrays.
source_vars = {prefix + key for prefix in ("PIP_", "UV_") for key in (
    "INDEX", "DEFAULT_INDEX", "INDEX_URL", "EXTRA_INDEX_URL", "NO_INDEX", "FIND_LINKS",
    "CONSTRAINT", "BUILD_CONSTRAINT", "OVERRIDE", "REQUIREMENT", "CONFIG_FILE")}
source_name = re.compile(r"\b(?:" + "|".join(source_vars) + r")\b", re.I)
index_flag = re.compile(r"""(?:^|[\s'"])(?:--(?:index(?:-url)?|default-index|extra-index-url|find-links|no-index|requirement|constraint|editable)\b|-[ifrec])""")
def legacy_source(text):
    if not isinstance(text, str):
        return True
    ini = configparser.ConfigParser(interpolation=None)
    try:
        ini.read_string("[DEFAULT]\n" + text)
    except configparser.Error:
        return True
    return any(configured_source(dict(ini[section]), tox=True) for section in ini)
def configured_source(value, environment=False, installer=False, tox=False):
    if isinstance(value, list):
        return any(configured_source(item, environment, installer, tox) for item in value)
    if isinstance(value, str):
        return (environment and source_name.search(value)) or (installer and index_flag.search(value))
    if not isinstance(value, dict):
        return False
    for key, item in value.items():
        if environment and key.upper() in source_vars:
            return True
        option = key.lower().replace("-", "_")
        if option == "legacy_tox_ini":
            if legacy_source(item):
                return True
            continue
        if tox and option in {"deps", "constraints"} and item:
            return True
        variables = option in {"env_vars", "set_env", "setenv", "environment", "pytest_env"} or (option == "env" and not tox)
        install = option in {"install_command", "pip_args"}
        if configured_source(item, environment or variables, installer or install, tox or option == "tox"):
            return True
    return False
if configured_source(tools):
    sys.exit(2)
def hatch_dependencies(table):
    if not isinstance(table, dict):
        return True
    if active(table, {"dependencies", "extra-dependencies", "features", "dependency-groups"}):
        return True
    overrides = table.get("overrides", {})
    if not isinstance(overrides, dict):
        return True
    return any(not isinstance(matrix, dict) or any(hatch_dependencies(options) for options in matrix.values())
               for matrix in overrides.values())
envs = tools.get("hatch", {}).get("envs", {})
if not isinstance(envs, dict) or any(hatch_dependencies(env) for env in envs.values()):
    sys.exit(2)
pins = project.get("dependencies")
if not isinstance(pins, list) or not all(isinstance(pin, str) for pin in pins):
    sys.exit(2)
print(json.dumps(pins))
`;
const PIN = /^[ \t]*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)[ \t]*==[ \t]*(\d+(?:\.\d+)*)[ \t]*$/u;
const canonical = name => name.toLowerCase().replace(/[-_.]+/gu, '-');
export const ok = result => result.outcome === 'PASS' && result.exitCode === 0 && !result.termination;
export const bad = (reason, detail) => ({ reason, detail });
const invalid = bad('unsupported-manifest', 'requires static project.dependencies with unique numeric == pins and no alternate dependency sources');
export const timedOut = bad('timeout', 'Python dependency check timed out');
const parserMissing = bad('python-missing', 'Python 3.11+ with tomllib is required');

function pinsFrom(output) {
  let rows;
  try { rows = JSON.parse(output); } catch { return invalid; }
  if (!Array.isArray(rows) || rows.length > 128) return invalid;
  const pins = new Map();
  for (const row of rows) {
    const match = typeof row === 'string' && PIN.exec(row);
    if (!match || pins.has(canonical(match[1]))) return invalid;
    pins.set(canonical(match[1]), match[2].replace(/\b0+(?=\d)/gu, ''));
  }
  return { pins: [...pins].map(([name, version]) => name + '==' + version).sort() };
}

// Keep host tool directories, excluding relative paths, checkout-local
// commands and links back into a checkout. Use a fresh HOME for each process.
export async function pythonRunner(repositories, environment, configuration, runCheck) {
  const roots = await Promise.all(repositories.map(repo => realpath(repo.path)));
  const outside = path => !roots.some(root => path === root || path.startsWith(root + sep));
  const paths = [];
  for (const dir of environment.PATH.split(delimiter).filter(isAbsolute)) {
    const resolved = await realpath(dir).catch(() => null);
    if (!resolved || !outside(resolved) || !outside(dir)) continue;
    const tools = await Promise.all(['python3', 'pip-audit'].map(tool => realpath(join(dir, tool)).catch(() => null)));
    if (tools.every(tool => !tool || outside(tool))) paths.push(resolved);
  }
  return (command, args, input) => withScratch({ purpose: 'python-audit' }, async scratch => {
    const cwd = await realpath(scratch.path);
    requireThat(outside(cwd), 'Python audit scratch must be outside the checkout');
    const env = { PATH: paths.join(delimiter), HOME: cwd, PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1', PYTHONSAFEPATH: '1' };
    const audit = command === 'pip-audit' && input !== undefined;
    if (audit) await writeFile(join(cwd, 'pins.txt'), input.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    return runCheck({ command, args, timeoutMs: audit ? 120000 : 15000 }, configuration, cwd, env,
      command === 'python3' ? { input } : {});
  });
}

async function readPins(reader, entry, run) {
  if (!entry) return { pins: [], oid: null };
  if (entry.entryKind) return bad('input-preparation', 'pyproject.toml must be a regular file');
  const chunks = [];
  let size = 0;
  await reader.read(entry.oid, bytes => {
    size += bytes.length;
    if (size <= 256 * 1024) chunks.push(Buffer.from(bytes));
  });
  if (size > 256 * 1024) return bad('input-preparation', 'pyproject.toml exceeds 256 KiB');
  const parsed = await run('python3', ['-I', '-S', '-B', '-c', PARSE], Buffer.concat(chunks));
  if (parsed.termination?.kind === 'timeout') return timedOut;
  if (parsed.termination?.code === 'ENOENT' || parsed.exitCode === 3) return parserMissing;
  if (parsed.exitCode === 2) return invalid;
  if (!ok(parsed)) return bad('input-preparation', 'isolated Python parser failed');
  return { oid: entry.oid, ...pinsFrom(parsed.stdout) };
}

export async function planPython(plan, reader, { repository, path, base, head }, run) {
  const manifest = repository + '/' + path, item = { repository, manifest, ecosystem: 'python' };
  if (!head) { plan.skipped.push({ ...item, rule: 'deleted' }); return; }
  for (const [side, entry] of [['base', base], ['head', head]]) {
    const result = await readPins(reader, entry, run).catch(() => bad('input-preparation', 'could not prepare Python input'));
    if (result.reason) {
      if (result.reason === 'unsupported-manifest') plan.unsupported.push({ repository, path, ecosystem: 'python' });
      plan.unavailable.push({ repository, manifest, ecosystem: 'python', side, reason: result.reason, detail: manifest + ' ' + side + ': ' + result.detail });
      return;
    }
    item[side] = result;
  }
  if (!item.base.pins.length && !item.head.pins.length) {
    plan.skipped.push({ repository, manifest, ecosystem: 'python', rule: 'dependency-free' });
    return;
  }
  plan.python.push(item);
}

export function pythonInputs(item) {
  return { manifest: item.manifest, repository: item.repository, newOnBranch: !item.base.oid,
    base: identity(item.base.pins), head: identity(item.head.pins) };
}
export function pythonCoverage(item) {
  return { ...pythonInputs(item), ecosystem: 'python', baseOid: item.base.oid, headOid: item.head.oid,
    baseCount: item.base.pins.length, headCount: item.head.pins.length };
}
