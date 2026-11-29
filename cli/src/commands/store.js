// `gatereeve store`: run stores outside every checkout (issue #173).
import { Command } from 'commander';
import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { runStores, runStoreLifecycle as lifecycle, resolveWorkflowContext } from '../storage.js';

export const PERMANENT = 'Removal is permanent. The harvested telemetry is redacted and is not a backup the store could be restored from.';

export function describeStoreRow(row) {
  const lines = [`${row.removable ? 'removable' : 'kept'}: ${row.featureId ?? '(unknown feature)'} [${row.storeKey}${row.fingerprintId ? `:${row.fingerprintId}` : ''}]`];
  if (row.repositoryKey) lines.push(`  repository: ${row.repositoryKey}`);
  if (row.checkout) lines.push(`  checkout: ${row.checkout}`);
  lines.push(`  phase: ${row.phase ?? 'unknown'} · last change: ${row.lastChange ?? 'unknown'} · harvest: ${row.harvest ?? 'unknown'}`);
  for (const reason of row.reasons ?? []) lines.push(`  ${reason}`);
  return lines.join('\n');
}

async function confirm(row) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(describeStoreRow(row));
    console.log(`  ${PERMANENT}`);
    return /^y(es)?$/iu.test((await rl.question(`Remove the run store ${row.storeKey}:${row.fingerprintId} (${row.featureId})? [y/N] `)).trim());
  } finally { rl.close(); }
}

export async function sweepStores({ root = runStores.runStoreRoot(), apply = false, remove = [], ask = confirm } = {}) {
  const preview = await lifecycle.previewStores(root);
  if (!apply && !remove.length) return { ...preview, applied: false, removed: [], kept: [] };
  const maintenance = preview.exists ? await lifecycle.sweepMaintenance(root) : { recovered: [], pruned: [] };
  const current = await lifecycle.previewStores(root);
  const removed = [], kept = [];
  const targets = remove.length ? remove.map(item => {
    const [storeKey, id] = String(item).split(':');
    if (!id) throw new Error(`--remove needs <storeKey>:<fingerprint ID> as the preview shows it, not a bare store key (${item})`);
    return { storeKey, id };
  }) : current.stores.filter(row => row.removable).map(row => ({ storeKey: row.storeKey, id: row.fingerprintId, row }));
  for (const target of targets) {
    if (!remove.length && !await ask(target.row)) { kept.push({ storeKey: target.storeKey, reasons: ['not confirmed'] }); continue; }
    const result = await lifecycle.removeStore(root, target.storeKey, target.id);
    (result.outcome === 'removed' ? removed : kept).push(result);
  }
  return { ...current, applied: true, removed, kept, recovered: maintenance.recovered, pruned: maintenance.pruned };
}

export async function migrateStores({ cwd = process.cwd(), all = null, openJobs = false, root = runStores.runStoreRoot() } = {}) {
  if (all) {
    const rows = [];
    for (const item of await lifecycle.oldStoresIn(resolve(all))) {
      // Each worktree's own configuration names its remote; the key must be
      // the one the protocol computes there (never an assumed "origin").
      let resolved;
      try { resolved = await resolveWorkflowContext({ cwd: item.worktree }); }
      catch (error) {
        // An unconfigured worktree uses the protocol's unconfigured context
        // (its repository with remote "origin"); only a detached HEAD stops
        // that context, and the feature is already known from its folder.
        if (!/detached HEAD/u.test(error.message)) { rows.push({ worktree: item.worktree, featureId: item.featureId, outcome: `refused: the workspace configuration could not be resolved (${error.message})` }); continue; }
        resolved = { workspaceRoot: item.worktree, repositories: [{ alias: 'repository', path: item.worktree, remote: 'origin' }] };
      }
      const context = { featureId: item.featureId, featureHome: item.featureHome, workspaceRoot: resolved.workspaceRoot, repositories: resolved.repositories };
      rows.push({ worktree: item.worktree, ...await lifecycle.migrateFeature(context, { root, allowUnownedJobs: openJobs }) });
    }
    return { root, stores: rows };
  }
  const context = await resolveWorkflowContext({ cwd });
  return { root, stores: [await lifecycle.migrateFeature(context, { root, allowUnownedJobs: openJobs })] };
}

export function storeCommands() {
  const root = new Command('store').description('Inspect, move and clean up run stores kept outside every checkout');
  root.command('migrate').description('Move old in-worktree run stores (docs/issues/<feature>/.gatereeve-current/) to the run-store root')
    .option('--all <checkout>', 'Move every idle old store in this checkout and its linked worktrees')
    .option('--open-jobs', 'Also move a store whose open jobs have no owner record (never one with a live owner)')
    .option('--json', 'Print structured results')
    .action(async options => {
      const result = await migrateStores({ all: options.all ?? null, openJobs: options.openJobs === true });
      if (options.json) { console.log(JSON.stringify(result, null, 2)); return; }
      if (!result.stores.length) console.log('No old run stores found.');
      for (const row of result.stores) console.log(`${row.outcome}: ${row.featureId}${row.worktree ? ` in ${row.worktree}` : ''}${row.directory ? ` -> ${row.directory}` : ''}`);
    });
  root.command('sweep').description('Preview run stores and remove harvested ones with confirmation')
    .option('--apply', 'Remove removable stores after a per-store confirmation at a terminal')
    .option('--remove <store...>', 'Remove the named stores, each as <storeKey>:<fingerprint ID> from the preview')
    .option('--json', 'Print structured results')
    .action(async options => {
      if (options.apply && !process.stdin.isTTY) throw new Error('--apply needs a terminal for per-store confirmation; name stores with --remove <storeKey>:<fingerprint ID> instead');
      const result = await sweepStores({ apply: options.apply === true, remove: options.remove ?? [] });
      if (options.json) { console.log(JSON.stringify(result, null, 2)); return; }
      console.log(`Run-store root: ${result.root}${result.exists ? '' : ' (not created yet)'}`);
      for (const row of result.stores) console.log(describeStoreRow(row));
      for (const path of result.interrupted) console.log(`interrupted removal or migration: ${path}`);
      for (const orphan of result.orphanReceipts) console.log(`orphan receipt: ${orphan.path}`);
      if (!result.applied) console.log(`\nPreview only. ${PERMANENT} Use --apply to confirm each removal, or --remove <storeKey>:<fingerprint ID>.`);
      else {
        for (const row of result.removed) console.log(`removed: ${row.storeKey}`);
        for (const row of result.kept) console.log(`kept: ${row.storeKey} — ${(row.reasons ?? []).join('; ')}`);
        for (const row of result.recovered ?? []) console.log(`recovered: ${row.storeKey} ${row.kind} ${row.outcome}`);
        for (const row of result.pruned ?? []) console.log(`pruned orphan receipt: ${row.path}`);
      }
    });
  return root;
}
