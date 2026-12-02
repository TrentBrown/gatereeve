import './helpers/private-scratch.js';
// Issue #173: a real process is killed (SIGKILL) at every fault point of store
// creation, migration and removal, while it holds the maintenance lock. The
// next operation takes the lock over, reports it, and recovers within 10 s
// (spec AC3, AC7, AC13, AC15). Copy mode uses a real cross-device move when the
// host has one (the run-store root on /dev/shm, the worktree in tmpdir).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { executeCurrentRequest } from '../../plugin-src/shared/resources/protocol/current/adapter.js';
import { identity as hashIdentity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeIdentity, storePath, readOrigin, storeFingerprint, receiptPath, intentPath, ensureRoot, LOCK } from '../../plugin-src/shared/resources/storage/run-stores.js';
import { migrateFeature, describeStore, sweepMaintenance } from '../../plugin-src/shared/resources/storage/run-store-lifecycle.js';

const run = promisify(execFile);
const git = async (cwd, ...args) => (await run('git', args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } })).stdout;
const op = id => ({ id, hash: hashIdentity(id) });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const exists = path => lstat(path).then(() => true, () => false);
const RUN_STORES = new URL('../../plugin-src/shared/resources/storage/run-stores.js', import.meta.url).href;
const LIFECYCLE = new URL('../../plugin-src/shared/resources/storage/run-store-lifecycle.js', import.meta.url).href;
const ADAPTER = new URL('../../plugin-src/shared/resources/protocol/current/adapter.js', import.meta.url).href;

async function crossDeviceRoot(t) {
  try {
    const shm = await stat('/dev/shm');
    if (shm.dev === (await stat(tmpdir())).dev) return null;
    const base = await mkdtemp('/dev/shm/gatereeve-faults-');
    t.after(() => rm(base, { recursive: true, force: true }));
    return join(base, 'run-stores');
  } catch { return null; }
}

async function world(t, { root = null, store = true } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'run-store-faults-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  root ??= join(base, 'run-stores');
  const repo = join(base, 'repo'); await mkdir(repo);
  await git(repo, 'init', '-q', '-b', 'main'); await git(repo, 'config', 'commit.gpgsign', 'false');
  await git(repo, 'remote', 'add', 'origin', `/srv/fixture/${Math.random().toString(36).slice(2)}.git`);
  await writeFile(join(repo, 'app.js'), 'export const answer = 42;\n'); await git(repo, 'add', '-A'); await git(repo, 'commit', '-q', '-m', 'init');
  await git(repo, 'checkout', '-q', '-b', 'feat');
  const home = join(repo, 'docs/issues/feat'), legacy = join(home, '.gatereeve-current');
  await mkdir(legacy, { recursive: true });
  await writeFile(join(legacy, '.gitignore'), '/*\n!/.gitignore\n');
  await git(repo, 'add', '-f', join(legacy, '.gitignore')); await git(repo, 'commit', '-q', '-m', 'run folder');
  const context = { featureId: 'feat', featureHome: home, workspaceRoot: repo, repositories: [{ alias: 'repository', path: repo, remote: 'origin' }] };
  if (store) {
    const old = await CurrentStore.at(home, repo, legacy);
    await old.append('old-run', 0, 'STARTED', { featureId: 'feat', implementers: ['old'], optionalGates: [] }, op('start'));
    await old.activate('old-run');
    await old.put(Buffer.from('retained object\n'));
    await mkdir(join(legacy, 'progress')); // an empty directory must survive a copy
  }
  const identity = await storeIdentity(context);
  return { base, repo, home, legacy, root, context, identity, store: storePath(root, identity.storeKey) };
}
async function tree(path, base = path, out = {}) {
  for (const name of await readdir(path).catch(() => [])) {
    const full = join(path, name), info = await lstat(full);
    if (info.isDirectory()) { out[`${full.slice(base.length + 1)}/`] = 'dir'; await tree(full, base, out); }
    else out[full.slice(base.length + 1)] = sha(await readFile(full));
  }
  return out;
}
const tracked = async repo => ({ diff: await git(repo, 'diff', 'HEAD'), files: await git(repo, 'ls-files', '-s') });

// Run `body` in a child that kills itself at `fault`; assert it died there.
async function killedAt(fault, body, root) {
  const script = `import * as stores from ${JSON.stringify(RUN_STORES)}; import * as life from ${JSON.stringify(LIFECYCLE)}; import { executeCurrentRequest } from ${JSON.stringify(ADAPTER)};
${body}
process.exit(0);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, GATEREEVE_RUN_STORE_ROOT: root, GATEREEVE_RUN_STORE_FAULT: fault } });
  let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; });
  const [code, signal] = await new Promise(resolve => child.once('exit', (...args) => resolve(args)));
  assert.equal(signal, 'SIGKILL', `the child was killed at ${fault} (exit ${code}: ${stderr})`);
}
// Recover in this process, timing it and collecting the takeover report.
async function recovered(action) {
  const takeovers = [], started = Date.now();
  const result = await action({ onTakeover: info => takeovers.push(info) });
  return { result, takeovers, ms: Date.now() - started };
}

// ---------------------------------------------------------------- AC3

for (const fault of ['create:before-origin', 'write:origin.json', 'create:before-publish']) {
  test(`R3/R13: run.start killed at ${fault} holding the lock; the next run.start takes over and succeeds within 10 s`, async t => {
    const w = await world(t, { store: false });
    await rm(w.legacy, { recursive: true });
    await killedAt(fault, `await executeCurrentRequest({ operation: 'run.start', input: { runId: 'r1', implementers: ['x'] }, operationId: 'start-1', cwd: ${JSON.stringify(w.repo)} }, { entryPoints: { adapter: null, cli: null } });`, w.root);
    assert.ok(await exists(join(w.root, LOCK)), 'the killed process left its lock');
    assert.ok(!await exists(w.store), 'no store is published');
    const { result, takeovers, ms } = await recovered(lock => executeCurrentRequest({ operation: 'run.start', input: { runId: 'r1', implementers: ['x'] }, operationId: 'start-2', cwd: w.repo },
      { entryPoints: { adapter: null, cli: null }, runStoreRoot: w.root, runStoreLock: lock }));
    assert.ok(result.ok, result.error?.message);
    assert.equal(takeovers.length, 1, 'the takeover is reported'); assert.ok(ms < 10_000, `recovered in ${ms} ms`);
    assert.equal((await readOrigin(w.store)).featureId, 'feat');
  });
}

// ---------------------------------------------------------------- AC7

const MIGRATE = context => `await life.migrateFeature(${JSON.stringify(context)});`;
async function migrationKilled(t, { fault, crossDevice }) {
  const root = crossDevice ? await crossDeviceRoot(t) : null;
  if (crossDevice && !root) { t.skip('no cross-device directory pair on this host'); return; }
  const w = await world(t, { root });
  const before = await tracked(w.repo), source = await tree(w.legacy);
  await killedAt(fault, MIGRATE(w.context), w.root);
  const { result, takeovers, ms } = await recovered(lock => migrateFeature(w.context, { root: w.root, lock }));
  assert.ok(['moved (rename)', 'moved (copy)', 'recovered', 'already moved'].includes(result.outcome), result.outcome);
  assert.equal(takeovers.length, 1, 'the takeover is reported'); assert.ok(ms < 10_000, `recovered in ${ms} ms`);
  const origin = await readOrigin(w.store);
  assert.equal(origin.migratedFrom.method, crossDevice ? 'copy' : 'rename');
  const moved = await tree(w.store);
  for (const [path, hash] of Object.entries(source)) if (!path.endsWith('-shm')) assert.equal(moved[path], hash, `${path} is complete after ${fault}`);
  assert.deepEqual(await readdir(w.legacy), ['.gitignore']);
  assert.ok(!(await readdir(w.home)).some(name => name.startsWith('.gatereeve-moving-')));
  assert.ok(!await exists(intentPath(w.root, w.identity.storeKey)));
  // Staging is named <prefix><uuid>.pending (writeAtomic), e.g. .origin-<uuid>.pending.
  assert.ok(!(await readdir(w.store)).some(name => name.endsWith('.pending') || name.startsWith('.pending-')), 'no staging file is published');
  assert.deepEqual(await tracked(w.repo), before);
}
for (const fault of ['migrate:intent', 'migrate:detached', 'write:.gitignore', 'write:origin.json', 'migrate:before-publish', 'migrate:after-publish'])
  test(`R7/R13: a same-device migration killed at ${fault} recovers to 1 complete store`, t => migrationKilled(t, { fault, crossDevice: false }));
for (const fault of ['migrate:intent', 'migrate:detached', 'write:.gitignore', 'migrate:copied', 'migrate:verified', 'migrate:source-deleted', 'write:origin.json', 'migrate:before-publish', 'migrate:after-publish'])
  test(`R7/R13: a cross-device migration killed at ${fault} recovers to 1 complete store`, t => migrationKilled(t, { fault, crossDevice: true }));

test('R7: a real cross-device migration copies empty directories and holds every database exclusively', async t => {
  const root = await crossDeviceRoot(t);
  if (!root) { t.skip('no cross-device directory pair on this host'); return; }
  const w = await world(t, { root });
  const { DatabaseSync } = await import('node:sqlite');
  const earlier = new DatabaseSync(join(w.legacy, 'workflow.sqlite.current-7')); earlier.exec("CREATE TABLE metadata(key TEXT, value TEXT)"); earlier.close();
  const locked = [];
  const hooks = { graceMs: 20, async after(phase) {
    if (phase !== 'copied') return;
    for (const name of ['workflow.sqlite.current-8', 'workflow.sqlite.current-7']) {
      const db = new DatabaseSync(join(w.home, `.gatereeve-moving-${w.identity.storeKey}`, name));
      try { db.exec('PRAGMA busy_timeout = 100'); db.exec('BEGIN IMMEDIATE'); db.exec('ROLLBACK'); locked.push([name, false]); } catch { locked.push([name, true]); } finally { db.close(); }
    }
  } };
  const result = await migrateFeature(w.context, { root, hooks });
  assert.equal(result.outcome, 'moved (copy)');
  assert.deepEqual(locked, [['workflow.sqlite.current-8', true], ['workflow.sqlite.current-7', true]], 'both databases are held exclusively during the copy');
  assert.ok((await stat(join(w.store, 'progress'))).isDirectory(), 'the empty progress directory is copied');
});

// ---------------------------------------------------------------- AC15

async function harvestedStore(t) {
  const w = await world(t);
  await migrateFeature(w.context, { root: w.root });
  const store = await CurrentStore.at(w.home, w.repo, w.store);
  await store.append('old-run', 1, 'MILESTONE', { name: 'completion' }, op('complete'));
  const origin = await readOrigin(w.store), live = await storeFingerprint(w.store);
  await writeFile(receiptPath(w.root, origin.storeKey), JSON.stringify({ receiptVersion: 1, harvestedAt: new Date().toISOString(), harvesterVersion: 'test', storeId: origin.storeId,
    storeKey: origin.storeKey, repositoryKey: origin.repositoryKey, featureId: origin.featureId, fingerprint: live }));
  return { ...w, origin, id: (await describeStore(w.root, origin.storeKey)).fingerprintId };
}
for (const [fault, restored] of [['remove:renamed', true], ['remove:committed', false]]) {
  test(`R13/R15: a removal killed at ${fault} holding the lock is ${restored ? 'restored' : 'finished'} within 10 s`, async t => {
    const h = await harvestedStore(t);
    await killedAt(fault, `await life.removeStore(${JSON.stringify(h.root)}, ${JSON.stringify(h.origin.storeKey)}, ${JSON.stringify(h.id)});`, h.root);
    const { takeovers, ms } = await recovered(lock => sweepMaintenance(h.root, { lock }));
    assert.equal(takeovers.length, 1); assert.ok(ms < 10_000, `recovered in ${ms} ms`);
    assert.equal(await exists(h.store), restored);
    assert.equal(await exists(receiptPath(h.root, h.origin.storeKey)), restored, 'the receipt goes only with a committed removal');
    assert.deepEqual((await readdir(join(h.root, 'stores'))).filter(name => name.startsWith('.')), []);
  });
}

test('R15: an object added while the store is detached for removal restores it', async t => {
  const h = await harvestedStore(t);
  const { removeStore } = await import('../../plugin-src/shared/resources/storage/run-store-lifecycle.js');
  const hooks = { async after(phase) {
    if (phase === 'renamed') await writeFile(join(h.root, 'stores', `.removing-${h.origin.storeKey}-${h.origin.storeId}`, 'objects', sha('late')), 'late');
  } };
  const result = await removeStore(h.root, h.origin.storeKey, h.id, { hooks });
  // The re-check sees an object the receipt doesn't cover, so the store is kept.
  assert.equal(result.outcome, 'kept'); assert.ok(result.reasons.some(reason => /changed since confirmation|objects not harvested/u.test(reason)), result.reasons.join('; '));
  assert.ok(await exists(join(h.store, 'objects', sha('late'))), 'the store is restored with its new object');
});

test('R13: a takeover is reported on standard error by default', async t => {
  const root = join(await realpath(await mkdtemp(join(tmpdir(), 'run-store-report-'))), 'run-stores');
  t.after(() => rm(join(root, '..'), { recursive: true, force: true }));
  await ensureRoot(root);
  await mkdir(join(root, LOCK)); await writeFile(join(root, LOCK, 'owner.json'), JSON.stringify({ kind: 'gatereeve-run-stores/1', processId: process.pid, processStartedAt: 'a previously exited process with this PID' }));
  const { stderr } = await run(process.execPath, ['--input-type=module', '-e', `import { withRootLock } from ${JSON.stringify(RUN_STORES)}; await withRootLock(${JSON.stringify(root)}, async () => {});`]);
  assert.match(stderr, /took over the run-store maintenance lock/u);
});

// ---------------------------------------------------------------- review round 2

test('R1/R3: root creation killed before its publication rename leaves no root; the next run.start creates it whole', async t => {
  const w = await world(t, { store: false });
  await rm(w.legacy, { recursive: true });
  await killedAt('root:before-publish', `await executeCurrentRequest({ operation: 'run.start', input: { runId: 'r1', implementers: ['x'] }, operationId: 'start-1', cwd: ${JSON.stringify(w.repo)} }, { entryPoints: { adapter: null, cli: null } });`, w.root);
  assert.ok(!await exists(w.root), 'no root is published');
  const result = await executeCurrentRequest({ operation: 'run.start', input: { runId: 'r1', implementers: ['x'] }, operationId: 'start-2', cwd: w.repo }, { entryPoints: { adapter: null, cli: null }, runStoreRoot: w.root });
  assert.ok(result.ok, result.error?.message);
  for (const name of ['owner.json', 'stores', 'receipts']) assert.ok(await exists(join(w.root, name)), `the root has ${name}`);
});

test('R13: lock acquisition killed before its publication rename leaves no lock; the next acquirer proceeds and cleans the staging', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'run-store-acquire-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'run-stores'); await ensureRoot(root);
  await killedAt('lock:before-publish', `await stores.withRootLock(${JSON.stringify(root)}, async () => {});`, root);
  assert.ok(!await exists(join(root, LOCK)), 'no lock is published');
  assert.equal((await readdir(root)).filter(name => name.startsWith(`${LOCK}.`)).length, 1, 'the killed acquirer left its staging folder');
  const { withRootLock } = await import('../../plugin-src/shared/resources/storage/run-stores.js');
  const started = Date.now();
  let entered = false;
  await withRootLock(root, async () => { entered = true; });
  assert.ok(entered); assert.ok(Date.now() - started < 10_000);
  assert.deepEqual((await readdir(root)).filter(name => name.startsWith(LOCK)), [], 'the dead staging folder is removed');
});

for (const crossDevice of [false, true]) {
  test(`R7 (review): a top-level .pending- file already in the old store survives a ${crossDevice ? 'cross-device' : 'same-device'} migration`, async t => {
    const root = crossDevice ? await crossDeviceRoot(t) : null;
    if (crossDevice && !root) { t.skip('no cross-device directory pair on this host'); return; }
    const w = await world(t, { root });
    await writeFile(join(w.legacy, '.pending-left-by-old-work'), 'kept');
    const result = await migrateFeature(w.context, { root: w.root });
    assert.equal(result.outcome, crossDevice ? 'moved (copy)' : 'moved (rename)');
    assert.equal(await readFile(join(w.store, '.pending-left-by-old-work'), 'utf8'), 'kept');
  });
}
