import { auditPython, checkPythonProbe, checkPythonProof, probePython, pythonRunner } from './python-audit.js';
import { planPython, pythonCoverage, pythonInputs } from './python-pins.js';
import { mkdir, open, realpath, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { checkNpmCounterpart } from './bun-migration.js';
import { BUN_CONVERTER, convertBun, declarations } from './bun-lock.js';
import { decode } from './bun-json.js';
import { digest, identity, requireThat } from './contracts.js';
import { withObjects } from './git-source.js';
import { assertClean, git } from './evidence.js';
import { withScratch } from '../../storage/scratch.js';
import { runnerDiagnostics } from './diagnostics.js';

// Dependency scan gate (design "The dependency-scan gate"; spec AC2-AC6).
// GateReeve decides what to scan, compares base and head and owns the verdict.
// vulnicide (`vulnicide deps gate --json`, schemaVersion 1) is the only part
// that knows about Snyk. The pure functions below never run a process; the
// executor at the end runs vulnicide through the injected runner.
export const DEPENDENCY_SCAN_POLICY = 'dependency-scan/3';
// Content-equivalent commits may reuse observations, but the result and
// waiver belong to this exact repository revision and scanner policy.
export const dependencyScope = candidate => identity({ policy: DEPENDENCY_SCAN_POLICY,
  revisions: candidate.repositories.map(({ alias, base, head }) => ({ alias, base, head })) });
export const DEPENDENCY_SCAN_GATE = 'dependency-scan';
// Read from the candidate's pinned BASE, like `.gatereeve/tripwires.json`, so a
// branch cannot opt itself out or narrow its own scan.
export const DECLARATION_PATH = '.gatereeve/dependency-scan.json';
// A fresh scan may be reused for this long when every reuse-key input is identical.
export const REUSE_MS = 24 * 60 * 60 * 1000;
export const MIN_VULNICIDE = '1.3.0';
// The fixed check identity. Manifests, SHAs and paths travel only in stdin.
export const CHECK = Object.freeze({ command: 'vulnicide', args: Object.freeze(['deps', 'gate', '--json']) });
// vulnicide's default per-target timeout. The fixed args never override it, so
// the runner allows every target its full time plus a margin.
export const TARGET_TIMEOUT_MS = 600000;
export const TIMEOUT_MARGIN_MS = 60000;
export const PROBE_TIMEOUT_MS = 60000;
// The fixed built-in runner configuration. It is the configuration identity of
// every dependency-scan result; callers may not supply checks. SNYK_TOKEN reaches
// vulnicide only when it is set; HOME (Snyk's `snyk auth` config) is always inherited.
export const DEPENDENCY_SCAN_CONFIGURATION = Object.freeze({ builtIn: DEPENDENCY_SCAN_POLICY,
  environment: Object.freeze({ inherit: Object.freeze(['SNYK_TOKEN']) }) });
// Lockfile preference when a directory has more than one (npm's own order first).
export const LOCKFILES = Object.freeze(['npm-shrinkwrap.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);
// These source names must never be sent as scanner lockfile names.
const SOURCE_LOCKS = [...LOCKFILES, 'bun.lock', 'bun.lockb'];
const isBun = lock => lock?.name === 'bun.lock';
export const DEPENDENCY_FIELDS = Object.freeze(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies',
  'overrides', 'resolutions', 'workspaces']);
// Recognized manifests of ecosystems this version cannot scan (design item 3).
export const UNSUPPORTED_MANIFESTS = Object.freeze([
  ['maven', /^pom\.xml$/u],
  ['gradle', /^build\.gradle(?:\.kts)?$|^settings\.gradle(?:\.kts)?$|^gradle\.lockfile$/u],
  ['python', /^requirements[^/]*\.txt$|^poetry\.lock$|^Pipfile(?:\.lock)?$|^setup\.py$|^setup\.cfg$|^uv\.lock$/u],
  ['go', /^go\.mod$|^go\.sum$/u],
  ['cargo', /^Cargo\.toml$|^Cargo\.lock$/u],
  ['ruby', /^Gemfile(?:\.lock)?$|^[^/]+\.gemspec$/u],
  ['php', /^composer\.json$|^composer\.lock$/u],
  ['dotnet', /^packages\.config$|^[^/]+\.csproj$|^packages\.lock\.json$|^paket\.dependencies$/u],
  ['swift', /^Package\.swift$|^Package\.resolved$|^Podfile(?:\.lock)?$|^Cartfile(?:\.resolved)?$/u],
  ['elixir', /^mix\.exs$|^mix\.lock$/u],
  ['dart', /^pubspec\.yaml$|^pubspec\.lock$/u],
]);
export const SEVERITY_LEVELS = Object.freeze(['low', 'medium', 'high', 'critical']);
export const BLOCKING_SEVERITIES = Object.freeze(['high', 'critical']);
export const TARGET_UNAVAILABLE_REASONS = Object.freeze(['not-installed', 'not-authenticated', 'quota-exceeded', 'network', 'unsupported', 'scanner-error']);
// Every handled Failure-model cause has its own code (spec AC5, Failure model).
export const SCAN_UNAVAILABLE_REASONS = Object.freeze(['vulnicide-missing', 'vulnicide-outdated', 'malformed-request', 'vulnicide-failed',
  'timeout', 'unknown-schema', 'malformed-response', 'target-unavailable', 'malformed-declaration', 'missing-lockfile',
  'unsupported-manifest', 'python-missing', 'pip-audit-missing', 'pip-audit-failed', 'input-preparation', 'result-reading']);
const PACKAGE_JSON_LIMIT = 8 * 1024 * 1024;
const DECLARATION_LIMIT = 64 * 1024;

export class ScanUnavailable extends Error {
  constructor(reason, message, details = {}) {
    super(message);
    requireThat(SCAN_UNAVAILABLE_REASONS.includes(reason), `Unknown dependency-scan unavailable reason: ${reason}`);
    this.scanReason = reason; this.details = details;
  }
}
const unavailable = (reason, detail, details = {}) => ({ reason, detail, ...details });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// --- Declaration -----------------------------------------------------------

export const DEFAULT_DECLARATION = Object.freeze({ scanner: 'snyk', devDependencies: true, reason: null });
// `{"scanner":"snyk"|"none","devDependencies":true|false,"reason":"..."}`. A
// non-default value needs a reason. Anything else is malformed (UNAVAILABLE).
export function parseDeclaration(bytes) {
  let value;
  try { value = JSON.parse(Buffer.from(bytes).toString('utf8')); }
  catch { throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} is not valid JSON`); }
  if (!plain(value)) throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} must be a JSON object`);
  // Unknown keys are rejected, never ignored: a misspelt field (for example
  // "devDependecies") must not silently fall back to the default.
  const unknown = Object.keys(value).filter(key => !['scanner', 'devDependencies', 'reason'].includes(key));
  if (unknown.length) throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} has unknown fields: ${unknown.join(', ')}`);
  // Only an absent field takes its default. An explicit null or a wrong type is malformed.
  const present = key => Object.hasOwn(value, key);
  const scanner = present('scanner') ? value.scanner : 'snyk', devDependencies = present('devDependencies') ? value.devDependencies : true;
  if (!['snyk', 'none'].includes(scanner)) throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} scanner must be "snyk" or "none"`);
  if (typeof devDependencies !== 'boolean') throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} devDependencies must be true or false`);
  if (present('reason') && (typeof value.reason !== 'string' || !value.reason.trim()))
    throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} reason must be a non-empty string`);
  const reason = present('reason') ? value.reason.trim() : null;
  if ((scanner !== 'snyk' || devDependencies !== true) && !reason)
    throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} needs a reason for a non-default value`);
  return { scanner, devDependencies, reason };
}

// --- Planning --------------------------------------------------------------

const within = (dir, name) => dir ? `${dir}/${name}` : name;
export const manifestPath = (alias, dir) => `${alias}/${within(dir, 'package.json')}`;
export function dependencyFields(manifest) {
  return Object.fromEntries(DEPENDENCY_FIELDS.filter(field => manifest[field] !== undefined).map(field => [field, manifest[field]]));
}
// A field declares something unless it is empty ({} or []).
export function declaresDependencies(fields) {
  return Object.values(fields).some(value => plain(value) ? Object.keys(value).length > 0 : Array.isArray(value) ? value.length > 0 : value !== null);
}
export function unsupportedEcosystem(path) {
  const name = posix.basename(path);
  return UNSUPPORTED_MANIFESTS.find(([, pattern]) => pattern.test(name))?.[0] ?? null;
}
const lockfileIn = (files, dir) => {
  for (const name of SOURCE_LOCKS) { const entry = files.get(within(dir, name)); if (entry) return { name, entry }; }
  return null;
};
async function readBlob(reader, oid, limit, label) {
  const chunks = []; let size = 0;
  await reader.read(oid, bytes => { size += bytes.length; if (size <= limit) chunks.push(Buffer.from(bytes)); });
  if (size > limit) throw new ScanUnavailable('input-preparation', `${label} exceeds ${limit} bytes`);
  return Buffer.concat(chunks);
}
const parseJson = bytes => { try { const value = JSON.parse(bytes.toString('utf8')); return plain(value) ? value : null; } catch { return null; } };

async function readPackage(reader, entry, manifest, bun, side) {
  const bytes = await readBlob(reader, entry.oid, PACKAGE_JSON_LIMIT, manifest);
  if (!bun) return parseJson(bytes);
  try { return decode(bytes, false); }
  catch (error) { throw new ScanUnavailable('input-preparation', manifest + ': ' + side + ' package.json: ' + error.message); }
}

function comparisonFields(manifest, bun) {
  const fields = dependencyFields(manifest);
  if (bun) for (const name of ['peerDependenciesMeta', 'patchedDependencies', 'trustedDependencies', 'catalog', 'catalogs',
    'bundledDependencies', 'bundleDependencies']) if (Object.hasOwn(manifest, name)) fields[name] = manifest[name];
  return fields;
}

async function projection(reader, input) {
  const manifest = await readBlob(reader, input.packageJson, PACKAGE_JSON_LIMIT, 'package.json');
  const lock = await readBlob(reader, input.lockfileOid, PACKAGE_JSON_LIMIT, 'bun.lock');
  return convertBun(manifest, lock);
}

function sourceInput(pkg, lock) {
  return { packageJson: pkg?.oid ?? null, lockfile: lock?.name ?? null, lockfileOid: lock?.entry.oid ?? null };
}

async function checkMigration(reader, side, { lock, json }) {
  if (!['package-lock.json', 'npm-shrinkwrap.json'].includes(lock.name))
    throw new Error(side + ' unsupported Bun lock migration');
  const bytes = await readBlob(reader, lock.entry.oid, PACKAGE_JSON_LIMIT, lock.name);
  try { checkNpmCounterpart(bytes, json); }
  catch (error) { throw new Error(side + ' ' + lock.name + ': ' + error.message); }
}

function validateManifests(sides) {
  for (const [side, { json }] of Object.entries(sides)) {
    if (!json) continue;
    try { declarations(json); }
    catch (error) { throw new Error(side + ' package.json: ' + error.message); }
  }
}

async function bunInputs(reader, sides) {
  validateManifests(sides);
  const proof = {};
  for (const [side, { pkg, lock, formats }] of Object.entries(sides)) {
    if (formats.includes('bun.lockb')) throw new Error(side + ' binary bun.lockb is unsupported');
    if (formats.includes('bun.lock') && formats.length > 1) throw new Error(side + ' mixed Bun lockfiles');
    if (pkg?.entryKind || lock?.entry.entryKind) throw new Error(side + ' inputs must be regular files');
    if (lock && !pkg) throw new Error(side + ' lockfile without package.json');
    const input = sourceInput(pkg, lock);
    if (isBun(lock)) {
      try { input.conversion = { version: BUN_CONVERTER, digest: digest(await projection(reader, input)) }; }
      catch (error) { throw new Error(side + ' bun.lock: ' + error.message); }
    } else if (lock) await checkMigration(reader, side, sides[side]);
    proof[side] = input;
  }
  return proof;
}

// Deterministic for pinned source. Reads only git objects, never the checkout.
// Returns the per-repository declaration, the npm manifests to scan, the skipped
// manifests with the rule that skipped them, unsupported manifests and every
// input-level unavailability (each with its reason).
export async function planDependencyScan(context, candidate, runPython, bunOnly = false) {
  const plan = { policy: DEPENDENCY_SCAN_POLICY, repositories: [], manifests: [], python: [], skipped: [], unsupported: [], unavailable: [] };
  for (const repo of candidate.repositories) {
    const repository = context.repositories.find(item => item.alias === repo.alias);
    requireThat(repository, `Dependency-scan repository is not configured: ${repo.alias}`);
    const base = new Map(repo.baseFiles.map(file => [file.path, file]));
    const head = new Map(repo.files.map(file => [file.path, file]));
    const changed = [...new Set([...base.keys(), ...head.keys()])]
      .filter(path => identity(base.get(path) ?? null) !== identity(head.get(path) ?? null)).sort();
    await withObjects(repository, {}, async reader => {
      const entry = base.get(DECLARATION_PATH);
      const record = { alias: repo.alias, base: repo.base, head: repo.head, declarationOid: entry?.oid ?? null, declaration: null,
        // Visible but ineffective: only the base declaration counts (AC2).
        branchDeclarationChanged: identity(entry ?? null) !== identity(head.get(DECLARATION_PATH) ?? null) };
      plan.repositories.push(record);
      try {
        if (entry?.entryKind) throw new ScanUnavailable('malformed-declaration', `${DECLARATION_PATH} must be a regular file`);
        record.declaration = entry ? parseDeclaration(await readBlob(reader, entry.oid, DECLARATION_LIMIT, DECLARATION_PATH)) : { ...DEFAULT_DECLARATION };
      } catch (error) {
        if (!(error instanceof ScanUnavailable)) throw error;
        plan.unavailable.push(unavailable('malformed-declaration', error.message, { repository: repo.alias, path: DECLARATION_PATH }));
        return;
      }
      if (record.declaration.scanner === 'none') return;
      if (!bunOnly) for (const path of changed) {
        if (posix.basename(path) === 'pyproject.toml') {
          runPython ??= await pythonRunner(context.repositories, process.env, {}, (await import('./execution.js')).runCheckProcess);
          await planPython(plan, reader, { repository: repo.alias, path, base: base.get(path), head: head.get(path) }, runPython);
          continue;
        }
        const ecosystem = unsupportedEcosystem(path);
        if (ecosystem && head.has(path)) {
          plan.unsupported.push({ repository: repo.alias, path, ecosystem });
          plan.unavailable.push(unavailable('unsupported-manifest',
            `${repo.alias}/${path} is an unsupported ${ecosystem} manifest; supported inputs are npm and pinned Python pyproject.toml`,
            { repository: repo.alias, path }));
        }
      }
      const npm = new Set(['package.json', ...SOURCE_LOCKS]);
      const dirs = [...new Set(changed.filter(path => npm.has(posix.basename(path))).map(path => {
        const dir = posix.dirname(path); return dir === '.' ? '' : dir;
      }))].sort();
      for (const dir of dirs) {
        const manifest = manifestPath(repo.alias, dir);
        const skip = rule => plan.skipped.push({ repository: repo.alias, manifest, rule });
        const headPackage = head.get(within(dir, 'package.json')), basePackage = base.get(within(dir, 'package.json'));
        const formats = files => SOURCE_LOCKS.filter(name => files.has(within(dir, name)));
        const before = formats(base), after = formats(head);
        const bun = [...before, ...after].some(name => !LOCKFILES.includes(name));
        if (bunOnly && !bun) continue;
        const changedLock = name => identity(base.get(within(dir, name)) ?? null) !== identity(head.get(within(dir, name)) ?? null);
        if (!headPackage && !after.some(name => !LOCKFILES.includes(name) && changedLock(name))) { skip('deleted'); continue; }
        const headLock = lockfileIn(head, dir), baseLock = lockfileIn(base, dir);
        if (!headPackage) {
          plan.unavailable.push(unavailable('input-preparation', manifest + ': Bun lockfile without package.json', { repository: repo.alias, manifest }));
          continue;
        }
        const headPolicy = head.get(within(dir, '.snyk')) ?? null, basePolicy = base.get(within(dir, '.snyk')) ?? null;
        const special = [headPackage, headLock?.entry, headPolicy, basePolicy].find(item => item?.entryKind);
        if (special && (!bun || headPackage.entryKind)) {
          plan.unavailable.push(unavailable('input-preparation', `${manifest}: a manifest, lockfile or .snyk is a ${special.entryKind}, not a regular file`, { repository: repo.alias, manifest }));
          continue;
        }
        let headJson, baseJson = null;
        try {
          headJson = await readPackage(reader, headPackage, manifest, bun, 'head');
          if (basePackage && !basePackage.entryKind) baseJson = await readPackage(reader, basePackage, manifest, bun, 'base');
        } catch (error) {
          if (!(error instanceof ScanUnavailable)) throw error;
          plan.unavailable.push(unavailable(error.scanReason, error.message, { repository: repo.alias, manifest }));
          continue;
        }
        if (!headJson) { plan.unavailable.push(unavailable('input-preparation', `${manifest} is not a valid JSON object at head`, { repository: repo.alias, manifest })); continue; }
        // An unreadable base reads as unknown: it never lets a rule skip the scan.
        const headFields = comparisonFields(headJson, bun), baseFields = baseJson ? comparisonFields(baseJson, bun) : null;
        const lockChanged = SOURCE_LOCKS.some(changedLock);
        // Not a dependency manifest: no lockfile on either side and no dependency
        // field in either version (GateReeve's own `{"type":"module"}` files).
        if (!headLock && !baseLock && !declaresDependencies(headFields) && (!basePackage || baseFields && !declaresDependencies(baseFields))) { skip('dependency-free'); continue; }
        // A package.json edit outside its dependency fields, lockfile unchanged.
        if (basePackage && baseFields && !lockChanged && identity(baseFields) === identity(headFields)) { skip('dependencies-unchanged'); continue; }
        if (special) {
          plan.unavailable.push(unavailable('input-preparation', manifest + ': nonregular Bun comparison input', { repository: repo.alias, manifest }));
          continue;
        }
        let proof;
        if (bun) {
          try {
            proof = await bunInputs(reader, { base: { pkg: basePackage, lock: baseLock, formats: before, json: baseJson },
              head: { pkg: headPackage, lock: headLock, formats: after, json: headJson } });
          } catch (error) {
            plan.unavailable.push(unavailable('input-preparation', manifest + ': ' + error.message, { repository: repo.alias, manifest }));
            continue;
          }
        }
        if (!headLock) {
          if (declaresDependencies(headFields)) plan.unavailable.push(unavailable('missing-lockfile',
            `${manifest} declares dependencies but has no lockfile at head (${[...LOCKFILES, 'bun.lock'].join(', ')}); resolved versions are unknown`, { repository: repo.alias, manifest }));
          else skip('no-dependencies-at-head');
          continue;
        }
        const usableBase = basePackage && !basePackage.entryKind && baseLock && !baseLock.entry.entryKind;
        // A base package.json that can't be scanned is compared as an empty base
        // (stricter, never weaker), but it is not new on the branch.
        const baseUnscannable = !basePackage || usableBase ? null : !baseLock ? 'no-lockfile' : 'not-regular-file';
        plan.manifests.push({ repository: repo.alias, dir, manifest, includeDev: record.declaration.devDependencies,
          // A manifest new on the branch (or with no base lockfile) has an empty base: one test.
          base: usableBase ? sourceInput(basePackage, baseLock) : null, baseUnscannable,
          head: sourceInput(headPackage, headLock), ...(proof ? { bun: proof } : {}),
          basePolicy: basePolicy?.oid ?? null, headPolicy: headPolicy?.oid ?? null });
      }
    });
  }
  return plan;
}
// No manifest of any recognized ecosystem touched, and nothing unavailable.
export function planApplicability(plan) {
  if (plan.manifests.length || plan.python.length || plan.unavailable.length) return null;
  const declined = plan.repositories.filter(item => item.declaration?.scanner === 'none');
  return declined.length && declined.length === plan.repositories.length ? 'declined-by-repository' : 'no-dependency-change';
}

// --- Contract (schemaVersion 1) ---------------------------------------------

export const targetKey = (manifest, side) => `${manifest}#${side}`;
export function buildRequest({ includeDev, policyPath, annotatePolicyPath, remoteRepoUrl, targets }) {
  requireThat(typeof includeDev === 'boolean', 'Dependency-scan includeDev must be a boolean');
  for (const [name, value] of Object.entries({ policyPath, annotatePolicyPath })) requireThat(value === null || typeof value === 'string' && posix.isAbsolute(value) || typeof value === 'string' && /^[A-Za-z]:[\\/]/u.test(value),
    `Dependency-scan ${name} must be an absolute path or null`);
  requireThat(remoteRepoUrl === null || typeof remoteRepoUrl === 'string' && remoteRepoUrl.length > 0, 'Dependency-scan remoteRepoUrl must be a string or null');
  requireThat(Array.isArray(targets) && new Set(targets.map(item => item.key)).size === targets.length, 'Dependency-scan targets must have distinct keys');
  return { schemaVersion: 1, includeDev, policyPath, annotatePolicyPath, remoteRepoUrl,
    targets: targets.map(({ key, dir, lockfile }) => {
      requireThat(typeof key === 'string' && key.length > 0, 'Dependency-scan target key is required');
      requireThat(typeof dir === 'string' && posix.isAbsolute(dir), 'Dependency-scan target dir must be absolute');
      requireThat(LOCKFILES.includes(lockfile), 'Dependency-scan lockfile must be a bare supported lockfile name');
      return { key, dir, lockfile };
    }) };
}
const malformed = message => new ScanUnavailable('malformed-response', `vulnicide response is not a valid schemaVersion 1 response: ${message}`);
const nonEmpty = value => typeof value === 'string' && value.length > 0;
const stringOrNull = value => value === null || typeof value === 'string';
// Validate a parsed response against the request it answers. Every field the
// contract defines is pinned to its type; a violation is malformed output
// (UNAVAILABLE), never a silent default. Fields the contract doesn't define are
// ignored, never interpreted (a breaking change needs a new schemaVersion).
export function validateResponse(value, request) {
  if (!plain(value)) throw malformed('not a JSON object');
  if (value.schemaVersion !== 1) throw new ScanUnavailable('unknown-schema', `vulnicide answered with schemaVersion ${JSON.stringify(value.schemaVersion ?? null)}; this GateReeve understands schemaVersion 1`);
  if (!plain(value.tool) || !nonEmpty(value.tool.name) || !nonEmpty(value.tool.version)) throw malformed('tool needs a name and version');
  // vulnicide reports a null scanner version when Snyk can't be started; its targets then say why.
  if (!plain(value.scanner) || !nonEmpty(value.scanner.name) || !(value.scanner.version === null || nonEmpty(value.scanner.version))) throw malformed('scanner needs a name and a version or null');
  if (!Array.isArray(value.targets)) throw malformed('targets must be an array');
  if (!value.targets.every(target => plain(target) && nonEmpty(target.key))) throw malformed('every target must be an object with a key');
  const expected = request.targets.map(item => item.key), keys = value.targets.map(item => item.key);
  if (keys.length !== expected.length || new Set(keys).size !== keys.length || !expected.every(key => keys.includes(key))) throw malformed('targets do not match the request one to one');
  const targets = value.targets.map(target => {
    const where = `target ${target.key}`;
    if (!['ok', 'unavailable'].includes(target.status)) throw malformed(`${where} has an unknown status`);
    if (![0, 1].includes(target.testsConsumed)) throw malformed(`${where} testsConsumed must be 0 or 1`);
    if (![true, false, null].includes(target.isPrivate)) throw malformed(`${where} isPrivate must be a boolean or null`);
    if (!Array.isArray(target.findings)) throw malformed(`${where} findings must be an array`);
    const base = { key: target.key, status: target.status, testsConsumed: target.testsConsumed, isPrivate: target.isPrivate };
    if (target.status === 'unavailable') {
      if (!plain(target.unavailable) || !TARGET_UNAVAILABLE_REASONS.includes(target.unavailable.reason) || typeof target.unavailable.detail !== 'string')
        throw malformed(`${where} unavailable needs a known reason and a detail`);
      if (target.findings.length) throw malformed(`${where} is unavailable but reports findings`);
      return { ...base, unavailable: { reason: target.unavailable.reason, detail: target.unavailable.detail.slice(0, 2048) }, findings: [] };
    }
    if (target.unavailable !== null) throw malformed(`${where} is ok, so unavailable must be null`);
    // ok means snyk exited 0 or 1, which always consumes exactly one test.
    if (target.testsConsumed !== 1) throw malformed(`${where} is ok, so testsConsumed must be 1`);
    const seen = new Set();
    return { ...base, unavailable: null, findings: target.findings.map((finding, index) => {
      const at = `${where} finding ${index}`;
      if (!plain(finding)) throw malformed(`${at} is not an object`);
      for (const field of ['vulnId', 'package', 'version']) if (!nonEmpty(finding[field])) throw malformed(`${at} ${field} must be a non-empty string`);
      if (!SEVERITY_LEVELS.includes(finding.severity)) throw malformed(`${at} severity must be one of ${SEVERITY_LEVELS.join(', ')}`);
      for (const field of ['dev', 'direct']) if (typeof finding[field] !== 'boolean') throw malformed(`${at} ${field} must be a boolean`);
      // dev = includeDev and every path is dev-only, so it can't be true without includeDev.
      if (finding.dev && !request.includeDev) throw malformed(`${at} is dev but the request excluded dev dependencies`);
      // One finding per (vulnId, package, version).
      const identityKey = JSON.stringify([finding.vulnId, finding.package, finding.version]);
      if (seen.has(identityKey)) throw malformed(`${at} repeats ${finding.vulnId} in ${finding.package}@${finding.version}`);
      seen.add(identityKey);
      if (!stringOrNull(finding.title)) throw malformed(`${at} title must be a string or null`);
      if (!(finding.cvss === null || typeof finding.cvss === 'number' && Number.isFinite(finding.cvss))) throw malformed(`${at} cvss must be a number or null`);
      if (!Array.isArray(finding.fixedIn) || !finding.fixedIn.every(item => typeof item === 'string')) throw malformed(`${at} fixedIn must be an array of strings`);
      if (!Array.isArray(finding.paths) || !finding.paths.every(path => Array.isArray(path) && path.every(step => typeof step === 'string'))) throw malformed(`${at} paths must be arrays of strings`);
      if (!Array.isArray(finding.upgradeAdvice)) throw malformed(`${at} upgradeAdvice must be an array`);
      const ignore = finding.branchIgnore;
      if (!(ignore === null || plain(ignore) && stringOrNull(ignore.reason) && stringOrNull(ignore.expires) && nonEmpty(ignore.path)))
        throw malformed(`${at} branchIgnore must be null or {reason, expires, path}`);
      return { vulnId: finding.vulnId, package: finding.package, version: finding.version, severity: finding.severity,
        title: finding.title === null ? null : finding.title.slice(0, 512), dev: finding.dev, direct: finding.direct, cvss: finding.cvss,
        fixedIn: finding.fixedIn.slice(0, 32),
        branchIgnore: ignore ? { reason: ignore.reason === null ? null : ignore.reason.slice(0, 2048), expires: ignore.expires } : null };
    }) };
  });
  return { tool: { name: value.tool.name, version: value.tool.version }, scanner: { name: value.scanner.name, version: value.scanner.version }, targets };
}
// Strict numeric x.y.z comparison; a prerelease of the minimum is older.
export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.exec(String(text ?? '').trim());
  return match ? { parts: match.slice(1, 4).map(Number), prerelease: Boolean(match[4]) } : null;
}
export function supportedVersion(text, minimum = MIN_VULNICIDE) {
  const version = parseVersion(text), floor = parseVersion(minimum);
  if (!version) return false;
  for (let index = 0; index < 3; index++) if (version.parts[index] !== floor.parts[index]) return version.parts[index] > floor.parts[index];
  return !version.prerelease;
}

// --- Verdict -----------------------------------------------------------------

const pairKey = finding => `${finding.vulnId}\u0000${finding.package}`;
export const findingId = (manifest, vulnId, packageName) => `dependency-scan:${manifest}:${vulnId}:${packageName}`;
const rank = severity => SEVERITY_LEVELS.indexOf(severity);
// Group a side's findings by (vulnId, package), keeping every version and the worst severity.
function grouped(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const key = pairKey(finding), group = groups.get(key);
    if (!group) { groups.set(key, { ...finding, versions: [finding.version], ignoredVersions: finding.branchIgnore ? [finding.version] : [] }); continue; }
    if (!group.versions.includes(finding.version)) group.versions.push(finding.version);
    if (finding.branchIgnore && !group.ignoredVersions.includes(finding.version)) group.ignoredVersions.push(finding.version);
    if (rank(finding.severity) > rank(group.severity)) Object.assign(group, { severity: finding.severity, title: finding.title, cvss: finding.cvss });
    group.branchIgnore ??= finding.branchIgnore;
    group.fixedIn = [...new Set([...group.fixedIn, ...finding.fixedIn])];
    group.direct = group.direct || finding.direct;
  }
  for (const group of groups.values()) { group.versions.sort(); group.ignoredVersions.sort(); }
  return groups;
}
// scans: [{ manifest (plan entry), base: validated target | null, head: validated target }]
// The blocking rule (AC4): a high or critical head finding whose (vulnId,
// package) is absent from the base scan of the same manifest. Base high and
// critical findings are pre-existing (present or fixed) and never block. A head
// `.snyk` ignore never clears a finding; it is shown as a branch suppression.
export function decide(plan, scans, failures = []) {
  const introduced = [], preExisting = [], unavailableItems = [...plan.unavailable, ...failures], targets = [];
  for (const scan of scans) {
    const { manifest } = scan;
    for (const [side, target] of [['base', scan.base], ['head', scan.head]]) if (target && manifest.ecosystem !== 'python') targets.push({ key: target.key, repository: manifest.repository, manifest: manifest.manifest, side,
      status: target.status, testsConsumed: target.testsConsumed, isPrivate: target.isPrivate, unavailable: target.unavailable });
    const lost = [scan.base, scan.head].filter(target => target?.status === 'unavailable');
    for (const target of lost) unavailableItems.push(unavailable('target-unavailable', `${target.key}: ${target.unavailable.reason}${target.unavailable.detail ? ` (${target.unavailable.detail})` : ''}`,
      { repository: manifest.repository, manifest: manifest.manifest, target: target.key, targetReason: target.unavailable.reason }));
    if (lost.length) continue; // Without both sides nothing can be called introduced or fixed.
    const head = grouped(scan.head.findings), base = grouped(scan.base?.findings ?? []);
    for (const [key, finding] of head) {
      if ((manifest.ecosystem !== 'python' && !BLOCKING_SEVERITIES.includes(finding.severity)) || base.has(key)) continue;
      introduced.push({ id: findingId(manifest.manifest, finding.vulnId, finding.package), repository: manifest.repository, manifest: manifest.manifest,
        vulnId: finding.vulnId, package: finding.package, versions: finding.versions, severity: finding.severity, title: finding.title,
        cvss: finding.cvss, fixedIn: finding.fixedIn, direct: finding.direct, dev: finding.dev,
        // A path-scoped head ignore can cover some versions only; the label names them.
        suppressedOnBranch: finding.branchIgnore ? { reason: finding.branchIgnore.reason, expires: finding.branchIgnore.expires, versions: finding.ignoredVersions } : null });
    }
    for (const [key, finding] of base) {
      if ((manifest.ecosystem !== 'python' && !BLOCKING_SEVERITIES.includes(finding.severity))) continue;
      preExisting.push({ repository: manifest.repository, manifest: manifest.manifest, vulnId: finding.vulnId, package: finding.package,
        versions: finding.versions, severity: finding.severity, title: finding.title, status: head.has(key) ? 'present' : 'fixed' });
    }
  }
  const order = (a, b) => `${a.manifest}|${a.vulnId}|${a.package}`.localeCompare(`${b.manifest}|${b.vulnId}|${b.package}`);
  introduced.sort(order); preExisting.sort(order);
  const outcome = unavailableItems.length ? 'UNAVAILABLE' : introduced.length ? 'FAIL' : 'PASS';
  return { outcome, introduced, preExisting, unavailable: unavailableItems, targets,
    testsConsumed: targets.reduce((sum, target) => sum + target.testsConsumed, 0) };
}
// Names the covered versions when a branch ignore covers only some of them.
const partialSuppression = item => {
  const covered = item.suppressedOnBranch?.versions;
  return Array.isArray(covered) && covered.length && covered.length < item.versions.length ? ` (${covered.join(', ')} only)` : '';
};
// Blocking findings carry stable ids, so a human findings-scoped waiver can name each one.
export function blockingFindings(introduced) {
  return introduced.map(item => ({ id: item.id, blocking: true, severity: 'high', criterion: `gate:${DEPENDENCY_SCAN_GATE}`, path: item.manifest,
    evidence: `${item.severity} ${item.vulnId} in ${item.package}@${item.versions.join(', ')} is new on this branch${item.suppressedOnBranch ? `; suppressed on this branch${partialSuppression(item)}: ${item.suppressedOnBranch.reason ?? 'no reason given'}` : ''}`,
    vulnerability: { vulnId: item.vulnId, package: item.package, versions: item.versions, severity: item.severity, fixedIn: item.fixedIn },
    suppressedOnBranch: item.suppressedOnBranch }));
}
// The manifest directory inside its repository checkout ("." for the root).
export const manifestDir = item => posix.dirname(item.manifest.slice(item.repository.length + 1)) || '.';
// What an agent does after a FAIL (spec AC7): build and explain the affected
// manifest directory, remediate the matching packet, then rerun the gate.
export function nextSteps(introduced, escape = String, directory = (_,dir) => escape(dir)) {
  const python = introduced.filter(item => item.severity === 'unknown');
  const dirs = [...new Map(introduced.filter(item => item.severity !== 'unknown').map(item => [`${item.repository}\u0000${manifestDir(item)}`, item])).values()];
  const steps = dirs.map(item => `Next step for ${escape(item.repository)} (from its repository root): run \`vulnicide deps build --target ${directory(item,manifestDir(item))}\` and \`vulnicide deps explain --target ${directory(item,manifestDir(item))}\`, then use the remediate-vuln skill on the matching packet, then rerun \`gate.execute ["dependency-scan"]\`.`);
  if (python.length) steps.push('Update the affected Python runtime pins to fixed versions and rerun dependency-scan.');
  return steps;
}
export function summarize(record) {
  if (record.applicability === 'no-dependency-change' && record.skipped?.some(item => item.ecosystem === 'python'))
    return 'PASS: deleted or empty Python runtime dependencies, excluding build requirements and transitives. No audit ran';
  if (record.applicability === 'no-dependency-change') return 'PASS: no dependency manifest changed; vulnicide was not run';
  if (record.applicability === 'declined-by-repository') return `PASS: dependency scanning declined by the repository (${record.declarations.filter(item => item.scanner === 'none').map(item => `${item.repository}: ${item.reason}`).join('; ')})`;
  const parts = [`${record.outcome}: ${record.introduced.length} introduced ${record.python ? 'blocking advisories' : 'high/critical'}, ${record.preExisting.length} pre-existing`];
  if (record.python) parts.push(pythonLabel(record.python));
  if (record.introduced.some(item => item.suppressedOnBranch)) parts.push(`${record.introduced.filter(item => item.suppressedOnBranch).length} suppressed on this branch`);
  if (record.unsupported.length) parts.push(`unsupported manifests: ${record.unsupported.map(item => `${item.repository}/${item.path}`).join(', ')}`);
  if (record.unavailable.length) parts.push(`unavailable: ${record.unavailable.map(item => `${item.reason}: ${item.detail}`).join('; ')}`);
  parts.push(record.reusedFrom ? `reused scan from ${record.scannedAt}` : record.scannedAt ? `scanned at ${record.scannedAt}` : 'not scanned');
  parts.push(`tests consumed: ${record.testsConsumed}`);
  if (record.outcome === 'FAIL') parts.push(...nextSteps(record.introduced));
  return parts.join('; ');
}

// --- Reuse -------------------------------------------------------------------

// Every input that can change a scan's answer: the manifests, lockfiles and
// .snyk files at base and head (head .snyk keeps suppression annotations
// current), the declaration, includeDev, the remote and both tool versions.
export function reuseKey(plan, versions, remotes) {
  return identity({ policy: DEPENDENCY_SCAN_POLICY, tool: versions.tool, scanner: versions.scanner,
    pipAudit: versions.pipAudit ?? null, python: plan.python.map(pythonInputs),
    declarations: plan.repositories.map(item => ({ repository: item.alias, oid: item.declarationOid, declaration: item.declaration })),
    remotes: plan.manifests.length ? remotes : {}, manifests: plan.manifests.map(({ manifest, includeDev, base, head, basePolicy, headPolicy, bun }) => ({ manifest, includeDev, base, head, basePolicy, headPolicy, bun: bun ?? null })) });
}
export const reusable = (scannedAt, now = Date.now()) => Number.isFinite(Date.parse(scannedAt)) && now - Date.parse(scannedAt) >= 0 && now - Date.parse(scannedAt) < REUSE_MS;

// --- Execution ----------------------------------------------------------------

export function stripUserinfo(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  const text = url.trim();
  try { const parsed = new URL(text); if (parsed.username || parsed.password) { parsed.username = ''; parsed.password = ''; } return parsed.toString(); }
  catch { return text; } // scp-like git@host:owner/repo carries no secret.
}
async function remoteUrl(repository) {
  try { return stripUserinfo(await git(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`], { gitExecutable: repository.gitExecutable })); }
  catch { return null; }
}
async function writeBlob(reader, oid, path) {
  const handle = await open(path, 'wx', 0o600);
  try {
    await reader.read(oid, async bytes => {
      let offset = 0;
      while (offset < bytes.length) offset += (await handle.write(bytes, offset, bytes.length - offset)).bytesWritten;
    });
  } finally { await handle.close(); }
}
function callFailure(result, what) {
  if (result.termination?.kind === 'timeout') return new ScanUnavailable('timeout', `${what}: vulnicide timed out after ${result.timeoutMs} ms`);
  if (result.termination?.code === 'ENOENT') return new ScanUnavailable('vulnicide-missing', `${what}: vulnicide is not installed or not on PATH (needs ${MIN_VULNICIDE} or later)`);
  if (result.exitCode === 2) return new ScanUnavailable('malformed-request', `${what}: vulnicide rejected the request as malformed (exit 2)`);
  if (result.exitCode !== 0) return new ScanUnavailable('vulnicide-failed', `${what}: vulnicide failed (${result.termination?.reason ?? `exit ${result.exitCode}`})`);
  // Exit 0 is not enough: the runner can still report an unsuccessful process
  // (for example scratch finalization failed), and that receipt never qualifies.
  if (result.outcome !== 'PASS' || result.termination) return new ScanUnavailable('vulnicide-failed', `${what}: vulnicide did not complete (${result.termination?.reason ?? `runner outcome ${result.outcome}`})`);
  return null;
}
const parseOutput = (stdout, what) => {
  try { return JSON.parse(stdout); }
  catch { throw new ScanUnavailable('malformed-response', `${what}: vulnicide output is not JSON`); }
};
// The generic outcome code every UNAVAILABLE result carries (execution.js).
export const unavailableCode = reasons => reasons.includes('timeout') ? 'timeout'
  : reasons.some(reason => ['malformed-response', 'unknown-schema', 'malformed-request'].includes(reason)) ? 'contract' : 'missing-evidence';

// Run the gate on a prepared candidate. Returns { verdict, runner } where runner
// is the retained runner record. A dirty or moved checkout throws, exactly as
// the generic runner does; every Failure-model cause is UNAVAILABLE data.
export async function executeDependencyScan(core, state, candidate, { configuration, environment, forceRescan = false, runCheck, now = core.runtime.dependencyScanClock ?? Date.now }) {
  const invoke = core.runtime.vulnicide ?? ((args, options) =>
    runCheck({ command: CHECK.command, args, timeoutMs: options.timeoutMs }, configuration, options.cwd, options.environment, { input: options.input }));
  const repositories = candidate.repositories.map(pin => ({ pin, repository: core.context.repositories.find(item => item.alias === pin.alias) }));
  const heads = {};
  for (const { pin, repository } of repositories) {
    requireThat(repository, `Dependency-scan repository is not configured: ${pin.alias}`);
    await assertClean(repository, core.store);
    heads[pin.alias] = (await git(repository.path, ['rev-parse', 'HEAD'], { gitExecutable: repository.gitExecutable })).trim();
  }
  const receipts = [], scans = [], failures = [];
  let python = null, executePython;
  const runPython = async (...args) => {
    executePython ??= await pythonRunner(core.context.repositories, environment, configuration, runCheck);
    return executePython(...args);
  };
  let plan = null, probe = null, versions = null, key = null, reusedFrom = null, scannedAt = null, remotes = null;
  const call = async (args, { input, cwd, timeoutMs, repository, purpose, source }) => {
    const startedAt = new Date(now()).toISOString();
    const result = await invoke(args, { input, cwd, environment, timeoutMs });
    const logs = runnerDiagnostics(result, configuration, environment);
    return { result, receipt: { evaluatedSource: source, command: CHECK.command, args: [...args], repository, purpose, startedAt, completedAt: new Date(now()).toISOString(),
      outcome: result.outcome, exitCode: result.exitCode, timeoutMs: result.timeoutMs ?? timeoutMs, termination: result.termination ?? null, diagnostic: logs.diagnostic,
      request: await core.store.putJson(JSON.parse(input)), stdout: await core.store.put(logs.stdout), stderr: await core.store.put(logs.stderr) } };
  };
  try {
    try { plan = await planDependencyScan(core.context, candidate, runPython); }
    catch (error) { throw error instanceof ScanUnavailable ? error : new ScanUnavailable('input-preparation', `Preparing dependency-scan inputs failed: ${error.message}`); }
    if (plan.python.length) {
      python = { ...await probePython(runPython, now), receipts: [] };
      if (python.error) for (const { repository, manifest } of plan.python)
        failures.push(unavailable(python.error.reason, manifest + ': ' + python.error.detail, { repository, manifest }));
    }
    if (plan.manifests.length || python?.version) await withScratch({ purpose: 'dependency-scan' }, async scratch => {
      const root = await realpath(scratch.path);
      versions = { tool: null, scanner: null, pipAudit: python?.version ?? null };
      if (plan.manifests.length) {
        // Version probe: a zero-target request answers tool and scanner versions without a Snyk test.
        const probeRequest = buildRequest({ includeDev: true, policyPath: null, annotatePolicyPath: null, remoteRepoUrl: null, targets: [] });
        const probed = await call(CHECK.args, { input: JSON.stringify(probeRequest), cwd: root, timeoutMs: PROBE_TIMEOUT_MS,
          repository: plan.manifests[0].repository, purpose: 'Dependency-scan version probe', source: null });
        probe = probed.receipt;
        const probeFailure = callFailure(probed.result, 'Version probe');
        if (probeFailure?.scanReason === 'vulnicide-failed' || probeFailure?.scanReason === 'malformed-request') {
          // An older vulnicide has no `deps gate`; name its version when it reports one.
          const version = await invoke(['--version'], { input: '', cwd: root, environment, timeoutMs: PROBE_TIMEOUT_MS }).catch(() => null);
          const reported = version?.outcome === 'PASS' ? /\d+\.\d+\.\d+[^\s]*/u.exec(version.stdout)?.[0] : null;
          if (reported && !supportedVersion(reported)) throw new ScanUnavailable('vulnicide-outdated', `vulnicide ${reported} is older than ${MIN_VULNICIDE}, which added \`deps gate\``);
        }
        if (probeFailure) throw probeFailure;
        const probeResponse = validateResponse(parseOutput(probed.result.stdout, 'Version probe'), probeRequest);
        if (!supportedVersion(probeResponse.tool.version)) throw new ScanUnavailable('vulnicide-outdated', `vulnicide ${probeResponse.tool.version} is older than ${MIN_VULNICIDE}`);
        versions.tool = probeResponse.tool; versions.scanner = probeResponse.scanner;
      }
      remotes = {};
      for (const { pin, repository } of repositories) if (plan.manifests.some(item => item.repository === pin.alias))
        remotes[pin.alias] = await remoteUrl(repository);
      key = reuseKey(plan, versions, remotes);
      // Input failures still decide this candidate as UNAVAILABLE. Reuse
      // only the matching scannable inputs of a complete original scan.
      if (!forceRescan && !failures.length) {
        const prior = await findReusableScan(core, state, key, now());
        if (prior) { reusedFrom = prior.reusedFrom; scannedAt = prior.scannedAt; scans.push(...prior.scans(plan)); return; }
      }
      scannedAt = new Date(now()).toISOString();
      let materialised;
      try { materialised = await materialise(core, plan, root); }
      catch (error) { throw error instanceof ScanUnavailable ? error : new ScanUnavailable('input-preparation', `Writing dependency-scan inputs failed: ${error.message}`); }
      for (const [index, manifest] of plan.manifests.entries()) {
        const dirs = materialised[index];
        const targets = [...(manifest.base ? [{ key: targetKey(manifest.manifest, 'base'), dir: dirs.base, lockfile: scannerLock(manifest.base) }] : []),
          { key: targetKey(manifest.manifest, 'head'), dir: dirs.head, lockfile: scannerLock(manifest.head) }];
        const request = buildRequest({ includeDev: manifest.includeDev, policyPath: dirs.basePolicy, annotatePolicyPath: dirs.headPolicy,
          remoteRepoUrl: remotes[manifest.repository], targets });
        const ran = await call(CHECK.args, { input: JSON.stringify(request), cwd: root, timeoutMs: targets.length * TARGET_TIMEOUT_MS + TIMEOUT_MARGIN_MS,
          repository: manifest.repository, purpose: `Dependency scan of ${manifest.manifest}`, source: repositories.find(item => item.pin.alias === manifest.repository).pin.head });
        receipts.push(ran.receipt);
        try {
          const failure = callFailure(ran.result, manifest.manifest);
          if (failure) throw failure;
          const response = validateResponse(parseOutput(ran.result.stdout, manifest.manifest), request);
          if (identity(response.tool) !== identity(versions.tool) || identity(response.scanner) !== identity(versions.scanner))
            throw new ScanUnavailable('malformed-response', `${manifest.manifest}: vulnicide or scanner version changed during the scan`);
          const byKey = new Map(response.targets.map(target => [target.key, target]));
          scans.push({ manifest, base: manifest.base ? byKey.get(targetKey(manifest.manifest, 'base')) : null, head: byKey.get(targetKey(manifest.manifest, 'head')) });
        } catch (error) {
          if (!(error instanceof ScanUnavailable)) throw error;
          failures.push(unavailable(error.scanReason, error.message, { repository: manifest.repository, manifest: manifest.manifest }));
        }
      }
    });
  } catch (error) {
    // Anything unexpected once inputs were planned is a result-reading error:
    // UNAVAILABLE with the error named, never PASS. Checkout checks run outside.
    if (!(error instanceof ScanUnavailable)) failures.push(unavailable(plan ? 'result-reading' : 'input-preparation', `Dependency scan failed unexpectedly: ${error?.message ?? error}`));
    else if (plan?.manifests.length) {
      for (const { repository, manifest } of plan.manifests) failures.push(unavailable(error.scanReason, error.message, { repository, manifest }));
    } else failures.push(unavailable(error.scanReason, error.message));
  }
  // Run the independent scanner even when the npm probe or setup failed.
  if (python?.version && !reusedFrom) {
    scannedAt ??= new Date(now()).toISOString();
    await auditPython(plan, runPython, now, python, { scans, failures });
  }
  // The checkout must be exactly as it was (design: inputs come from git objects).
  for (const { pin, repository } of repositories) {
    requireThat((await git(repository.path, ['rev-parse', 'HEAD'], { gitExecutable: repository.gitExecutable })).trim() === heads[pin.alias], 'Runner source changed during execution');
    await assertClean(repository, core.store);
  }
  let decided;
  try { decided = decide(plan ?? { unavailable: [], repositories: [] }, scans, failures); }
  catch (error) { decided = decide({ unavailable: [], repositories: [] }, [], [...failures, unavailable('result-reading', `Reading dependency-scan results failed: ${error.message}`)]); }
  const applicability = plan && !failures.length ? planApplicability(plan) : null;
  const record = { policy: DEPENDENCY_SCAN_POLICY, outcome: applicability ? 'PASS' : decided.outcome, applicability,
    declarations: (plan?.repositories ?? []).map(item => ({ repository: item.alias, path: DECLARATION_PATH, commit: item.base, oid: item.declarationOid,
      scanner: item.declaration?.scanner ?? null, devDependencies: item.declaration?.devDependencies ?? null, reason: item.declaration?.reason ?? null,
      branchDeclarationChanged: item.branchDeclarationChanged })),
    manifests: [...(plan?.manifests ?? []).map(item => ({ repository: item.repository, manifest: item.manifest, newOnBranch: !item.base && !item.baseUnscannable,
      baseUnscannable: item.baseUnscannable ?? null, includeDev: item.includeDev,
      baseLockfile: item.base?.lockfile ?? null, headLockfile: item.head.lockfile, ...(item.bun ? { bun: item.bun } : {}) })), ...(plan?.python ?? []).map(item => {
      const pin = candidate.repositories.find(repo => repo.alias === item.repository);
      return { ...pythonCoverage(item), baseCommit: pin.base, headCommit: pin.head };
    })],
    python: python ? {
      scanner: 'pip-audit', version: python?.version ?? null, coverage: 'direct runtime pins',
      excludes: ['build-system.requires', 'transitive'] } : null,
    skipped: plan?.skipped ?? [], unsupported: plan?.unsupported ?? [],
    tool: versions?.tool ?? null, scanner: versions?.scanner ?? null, reuseKey: key, forceRescan: Boolean(forceRescan),
    scannedAt, reusedFrom, testsConsumed: reusedFrom ? 0 : decided.testsConsumed,
    targets: decided.targets.map(target => reusedFrom ? { ...target, testsConsumed: 0 } : target),
    introduced: decided.introduced, preExisting: decided.preExisting, unavailable: decided.unavailable };
  const runner = { policy: DEPENDENCY_SCAN_POLICY, probe, receipts, python,
    // Retained validated responses: a later reuse re-decides from these, never from a summary.
    scans: reusedFrom ? [] : scans.map(scan => ({ manifest: scan.manifest.manifest, ...(scan.manifest.bun ? { bun: scan.manifest.bun } : {}), base: scan.base, head: scan.head })) };
  const verdict = { gate: DEPENDENCY_SCAN_GATE, outcome: record.outcome, summary: summarize(record), findings: blockingFindings(record.introduced), dispositions: [],
    dependencyScan: record, ...(record.outcome === 'UNAVAILABLE' ? { unavailableReason: unavailableCode(record.unavailable.map(item => item.reason)) } : {}) };
  return { verdict, runner };
}
const scannerLock = input => input.lockfile === 'bun.lock' ? 'package-lock.json' : input.lockfile;

async function writeTarget(reader, manifest, side, dir) {
  const input = manifest[side];
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeBlob(reader, input.packageJson, join(dir, 'package.json'));
  const file = join(dir, scannerLock(input));
  if (input.lockfile !== 'bun.lock') return writeBlob(reader, input.lockfileOid, file);
  const bytes = await projection(reader, input);
  requireThat(digest(bytes) === manifest.bun[side].conversion.digest, 'Bun projection changed during preparation');
  await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
}

async function materialise(core, plan, root) {
  const dirs = [];
  for (const [index, manifest] of plan.manifests.entries()) {
    const repository = core.context.repositories.find(item => item.alias === manifest.repository);
    // Snyk reads any .snyk inside a target dir, so target dirs hold only the
    // manifest and lockfile; both policies live in a sibling tree.
    const entry = { base: null, head: join(root, 'targets', `${index}-head`), basePolicy: null, headPolicy: null };
    await withObjects(repository, {}, async reader => {
      await writeTarget(reader, manifest, 'head', entry.head);
      if (manifest.base) {
        entry.base = join(root, 'targets', `${index}-base`);
        await writeTarget(reader, manifest, 'base', entry.base);
      }
      for (const side of ['base', 'head']) {
        const oid = manifest[`${side}Policy`];
        if (!oid) continue;
        const dir = join(root, 'policies', `${index}-${side}`);
        await mkdir(dir, { recursive: true, mode: 0o700 });
        entry[`${side}Policy`] = join(dir, '.snyk');
        await writeBlob(reader, oid, entry[`${side}Policy`]);
      }
    });
    dirs.push(entry);
  }
  return dirs;
}
// The latest earlier fresh scan with the same key, complete (every target ok)
// and under 24 hours old. Its retained responses are re-decided on this plan.
export async function findReusableScan(core, state, key, now) {
  for (const ref of [...state.results].reverse()) {
    let result;
    try { result = await core.store.json(ref); } catch { continue; }
    const record = result.gate === DEPENDENCY_SCAN_GATE ? result.dependencyScan : null;
    if (!record || record.policy !== DEPENDENCY_SCAN_POLICY || record.reusedFrom || record.reuseKey !== key || !reusable(record.scannedAt, now)) continue;
    if (!['PASS', 'FAIL'].includes(record.outcome) || record.unavailable.length) continue;
    try {
      await core.recordedResult(ref, state);
      const runner = await core.store.json(result.runner);
      checkOriginalScan(record, runner);
      return { reusedFrom: { result: ref, scannedAt: record.scannedAt, reusedAt: new Date(now).toISOString() }, scannedAt: record.scannedAt,
        scans: plan => runner.scans.map(scan => {
          const manifest = [...plan.manifests, ...plan.python].find(item => item.manifest === scan.manifest);
          requireThat(manifest, 'Prior dependency scan does not match this plan');
          return { manifest, base: scan.base, head: scan.head };
        }) };
    } catch { continue; }
  }
  return null;
}
function checkOriginalScan(record, runner) {
  const npm = record.manifests.filter(item => item.ecosystem !== 'python');
  requireThat(runner.policy === DEPENDENCY_SCAN_POLICY && Array.isArray(runner.scans)
    && runner.receipts.length === npm.length && runner.receipts.every((row, i) => fresh(row) && row.repository === npm[i].repository)
    && runner.scans.length === record.manifests.length
    && runner.scans.every((row, i) => row.manifest === record.manifests[i].manifest
      && identity(row.bun ?? null) === identity(record.manifests[i].bun ?? null)),
  'Prior dependency scan lacks matching retained receipts');
  checkPythonProof(record.manifests, runner.python, runner.scans);
}

const fresh = receipt => receipt.outcome === 'PASS' && receipt.exitCode === 0 && receipt.command === CHECK.command && identity(receipt.args) === identity(CHECK.args);

function checkPythonCandidate(record, runner, candidate) {
  const python = record.manifests.filter(item => item.ecosystem === 'python');
  if (python.length) {
    checkPythonProbe(runner.python);
    requireThat(record.python?.version && record.python.version === runner.python?.version && !record.applicability, 'Missing Python scan evidence');
    for (const item of python) {
      const repo = candidate.repositories.find(pin => pin.alias === item.repository);
      const path = item.manifest.slice(item.repository.length + 1);
      requireThat(repo && repo.base === item.baseCommit && repo.head === item.headCommit && repo.files.find(entry => entry.path === path)?.oid === item.headOid
        && (repo.baseFiles.find(entry => entry.path === path)?.oid ?? null) === item.baseOid, 'Python proof does not match candidate blobs');
    }
  }
}

// Replay only Bun discovery and conversion against pinned Git data. This
// also rejects an applicability result that omitted a changed Bun lock.
async function checkBunCandidate(core, record, candidate) {
  const evidence = record.manifests.filter(item => item.bun || [item.baseLockfile, item.headLockfile].includes('bun.lock'));
  if (!evidence.length && !candidate.repositories.some(repo => [repo.files, repo.baseFiles]
    .some(files => files.some(file => /(?:^|\/)bun\.lockb?$/u.test(file.path))))) return;
  const plan = await planDependencyScan(core.context, candidate, undefined, true);
  requireThat(!plan.unavailable.length && plan.manifests.length === evidence.length && (!record.applicability || !evidence.length)
    && plan.manifests.every((item, i) => {
      const proof = evidence[i];
      return item.manifest === proof.manifest && item.repository === proof.repository && item.includeDev === proof.includeDev
        && item.head.lockfile === proof.headLockfile && (item.base?.lockfile ?? null) === proof.baseLockfile
        && item.baseUnscannable === proof.baseUnscannable && (!item.base && !item.baseUnscannable) === proof.newOnBranch
        && identity(item.bun) === identity(proof.bun ?? null);
    }), 'Bun proof does not match candidate blobs or conversion');
}

// Qualification of a dependency-scan PASS (core.qualifyResult). A no-change or
// declined PASS has zero receipts; a reused PASS cites a recorded fresh scan
// with the same key that was under 24 hours old when reused; a fresh PASS has
// one successful receipt per scanned manifest with the fixed check identity.
export async function qualifyDependencyScan(core, state, result, inputs, candidate) {
  const record = result.dependencyScan;
  requireThat(identity(inputs.configuration) === identity(DEPENDENCY_SCAN_CONFIGURATION),
    'Dependency-scan proof needs the built-in configuration');
  // A checkout or environment failure can abort execution before a verdict.
  // Keep that attempt visible so an earlier PASS cannot hide the interruption.
  if (!record && result.outcome === 'UNAVAILABLE') return;
  requireThat(record?.policy === DEPENDENCY_SCAN_POLICY, 'Dependency-scan proof needs the built-in policy on its scan record');
  const runner = result.runner ? await core.store.json(result.runner) : null;
  requireThat(runner?.policy === DEPENDENCY_SCAN_POLICY && Array.isArray(runner.receipts), 'Dependency-scan proof lacks its current runner record');
  if (result.outcome !== 'PASS') return;
  const npmCount = record.manifests.filter(item => item.ecosystem !== 'python').length;
  checkPythonCandidate(record, runner, candidate);
  await checkBunCandidate(core, record, candidate);
  if (record.applicability) {
    requireThat(['no-dependency-change', 'declined-by-repository'].includes(record.applicability) && runner.receipts.length === 0
      && record.introduced.length === 0 && record.unavailable.length === 0, 'Dependency-scan applicability proof is inconsistent');
    return;
  }
  requireThat(record.introduced.length === 0 && record.unavailable.length === 0 && record.manifests.length > 0, 'Dependency-scan PASS must scan every touched manifest');
  const aliases = new Set(candidate.repositories.map(item => item.alias));
  if (record.reusedFrom) {
    requireThat(runner.receipts.length === 0 && !runner.python?.receipts.length && record.testsConsumed === 0, 'A reused dependency scan runs no new scan');
    const { result: prior } = await core.recordedResult(record.reusedFrom.result, state);
    const original = prior.dependencyScan;
    requireThat(prior.gate === DEPENDENCY_SCAN_GATE && original && !original.reusedFrom && original.reuseKey === record.reuseKey
      && original.scannedAt === record.scannedAt && record.reusedFrom.scannedAt === original.scannedAt
      && reusable(original.scannedAt, Date.parse(record.reusedFrom.reusedAt)), 'Reused dependency scan does not qualify');
    const priorRunner = await core.store.json(prior.runner);
    checkOriginalScan(original, priorRunner);
    requireThat(identity(original.manifests.map(row => row.bun ?? null)) === identity(record.manifests.map(row => row.bun ?? null)),
      'Reused Bun conversion differs from original');
    checkPythonProof(record.manifests, priorRunner.python, priorRunner.scans);
    requireThat(priorRunner.policy === record.policy && original.policy === record.policy && original.outcome === 'PASS' && original.python?.version === record.python?.version
      && priorRunner.receipts.length === npmCount && priorRunner.receipts.every(item => fresh(item) && aliases.has(item.repository)),
      'Reused dependency scan lacks successful receipts');
    return;
  }
  checkOriginalScan(record, runner);
  requireThat(runner.receipts.length === npmCount && runner.receipts.every(item => fresh(item) && aliases.has(item.repository)),
    'Passing dependency-scan proof requires a successful vulnicide receipt per scanned manifest');
}

// --- Reporting ------------------------------------------------------------------

// The compact record carried on the acceptance outcome row, a waiver's
// `observed` and the published summaries. No keys, object ids or scratch paths.
export function compactDependencyScan(record) {
  if (!record) return null;
  return { outcome: record.outcome, applicability: record.applicability ?? null,
    declarations: (record.declarations ?? []).filter(item => item.scanner !== 'snyk' || item.devDependencies === false || item.branchDeclarationChanged)
      .map(item => ({ repository: item.repository, scanner: item.scanner, devDependencies: item.devDependencies, reason: item.reason, branchDeclarationChanged: Boolean(item.branchDeclarationChanged) })),
    manifests: (record.manifests ?? []).map(item => item.manifest),
    unscannableBases: (record.manifests ?? []).filter(item => item.baseUnscannable).map(item => ({ manifest: item.manifest, reason: item.baseUnscannable })),
    pythonSkipped: (record.skipped ?? []).filter(item => item.ecosystem === 'python').map(({ manifest, rule }) => ({ manifest, rule })),
    python: record.python ?? null, scannedAt: record.scannedAt ?? null,
    reusedFrom: record.reusedFrom ? { result: record.reusedFrom.result.hash, scannedAt: record.reusedFrom.scannedAt, reusedAt: record.reusedFrom.reusedAt } : null,
    tool: record.tool?.version ?? null, scanner: record.scanner ? `${record.scanner.name} ${record.scanner.version ?? '(version unknown)'}` : null,
    testsConsumed: record.testsConsumed ?? 0,
    targets: (record.targets ?? []).length, privateTargets: (record.targets ?? []).filter(item => item.isPrivate === true).length,
    unknownPrivacyTargets: (record.targets ?? []).filter(item => item.isPrivate === null || item.isPrivate === undefined).length,
    introduced: (record.introduced ?? []).map(item => ({ id: item.id, repository: item.repository, manifest: item.manifest, vulnId: item.vulnId, package: item.package,
      versions: item.versions, severity: item.severity, title: item.title ?? null, suppressedOnBranch: item.suppressedOnBranch ?? null })),
    preExisting: (record.preExisting ?? []).map(item => ({ manifest: item.manifest, vulnId: item.vulnId, package: item.package, versions: item.versions, severity: item.severity, status: item.status })),
    unsupported: (record.unsupported ?? []).map(item => ({ repository: item.repository, path: item.path, ecosystem: item.ecosystem })),
    unavailable: (record.unavailable ?? []).map(item => ({ reason: item.reason, detail: item.detail })),
    nextSteps: record.outcome === 'FAIL' || record.introduced?.length ? nextSteps(record.introduced) : [] };
}
// Preserve an interrupted attempt and its reference at every boundary.
// Unknown coverage and quota must not turn into zero counts.
export function compactDependencyResult(result) {
  return compactDependencyScan(result.dependencyScan) ?? { outcome: result.outcome, interrupted: true };
}
// The latest dependency-scan result that qualifies for this candidate, as the
// acceptance check selects it. A newer non-qualifying result never hides behind an older one.
export async function currentDependencyScan(core, state, candidate, memo = new Map()) {
  for (const ref of [...state.results].reverse()) {
    let raw;
    try { raw = await core.store.json(ref); } catch { continue; }
    if (raw.gate !== DEPENDENCY_SCAN_GATE) continue;
    try { const result = await core.currentResult(ref, candidate, state, new Set(), memo); return { ref, result, scan: compactDependencyResult(result) }; }
    catch { /* Not current for this candidate; an older result may be. */ }
  }
  return null;
}
const pythonLabel = python => `pip-audit ${python.version ?? '(unavailable)'} for ${python.coverage}, excluding ${python.excludes.join(', ')}`;
function scannerLabel(scan, escape) {
  const tools = [];
  if (scan.python) tools.push(escape(pythonLabel(scan.python)));
  if (scan.tool || !scan.python) tools.push(`vulnicide ${escape(scan.tool ?? 'unknown')}, ${escape(scan.scanner ?? 'scanner unknown')}`);
  return tools.join(', ');
}
const APPLICABILITY = { 'no-dependency-change': 'no dependency manifest changed; vulnicide was not run', 'declined-by-repository': 'declined by the repository' };
const finding = (item,code,path) => `${code(item.severity)} \`${code(item.vulnId)}\` in \`${code(item.package)}@${code(item.versions.join(', '))}\` (\`${path(item.manifest)}\`)`;
// Plain lines for a summary; `escape` sanitizes every value vulnicide or a
// repository supplied (titles, reasons, details, paths).
export function dependencyScanLines(report, escape = value => String(value ?? ''), code = escape, fields = {}) {
  const { identifier = String, time = String, finding:path = code, waiver = code } = fields;
  if (!report) return ['- **Outcome:** not run on this candidate head; acceptance requires a current dependency-scan result'];
  const { scan, ref } = report;
  if (!scan || scan.interrupted) return ['- **Outcome:** UNAVAILABLE (execution interrupted before a scan record was produced)', `- **Result:** \`${identifier(ref.hash)}\``];
  const applicability = scan.pythonSkipped?.length ? 'no runtime pins to audit' : APPLICABILITY[scan.applicability];
  const lines = [`- **Outcome:** ${scan.outcome}${scan.applicability ? ` (${applicability})` : ''}`, `- **Result:** \`${identifier(ref.hash)}\``];
  for (const item of scan.pythonSkipped ?? []) lines.push(`- **Python skipped:** ${fields.finding ? '`'+path(item.manifest)+'`' : escape(item.manifest)} (${escape(item.rule)}). Build requirements and transitives excluded.`);
  for (const item of scan.declarations) lines.push(item.branchDeclarationChanged && item.scanner === 'snyk' && item.devDependencies !== false
    ? `- **Declaration (${escape(item.repository)}):** changed on this branch only; the base declaration applies`
    : `- **Declaration (${escape(item.repository)}):** scanner ${escape(item.scanner)}, devDependencies ${item.devDependencies} — ${escape(item.reason)}${item.branchDeclarationChanged ? ' (a branch change to it has no effect)' : ''}`);
  if (!scan.applicability) {
    lines.push(`- **Scanned:** ${scan.reusedFrom ? `reused scan \`${identifier(scan.reusedFrom.result)}\` from ${time(scan.reusedFrom.scannedAt)} (reused at ${time(scan.reusedFrom.reusedAt)})` : time(scan.scannedAt ?? 'not scanned')}; ${scannerLabel(scan, escape)}`,
      `- **Tests consumed:** ${scan.testsConsumed} (${scan.targets} target${scan.targets === 1 ? '' : 's'}, ${scan.privateTargets} private${scan.unknownPrivacyTargets ? `, ${scan.unknownPrivacyTargets} unknown` : ''})`);
    if (scan.manifests.length) lines.push(`- **Manifests:** ${scan.manifests.map(item => `\`${path(item)}\``).join(', ')}`);
    for (const item of scan.unscannableBases ?? []) lines.push(`- **Base not scanned (\`${path(item.manifest)}\`):** ${item.reason === 'no-lockfile'
      ? 'base had no lockfile' : 'base manifest or lockfile is not a regular file'}; head findings compared with an empty base`);
    lines.push((scan.python ? '- **Introduced advisories (blocking):**' : '- **Introduced high/critical (blocking):**') + (scan.introduced.length ? '' : ' none'));
    for (const item of scan.introduced) lines.push(`  - ${finding(item,code,path)}${item.title ? ` — ${escape(item.title)}` : ''}${item.suppressedOnBranch ? ` — **suppressed on this branch${escape(partialSuppression(item))}:** ${escape(item.suppressedOnBranch.reason ?? 'no reason given')} (still blocking; needs a human waiver naming \`${waiver(item.id)}\`)` : ''}`);
    lines.push((scan.python ? '- **Pre-existing advisories (not blocking):**' : '- **Pre-existing high/critical (not blocking):**') + (scan.preExisting.length ? '' : ' none'));
    for (const item of scan.preExisting) lines.push(`  - ${finding(item,code,path)} — ${item.status === 'fixed' ? 'fixed by this branch' : 'still present'}`);
  }
  if (scan.unsupported.length) lines.push(`- **Unsupported manifests:** ${scan.unsupported.map(item => `\`${path(item.repository+'/'+item.path)}\` (${escape(item.ecosystem)})`).join(', ')}`);
  for (const item of scan.unavailable) lines.push(`- **Unavailable (${escape(item.reason)}):** ${escape(item.detail)}`);
  for (const step of nextSteps(scan.introduced,code,fields.directory)) lines.push(`- ${step}`);
  return lines;
}
