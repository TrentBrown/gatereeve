import { identity } from './contracts.js';
import { PARSE } from './python-project.js';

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
  if (parsed.exitCode === 4) return bad('unsupported-manifest', 'nonempty tox deps or constraints are unsupported, including test tools');
  if (parsed.exitCode === 5) return bad('unsupported-manifest', 'tox index settings and custom install commands are unsupported');
  if (parsed.exitCode === 6) return bad('unsupported-manifest', 'Hatch environment dependencies, groups and features are unsupported, including test tools');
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
