// Run-store lifecycle (issue #173): migration of old in-worktree stores,
// recovery of interrupted migrations and removals, the cleanup sweep and
// receipt pruning. Every mutation here runs under the root's maintenance lock.
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  stagingPrefix, faultPoint, RunStoreError, STORES, CURRENT_DATABASE, defaultUid, ensureRoot, inspectRoot, withRootLock, storePath, incomingPath, intentPath,
  openStore, readOrigin, makeOrigin, writeOrigin, validateOrigin, storeFingerprint, databaseFingerprint, objectsFingerprint, objectNames,
  readReceipt, harvestState, receiptPath, fingerprintId, sameFingerprint, currentDatabase, storeKeyFor,
} from './run-stores.js';
import { processIdentity } from './scratch.js';

const run = promisify(execFile);
const absent = error => error?.code === 'ENOENT';
const assert = (condition, message, code) => { if (!condition) throw new RunStoreError(message, code); };
export const LEGACY_FOLDER = '.gatereeve-current';
export const MOVING_PREFIX = '.gatereeve-moving-';
export const STALE_DAYS = 30;
// Held past deletion so a writer still waiting (2-second busy timeout in every
// GateReeve version) fails instead of committing into a deleted copy (D32).
export const COPY_LOCK_GRACE_MS = 3000;
export const REMOVAL_BUSY_TIMEOUT_MS = 10_000;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- helpers

async function info(path) { try { return await lstat(path); } catch (error) { if (absent(error)) return null; throw error; } }
async function names(path) { try { return await readdir(path); } catch (error) { if (absent(error)) return []; throw error; } }
async function writeAtomic(path, bytes, mode = 0o600) {
  const pending = join(dirname(path), `${stagingPrefix(basename(path))}${randomUUID()}.pending`);
  const handle = await open(pending, 'wx', mode);
  try { await handle.writeFile(bytes); faultPoint(`write:${basename(path)}`); await handle.sync(); } finally { await handle.close(); }
  await rename(pending, path);
}
async function sha256File(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { return createHash('sha256').update(await handle.readFile()).digest('hex'); } finally { await handle.close(); }
}
// Every file below `path`, refusing symbolic links (AC6). With `dirs`, the
// directories (empty ones included) are collected too.
async function walk(path, base = path, out = [], dirs = null) {
  for (const name of await names(path)) {
    const full = join(path, name), stat = await lstat(full);
    assert(!stat.isSymbolicLink(), `Refusing to follow a symbolic link in an old run store: ${full}`, 'LEGACY_SYMLINK');
    if (stat.isDirectory()) { dirs?.push(relative(base, full)); await walk(full, base, out, dirs); }
    else if (stat.isFile()) out.push(relative(base, full));
    else throw new RunStoreError(`Unsupported entry in an old run store: ${full}`, 'LEGACY_UNSAFE');
  }
  return out;
}
const isDatabaseFile = name => /^workflow\.sqlite(?:\.current-\d+)?$/u.test(name);

// ---------------------------------------------------------------- old stores

// An old in-worktree store: `<featureHome>/.gatereeve-current/` holding 1 or
// more entries besides `.gitignore`. Symbolic links anywhere on its path or
// inside it are refused, never followed.
export async function legacyState(featureHome, workspaceRoot) {
  // Components of the feature home below the workspace root (AC6).
  const local = relative(resolve(workspaceRoot), resolve(featureHome));
  assert(!local.startsWith('..'), `Feature home ${featureHome} is outside its workspace`, 'LEGACY_UNSAFE');
  let at = resolve(workspaceRoot);
  for (const part of local ? local.split(/[\\/]/u) : []) {
    at = join(at, part);
    const stat = await info(at);
    if (!stat) return { present: false, hasData: false, directory: join(featureHome, LEGACY_FOLDER), moving: [] };
    assert(!stat.isSymbolicLink(), `Refusing a feature home through a symbolic link: ${at}`, 'LEGACY_SYMLINK');
  }
  const directory = join(featureHome, LEGACY_FOLDER);
  const stat = await info(directory);
  const moving = (await names(featureHome)).filter(name => name.startsWith(MOVING_PREFIX));
  if (!stat) return { present: false, hasData: false, directory, moving };
  assert(!stat.isSymbolicLink() && stat.isDirectory(), `Refusing an old run store that is not a real directory: ${directory}`, 'LEGACY_SYMLINK');
  const entries = await names(directory);
  await walk(directory);
  // An interrupted .gitignore restore leaves its own staging file; it is not data.
  const ignoreStaging = name => name.startsWith(stagingPrefix('.gitignore')) && name.endsWith('.pending');
  return { present: true, hasData: entries.some(name => name !== '.gitignore' && !ignoreStaging(name)), directory, entries, moving };
}

// Open jobs recorded in an old database, judged by their owner process (D33).
export async function openJobs(directory, { probe = processIdentity } = {}) {
  const found = [];
  for (const name of (await names(directory)).filter(isDatabaseFile)) {
    let db;
    try { db = new DatabaseSync(join(directory, name), { readOnly: true }); } catch { continue; }
    try {
      const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='jobs'").get();
      if (!table) continue;
      const open = db.prepare('SELECT id FROM jobs WHERE claimed=1 AND body IS NULL').all().map(row => row.id);
      if (!open.length) continue;
      const owners = new Map();
      const events = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='events'").get()
        ? db.prepare("SELECT body FROM events WHERE body LIKE '%JOB_STARTED%'").all() : [];
      for (const row of events) {
        try { const event = JSON.parse(row.body); if (event.type === 'JOB_STARTED') owners.set(event.payload?.jobId, event.payload?.owner ?? null); } catch { /* skip */ }
      }
      for (const id of open) {
        const owner = owners.get(id) ?? null;
        let status = 'unrecorded';
        if (owner?.processId) {
          let started;
          try { started = await probe(owner.processId); } catch { started = undefined; }
          status = started === undefined ? 'unknown' : started === owner.processStartedAt ? 'alive' : 'gone';
        }
        found.push({ database: name, jobId: id, owner, status });
      }
    } finally { db.close(); }
  }
  return found;
}

// D26: an old store of this feature in another worktree of the repository.
export async function otherWorktreeStores(context, { gitExecutable = 'git' } = {}) {
  if ((context.repositories ?? []).length !== 1) return [];
  const repository = context.repositories[0];
  let listing;
  try { listing = (await run(gitExecutable, ['worktree', 'list', '--porcelain'], { cwd: repository.path })).stdout; }
  catch { return []; }
  const here = resolve(context.workspaceRoot);
  const found = [];
  for (const line of listing.split('\n')) {
    if (!line.startsWith('worktree ')) continue;
    const path = resolve(line.slice(9));
    if (path === here) continue;
    const state = await legacyState(join(path, 'docs', 'issues', context.featureId), path);
    if (state.hasData || state.moving?.length) found.push({ worktree: path, directory: state.directory });
  }
  return found;
}

// ---------------------------------------------------------------- migration

async function readIntent(root, storeKey) {
  const path = intentPath(root, storeKey);
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (absent(error)) return null; throw new RunStoreError(`Unreadable migration intent ${path}: ${error.message}`, 'MIGRATION_INTENT'); }
}
const saveIntent = (root, intent) => writeAtomic(intentPath(root, intent.storeKey), `${JSON.stringify(intent, null, 2)}\n`);

// Default filesystem moves, replaceable in tests to inject a cross-device error.
export const filesystem = Object.freeze({ rename, copyFile });

async function restoreGitignore(intent) {
  if (intent.gitignore === null) return;
  const bytes = Buffer.from(intent.gitignore, 'base64');
  const directory = intent.stateFolder;
  await mkdir(directory, { recursive: true });
  for (const name of await names(directory)) if (name.startsWith(stagingPrefix('.gitignore')) && name.endsWith('.pending')) await rm(join(directory, name), { force: true });
  const current = await readFile(join(directory, '.gitignore')).catch(() => null);
  if (!current || !current.equals(bytes)) await writeAtomic(join(directory, '.gitignore'), bytes, 0o644);
}

// A same-device move keeps the old folder whole, `.gitignore` included (AC7);
// the worktree gets its own copy back from the intent record.
async function publishMigration(root, intent, fs = filesystem) {
  const staging = incomingPath(root, intent.storeKey);
  // A missing, unparsable or different origin.json (an interrupted write) is
  // rewritten from the intent record, by staging file and rename.
  let valid = false;
  try { valid = (await readOrigin(staging)).storeId === intent.origin.storeId; } catch { valid = false; }
  if (!valid) await writeOrigin(staging, intent.origin);
  // An interrupted origin write leaves its own staging file; it is not store
  // data. Every other entry, a carried-over .pending- file included, is kept.
  for (const name of await names(staging)) if (name.startsWith(stagingPrefix('origin.json')) && name.endsWith('.pending')) await rm(join(staging, name), { force: true });
  faultPoint('migrate:before-publish');
  await fs.rename(staging, storePath(root, intent.storeKey));
  faultPoint('migrate:after-publish');
  intent.phase = 'published'; await saveIntent(root, intent);
  await rm(intentPath(root, intent.storeKey), { force: true });
}

async function copyMode(root, intent, { fs = filesystem, hooks = {} } = {}) {
  const source = intent.movingFolder, staging = incomingPath(root, intent.storeKey);
  if (intent.phase !== 'verified') {
    const databases = [];
    try {
      // Every database file in the detached folder is held exclusively while
      // it is copied, so no database can change during the copy (AC7).
      for (const name of (await names(source)).filter(isDatabaseFile)) {
        const db = new DatabaseSync(join(source, name));
        db.exec('PRAGMA busy_timeout = 10000');
        db.exec('BEGIN EXCLUSIVE');
        databases.push(db);
      }
      await rm(staging, { recursive: true, force: true });
      await mkdir(staging, { mode: 0o700 });
      const dirs = [];
      const files = (await walk(source, source, [], dirs)).filter(path => !path.endsWith('-shm'));
      // Every directory is created, empty ones included, then every file.
      for (const dir of dirs) await mkdir(join(staging, dir), { recursive: true, mode: 0o700 });
      for (const file of files) {
        await mkdir(dirname(join(staging, file)), { recursive: true, mode: 0o700 });
        await fs.copyFile(join(source, file), join(staging, file), constants.COPYFILE_EXCL);
      }
      faultPoint('migrate:copied');
      intent.phase = 'copied'; await saveIntent(root, intent); await hooks.after?.('copied');
      for (const file of files) assert(await sha256File(join(source, file)) === await sha256File(join(staging, file)), `Copied file differs from its source: ${file}`, 'MIGRATION_VERIFY');
      const copiedDirs = []; await walk(staging, staging, [], copiedDirs);
      for (const dir of dirs) assert(copiedDirs.includes(dir), `Copied store lacks the directory ${dir}`, 'MIGRATION_VERIFY');
      faultPoint('migrate:verified');
      intent.phase = 'verified'; await saveIntent(root, intent); await hooks.after?.('verified');
      await deleteSource(source);
      faultPoint('migrate:source-deleted');
      await delay(hooks.graceMs ?? COPY_LOCK_GRACE_MS);
    } finally { for (const db of databases) { try { db.exec('ROLLBACK'); } catch { /* deleted */ } db.close(); } }
  } else await deleteSource(source);
}
// Database files last, so a partial deletion never leaves objects without rows.
async function deleteSource(source) {
  if (!await info(source)) return;
  for (const name of (await names(source)).filter(name => !/^workflow\.sqlite/u.test(name))) await rm(join(source, name), { recursive: true, force: true });
  await rm(source, { recursive: true, force: true });
}

// Continue a migration from its intent record. The observed folders win over a
// stale phase (AC7).
async function continueMigration(root, intent, options = {}) {
  const { fs = filesystem, hooks = {} } = options;
  const published = await info(storePath(root, intent.storeKey));
  if (published) {
    const origin = await readOrigin(storePath(root, intent.storeKey)).catch(() => null);
    if (origin?.storeId === intent.origin.storeId) {
      if (intent.mode === 'copy') await deleteSource(intent.movingFolder);
      await restoreGitignore(intent);
      await rm(intentPath(root, intent.storeKey), { force: true });
      return { outcome: 'recovered', directory: storePath(root, intent.storeKey) };
    }
    throw new RunStoreError(`A different store already holds ${storePath(root, intent.storeKey)}; the migration of ${intent.stateFolder} is left for the human`, 'MIGRATION_CONFLICT');
  }
  const staging = incomingPath(root, intent.storeKey);
  // A crash right after the cross-device fallback renamed the old folder aside
  // leaves the intent in rename mode with the source in the moving folder.
  if (intent.mode === 'rename' && !await info(staging) && await info(intent.movingFolder)) {
    intent.mode = 'copy'; intent.origin.migratedFrom.method = 'copy'; intent.phase = 'detached';
    await saveIntent(root, intent);
  }
  if (intent.mode === 'rename') {
    if (!await info(staging)) {
      const legacy = await info(intent.stateFolder);
      assert(legacy, `Migration of ${intent.stateFolder} has neither its source nor its staging folder; inspect ${intentPath(root, intent.storeKey)}`, 'MIGRATION_LOST');
      try { await fs.rename(intent.stateFolder, staging); }
      catch (error) {
        if (error.code !== 'EXDEV') throw error;
        intent.mode = 'copy'; intent.origin.migratedFrom.method = 'copy';
        await fs.rename(intent.stateFolder, intent.movingFolder);
      }
      faultPoint('migrate:detached');
      intent.phase = 'detached'; await saveIntent(root, intent); await hooks.after?.('detached');
    }
    if (intent.mode === 'rename') {
      await restoreGitignore(intent);
      await publishMigration(root, intent, fs); await hooks.after?.('published');
      return { outcome: 'moved', method: 'rename', directory: storePath(root, intent.storeKey) };
    }
  }
  // Copy mode.
  if (intent.phase === 'detaching') {
    if (!await info(intent.movingFolder)) {
      assert(await info(intent.stateFolder), `Migration of ${intent.stateFolder} has lost its source`, 'MIGRATION_LOST');
      await fs.rename(intent.stateFolder, intent.movingFolder);
    }
    intent.phase = 'detached'; await saveIntent(root, intent); await hooks.after?.('detached');
  }
  await restoreGitignore(intent);
  await copyMode(root, intent, { fs, hooks });
  await publishMigration(root, intent, fs); await hooks.after?.('published');
  return { outcome: 'moved', method: 'copy', directory: storePath(root, intent.storeKey) };
}

// Move an old store into the root (AC6). Call with the maintenance lock held.
export async function migrateLocked(root, identity, { featureHome, workspace, workspaceRoot = null, allowUnownedJobs = false, probe = processIdentity, now = () => new Date(), ...options } = {}) {
  const pending = await readIntent(root, identity.storeKey);
  if (pending) return continueMigration(root, pending, options);
  const legacy = await legacyState(featureHome, workspaceRoot ?? workspace);
  const published = await openStore(root, identity);
  if (published) {
    assert(!legacy.hasData, `Conflict: ${published.directory} already holds this feature's store, and ${legacy.directory} holds an old store for the same key. Nothing was moved; decide which to keep.`, 'CONFLICT');
    return { outcome: 'already moved', directory: published.directory };
  }
  if (!legacy.hasData) return { outcome: 'nothing to move' };
  for (const job of await openJobs(legacy.directory, { probe })) {
    assert(job.status !== 'alive', `Old store ${legacy.directory} has a running job (${job.jobId}); migrate it after the job finishes`, 'OPEN_JOB');
    assert(job.status !== 'unknown', `Old store ${legacy.directory} has a job (${job.jobId}) whose owner process can't be checked`, 'OPEN_JOB');
    assert(job.status !== 'unrecorded' || allowUnownedJobs, `Old store ${legacy.directory} has an open job (${job.jobId}) without an owner record; run gatereeve store migrate --open-jobs to move it anyway`, 'OPEN_JOB');
  }
  const gitignore = await readFile(join(legacy.directory, '.gitignore')).catch(() => null);
  const movedAt = now().toISOString();
  const origin = makeOrigin({ ...identity, workspace }, { now, migratedFrom: { stateFolder: legacy.directory, method: 'rename', movedAt } });
  const intent = { intentVersion: 1, storeKey: identity.storeKey, phase: 'detaching', mode: 'rename', stateFolder: legacy.directory,
    movingFolder: join(featureHome, `${MOVING_PREFIX}${identity.storeKey}`), workspace, gitignore: gitignore ? gitignore.toString('base64') : null, origin, startedAt: movedAt };
  await saveIntent(root, intent);
  faultPoint('migrate:intent');
  await options.hooks?.after?.('detaching');
  return continueMigration(root, intent, options);
}

export async function migrate(root, identity, options = {}) {
  await ensureRoot(root, { uid: options.uid ?? defaultUid });
  return withRootLock(root, () => migrateLocked(root, identity, options), options.lock ?? {});
}

// ---------------------------------------------------------------- recovery

// Finish or undo interrupted work for one key (AC7, AC15). Lock held.
export async function recoverKeyLocked(root, storeKey, options = {}) {
  const outcomes = [];
  const intent = await readIntent(root, storeKey);
  if (intent) outcomes.push({ kind: 'migration', ...await continueMigration(root, intent, options) });
  for (const name of await names(join(root, STORES))) {
    const removing = name.startsWith(`.removing-${storeKey}-`), deleting = name.startsWith(`.deleting-${storeKey}-`);
    if (!removing && !deleting) continue;
    const folder = join(root, STORES, name), storeId = name.slice(name.indexOf(storeKey) + storeKey.length + 1);
    if (deleting) {
      await rm(folder, { recursive: true, force: true });
      await dropReceipt(root, storeKey, storeId);
      outcomes.push({ kind: 'removal', outcome: 'finished', folder });
    } else if (!await info(storePath(root, storeKey))) {
      await rename(folder, storePath(root, storeKey));
      outcomes.push({ kind: 'removal', outcome: 'restored', folder });
    } else outcomes.push({ kind: 'removal', outcome: 'left: a store already holds the key', folder });
  }
  return outcomes;
}
async function dropReceipt(root, storeKey, storeId) {
  const receipt = await readReceipt(root, storeKey);
  if (receipt.state === 'present' && receipt.receipt.storeId === storeId) await rm(receipt.path, { force: true });
}
// Interrupted work for one key, reported without changing anything.
export async function pendingWork(root, storeKey) {
  const found = [];
  const recover = 'gatereeve store migrate, gatereeve store sweep --apply, or the next write recovers it';
  if (await info(intentPath(root, storeKey))) found.push(`unfinished migration: ${intentPath(root, storeKey)} (${recover})`);
  for (const name of await names(join(root, STORES))) {
    if (name.startsWith(`.removing-${storeKey}-`) || name.startsWith(`.deleting-${storeKey}-`)) found.push(`interrupted removal: ${join(root, STORES, name)} (${recover})`);
  }
  return found;
}

// ---------------------------------------------------------------- sweep

const ALLOWED = [/^workflow\.sqlite\.current-(\d+)(?:-wal|-shm)?$/u, /^objects$/u, /^progress$/u, /^handoff$/u, /^runner-comparison\.key$/u,
  /^runner-key-[a-f0-9]+\.pending$/u, /^origin\.json$/u, /^\.gitignore$/u, /^\.pending-.+$/u, /^\.origin-.+\.pending$/u];

async function newestMtime(path) {
  let newest = 0;
  for (const name of await names(path)) {
    const full = join(path, name), stat = await lstat(full);
    newest = Math.max(newest, stat.isDirectory() ? await newestMtime(full) : stat.mtimeMs);
  }
  return newest;
}

// What a store holds and whether it is removable (AC14). Read-only.
export async function describeStore(root, storeKey, { now = Date.now, database = null, directory = storePath(root, storeKey) } = {}) {
  const row = { storeKey, directory, reasons: [] };
  let origin;
  try { origin = await readOrigin(directory); } catch (error) { return { ...row, state: 'invalid', reasons: [error.message], removable: false }; }
  // The origin must name the folder it is in (AC4): a copied or renamed store is refused.
  if (origin.storeKey !== storeKey) return { ...row, state: 'invalid', reasons: [`Run store ${directory} origin.json names store key ${origin.storeKey}, not this folder's`], removable: false };
  Object.assign(row, { featureId: origin.featureId, repositoryKey: origin.repositoryKey, checkout: origin.checkout, storeId: origin.storeId });
  const entries = await names(directory);
  const dbNames = new Set();
  for (const name of entries) {
    const match = ALLOWED.find(pattern => pattern.test(name));
    if (!match) row.reasons.push(/^workflow\.sqlite/u.test(name) ? `earlier-layout database (${name}): not harvested by design` : `unexpected entry: ${name}`);
    const db = /^workflow\.sqlite\.current-(\d+)/u.exec(name);
    if (db) dbNames.add(db[1]);
  }
  if (dbNames.size > 1) row.reasons.push('more than 1 current-layout database');
  const dbName = await currentDatabase(directory);
  let live = null, complete = false, jobs = 0, logical = 0, events = 0;
  if (dbName) {
    // A preview reads a private snapshot copy (database and -wal), so it never
    // leaves SQLite sidecar files in the store (AC14: the preview writes
    // nothing). Removal passes its own exclusively locked connection.
    let snapshot = null;
    if (!database) {
      snapshot = await mkdtemp(join(tmpdir(), 'gatereeve-store-preview-'));
      // A commit between the two copies would pair a database and -wal from
      // different instants: retry until both are unchanged across the copy.
      const stamp = async () => JSON.stringify(await Promise.all(['', '-wal'].map(suffix => lstat(join(directory, dbName + suffix)).then(info => [info.size, info.mtimeMs, info.ino], () => null))));
      for (let attempt = 0; ; attempt++) {
        const before = await stamp();
        for (const suffix of ['', '-wal']) {
          await rm(join(snapshot, dbName + suffix), { force: true });
          await copyFile(join(directory, dbName + suffix), join(snapshot, dbName + suffix)).catch(error => { if (!absent(error)) throw error; });
        }
        if (before === await stamp()) break;
        if (attempt >= 4) {
          await rm(snapshot, { recursive: true, force: true });
          return { ...row, state: 'busy', reasons: [`the store kept changing during the preview; preview it again`], removable: false };
        }
        await delay(50);
      }
    }
    const db = database ?? new DatabaseSync(join(snapshot, dbName), { readOnly: true });
    try {
      live = { fingerprintVersion: 1, databases: { [dbName]: databaseFingerprint(db) }, objects: objectsFingerprint(await objectNames(directory)) };
      jobs = db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE claimed=1 AND body IS NULL').get().n;
      // Only the active run decides completion: a store can retain an earlier,
      // superseded run that completed while the active one is still open.
      let activeRun = null;
      try { activeRun = JSON.parse(db.prepare("SELECT value FROM metadata WHERE key='active'").get()?.value ?? 'null')?.runId ?? null; } catch { activeRun = null; }
      for (const event of db.prepare('SELECT run_id, body FROM events').all()) {
        events += 1;
        const body = JSON.parse(event.body);
        logical = Math.max(logical, Date.parse(body.recordedAt) || 0);
        if (activeRun && event.run_id === activeRun && body.type === 'MILESTONE' && body.payload?.name === 'completion') complete = true;
      }
      const history = db.prepare('SELECT MAX(recorded_at) AS at FROM history').get().at;
      logical = Math.max(logical, Date.parse(history ?? '') || 0);
    } finally { if (!database) { db.close(); await rm(snapshot, { recursive: true, force: true }); } }
  } else row.reasons.push('no harvestable content: not removable');
  if (jobs) row.reasons.push(`${jobs} open job(s)`);
  for (const name of ['objects', 'progress', 'handoff']) logical = Math.max(logical, await newestMtime(join(directory, name)));
  const receipt = await readReceipt(root, storeKey);
  const harvest = harvestState({ origin, receipt, live });
  if (harvest.current) logical = Math.max(logical, Date.parse(receipt.receipt.harvestedAt) || 0);
  const lastChange = logical || Date.parse(origin.migratedFrom?.movedAt ?? origin.createdAt);
  const ageDays = (now() - lastChange) / DAY_MS;
  Object.assign(row, { phase: complete ? 'complete' : events ? 'in progress' : 'no run', lastChange: new Date(lastChange).toISOString(),
    harvest: harvest.state, fingerprint: live, fingerprintId: live ? fingerprintId(live) : null, openJobs: jobs });
  if (!harvest.current && live) row.reasons.push(`harvest state: ${harvest.state}`);
  if (!complete && ageDays < STALE_DAYS) row.reasons.push(`run not complete and changed ${Math.floor(ageDays)} day(s) ago (needs ${STALE_DAYS})`);
  row.removable = row.reasons.length === 0;
  return row;
}

// Preview every store in the root (AC14). Writes nothing.
export async function previewStores(root, options = {}) {
  const inspected = await inspectRoot(root, options);
  if (!inspected) return { root, exists: false, stores: [], interrupted: [], orphanReceipts: [] };
  const stores = [], interrupted = [];
  for (const name of (await names(join(root, STORES))).sort()) {
    if (/^[0-9a-f]{64}$/u.test(name)) stores.push(await describeStore(root, name, options));
    else if (/^\.(removing|deleting)-/u.test(name) || name.startsWith('.migrating-')) interrupted.push(join(root, STORES, name));
  }
  return { root, exists: true, stores, interrupted, orphanReceipts: await orphanReceipts(root) };
}

// Receipts whose storeId no store, staging or removal folder of their key holds.
export async function orphanReceipts(root) {
  const orphans = [];
  const folders = await names(join(root, STORES));
  for (const name of await names(join(root, 'receipts'))) {
    if (name.startsWith('.tmp-') || !name.endsWith('.json')) continue;
    const key = name.slice(0, -5);
    const receipt = await readReceipt(root, key);
    const holders = new Set();
    for (const folder of [key, `.incoming-${key}`]) {
      // Only an origin naming this key holds its receipt (a copied store doesn't).
      try { const origin = await readOrigin(join(root, STORES, folder)); if (origin.storeKey === key) holders.add(origin.storeId); } catch { /* none */ }
    }
    for (const folder of folders) if (folder.startsWith(`.removing-${key}-`) || folder.startsWith(`.deleting-${key}-`)) holders.add(folder.slice(folder.indexOf(key) + key.length + 1));
    const storeId = receipt.state === 'present' ? receipt.receipt.storeId : null;
    if (storeId ? !holders.has(storeId) : holders.size === 0) orphans.push({ storeKey: key, path: join(root, 'receipts', name) });
  }
  return orphans;
}

// Remove one store bound to the fingerprint the human confirmed (AC15).
export async function removeStore(root, storeKey, confirmedId, options = {}) {
  const { now = Date.now, hooks = {} } = options;
  return withRootLock(root, async () => {
    await recoverKeyLocked(root, storeKey, options);
    const before = await describeStore(root, storeKey, { now });
    if (!before.removable) return { storeKey, outcome: 'kept', reasons: before.reasons };
    if (before.fingerprintId !== confirmedId) return { storeKey, outcome: 'kept', reasons: ['changed since confirmation'] };
    const holding = join(root, STORES, `.removing-${storeKey}-${before.storeId}`);
    await rename(storePath(root, storeKey), holding);
    faultPoint('remove:renamed');
    await hooks.after?.('renamed');
    let db = null, restore = true;
    try {
      const dbName = await currentDatabase(holding);
      db = new DatabaseSync(join(holding, dbName));
      db.exec(`PRAGMA busy_timeout = ${REMOVAL_BUSY_TIMEOUT_MS}`);
      db.exec('BEGIN EXCLUSIVE');
      // Re-check in place, as if the store were still published.
      const recheck = await describeStore(root, storeKey, { now, database: db, directory: holding });
      if (!recheck.removable || recheck.fingerprintId !== confirmedId) return { storeKey, outcome: 'kept', reasons: recheck.removable ? ['changed since confirmation'] : recheck.reasons };
      const deleting = join(root, STORES, `.deleting-${storeKey}-${before.storeId}`);
      await rename(holding, deleting);
      restore = false;
      faultPoint('remove:committed');
      await hooks.after?.('committed');
      await dropReceipt(root, storeKey, before.storeId);
      await rm(deleting, { recursive: true, force: true });
      return { storeKey, outcome: 'removed' };
    } finally {
      if (db) { try { db.exec('ROLLBACK'); } catch { /* deleted */ } db.close(); }
      if (restore && await info(holding)) await rename(holding, storePath(root, storeKey));
    }
  }, options.lock ?? {});
}

export async function pruneReceipts(root, options = {}) {
  return withRootLock(root, async () => {
    const pruned = [];
    for (const orphan of await orphanReceipts(root)) { await rm(orphan.path, { force: true }); pruned.push(orphan); }
    return pruned;
  }, options.lock ?? {});
}

export { storeKeyFor, sameFingerprint, storeFingerprint, receiptPath, validateOrigin, utimes };

// ---------------------------------------------------------------- commands

// `gatereeve store migrate` for one resolved feature context (AC9). Outcomes:
// moved, already moved, nothing to move, conflict, refused: <reason>, recovered.
export async function migrateFeature(context, { root, allowUnownedJobs = false, gitExecutable = 'git', ...options } = {}) {
  const { runStoreRoot, storeIdentity } = await import('./run-stores.js');
  root ??= runStoreRoot();
  const identity = await storeIdentity(context, { gitExecutable });
  const row = { featureId: context.featureId, storeKey: identity.storeKey, oldStore: join(context.featureHome, LEGACY_FOLDER) };
  try {
    const legacy = await legacyState(context.featureHome, context.workspaceRoot);
    const existing = await inspectRoot(root);
    const pending = existing ? await pendingWork(root, identity.storeKey) : [];
    if (!legacy.hasData && !legacy.moving?.length && !pending.length) {
      const store = existing ? await openStore(root, identity) : null;
      return { ...row, outcome: store ? 'already moved' : 'nothing to move', directory: store?.directory ?? null };
    }
    await ensureRoot(root, { uid: options.uid ?? defaultUid });
    return await withRootLock(root, async () => {
      const recovered = await recoverKeyLocked(root, identity.storeKey, options);
      const moved = await migrateLocked(root, identity, { featureHome: context.featureHome, workspace: identity.workspace, workspaceRoot: context.workspaceRoot, allowUnownedJobs, ...options });
      const outcome = moved.outcome === 'moved' ? `moved (${moved.method})` : recovered.length && ['nothing to move', 'already moved', 'recovered'].includes(moved.outcome) ? 'recovered' : moved.outcome;
      return { ...row, outcome, directory: moved.directory ?? storePath(root, identity.storeKey) };
    }, options.lock ?? {});
  } catch (error) {
    if (!(error instanceof RunStoreError)) throw error;
    return { ...row, outcome: error.code === 'CONFLICT' ? 'conflict' : `refused: ${error.message}` };
  }
}

// Every old store in a checkout and its linked worktrees (AC9 `--all`): each
// `docs/issues/<featureId>/.gatereeve-current/` holding data, or a moving folder.
// A symbolic link is never followed (AC6): one at an old-store path, or a
// directory link on the way to one (including `docs` and `docs/issues`), is
// returned as a refused entry naming it. Only the link's own target type is
// read (stat), never the directory behind it.
export async function oldStoresIn(checkout, { gitExecutable = 'git' } = {}) {
  const listing = (await run(gitExecutable, ['worktree', 'list', '--porcelain'], { cwd: checkout })).stdout;
  const found = [];
  const refuse = (worktree, path, featureId, reason) => found.push({ worktree, featureId, path, refused: `${path} ${reason}; it is not followed` });
  for (const line of listing.split('\n')) {
    if (!line.startsWith('worktree ')) continue;
    const worktree = resolve(line.slice(9));
    const issues = join(worktree, 'docs', 'issues');
    let start = true;
    for (const path of [join(worktree, 'docs'), issues]) {
      const stat = await info(path);
      if (stat?.isSymbolicLink()) { refuse(worktree, path, null, 'is a symbolic link on the path to old run stores'); start = false; break; }
      if (!stat?.isDirectory()) { start = false; break; }
    }
    const pending = start ? [issues] : [];
    while (pending.length) {
      const current = pending.pop();
      let entries; try { entries = await readdir(current, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const store = entry.name === LEGACY_FOLDER || entry.name.startsWith(MOVING_PREFIX);
        if (entry.isSymbolicLink()) {
          const path = join(current, entry.name);
          if (store) refuse(worktree, path, relative(issues, current).split(/[\\/]/u).join('/') || null, 'is an old run store that is a symbolic link');
          else if ((await stat(path).catch(() => null))?.isDirectory()) refuse(worktree, path, null, 'is a symbolic link on the path to old run stores');
          continue;
        }
        if (!entry.isDirectory()) continue;
        if (store) {
          const featureHome = current, featureId = relative(issues, featureHome).split(/[\\/]/u).join('/');
          if (featureId && !found.some(item => item.worktree === worktree && item.featureId === featureId)) found.push({ worktree, featureId, featureHome });
        } else pending.push(join(current, entry.name));
      }
    }
  }
  return found;
}

// Recover every interrupted migration and removal in the root (a mutating
// sweep, AC15). Lock held by the caller.
export async function recoverAllLocked(root, options = {}) {
  const keys = new Set();
  for (const name of await names(join(root, STORES))) {
    const match = /^\.(?:removing|deleting)-([0-9a-f]{64})-/u.exec(name) ?? /^\.migrating-([0-9a-f]{64})\.json$/u.exec(name);
    if (match) keys.add(match[1]);
  }
  const outcomes = [];
  for (const key of keys) {
    try { outcomes.push(...(await recoverKeyLocked(root, key, options)).map(row => ({ storeKey: key, ...row }))); }
    catch (error) { if (!(error instanceof RunStoreError)) throw error; outcomes.push({ storeKey: key, kind: 'recovery', outcome: `left: ${error.message}` }); }
  }
  return outcomes;
}
export async function sweepMaintenance(root, options = {}) {
  return withRootLock(root, async () => {
    const recovered = await recoverAllLocked(root, options);
    const pruned = [];
    for (const orphan of await orphanReceipts(root)) { await rm(orphan.path, { force: true }); pruned.push(orphan); }
    return { recovered, pruned };
  }, options.lock ?? {});
}
