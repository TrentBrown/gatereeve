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
const FLAGS = ['--strict', '--disable-pip', '--no-deps', '--format', 'json', '--desc', 'off', '--aliases', 'off',
  '--vulnerability-service', 'pypi', '--progress-spinner', 'off', '-r', 'pins.txt'];
const PIN = /^[ \t]*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)[ \t]*==[ \t]*((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))*)[ \t]*$/u;
const canonical = name => name.toLowerCase().replace(/[-_.]+/gu, '-');
const ok = result => result.outcome === 'PASS' && result.exitCode === 0 && !result.termination;
const bad = (reason, detail) => ({ reason, detail });
const invalid = bad('unsupported-manifest', 'requires static project.dependencies with unique numeric == pins only');
const malformed = bad('malformed-response', 'pip-audit returned incomplete or inconsistent evidence');
const timedOut = bad('timeout', 'Python dependency check timed out');
const missing = bad('pip-audit-missing', 'pip-audit is missing from the trusted PATH');
const failed = bad('pip-audit-failed', 'pip-audit did not complete successfully');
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

function receipt(result, args, now, startedAt) {
  return { command: 'pip-audit', args, startedAt, completedAt: new Date(now()).toISOString(),
    exitCode: result.exitCode, outcome: result.outcome, termination: result.termination?.kind ?? null };
}
export async function probePython(run, now) {
  const args = ['--version'], start = new Date(now()).toISOString();
  const result = await run('pip-audit', args).catch(() => ({ outcome: 'UNAVAILABLE', exitCode: null }));
  const probe = receipt(result, args, now, start);
  const version = ok(result) && typeof result.stdout === 'string' && /^pip-audit (\d+\.\d+\.\d+)$/u.exec(result.stdout.trim())?.[1];
  if (!version) return { probe, error: result.termination?.code === 'ENOENT' ? missing
    : probe.termination === 'timeout' ? timedOut : ok(result) ? malformed : failed };
  return { probe, version };
}

const ADVISORY = /^(?:PYSEC-\d{4}-\d+|CVE-\d{4}-\d+|GHSA-[\da-z]{4}-[\da-z]{4}-[\da-z]{4})$/u;
const release = value => typeof value === 'string' && value.length <= 64
  && /^(?:\d+!)?\d+(?:\.\d+)*(?:(?:a|b|rc)\d+)?(?:\.post\d+)?(?:\.dev\d+)?$/u.test(value);
const shape = (row, keys) => row && typeof row === 'object' && !Array.isArray(row)
  && Object.keys(row).length === keys.length && keys.every(key => Object.hasOwn(row, key));

function collect(dep, pending, findings) {
  if (!shape(dep, ['name', 'version', 'vulns']) || typeof dep.name !== 'string' || typeof dep.version !== 'string'
      || !Array.isArray(dep.vulns) || !pending.delete(dep.name + '==' + dep.version)) return false;
  const seen = new Set();
  for (const vuln of dep.vulns) {
    if (!shape(vuln, ['id', 'fix_versions']) || typeof vuln.id !== 'string' || !ADVISORY.test(vuln.id)
        || seen.has(vuln.id) || !Array.isArray(vuln.fix_versions) || !vuln.fix_versions.every(release)) return false;
    seen.add(vuln.id);
    findings.push({ vulnId: vuln.id, package: dep.name, version: dep.version, severity: 'unknown', fixedIn: vuln.fix_versions.slice(0, 32),
      direct: true, dev: false, title: null, cvss: null, branchIgnore: null });
  }
  return true;
}

// The PyPI service has no reliable severity. All newly introduced IDs
// block. No descriptions, diagnostics or arbitrary scanner fields survive.
const findingsExit = result => result.exitCode === 1 && result.outcome === 'FAIL' && result.termination?.kind === 'exit'
  && result.termination.reason === 'Process exited with code 1';

function parseAudit(stdout) {
  // The fixed format contains ASCII identifiers and versions. Round-trip to reject duplicate keys.
  let data;
  try {
    data = JSON.parse(stdout);
    if (JSON.stringify(data) !== stdout.replace(/[ \r\n\t]/gu, '')) return null;
  } catch { return null; }
  if (!shape(data, ['dependencies', 'fixes']) || !Array.isArray(data.dependencies) || !Array.isArray(data.fixes)
      || data.fixes.length) return null;
  return data.dependencies;
}

export function auditFindings(result, pins) {
  if (result.termination?.kind === 'timeout') return timedOut;
  if (result.termination?.code === 'ENOENT') return missing;
  if (!ok(result) && !findingsExit(result)) return failed;
  const dependencies = parseAudit(result.stdout);
  const pending = new Set(pins), findings = [];
  if (!dependencies?.every(dep => collect(dep, pending, findings)) || pending.size
      || Boolean(findings.length) !== findingsExit(result)) return malformed;
  return { findings };
}

export function pythonInputs(item) {
  return { manifest: item.manifest, repository: item.repository, newOnBranch: !item.base.oid,
    base: identity(item.base.pins), head: identity(item.head.pins) };
}
export function pythonCoverage(item) {
  return { ...pythonInputs(item), ecosystem: 'python', baseOid: item.base.oid, headOid: item.head.oid,
    baseCount: item.base.pins.length, headCount: item.head.pins.length };
}

export async function auditPython(plan, run, now, evidence, { scans, failures }) {
  for (const manifest of plan.python) {
    const { repository, manifest: path } = manifest;
    const scan = { manifest };
    for (const side of ['head', 'base']) {
      const pins = manifest[side].pins;
      if (!pins.length) { scan[side] = { findings: [] }; continue; }
      if (side === 'base' && identity(pins) === identity(manifest.head.pins)) { scan.base = scan.head; continue; }
      const start = new Date(now()).toISOString();
      const result = await run('pip-audit', FLAGS, pins).catch(() => ({ outcome: 'UNAVAILABLE', exitCode: null }));
      const parsed = auditFindings(result, pins);
      evidence.receipts.push({ ...receipt(result, FLAGS, now, start), repository, manifest: path, side, input: identity(pins),
        version: evidence.version, findings: parsed.findings ?? null });
      if (parsed.reason) {
        failures.push({ repository, manifest: path, side, reason: parsed.reason, detail: path + ' ' + side + ': ' + parsed.detail });
      } else scan[side] = parsed;
    }
    if (scan.head && scan.base) scans.push(scan);
  }
}

export function checkPythonProof(records, evidence, scans) {
  const python = records.filter(item => item.ecosystem === 'python');
  if (!python.length) return;
  checkPythonProbe(evidence);
  const receipts = [...evidence.receipts];
  for (const item of python) {
    const scan = scans.find(row => row.manifest === item.manifest);
    for (const side of ['head', 'base']) {
      const findings = scan?.[side]?.findings;
      requireThat(Array.isArray(findings), 'Missing Python scan side');
      if (!item[side + 'Count']) {
        requireThat(!findings.length && item[side] === identity([]), 'Unexpected empty Python input');
      } else if (side === 'base' && item.base === item.head) {
        requireThat(identity(findings) === identity(scan.head.findings), 'Equal Python pins require equal evidence');
      } else {
        const row = receipts.shift();
        checkReceipt(row, item, side, findings, evidence.version);
      }
    }
  }
  requireThat(!receipts.length, 'Unexpected pip-audit receipts');
}

function checkReceipt(row, item, side, findings, version) {
  requireThat(row?.manifest === item.manifest && row.repository === item.repository && row.side === side && row.input === item[side]
    && row.command === 'pip-audit' && identity(row.args) === identity(FLAGS) && row.version === version
    && identity(row.findings) === identity(findings) && (findings.length
      ? row.exitCode === 1 && row.outcome === 'FAIL' && row.termination === 'exit' : ok(row)), 'Python audit receipt does not match the target');
}

export function checkPythonProbe(evidence) {
  requireThat(evidence?.version && evidence.probe?.command === 'pip-audit' && ok(evidence.probe)
    && identity(evidence.probe.args) === identity(['--version']), 'Missing pip-audit version probe');
}
