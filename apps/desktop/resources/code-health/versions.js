// Tool identity for the base-result cache and the receipt (design §4): the
// wrapper itself, Habit Hooks and its plugins, and the analysers they run.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { declaredDetectors, pluginVersions } from './habit.js';
import { resolveTool, run } from './process.js';
import { pluginCoverage } from './tools.js';
import { environmentLinks } from './worktree.js';

// A readable label for the wrapper. The cache key also carries a hash of the
// wrapper's own source (wrapperSource), so any change to how findings are
// normalized or compared retires cached baselines without a manual bump
// (round 12 codex/F23).
export const WRAPPER_VERSION = 'gatereeve-code-health/9';
const SOURCE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
let sourceIdentity = null;

export async function wrapperSource() {
  if (sourceIdentity) return sourceIdentity;
  const hash = createHash('sha256');
  for (const name of (await readdir(SOURCE_DIRECTORY)).filter(entry => entry.endsWith('.js')).sort()) {
    hash.update(`${name}\0`).update(await readFile(join(SOURCE_DIRECTORY, name))).update('\0');
  }
  sourceIdentity = `sha256:${hash.digest('hex')}`;
  return sourceIdentity;
}

const COMMANDS = ['eslint', 'ruff', 'knip', 'deptry', 'jscpd'];
const PACKAGES = ['typescript', 'typescript-eslint', '@typescript-eslint/parser', '@typescript-eslint/eslint-plugin', 'ts-morph'];

async function packageVersion(directory, name) {
  const path = join(directory, name, 'package.json');
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(await readFile(path, 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

// The node_modules directory holding an executable, if it is a package's bin
// (node_modules/.bin/x or node_modules/pkg/bin/x, possibly global).
async function enclosingModules(executable) {
  let path;
  try {
    path = await realpath(executable);
  } catch {
    return null;
  }
  const parts = path.split(sep);
  const index = parts.lastIndexOf('node_modules');
  return index > 0 ? parts.slice(0, index + 1).join(sep) : null;
}

// Every node_modules the analysers can load packages from: the root's, each
// package-local one the worktrees link, and the one holding each resolved
// command. A package's identity is its version in each place, so upgrading a
// package-local typescript-eslint changes the cache key (codex/F2, round 6).
async function moduleDirectories(root, executables) {
  const directories = new Set((await environmentLinks(root)).filter(name => name.endsWith('node_modules')).map(name => join(root, name)));
  for (const executable of executables) {
    const directory = await enclosingModules(executable);
    if (directory) directories.add(directory);
  }
  return [...directories].sort();
}

// What is installed in a node_modules: its package manager's record of the
// whole tree where there is one, and every top-level package's version, so
// any upgraded rule plugin changes the identity (round 7 codex/F2).
const TREE_RECORDS = ['.package-lock.json', '.modules.yaml', '.yarn-state.yml', '.yarn-integrity'];

async function installedTree(directory) {
  const hash = createHash('sha256');
  for (const record of TREE_RECORDS) {
    try {
      hash.update(`${record}\0`).update(await readFile(join(directory, record))).update('\0');
    } catch {}
  }
  const names = [];
  try {
    for (const entry of (await readdir(directory)).sort()) {
      if (entry.startsWith('.')) continue;
      if (entry.startsWith('@')) {
        try {
          names.push(...(await readdir(join(directory, entry))).sort().map(name => `${entry}/${name}`));
        } catch {}
      } else names.push(entry);
    }
  } catch {
    return null;
  }
  for (const name of names) hash.update(`${name}@${await packageVersion(directory, name)}\0`);
  return `sha256:${hash.digest('hex')}`;
}

const label = (root, directory) => {
  const path = relative(root, directory);
  return path.startsWith('..') ? directory : path.split(sep).join('/');
};

async function commandVersion(executable, root, env) {
  const result = await run(executable, ['--version'], { cwd: root, env, timeoutMs: 30000 });
  return result.code === 0 ? result.stdout.trim().split('\n')[0] || null : null;
}

// Tools declared by plugins GateReeve has no table for: each command's
// reported version (null when it reports none); each node module is returned
// for lookup in the nodeModules trees (round 9 codex/F16).
async function declaredCommands({ root, head, config, sensors, env, executables }) {
  const { unknown } = await pluginCoverage({ root, head, config });
  if (!unknown.length) return { declared: null, nodeDetectors: [] };
  const declared = {}, nodeDetectors = [];
  for (const detector of await declaredDetectors(sensors, env, unknown, root) ?? []) {
    const key = `${detector.plugin}/${detector.name}`;
    if (detector.kind !== 'command') {
      nodeDetectors.push([key, detector.name]);
      continue;
    }
    const executable = await resolveTool(detector.name, { root, env });
    if (executable) executables.push(executable);
    declared[key] = executable ? await commandVersion(executable, root, env) : null;
  }
  return { declared, nodeDetectors };
}

async function commandVersions(root, env, executables) {
  const versions = {};
  for (const name of COMMANDS) {
    const executable = await resolveTool(name, { root, env });
    if (executable) executables.push(executable);
    versions[name] = executable ? await commandVersion(executable, root, env) : null;
  }
  return versions;
}

// A package's version in every node_modules it is installed in, or null.
async function installedVersions(root, directories, name) {
  const found = {};
  for (const directory of directories) {
    const version = await packageVersion(directory, name);
    if (version !== null) found[label(root, directory)] = version;
  }
  return Object.keys(found).length ? found : null;
}

export async function toolVersions({ root, head, config, sensors, sensorsVersion, env }) {
  const versions = { wrapper: WRAPPER_VERSION, wrapperSource: await wrapperSource(), habitSensors: sensorsVersion, plugins: await pluginVersions(sensors, env) };
  const executables = [];
  const { declared, nodeDetectors } = await declaredCommands({ root, head, config, sensors, env, executables });
  if (declared) versions.declared = declared;
  Object.assign(versions, await commandVersions(root, env, executables));
  const directories = await moduleDirectories(root, executables);
  for (const name of PACKAGES) versions[name] = await installedVersions(root, directories, name);
  // A declared node module's version wherever it is installed (CH-R10-01).
  for (const [key, name] of nodeDetectors) versions.declared[key] = await installedVersions(root, directories, name);
  versions.nodeModules = {};
  for (const directory of directories) versions.nodeModules[label(root, directory)] = await installedTree(directory);
  return versions;
}
