// Pre-dispatch sandbox mount preflight (#249). Warren's local runtime mounts
// only the paths the project's host clone `burrow.toml` lists under
// `[sandbox] read_only_paths`; a workload that cannot see the GateReeve
// package, its Node toolchain or its lease directory spends money and
// delivers nothing. Check them before anything is reserved or sent.
import { existsSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { requireThat } from './contracts.js';

// Warren's single-line string array (src/runtime/local/profile.ts).
function stringArray(value) {
  if (!value.startsWith('[') || !value.endsWith(']')) return undefined;
  const inner = value.slice(1, -1).trim();
  if (inner === '') return [];
  const items = [];
  for (const raw of inner.split(',')) {
    const item = raw.trim();
    const quoted = (item.startsWith('"') && item.endsWith('"')) || (item.startsWith("'") && item.endsWith("'"));
    if (!quoted) return undefined;
    items.push(item.slice(1, -1));
  }
  return items;
}

// `[sandbox] read_only_paths`, read with Warren's line-based rules: `#` to
// the end of the line is removed, the last assignment wins, and anything but
// a single-line string array yields no paths.
export function sandboxReadOnlyPaths(body) {
  let inSandbox = false, paths;
  for (const raw of String(body).split('\n')) {
    const line = raw.replace(/#.*$/u, '').trim();
    if (line === '') continue;
    if (line.startsWith('[')) { inSandbox = line === '[sandbox]'; continue; }
    const eq = line.indexOf('=');
    if (!inSandbox || eq === -1) continue;
    if (line.slice(0, eq).trim() === 'read_only_paths') paths = stringArray(line.slice(eq + 1).trim());
  }
  return paths ?? [];
}

const expandHome = (path, home) => path === '~' ? home : path.startsWith('~/') ? join(home, path.slice(2)) : path;
const covers = (entry, path) => path === entry || path.startsWith(entry.endsWith('/') ? entry : entry + '/');

// Refuse a dispatch whose sandbox would not mount the package root, the Node
// executable (and its real path) and the lease directory, naming each one
// and the remedy. Only Warren's local runtime is supported.
export async function requireWarrenSandboxMounts({ instance, project, bootstrapConfig, home = homedir(), read = readFile, exists = existsSync }) {
  requireThat(instance?.runtime === 'local',
    `Warren sandbox mounts can only be checked for the local runtime (observed ${String(instance?.runtime ?? 'none').slice(0, 40)}); dispatch refused`);
  const root = project?.localPath;
  requireThat(typeof root === 'string' && root.startsWith('/') && resolve(root) === root,
    'Warren did not report the project\'s absolute localPath, so its sandbox mounts cannot be checked; dispatch refused');
  const { packageRoot, nodePath, leaseDirectory } = bootstrapConfig ?? {};
  requireThat([packageRoot, nodePath, leaseDirectory].every(path => typeof path === 'string' && path.startsWith('/')),
    'Dispatch needs the admitted package root, Node executable and lease directory');
  const file = join(root, 'burrow.toml');
  // Warren treats a missing or unreadable file as no [sandbox] section.
  const body = await read(file, 'utf8').catch(() => '');
  const entries = sandboxReadOnlyPaths(body).map(path => expandHome(path, home)).filter(path => path.startsWith('/') && exists(path));
  const real = await realpath(nodePath);
  const required = [['package root', packageRoot], ['Node executable', nodePath],
    ...(real === nodePath ? [] : [['Node executable real path', real]]), ['lease directory', leaseDirectory]];
  const missing = required.filter(([, path]) => !entries.some(entry => covers(entry, path)));
  requireThat(missing.length === 0, `Warren sandbox cannot see ${missing.map(([role, path]) => `the ${role} ${path}`).join(', ')}. `
    + `Add ${missing.length > 1 ? 'these paths' : 'this path'} (or a directory containing ${missing.length > 1 ? 'them' : 'it'}) to [sandbox] read_only_paths `
    + `in ${file}, the Warren project's host clone, then dispatch again. Nothing was reserved or spent.`);
  return { file, checked: required.map(([role, path]) => ({ role, path })) };
}
