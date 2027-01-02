import { scratchRoot } from '../../storage/scratch.js';
import { open, readFile, lstat, link, rm } from 'node:fs/promises';
import { RUN_STORE_DIRECTORY } from './run-store.js';
import { createHmac, randomBytes } from 'node:crypto';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { requireThat } from './contracts.js';

export const MANAGED_ROOT = Symbol('managed-scratch-root');
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;
export const ENVIRONMENT_POLICY = 'controlled-environment/3-managed-root';

// Codex creates a new arg0 shim directory for each shell. Remove it from
// the actual search path, never just from the fingerprint. Explicit inherit
// and publicValues below retain their literal semantics.
function defaultPath(path) {
  const entries = path.split(delimiter).filter(entry =>
    !/^\/(?:.*\/)?\.codex\/tmp\/arg0(?:-linux)?\/codex-arg0[A-Za-z0-9_-]+\/?$/u.test(entry));
  requireThat(entries.length, 'Only transient Codex helpers on PATH. Declare an explicit runner PATH.');
  return entries.join(delimiter);
}

// Only these lists are sets. Preserve the order of commands, arguments,
// generated input dependencies and the literal PATH. Reject malformed
// declarations in their normal validators instead of repairing them.
function names(value) {
  return Array.isArray(value) && value.every(name => typeof name === 'string')
    ? [...new Set(value)].sort() : value;
}
export function runnerConfiguration(value) {
  const result = structuredClone(value);
  const profile = result?.environment;
  for (const key of ['inherit', 'required']) {
    if (Array.isArray(profile?.[key])) profile[key] = names(profile[key]);
  }
  const scope = result?.validation;
  const checks = scope?.ciRequiredChecks;
  if (Array.isArray(checks)) scope.ciRequiredChecks = names(checks);
  else if (checks && typeof checks === 'object')
    scope.ciRequiredChecks = Object.fromEntries(Object.entries(checks).map(([alias, list]) => [alias, names(list)]));
  if (Array.isArray(scope?.runs)) for (const run of scope.runs)
    if (Array.isArray(run?.requiredChecks)) run.requiredChecks = names(run.requiredChecks);
  return result;
}

// Resolve once for launch. Observations resolve the same declaration against
// current host inputs; arbitrary agent/session variables never enter the child.
export function runnerEnvironment(configuration = {}, inherited = process.env) {
  const profile = configuration.environment ?? {};
  requireThat(profile && typeof profile === 'object' && !Array.isArray(profile), 'Environment profile must be an object');
  requireThat(Object.keys(profile).every(key => ['inherit', 'publicValues', 'required'].includes(key)), 'Use inherit for private settings or publicValues for deliberately public literals; unknown environment profile field');
  const environment = { PATH: inherited.PATH ?? '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' };
  for (const name of ['HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'COMSPEC', 'PATHEXT']) {
    if (inherited[name] !== undefined) environment[name] = inherited[name];
  }
  for (const key of ['inherit', 'required']) requireThat(Array.isArray(profile[key] ?? [])
    && (profile[key] ?? []).every(name => typeof name === 'string' && NAME.test(name)), `Environment ${key} must name variables`);
  if (!profile.inherit?.includes('PATH') && !Object.hasOwn(profile.publicValues ?? {}, 'PATH'))
    environment.PATH = defaultPath(environment.PATH);
  for (const name of profile.inherit ?? []) if (inherited[name] !== undefined) environment[name] = inherited[name];
  const values = profile.publicValues ?? {};
  requireThat(values && typeof values === 'object' && !Array.isArray(values), 'Environment values must be an object');
  for (const [name, value] of Object.entries(values)) {
    requireThat(NAME.test(name) && typeof value === 'string' && !value.includes('\0'), 'Invalid environment setting');
    environment[name] = value;
  }
  for (const name of profile.required ?? []) requireThat(typeof environment[name] === 'string' && environment[name].length > 0,
    `Required environment setting is missing: ${name}`);
  if (Array.isArray(configuration.checks) || configuration.builtIn === 'dependency-scan/3') {
    // scratchEnvironment replaces these inside the supervised child.
    for (const name of ['TMPDIR', 'TEMP', 'TMP'])
      if (!profile.inherit?.includes(name) && !profile.required?.includes(name) && !Object.hasOwn(values, name)) delete environment[name];
    // Pin the actual root independently of explicit declarations.
    // Match rootInfo. Resolve the parent, never a substituted root itself.
    const root = resolve(scratchRoot());
    const managed = Object.freeze({ root: join(realpathSync(dirname(root)), basename(root)),
      requireRegistered: Boolean(process.env.GATEREEVE_SCRATCH_ROOT) });
    Object.defineProperty(environment, MANAGED_ROOT, { value: managed });
  }
  return Object.freeze(environment);
}

// The key stays with its run store (issue #173): it is never committed or
// uploaded, and it moves with the store.
export async function comparisonKey(context) {
  const directory = context[RUN_STORE_DIRECTORY];
  requireThat(directory, 'Environment comparison requires the run store; start a run first (run.start)');
  const area = await lstat(directory);
  requireThat(area.isDirectory() && !area.isSymbolicLink(), 'Unsafe environment key directory');
  const path = join(directory, 'runner-comparison.key');
  try {
    await lstat(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const pending = join(directory, `runner-key-${randomBytes(16).toString('hex')}.pending`);
    const file = await open(pending, 'wx', 0o600);
    try {
      await file.writeFile(randomBytes(32)); await file.sync(); await file.close();
      // Publish complete bytes atomically. A concurrent observer uses the winner.
      try { await link(pending, path); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally { await file.close(); await rm(pending, { force: true }); }
  }
  const info = await lstat(path);
  requireThat(info.isFile() && !info.isSymbolicLink() && (info.mode & 0o077) === 0, 'Environment key must be a private regular file');
  const key = await readFile(path);
  requireThat(key.length === 32, 'Environment comparison key is unavailable or invalid');
  return key;
}

export async function environmentIdentity(context, environment) {
  const key = await comparisonKey(context);
  const sign = value => createHmac('sha256', key).update(value).digest('hex');
  return { policy: environment[MANAGED_ROOT] ? ENVIRONMENT_POLICY : 'controlled-environment/2-managed-scratch', keyId: sign('gatereeve-environment-key'),
    ...(environment[MANAGED_ROOT] ? { scratchRoot: sign(JSON.stringify(environment[MANAGED_ROOT])) } : {}),
    variables: Object.fromEntries(Object.keys(environment).sort().map(name => [name, sign(JSON.stringify([name, environment[name]]))])) };
}
