import { PASSIVE_READER } from '../../../plugin-src/shared/resources/protocol/current/runner-profile.js';
import { join, relative, isAbsolute } from 'node:path';
import { readdir, realpath, lstat } from 'node:fs/promises';
import { resolveWorkflowContext } from '../../../plugin-src/shared/resources/protocol/context.js';
import { CurrentCore } from '../../../plugin-src/shared/resources/protocol/current/core.js';
import { CurrentStore, readSafe } from '../../../plugin-src/shared/resources/protocol/current/store.js';
import {
  openStore,
  readOrigin,
  inspectRoot,
  runStoreRoot,
  STORES,
  storeIdentity,
} from '../../../plugin-src/shared/resources/storage/run-stores.js';
function inside(roots, path) {
  return roots.some((root) => {
    const part = relative(root, path);
    return part !== '..' && !part.startsWith('../') && !isAbsolute(part);
  });
}
async function marked(path) {
  for (const name of ['.agentic-workflow.json', '.git']) {
    try {
      await lstat(join(path, name));
      return true;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return false;
}
async function findRoots(roots, problems) {
  const paths = new Set();
  for (const root of roots) {
    try {
      if ((await realpath(root)) !== root) throw Error();
      if (await marked(root)) {
        paths.add(root);
        continue;
      }
      for (const entry of await readdir(root, { withFileTypes: true })) {
        if (!entry.name.startsWith('.') && entry.isDirectory() && (await marked(join(root, entry.name))))
          paths.add(join(root, entry.name));
      }
    } catch {
      problems.push('Configured workspace unavailable');
    }
  }
  return paths;
}
async function fromWorkspace(dir, roots) {
  const repository = await primary(dir);
  const context = await resolveWorkflowContext({ cwd: dir, repository });
  try {
    if ((await realpath(context.featureHome)) !== context.featureHome || !inside(roots, context.featureHome))
      throw Error();
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (
    !inside(roots, context.workspaceRoot) ||
    (await realpath(context.workspaceRoot)) !== context.workspaceRoot
  )
    throw Error();
  for (const r of context.repositories) if (!inside(roots, await realpath(r.path))) throw Error();
  const { storeKey, workspace, checkout } = await storeIdentity(context);
  // Keep the resolver's WeakMap identity intact through all Core checks.
  context[PASSIVE_READER] = true;
  const core = await CurrentCore.at(context, {}, { mode: 'read' });
  if (core.store.resolved?.conflict) throw Error();
  const origin = core.store.resolved?.origin;
  verifyOrigin(origin, workspace, storeKey, checkout);
  if (!(await core.store.active())) {
    if (origin) throw Error();
    return null;
  }
  return { core, id: storeKey, live: true };
}
function verifyOrigin(origin, workspace, storeKey, checkout) {
  if (
    origin &&
    (origin.checkout !== checkout || origin.workspace !== workspace || origin.storeKey !== storeKey)
  )
    throw Error();
}
async function retained(root, name, roots) {
  if (!/^[0-9a-f]{64}$/.test(name)) return;
  const dir = join(root, STORES, name);
  if (!(await lstat(dir)).isDirectory()) throw Error();
  const origin = await readOrigin(dir);
  if (origin.storeKey !== name || !inside(roots, origin.workspace)) return;
  if (origin.featureId.split('/').some((x) => !x || x === '.' || x === '..' || x.includes('\\')))
    throw Error();
  const opened = await openStore(root, origin);
  if (!opened || opened.origin.storeId !== origin.storeId) throw Error();
  const home = join(origin.workspace, 'docs', 'issues', origin.featureId);
  const context = {
    featureId: origin.featureId,
    workspaceRoot: origin.workspace,
    featureHome: home,
    repositories: [],
  };
  const core = new CurrentCore({ ...context, [PASSIVE_READER]: true }, new CurrentStore(home, dir));
  if (!(await core.store.active())) throw Error();
  return { core, id: name, live: false };
}
async function addRetained(entries, roots, problems) {
  try {
    const root = runStoreRoot();
    if (!(await inspectRoot(root))) {
      problems.push('Store root unavailable');
      return;
    }
    for (const key of await readdir(join(root, STORES))) {
      if (entries.has(key)) continue;
      try {
        const row = await retained(root, key, roots);
        if (row) entries.set(key, row);
      } catch {
        problems.push('Retained history unreadable');
      }
    }
  } catch {
    problems.push('Cannot inspect retained stores');
  }
}
export async function inventory(roots, problems) {
  const entries = new Map(),
    conflicts = new Set();
  for (const path of await findRoots(roots, problems)) {
    try {
      const row = await fromWorkspace(path, roots);
      if (!row) continue;
      const prior = entries.get(row.id);
      if (prior && prior.core.context.workspaceRoot !== row.core.context.workspaceRoot) {
        conflicts.add(row.id);
        problems.push('Conflicting workspace origins');
        continue;
      }
      entries.set(row.id, row);
    } catch {
      problems.push('A workspace could not be verified');
    }
  }
  await addRetained(entries, roots, problems);
  for (const id of conflicts) entries.delete(id);
  return entries;
}

async function primary(dir) {
  let repository = null;
  try {
    const raw = JSON.parse(await readSafe(dir, '.agentic-workflow.json'));
    repository = Object.keys(raw.repositories)[0];
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return repository;
}
