// Persistent GateReeve run stores outside every checkout (issue #173).
//
// <root>/                     0700, owned by the user (RUN-STORES.md)
//   owner.json                {"kind":"gatereeve-run-stores/1","uid","dev","ino"}
//   .maintenance-lock/        creation, migration, removal, recovery, pruning
//   stores/<storeKey>/        one per (repository key, feature ID)
//   receipts/<storeKey>.json  written only by the telemetry harvester
//
// A store is found by computation from the workspace (repository key plus
// feature ID), never by reading a pointer in a checkout. The exact on-disk
// contract the harvester builds against is RUN-STORES.md.
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { processIdentity, matchesRootRecord, readRootRecord } from './scratch.js';

const run = promisify(execFile);
export const RUN_STORES_KIND = 'gatereeve-run-stores/1';
export const ORIGIN_VERSION = 1;
export const FINGERPRINT_VERSION = 1;
export const RECEIPT_VERSION = 1;
export const STORES = 'stores';
export const RECEIPTS = 'receipts';
export const LOCK = '.maintenance-lock';
export const LOCK_UNKNOWN_MS = 5000;
export const CREATION_STAGING_MAX_AGE_MS = 10 * 60 * 1000;
export const ORIGIN_MAX_BYTES = 64 * 1024;
export const FINGERPRINT_TABLES = Object.freeze(['events', 'history', 'jobs', 'views', 'metadata']);
export const CURRENT_DATABASE = /^workflow\.sqlite\.current-(\d{1,9})$/u;
const HEX64 = /^[0-9a-f]{64}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
// Identifiers are typed before they are matched: RegExp.test coerces its
// argument, so an array or number could otherwise pass (review round 6).
const isHex64 = value => typeof value === 'string' && HEX64.test(value);
const isUuid = value => typeof value === 'string' && UUID.test(value);
const ISO = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const absent = error => error?.code === 'ENOENT';

export class RunStoreError extends Error {
  constructor(message, code = 'RUN_STORE') { super(message); this.name = 'RunStoreError'; this.code = code; }
}
const assert = (condition, message, code) => { if (!condition) throw new RunStoreError(message, code); };
export const defaultUid = () => process.getuid?.();
// Test-only fault injection: a process whose GATEREEVE_RUN_STORE_FAULT names
// this point kills itself here, so tests can interrupt a real process at every
// step of creation, migration and removal. Unset in normal use.
export function faultPoint(name) {
  if (process.env.GATEREEVE_RUN_STORE_FAULT === name) process.kill(process.pid, 'SIGKILL');
}

// ---------------------------------------------------------------- root

// The default root comes from the home directory alone (no XDG_DATA_HOME), so
// a systemd or launchd process without a shell environment resolves it too.
export function runStoreRoot(environment = process.env, home = homedir()) {
  return resolve(environment.GATEREEVE_RUN_STORE_ROOT || join(home, '.local', 'share', 'gatereeve', 'run-stores'));
}

// The deepest existing ancestor of `path`, resolved through symlinks only for
// directories that already exist above it.
async function existingAncestor(path) {
  let current = resolve(path);
  for (;;) {
    try { await lstat(current); return current; }
    catch (error) { if (!absent(error)) throw error; }
    const parent = dirname(current);
    if (parent === current) return current;
    current = parent;
  }
}

// D20: refused when the root or one of its ancestors holds a `.git` entry.
export async function assertOutsideCheckouts(root) {
  const ancestor = await existingAncestor(root);
  // Resolve symlinks in the existing part only; the rest doesn't exist yet.
  let current = join(await realpath(ancestor), resolve(root).slice(resolve(ancestor).length));
  for (;;) {
    let found = false;
    try { await lstat(join(current, '.git')); found = true; }
    catch (error) { if (!absent(error) && error.code !== 'ENOTDIR') throw error; }
    assert(!found, `Run-store root ${root} is inside a git working tree (${current}); choose a root outside every checkout`, 'ROOT_IN_CHECKOUT');
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

async function privateDirectory(path, uid, label, lstatImpl = lstat) {
  let info;
  try { info = await lstatImpl(path); }
  catch (error) { if (absent(error)) throw new RunStoreError(`${label} is missing: ${path}`, 'ROOT_INCOMPLETE'); throw error; }
  assert(info.isDirectory() && !info.isSymbolicLink(), `${label} is not a real directory: ${path}`, 'ROOT_UNSAFE');
  assert(info.uid === uid, `${label} is not owned by this user: ${path}`, 'ROOT_UNSAFE');
  assert((info.mode & 0o077) === 0, `${label} has group or other permissions: ${path}`, 'ROOT_UNSAFE');
  return info;
}

// Staging names are specific to the file written, so a recovery can remove an
// abandoned one without touching other entries (`.origin-<id>.pending`).
export const stagingPrefix = name => `.${name.replace(/\.[^.]*$/u, '')}-`;
async function writeAtomic(path, text, mode = 0o600) {
  const pending = join(dirname(path), `${stagingPrefix(basename(path))}${randomUUID()}.pending`);
  const handle = await open(pending, 'wx', mode);
  try { await handle.writeFile(text); faultPoint(`write:${basename(path)}`); await handle.sync(); } finally { await handle.close(); }
  await rename(pending, path);
}

// Verify the root's identity (RUN-STORES.md). Returns null when it is absent.
// Every failure is a root refusal naming the root (failure model), including
// a filesystem error such as a dangling symbolic link on its path.
export async function inspectRoot(root = runStoreRoot(), options = {}) {
  try { return await inspectRootUnchecked(root, options); }
  catch (error) {
    if (error instanceof RunStoreError) throw error;
    throw new RunStoreError(`Run-store root ${resolve(root)} can't be inspected (${error.code ?? error.message}); a symbolic link on its path may be dangling`, 'ROOT_UNSAFE');
  }
}
async function inspectRootUnchecked(root, { uid = defaultUid, lstatImpl = lstat } = {}) {
  const id = uid();
  assert(id !== undefined, 'Run stores require a POSIX host', 'ROOT_UNSUPPORTED');
  root = resolve(root);
  // A root inside a checkout is refused even before it exists (AC1).
  await assertOutsideCheckouts(root);
  try { await lstat(root); } catch (error) { if (absent(error)) return null; throw error; }
  const stat = await privateDirectory(root, id, 'Run-store root', lstatImpl);
  let owner, written;
  try { ({ record: owner, written } = await readRootRecord(join(root, 'owner.json'))); }
  catch (error) { throw new RunStoreError(`Run-store root ${root} has no readable owner record (${error.message})`, 'ROOT_UNSAFE'); }
  const keys = owner && typeof owner === 'object' ? Object.keys(owner).sort().join(',') : '';
  assert(keys === 'dev,ino,kind,uid' && owner.kind === RUN_STORES_KIND && owner.uid === id
    && ['dev', 'ino', 'uid'].every(key => Number.isSafeInteger(owner[key])), `Run-store root ${root} has an invalid owner record`, 'ROOT_UNSAFE');
  assert(matchesRootRecord(owner, written, stat), `Run-store root ${root} ownership changed (owner record does not match the directory)`, 'ROOT_UNSAFE');
  for (const name of [STORES, RECEIPTS]) {
    const area = await privateDirectory(join(root, name), id, `Run-store ${name} area`, lstatImpl);
    assert(area.dev === stat.dev, `Run-store root ${root} spans devices`, 'ROOT_UNSAFE');
  }
  return { root, dev: stat.dev, ino: stat.ino, owner, refreshDevice: owner.dev !== stat.dev };
}

// Create the root whole: a staging folder holding stores/, receipts/ and its
// owner record is renamed into place, so a root is either absent or complete.
export async function ensureRoot(root = runStoreRoot(), { uid = defaultUid, now = Date.now } = {}) {
  root = resolve(root);
  await assertOutsideCheckouts(root);
  const existing = await inspectRoot(root, { uid });
  if (existing) return existing;
  const parent = dirname(root);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const realParent = await realpath(parent);
  const target = join(realParent, basename(root));
  const prefix = `.${basename(root)}.creating-`;
  for (const name of await readdir(realParent)) {
    if (!name.startsWith(prefix)) continue;
    const info = await lstat(join(realParent, name)).catch(() => null);
    if (info && now() - info.mtimeMs > CREATION_STAGING_MAX_AGE_MS) await rm(join(realParent, name), { recursive: true, force: true });
  }
  const staging = join(realParent, `${prefix}${randomUUID()}`);
  await mkdir(staging, { mode: 0o700 });
  try {
    await mkdir(join(staging, STORES), { mode: 0o700 });
    await mkdir(join(staging, RECEIPTS), { mode: 0o700 });
    const stat = await lstat(staging);
    await writeAtomic(join(staging, 'owner.json'), JSON.stringify({ kind: RUN_STORES_KIND, uid: uid(), dev: stat.dev, ino: stat.ino }));
    faultPoint('root:before-publish');
    try { await rename(staging, target); }
    catch (error) { if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error; }
  } finally { await rm(staging, { recursive: true, force: true }).catch(() => {}); }
  const created = await inspectRoot(target, { uid });
  assert(created, `Run-store root ${target} could not be created`, 'ROOT_INCOMPLETE');
  return created;
}

// ---------------------------------------------------------------- lock

// The lock is published whole: its owner record is written into a staging
// folder that is renamed to `.maintenance-lock`. A holder verifiably gone (its
// recorded start time no longer matches) is taken over.
// A takeover is reported on standard error and to the caller's onTakeover.
const reportTakeover = ({ lock, holder }) => process.stderr.write(`GateReeve: took over the run-store maintenance lock ${lock}, left by process ${holder.processId}, which is verifiably gone; interrupted work is recovered next.\n`);
export async function withRootLock(root, callback, { probe = processIdentity, onTakeover = reportTakeover, pollMs = 50 } = {}) {
  const lockPath = join(root, LOCK);
  const self = { kind: RUN_STORES_KIND, processId: process.pid, processStartedAt: await probe(process.pid) };
  let unknownSince = null;
  for (;;) {
    // A rename can replace an empty directory, so an existing lock (even an
    // empty, ownerless one) is inspected rather than renamed over.
    if (!await lstat(lockPath).catch(() => null)) {
      const staging = join(root, `${LOCK}.${randomUUID()}`);
      await mkdir(staging, { mode: 0o700 });
      await writeFile(join(staging, 'owner.json'), JSON.stringify(self), { mode: 0o600, flag: 'wx' });
      faultPoint('lock:before-publish');
      try { await rename(staging, lockPath); break; }
      catch (error) {
        await rm(staging, { recursive: true, force: true });
        if (!['EEXIST', 'ENOTEMPTY', 'EISDIR'].includes(error.code)) throw error;
      }
    }
    let holder = null;
    try { holder = JSON.parse(await readFile(join(lockPath, 'owner.json'), 'utf8')); } catch { holder = null; }
    if (!holder || !Number.isSafeInteger(holder.processId)) {
      unknownSince ??= Date.now();
      assert(Date.now() - unknownSince < LOCK_UNKNOWN_MS, `Run-store maintenance lock has no owner record: inspect and remove ${lockPath}`, 'LOCK_UNATTRIBUTABLE');
    } else {
      unknownSince = null;
      let started = null;
      try { started = await probe(holder.processId); } catch { started = undefined; }
      if (started !== undefined && started !== holder.processStartedAt) {
        // Verifiably gone: move the stale lock aside, but only if it is still
        // the same lock (same owner record) that was probed.
        let current = null;
        try { current = JSON.parse(await readFile(join(lockPath, 'owner.json'), 'utf8')); } catch { current = null; }
        if (current?.processId !== holder.processId || current?.processStartedAt !== holder.processStartedAt) continue;
        const stale = join(root, `${LOCK}.stale-${randomUUID()}`);
        try { await rename(lockPath, stale); onTakeover({ lock: lockPath, holder }); await rm(stale, { recursive: true, force: true }); continue; }
        catch (error) { if (!absent(error)) throw error; continue; }
      }
    }
    await delay(pollMs + Math.floor(Math.random() * pollMs));
  }
  // Remove staging folders of acquirers that died before their rename.
  for (const name of await readdir(root)) {
    if (!name.startsWith(`${LOCK}.`) || name.startsWith(`${LOCK}.stale-`)) continue;
    try {
      const owner = JSON.parse(await readFile(join(root, name, 'owner.json'), 'utf8'));
      if (await probe(owner.processId) !== owner.processStartedAt) await rm(join(root, name), { recursive: true, force: true });
    } catch { /* another acquirer's staging or already gone */ }
  }
  try { return await callback(); }
  finally {
    const released = join(root, `${LOCK}.released-${randomUUID()}`);
    const current = JSON.parse(await readFile(join(lockPath, 'owner.json'), 'utf8').catch(() => 'null'));
    if (current?.processId === self.processId && current?.processStartedAt === self.processStartedAt) {
      await rename(lockPath, released);
      await rm(released, { recursive: true, force: true });
    }
  }
}

// ---------------------------------------------------------------- keys

// D13: a remote URL becomes `host/path`, lowercased, without user info, port,
// trailing `/` or `.git`; a local path or file:// remote becomes `file/<path>`.
export function normalizeRemote(url, base = process.cwd()) {
  assert(typeof url === 'string' && url.trim(), 'Empty remote URL', 'KEY');
  const value = url.trim();
  const tidy = path => path.replace(/\/+$/u, '').replace(/\.git$/iu, '').replace(/^\/+/u, '').replace(/\/+$/u, '');
  // A path key is "file" followed by the absolute path itself (AC2): only a
  // trailing "/" is dropped, never a ".git" suffix.
  const pathKey = path => `file${resolve(path).replace(/\/+$/u, '')}`;
  const scp = /^(?:[^@/:\s]+@)?([^/:\s]+):(?!\/\/)(.+)$/u.exec(value);
  if (!/^[a-z][a-z0-9+.-]*:\/\//iu.test(value) && scp && !/^[A-Za-z]$/u.test(scp[1])) return `${scp[1]}/${tidy(scp[2])}`.toLowerCase();
  // Path keys keep their case: paths are case-sensitive on Linux (AC2).
  if (/^file:\/\//iu.test(value)) return pathKey(decodeURIComponent(new URL(value).pathname));
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(value)) {
    const parsed = new URL(value);
    assert(parsed.hostname, `Remote URL has no host: ${value}`, 'KEY');
    return `${parsed.hostname}/${tidy(decodeURIComponent(parsed.pathname))}`.toLowerCase();
  }
  return pathKey(resolve(base, value));
}

export const sha256Hex = text => createHash('sha256').update(text, 'utf8').digest('hex');
export function storeKeyFor(repositoryKey, featureId) { return sha256Hex(`${repositoryKey}/${featureId}`); }

const gitRunner = gitExecutable => async (cwd, args) => (await run(gitExecutable, args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 20_000 })).stdout.trim();

// The main worktree of a repository: the folder holding its git common
// directory, or the common directory itself for a bare repository.
export async function originalCheckout(repositoryPath, { git = gitRunner('git') } = {}) {
  const common = await git(repositoryPath, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const real = await realpath(common);
  return basename(real) === '.git' ? dirname(real) : real;
}

async function repositoryKeyOf(repository, git) {
  let url = null;
  try { url = await git(repository.path, ['remote', 'get-url', repository.remote || 'origin']); } catch { url = null; }
  if (url) return normalizeRemote(url, repository.path);
  return `local/${sha256Hex(await originalCheckout(repository.path, { git }))}`;
}

// The identity of a resolved workflow context (D3, D9, D28).
export async function storeIdentity(context, { gitExecutable = 'git', git = gitRunner(gitExecutable) } = {}) {
  const repositories = context.repositories ?? [];
  const workspace = await realpath(context.workspaceRoot);
  let repositoryKey, checkout;
  if (!repositories.length) {
    // An embedder's context without repositories: keyed by its workspace.
    repositoryKey = `local/${sha256Hex(workspace)}`;
    checkout = workspace;
  } else if (repositories.length === 1) {
    repositoryKey = await repositoryKeyOf(repositories[0], git);
    checkout = await originalCheckout(repositories[0].path, { git });
  } else {
    const keys = await Promise.all(repositories.map(item => repositoryKeyOf(item, git)));
    repositoryKey = `multi/${[...keys].sort().join('+')}`;
    checkout = workspace;
  }
  return { repositoryKey, featureId: context.featureId, storeKey: storeKeyFor(repositoryKey, context.featureId), checkout, workspace };
}

// ---------------------------------------------------------------- origin

// Any validation failure, including a field of the wrong type, is an origin
// refusal naming the store (failure model), never an untyped error.
export function validateOrigin(origin, where = 'origin.json') {
  try { return validateOriginFields(origin, where); }
  catch (error) {
    if (error instanceof RunStoreError) throw error;
    throw new RunStoreError(`${where} is invalid (${error.message})`, 'ORIGIN');
  }
}
function validateOriginFields(origin, where) {
  const fields = ['originVersion', 'storeId', 'storeKey', 'repositoryKey', 'featureId', 'checkout', 'workspace', 'createdAt', 'migratedFrom'];
  assert(origin && typeof origin === 'object' && !Array.isArray(origin) && Object.keys(origin).sort().join(',') === [...fields].sort().join(','), `${where} must hold exactly ${fields.join(', ')}`, 'ORIGIN');
  assert(origin.originVersion === ORIGIN_VERSION, `${where} has an unsupported originVersion`, 'ORIGIN');
  assert(isUuid(origin.storeId) && isHex64(origin.storeKey), `${where} has an invalid storeId or storeKey`, 'ORIGIN');
  assert(typeof origin.repositoryKey === 'string' && origin.repositoryKey && typeof origin.featureId === 'string' && origin.featureId, `${where} has an invalid repositoryKey or featureId`, 'ORIGIN');
  assert(storeKeyFor(origin.repositoryKey, origin.featureId) === origin.storeKey, `${where} storeKey does not match its repositoryKey and featureId`, 'ORIGIN');
  assert(typeof origin.checkout === 'string' && typeof origin.workspace === 'string' && isAbsolute(origin.checkout) && isAbsolute(origin.workspace) && ISO(origin.createdAt), `${where} has an invalid checkout, workspace or createdAt`, 'ORIGIN');
  const moved = origin.migratedFrom;
  assert(moved === null || (moved && Object.keys(moved).sort().join(',') === 'method,movedAt,stateFolder'
    && typeof moved.stateFolder === 'string' && isAbsolute(moved.stateFolder) && ['rename', 'copy'].includes(moved.method) && ISO(moved.movedAt)), `${where} has an invalid migratedFrom`, 'ORIGIN');
  return origin;
}

// Every failure to read the origin (absent, a link, unreadable, not JSON,
// invalid) is an origin refusal naming the store (failure model).
export async function readOrigin(storeDir) {
  try { return await readOriginUnchecked(storeDir); }
  catch (error) {
    if (error instanceof RunStoreError) throw error;
    throw new RunStoreError(`Run store ${storeDir} origin.json can't be read (${error.message})`, 'ORIGIN');
  }
}
async function readOriginUnchecked(storeDir) {
  const path = join(storeDir, 'origin.json');
  let handle;
  try { handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) {
    if (absent(error)) throw new RunStoreError(`Run store ${storeDir} has no origin.json`, 'ORIGIN');
    if (error.code === 'ELOOP') throw new RunStoreError(`Run store ${storeDir} origin.json is a symbolic link`, 'ORIGIN');
    throw error;
  }
  try {
    const info = await handle.stat();
    assert(info.isFile() && info.size <= ORIGIN_MAX_BYTES, `Run store ${storeDir} origin.json is not a regular file of at most 64 KiB`, 'ORIGIN');
    let value;
    try { value = JSON.parse(await handle.readFile('utf8')); }
    catch { throw new RunStoreError(`Run store ${storeDir} origin.json is not valid JSON`, 'ORIGIN'); }
    return validateOrigin(value, `Run store ${storeDir} origin.json`);
  } finally { await handle.close(); }
}

export function makeOrigin(identity, { migratedFrom = null, now = () => new Date() } = {}) {
  return validateOrigin({ originVersion: ORIGIN_VERSION, storeId: randomUUID(), storeKey: identity.storeKey, repositoryKey: identity.repositoryKey,
    featureId: identity.featureId, checkout: identity.checkout, workspace: identity.workspace, createdAt: now().toISOString(), migratedFrom });
}
export const writeOrigin = (directory, origin) => writeAtomic(join(directory, 'origin.json'), `${JSON.stringify(validateOrigin(origin), null, 2)}\n`);

// ---------------------------------------------------------------- stores

export const storePath = (root, storeKey) => join(root, STORES, storeKey);
export const incomingPath = (root, storeKey) => join(root, STORES, `.incoming-${storeKey}`);
export const intentPath = (root, storeKey) => join(root, STORES, `.migrating-${storeKey}.json`);

// Open a published store: a real directory whose origin names this identity.
export async function openStore(root, identity) {
  const directory = storePath(root, identity.storeKey);
  let info;
  try { info = await lstat(directory); } catch (error) { if (absent(error)) return null; throw error; }
  assert(info.isDirectory() && !info.isSymbolicLink(), `Run store ${directory} is not a real directory`, 'STORE_UNSAFE');
  const origin = await readOrigin(directory);
  assert(origin.storeKey === identity.storeKey && origin.repositoryKey === identity.repositoryKey && origin.featureId === identity.featureId,
    `Run store ${directory} belongs to another repository key or feature (origin.json names ${origin.repositoryKey} / ${origin.featureId})`, 'ORIGIN');
  return { directory, origin };
}

async function entries(path) { try { return await readdir(path); } catch (error) { if (absent(error)) return []; throw error; } }
// Abandoned creation staging may be deleted only when it holds origin.json, an
// origin.json staging file, or nothing (AC3).
async function holdsData(directory) {
  return (await entries(directory)).some(name => name !== 'origin.json' && !(name.startsWith(stagingPrefix('origin.json')) && name.endsWith('.pending')));
}

// Create a store (AC3), under the maintenance lock: stage, write origin.json,
// publish by rename. An abandoned creation staging folder without data is
// removed; one holding data is left and reported.
export async function createStore(root, identity, { uid = defaultUid, probe, now } = {}) {
  await ensureRoot(root, { uid });
  return withRootLock(root, () => createStoreLocked(root, identity, { now }), probe ? { probe } : {});
}
// The same, with the maintenance lock already held.
export async function createStoreLocked(root, identity, { now } = {}) {
  {
    const existing = await openStore(root, identity);
    if (existing) return { ...existing, created: false };
    const staging = incomingPath(root, identity.storeKey);
    if (await lstat(staging).catch(() => null)) {
      assert(!await lstat(intentPath(root, identity.storeKey)).catch(() => null), `A migration into ${storePath(root, identity.storeKey)} is unfinished; run gatereeve store migrate to complete it`, 'MIGRATION_PENDING');
      assert(!await holdsData(staging), `An abandoned store staging folder ${staging} holds data; inspect it before starting a run`, 'STAGING_DATA');
      await rm(staging, { recursive: true, force: true });
    }
    await mkdir(staging, { mode: 0o700 });
    faultPoint('create:before-origin');
    const origin = makeOrigin(identity, { now });
    await writeOrigin(staging, origin);
    faultPoint('create:before-publish');
    await rename(staging, storePath(root, identity.storeKey));
    return { directory: storePath(root, identity.storeKey), origin, created: true };
  }
}

// ---------------------------------------------------------------- fingerprint

// The highest-numbered current-layout database of a store, by file name.
export async function currentDatabase(directory) {
  let best = null;
  for (const name of await entries(directory)) {
    const match = CURRENT_DATABASE.exec(name);
    if (match && (!best || Number(match[1]) > best.n)) best = { name, n: Number(match[1]) };
  }
  return best?.name ?? null;
}

function encodeValue(value) {
  if (value === null) return 'null';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') { assert(Number.isInteger(value), 'REAL values are out of the fingerprint contract', 'FINGERPRINT'); return String(value); }
  if (typeof value === 'string') return JSON.stringify(value);
  throw new RunStoreError('BLOB values are out of the fingerprint contract', 'FINGERPRINT');
}
const quote = name => `"${name.replace(/"/gu, '""')}"`;

// The fingerprint of one database (RUN-STORES.md): highest event sequence per
// run, and per table the row count and SHA-256 of its rows in primary-key order.
export function databaseFingerprint(db) {
  const tables = {};
  for (const table of FINGERPRINT_TABLES) {
    const columns = db.prepare(`PRAGMA table_info(${quote(table)})`).all();
    assert(columns.length, `Workflow database lacks table ${table}`, 'FINGERPRINT');
    const keys = columns.filter(column => column.pk > 0).sort((a, b) => a.pk - b.pk).map(column => quote(column.name));
    const statement = db.prepare(`SELECT ${columns.map(column => quote(column.name)).join(',')} FROM ${quote(table)} ORDER BY ${(keys.length ? keys : ['rowid']).join(',')}`);
    statement.setReadBigInts(true);
    const hash = createHash('sha256');
    let rows = 0;
    for (const row of statement.iterate()) {
      hash.update(`[${columns.map(column => encodeValue(row[column.name])).join(',')}]\n`, 'utf8');
      rows += 1;
    }
    tables[table] = { rows, sha256: hash.digest('hex') };
  }
  const statement = db.prepare('SELECT run_id, MAX(sequence) AS sequence FROM events GROUP BY run_id ORDER BY run_id');
  const runs = {};
  for (const row of statement.all()) runs[row.run_id] = Number(row.sequence);
  return { runs, tables };
}

export function objectsFingerprint(names) {
  const sorted = [...names].sort();
  return { count: sorted.length, sha256: createHash('sha256').update(sorted.map(name => `${name}\n`).join(''), 'utf8').digest('hex') };
}
export async function objectNames(directory) {
  return (await entries(join(directory, 'objects'))).filter(name => HEX64.test(name));
}

// The live fingerprint of a store, over every object (AC11). Null without a
// current-layout database (no harvestable content).
export async function storeFingerprint(directory, { database = null } = {}) {
  const name = await currentDatabase(directory);
  if (!name) return null;
  const db = database ?? new DatabaseSync(join(directory, name), { readOnly: true });
  try {
    return { fingerprintVersion: FINGERPRINT_VERSION, databases: { [name]: databaseFingerprint(db) }, objects: objectsFingerprint(await objectNames(directory)) };
  } finally { if (!database) db.close(); }
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
export const fingerprintId = fingerprint => sha256Hex(canonicalJson(fingerprint)).slice(0, 12);
export const sameFingerprint = (a, b) => Boolean(a && b) && canonicalJson(a) === canonicalJson(b);

// ---------------------------------------------------------------- receipts

export const receiptPath = (root, storeKey) => join(root, RECEIPTS, `${storeKey}.json`);

const digestPair = value => value && typeof value === 'object' && Number.isSafeInteger(value.rows) && value.rows >= 0 && isHex64(value.sha256);
// The receipt schema of RUN-STORES.md, checked field by field (AC12).
function validReceipt(value) {
  if (!value || typeof value !== 'object' || value.receiptVersion !== RECEIPT_VERSION || !ISO(value.harvestedAt)) return false;
  if (typeof value.harvesterVersion !== 'string' || !value.harvesterVersion) return false;
  if (!isUuid(value.storeId) || !isHex64(value.storeKey) || typeof value.repositoryKey !== 'string' || typeof value.featureId !== 'string') return false;
  const fp = value.fingerprint;
  if (!fp || fp.fingerprintVersion !== FINGERPRINT_VERSION || !fp.databases || typeof fp.databases !== 'object') return false;
  const names = Object.keys(fp.databases);
  if (names.length !== 1 || !CURRENT_DATABASE.test(names[0])) return false;
  const database = fp.databases[names[0]];
  if (!database || typeof database.runs !== 'object' || !database.runs || Array.isArray(database.runs)) return false;
  if (!Object.values(database.runs).every(sequence => Number.isSafeInteger(sequence) && sequence > 0)) return false;
  if (!database.tables || !FINGERPRINT_TABLES.every(table => digestPair(database.tables[table]))) return false;
  return Boolean(fp.objects && Number.isSafeInteger(fp.objects.count) && fp.objects.count >= 0 && isHex64(fp.objects.sha256));
}
// Only the schema's fields take part in a comparison; anything else is ignored.
export function schemaFingerprint(fp) {
  const databases = {};
  for (const [name, database] of Object.entries(fp.databases)) {
    databases[name] = { runs: { ...database.runs }, tables: Object.fromEntries(FINGERPRINT_TABLES.map(table => [table, { rows: database.tables[table].rows, sha256: database.tables[table].sha256 }])) };
  }
  return { fingerprintVersion: fp.fingerprintVersion, databases, objects: { count: fp.objects.count, sha256: fp.objects.sha256 } };
}

export async function readReceipt(root, storeKey) {
  const path = receiptPath(root, storeKey);
  let handle;
  try { handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) { if (absent(error)) return { state: 'missing', path }; return { state: 'unreadable', path, reason: error.message }; }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > 1024 * 1024) return { state: 'unreadable', path, reason: 'not a regular file of at most 1 MiB' };
    let value;
    try { value = JSON.parse(await handle.readFile('utf8')); } catch { return { state: 'unreadable', path, reason: 'not valid JSON' }; }
    return validReceipt(value) ? { state: 'present', path, receipt: value } : { state: 'unreadable', path, reason: 'does not match the receipt schema' };
  } finally { await handle.close(); }
}

// AC14: the harvest state of a store, by the first rule that applies.
export function harvestState({ origin, receipt, live }) {
  if (!live) return { state: 'never harvested', reason: 'no current-layout database' };
  if (!receipt || receipt.state === 'missing') return { state: 'never harvested' };
  if (receipt.state !== 'present' || receipt.receipt.storeId !== origin.storeId || receipt.receipt.storeKey !== origin.storeKey) return { state: 'receipt unreadable' };
  const covered = schemaFingerprint(receipt.receipt.fingerprint);
  if (canonicalJson(covered.databases) !== canonicalJson(schemaFingerprint(live).databases)) return { state: 'changed since harvest' };
  if (live.objects.count < covered.objects.count || (live.objects.count === covered.objects.count && live.objects.sha256 !== covered.objects.sha256)) return { state: 'changed since harvest' };
  if (live.objects.count > covered.objects.count) return { state: `objects not harvested: ${live.objects.count - covered.objects.count}`, notHarvested: live.objects.count - covered.objects.count };
  return { state: 'harvested', current: true };
}

export const isInside = (child, parent) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`);
