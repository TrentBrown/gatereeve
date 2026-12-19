// Where a feature's run store lives (issue #173). The store is computed from
// the workspace (repository key plus feature ID) and found under the persistent
// root; nothing in the worktree points to it. An old in-worktree store is read
// in place until the first write moves it.
import { join } from 'node:path';
import { RunStoreError, runStoreRoot, inspectRoot, ensureRoot, storeIdentity, openStore, createStoreLocked, withRootLock } from '../../storage/run-stores.js';
import { legacyState, migrateLocked, recoverKeyLocked, pendingWork, otherWorktreeStores } from '../../storage/run-store-lifecycle.js';

// The resolved store directory of a context, for code that receives only the
// context (the runner comparison key). A symbol keeps it out of serialized contexts.
export const RUN_STORE_DIRECTORY = Symbol('gatereeve.runStoreDirectory');
// Operations that never change the store (the same list core.js treats as
// non-mutating, plus the adapter's own reads). They resolve it read-only: an
// old in-worktree store is read in place and never moved by them (AC6).
export const READ_ONLY_OPERATIONS = Object.freeze(['status', 'snapshot', 'next', 'read', 'review.discover', 'review.progress', 'database.inspect', 'database.history', 'milestone.check', 'coverage.status', 'followup.list', 'slice.read']);
export const storeMode = operation => READ_ONLY_OPERATIONS.includes(operation) ? 'read' : ['run.start', 'run.resume-current'].includes(operation) ? 'create' : 'write';

function lockOptions(runtime) { return runtime.runStoreLock ?? {}; }

// mode: 'read' never changes anything; 'write' recovers interrupted work and
// moves an old store; 'create' may also create a new store (run start).
// A read that can't locate or open the store (an unreadable root, store or
// origin) is a store refusal naming the feature's store, so a read-only
// operation fails rather than reporting success without it (failure model).
export async function resolveRunStore(context, options = {}) {
  try { return await resolveRunStoreUnchecked(context, options); }
  catch (error) {
    if (error instanceof RunStoreError || (options.mode ?? 'read') !== 'read') throw error;
    throw new RunStoreError(`The run store of feature ${context.featureId} can't be read (${error.message})`, 'STORE_UNSAFE');
  }
}
async function resolveRunStoreUnchecked(context, { mode = 'read', runtime = {} } = {}) {
  // The root comes from the process environment (or an explicit runtime
  // root), never from `runtime.environment`: that names entry points only, and
  // a minimal one must not send a caller to the per-user root.
  const root = runtime.runStoreRoot ?? runStoreRoot(process.env);
  const identity = await storeIdentity(context, { gitExecutable: runtime.gitExecutable ?? 'git' });
  const legacy = await legacyState(context.featureHome, context.workspaceRoot);
  const base = { root, storeKey: identity.storeKey, repositoryKey: identity.repositoryKey, legacyDirectory: legacy.directory };
  const moving = (legacy.moving ?? []).map(name => `unfinished cross-device migration: ${join(context.featureHome, name)}`);
  const inspected = await inspectRoot(root);
  const published = inspected ? await openStore(root, identity) : null;
  const pending = inspected ? await pendingWork(root, identity.storeKey) : [];
  const conflict = published && legacy.hasData ? `old store ${legacy.directory} conflicts with ${published.directory}` : null;
  if (mode === 'read') {
    const notes = [conflict, ...pending, ...moving].filter(Boolean);
    return { ...base, directory: published?.directory ?? (legacy.hasData ? legacy.directory : null),
      location: published ? 'root' : legacy.hasData ? 'legacy' : null, conflict: notes.length ? notes.join('; ') : null, origin: published?.origin ?? null };
  }
  if (conflict) throw new RunStoreError(`Conflict: ${published.directory} already holds this feature's run store, and ${legacy.directory} holds an old store for the same key. Nothing was changed; decide which to keep (the old one is never merged).`, 'CONFLICT');
  // Fast path: a published store with nothing to recover or move needs no lock.
  if (published && !pending.length && !moving.length) return { ...base, directory: published.directory, location: 'root', conflict: null, origin: published.origin };
  if (!published && !legacy.hasData && !moving.length && !pending.length && mode !== 'create') return { ...base, directory: null, location: null, conflict: null, origin: null };
  await ensureRoot(root);
  return withRootLock(root, async () => {
    await recoverKeyLocked(root, identity.storeKey, runtime.runStoreMigration ?? {});
    let store = await openStore(root, identity);
    const now = await legacyState(context.featureHome, context.workspaceRoot);
    if (store && now.hasData) throw new RunStoreError(`Conflict: ${store.directory} already holds this feature's run store, and ${now.directory} holds an old store for the same key. Nothing was changed; decide which to keep.`, 'CONFLICT');
    if (!store && now.hasData) {
      await migrateLocked(root, identity, { featureHome: context.featureHome, workspace: identity.workspace, workspaceRoot: context.workspaceRoot, ...(runtime.runStoreMigration ?? {}) });
      store = await openStore(root, identity);
    }
    if (!store && mode === 'create') {
      const elsewhere = await otherWorktreeStores(context, { gitExecutable: runtime.gitExecutable ?? 'git' });
      if (elsewhere.length) throw new RunStoreError(`An old run store for feature ${context.featureId} is still in another worktree (${elsewhere.map(item => item.directory).join(', ')}). Run gatereeve store migrate there first, so that run isn't stranded.`, 'OLD_STORE_ELSEWHERE');
      store = await createStoreLocked(root, identity);
    }
    return { ...base, directory: store?.directory ?? null, location: store ? 'root' : null, conflict: null, origin: store?.origin ?? null };
  }, lockOptions(runtime));
}
