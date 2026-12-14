import { realpath, writeFile } from 'node:fs/promises';
import { delimiter, isAbsolute, join, sep } from 'node:path';
import { identity, requireThat } from './contracts.js';
import { withScratch } from '../../storage/scratch.js';

// Only tomllib ever sees repository bytes. Never hand pyproject.toml, a
// user-supplied requirements line or an index option to the audit process.
const PARSE = String.raw`
import json, sys
try:
    import tomllib
except ImportError:
    sys.exit(3)
doc = tomllib.load(sys.stdin.buffer)
project = doc.get("project")
tools = doc.get("tool", {})
if not isinstance(project, dict) or not isinstance(tools, dict):
    sys.exit(2)
if ("dynamic" in project or "optional-dependencies" in project or
    "dependency-groups" in doc or set(tools) - {"setuptools"} or
    not isinstance(tools.get("setuptools", {}), dict) or
    set(tools.get("setuptools", {})) - {"package-data"}):
    sys.exit(2)
print(json.dumps(project["dependencies"]))
`;
const PIN = /^[ \t]*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)[ \t]*==[ \t]*((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))*)[ \t]*$/u;
const canonical = name => name.toLowerCase().replace(/[-_.]+/gu, '-');
export const ok = result => result.outcome === 'PASS' && result.exitCode === 0 && !result.termination;
export const bad = (reason, detail) => ({ reason, detail });
const invalid = bad('unsupported-manifest', 'requires static project.dependencies with unique numeric == pins only');
export const timedOut = bad('timeout', 'Python dependency check timed out');
const parserMissing = bad('python-missing', 'Python 3.11+ with tomllib is required');

function pinsFrom(output) {
  let rows;
  try { rows = JSON.parse(output); } catch { return invalid; }
  if (!Array.isArray(rows) || rows.length > 128) return invalid;
  const pins = new Map();
  for (const row of rows) {
    const match = typeof row === 'string' && row.length <= 256 && PIN.exec(row);
    if (!match || pins.has(canonical(match[1]))) return invalid;
    pins.set(canonical(match[1]), match[2]);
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
  if (!ok(parsed)) return invalid;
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
