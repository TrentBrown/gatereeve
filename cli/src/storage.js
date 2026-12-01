import { access } from 'node:fs/promises';

let loaded;
let installers;
let runStores;
let lifecycle;
for (const url of [new URL('../../plugin-src/shared/resources/storage/scratch.js', import.meta.url),
  new URL('../resources/storage/scratch.js', import.meta.url)]) {
  try {
    await access(url); loaded = await import(url.href); installers = await import(new URL('./installers.js', url).href);
    runStores = await import(new URL('./run-stores.js', url).href); lifecycle = await import(new URL('./run-store-lifecycle.js', url).href);
    break;
  }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
if (!loaded) throw new Error('GateReeve scratch helper is missing; reinstall or stage CLI resources');
export const { cleanupScratch, inspectScratch, runScratchCommand, withScratch, publishScratch } = loaded;
export const { cleanupInstallers, inspectInstallers, addInstaller, setInstallerHold, withInstallerLease } = installers;
// Persistent run stores outside every checkout (issue #173).
export { runStores, lifecycle as runStoreLifecycle };

// The protocol's workspace resolver, so CLI commands use each worktree's
// configured remote and feature exactly as the protocol does.
let contextModule;
export async function resolveWorkflowContext(options) {
  if (!contextModule) {
    for (const url of [new URL('../../plugin-src/shared/resources/protocol/context.js', import.meta.url), new URL('../resources/protocol/context.js', import.meta.url)]) {
      try { await access(url); contextModule = await import(url.href); break; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!contextModule) throw new Error('GateReeve protocol context resolver is missing; reinstall or stage CLI resources');
  }
  return contextModule.resolveWorkflowContext(options);
}

// The repositories of a worktree whose feature is already known from its
// folder (an old store found by discovery). An unconfigured worktree with a
// detached HEAD gets the protocol's unconfigured context: the worktree, with
// remote "origin". Any other resolution failure is thrown.
export async function worktreeRepositories(worktree) {
  try { const resolved = await resolveWorkflowContext({ cwd: worktree }); return { workspaceRoot: resolved.workspaceRoot, repositories: resolved.repositories }; }
  catch (error) {
    if (!/detached HEAD/u.test(error.message)) throw error;
    return { workspaceRoot: worktree, repositories: [{ alias: 'repository', path: worktree, remote: 'origin' }] };
  }
}
