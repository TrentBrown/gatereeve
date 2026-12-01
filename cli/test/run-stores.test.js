import './helpers/private-scratch.js';
// Issue #173: the run-store root, keys, origin record, maintenance lock,
// fingerprint and receipt currency (spec AC1, AC2, AC11, AC12, AC13, AC18, AC21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  runStoreRoot, ensureRoot, inspectRoot, normalizeRemote, storeKeyFor, sha256Hex, storeIdentity, createStore, openStore,
  readOrigin, withRootLock, storeFingerprint, harvestState, readReceipt, receiptPath, fingerprintId, LOCK, RUN_STORES_KIND,
} from '../../plugin-src/shared/resources/storage/run-stores.js';
import { WORKFLOW_SCHEMA } from '../../plugin-src/shared/resources/protocol/current/workflow-database.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const VECTORS = join(here, '../../plugin-src/shared/resources/run-store-contract-vectors.json');
async function scratch(t, prefix = 'run-stores-') {
  const base = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

test('R18: every test process has a private run-store root outside the default root', () => {
  assert.ok(process.env.GATEREEVE_RUN_STORE_ROOT, 'GATEREEVE_RUN_STORE_ROOT is set');
  assert.notEqual(runStoreRoot(), runStoreRoot({}), 'the test root is not the per-user default');
  assert.ok(runStoreRoot().startsWith(tmpdir()), 'the test root is a temporary directory');
});

test('R1: the default root comes from the home directory alone and ignores XDG_DATA_HOME', () => {
  assert.equal(runStoreRoot({}, '/home/u'), '/home/u/.local/share/gatereeve/run-stores');
  assert.equal(runStoreRoot({ XDG_DATA_HOME: '/elsewhere' }, '/home/u'), '/home/u/.local/share/gatereeve/run-stores');
  assert.equal(runStoreRoot({ GATEREEVE_RUN_STORE_ROOT: '/srv/stores' }, '/home/u'), '/srv/stores');
});

test('R1: a root is published whole with its areas and a 4-key owner record', async t => {
  const base = await scratch(t);
  const root = join(base, 'deep/parents/run-stores');
  const info = await ensureRoot(root);
  for (const path of [root, join(root, 'stores'), join(root, 'receipts')]) {
    const stat = await lstat(path);
    assert.ok(stat.isDirectory()); assert.equal(stat.mode & 0o077, 0, `${path} is private`);
  }
  const owner = JSON.parse(await readFile(join(root, 'owner.json'), 'utf8'));
  assert.deepEqual(Object.keys(owner).sort(), ['dev', 'ino', 'kind', 'uid']);
  assert.equal(owner.kind, RUN_STORES_KIND); assert.equal(owner.ino, (await lstat(root)).ino);
  assert.equal(info.ino, owner.ino);
  assert.equal((await ensureRoot(root)).ino, owner.ino, 'a second ensure reuses the root');
  assert.deepEqual((await readdir(join(base, 'deep/parents'))).filter(name => name.includes('creating')), [], 'no staging folder is left');
});

test('R1/R3: a creation killed before its rename leaves no root, and the next operation creates a complete one', async t => {
  const base = await scratch(t);
  const root = join(base, 'run-stores');
  // A staging folder left by a killed creator, older than 10 minutes.
  const stale = join(base, '.run-stores.creating-dead');
  await mkdir(join(stale, 'stores'), { recursive: true });
  const old = new Date(Date.now() - 11 * 60 * 1000); await utimes(stale, old, old);
  assert.equal(await inspectRoot(root), null);
  await ensureRoot(root);
  assert.ok(await inspectRoot(root));
  await assert.rejects(lstat(stale), { code: 'ENOENT' }, 'the stale staging folder is removed');
});

test('R1: the identity check refuses 7 unsafe roots and accepts a device renumbered before this boot', async t => {
  const base = await scratch(t);
  const fresh = async name => { const root = join(base, name); await ensureRoot(root); return root; };
  // 1. a symbolic link at the root
  const real = await fresh('real'); await symlink(real, join(base, 'linked'));
  await assert.rejects(inspectRoot(join(base, 'linked')), /not a real directory/u);
  // 2. a symbolic link at an area
  const area = await fresh('area'); await rm(join(area, 'receipts'), { recursive: true }); await symlink(base, join(area, 'receipts'));
  await assert.rejects(inspectRoot(area), /not a real directory/u);
  // 3. group or other permission bits
  const mode = await fresh('mode'); await chmod(mode, 0o750);
  await assert.rejects(inspectRoot(mode), /group or other permissions/u);
  // 4. another owner (through an injected uid)
  const other = await fresh('other');
  await assert.rejects(inspectRoot(other, { uid: () => process.getuid() + 1 }), /not owned by this user/u);
  // 5. a wrong owner record
  const record = await fresh('record');
  await writeFile(join(record, 'owner.json'), JSON.stringify({ kind: RUN_STORES_KIND, uid: process.getuid(), dev: 1, ino: 1, extra: 1 }), { mode: 0o600 });
  await assert.rejects(inspectRoot(record), /invalid owner record/u);
  // 6. an owner record of another directory (copied or recreated root)
  const copied = await fresh('copied'); const owner = JSON.parse(await readFile(join(copied, 'owner.json'), 'utf8'));
  await writeFile(join(copied, 'owner.json'), JSON.stringify({ ...owner, ino: owner.ino + 1 }), { mode: 0o600 });
  await assert.rejects(inspectRoot(copied), /ownership changed/u);
  // 7. a root inside a git working tree (the override pointed into a checkout)
  const checkout = join(base, 'checkout'); await mkdir(checkout); await git(checkout, ['init', '-q']);
  await assert.rejects(ensureRoot(join(checkout, 'nested/run-stores')), /inside a git working tree/u);
  // 8. an area on another device than the root (through an injected lstat)
  const spans = await fresh('spans');
  const realLstat = (await import('node:fs/promises')).lstat;
  const lstatImpl = async path => { const info = await realLstat(path); return path.endsWith('receipts') ? Object.assign(Object.create(Object.getPrototypeOf(info)), info, { dev: info.dev + 1 }) : info; };
  await assert.rejects(inspectRoot(spans, { lstatImpl }), /spans devices/u);
  // 9. a root inside a checkout is refused even before it exists
  await assert.rejects(inspectRoot(join(checkout, 'not-yet/run-stores')), /inside a git working tree/u);
  // 10. a dangling symbolic link at the root or on its path (review round 4)
  await symlink(join(base, 'gone'), join(base, 'dangling'));
  for (const path of [join(base, 'dangling'), join(base, 'dangling/run-stores')]) {
    await assert.rejects(inspectRoot(path), error => error.code === 'ROOT_UNSAFE' && error.message.includes(path) && /dangling/u.test(error.message));
  }
  // A device change recorded before this boot is accepted (macOS renumbering, #159).
  const renumbered = await fresh('renumbered'); const rec = JSON.parse(await readFile(join(renumbered, 'owner.json'), 'utf8'));
  await writeFile(join(renumbered, 'owner.json'), JSON.stringify({ ...rec, dev: rec.dev + 1 }), { mode: 0o600 });
  const beforeBoot = new Date(Date.now() - (await import('node:os')).uptime() * 1000 - 60_000);
  await utimes(join(renumbered, 'owner.json'), beforeBoot, beforeBoot);
  assert.ok(await inspectRoot(renumbered));
});

test('R2: 8 URL forms of one repository give one key; path, local and multi forms follow the spec', async t => {
  const forms = ['git@github.com:TrentBrown/Example.git', 'https://github.com/TrentBrown/Example', 'https://user:token@GitHub.com:443/TrentBrown/Example.git/',
    'ssh://git@github.com:22/TrentBrown/Example.git', 'git://github.com/TrentBrown/Example', 'ssh://github.com/TrentBrown/Example/', 'github.com:TrentBrown/Example.git',
    'git+ssh://git@github.com/trentbrown/example.git'];
  assert.deepEqual([...new Set(forms.map(url => normalizeRemote(url)))], ['github.com/trentbrown/example']);
  assert.equal(normalizeRemote('file:///srv/git/Tools.git'), 'file/srv/git/Tools.git', 'a path key is the absolute path, case and .git kept');
  assert.equal(normalizeRemote('/srv/git/tools.git/'), 'file/srv/git/tools.git');
  assert.notEqual(normalizeRemote('/srv/git/App'), normalizeRemote('/srv/git/app'), 'paths differing only in case stay distinct');
  assert.equal(normalizeRemote('../tools', '/srv/work/app'), 'file/srv/work/tools');
  assert.notEqual(normalizeRemote('/srv/git/tools'), normalizeRemote('/srv/git/tools.git'), 'a .git directory is a different path');
  assert.equal(storeKeyFor('github.com/example/project', 'tb-vector-feature'), sha256Hex('github.com/example/project/tb-vector-feature'));
  assert.equal(storeKeyFor('github.com/example/project', 'tb-vector-feature'), '3b5a1bf0870a4b9a9c2dca3c6b3b1b8604996254868856e3abcb48d282852c4d');
  const base = await scratch(t);
  const repo = join(base, 'repo'); await mkdir(repo); await git(repo, ['init', '-q']);
  const local = await storeIdentity({ featureId: 'f/with/slashes', featureHome: join(repo, 'docs/issues/f/with/slashes'), workspaceRoot: repo, repositories: [{ alias: 'a', path: repo }] });
  assert.equal(local.repositoryKey, `local/${sha256Hex(await (await import('node:fs/promises')).realpath(repo))}`);
  assert.match(local.storeKey, /^[0-9a-f]{64}$/u, 'a feature ID with "/" still gives a flat folder name');
  const other = join(base, 'other'); await mkdir(other); await git(other, ['init', '-q']); await git(other, ['remote', 'add', 'origin', 'https://github.com/B/Y.git']);
  await git(repo, ['remote', 'add', 'origin', 'git@github.com:A/X.git']);
  const multi = await storeIdentity({ featureId: 'f', featureHome: join(base, 'docs/issues/f'), workspaceRoot: base,
    repositories: [{ alias: 'zeta', path: repo }, { alias: 'alpha', path: other }] });
  assert.equal(multi.repositoryKey, 'multi/github.com/a/x+github.com/b/y');
});

test('R3: a store is created with its 9-field origin, linked-worktree checkout and workspace', async t => {
  const base = await scratch(t);
  const root = join(base, 'run-stores');
  const main = join(base, 'main'); await mkdir(main); await git(main, ['init', '-q', '-b', 'main']);
  await git(main, ['-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'init']);
  const linked = join(base, 'linked'); await git(main, ['worktree', 'add', '-q', '-b', 'feat', linked]);
  const real = (await import('node:fs/promises')).realpath;
  const identity = await storeIdentity({ featureId: 'feat', featureHome: join(linked, 'docs/issues/feat'), workspaceRoot: linked, repositories: [{ alias: 'r', path: linked }] });
  assert.equal(identity.checkout, await real(main)); assert.equal(identity.workspace, await real(linked));
  const created = await createStore(root, identity);
  assert.equal(created.created, true);
  const origin = await readOrigin(created.directory);
  assert.deepEqual(Object.keys(origin).sort(), ['checkout', 'createdAt', 'featureId', 'migratedFrom', 'originVersion', 'repositoryKey', 'storeId', 'storeKey', 'workspace']);
  assert.equal(origin.checkout, await real(main)); assert.equal(origin.workspace, await real(linked)); assert.equal(origin.migratedFrom, null);
  assert.equal((await createStore(root, identity)).created, false, 'creation is idempotent');
});

test('R3: an abandoned creation staging folder without data is replaced; one holding data is refused', async t => {
  const base = await scratch(t);
  const root = join(base, 'run-stores'); await ensureRoot(root);
  const identity = { repositoryKey: 'local/x', featureId: 'f', storeKey: storeKeyFor('local/x', 'f'), checkout: base, workspace: base };
  for (const leftover of [[], ['.origin-123.pending'], ['origin.json']]) {
    const staging = join(root, 'stores', `.incoming-${identity.storeKey}`);
    await mkdir(staging, { recursive: true });
    for (const name of leftover) await writeFile(join(staging, name), name === 'origin.json' ? '{"partial":' : 'x');
    const created = await createStore(root, identity);
    assert.ok(created.directory.endsWith(identity.storeKey));
    await rm(created.directory, { recursive: true });
  }
  const staging = join(root, 'stores', `.incoming-${identity.storeKey}`);
  await mkdir(join(staging, 'objects'), { recursive: true });
  await assert.rejects(createStore(root, identity), /holds data/u);
  await rm(staging, { recursive: true }); await mkdir(join(staging, 'progress'), { recursive: true });
  await assert.rejects(createStore(root, identity), /holds data/u, 'anything besides origin.json and its staging file is kept');
});

test('R4: a missing, unparsable, wrong-version or mismatched origin fails, naming the store', async t => {
  const base = await scratch(t);
  const root = join(base, 'run-stores');
  const identity = { repositoryKey: 'local/x', featureId: 'f', storeKey: storeKeyFor('local/x', 'f'), checkout: base, workspace: base };
  const { directory } = await createStore(root, identity);
  const good = await readFile(join(directory, 'origin.json'), 'utf8');
  for (const [bytes, pattern] of [[null, /no origin\.json/u], ['{not json', /not valid JSON/u], [good.replace('"originVersion": 1', '"originVersion": 2'), /unsupported originVersion/u]]) {
    if (bytes === null) await rm(join(directory, 'origin.json')); else await writeFile(join(directory, 'origin.json'), bytes);
    await assert.rejects(openStore(root, identity), error => pattern.test(error.message) && error.message.includes(directory));
  }
  await writeFile(join(directory, 'origin.json'), good);
  const other = { ...identity, featureId: 'g', storeKey: identity.storeKey };
  await assert.rejects(openStore(root, other), /belongs to another repository key or feature/u);
});

async function buildVectorStore(directory, vectors) {
  await mkdir(join(directory, 'objects'), { recursive: true });
  await writeFile(join(directory, 'origin.json'), JSON.stringify(vectors.store.origin));
  const db = new DatabaseSync(join(directory, vectors.store.database));
  try {
    db.exec(WORKFLOW_SCHEMA);
    for (const [table, rows] of Object.entries(vectors.store.tables)) {
      for (const row of rows) {
        const values = row.map(cell => cell && typeof cell === 'object' ? BigInt(cell.integer) : cell);
        db.prepare(`INSERT INTO "${table}" VALUES (${values.map(() => '?').join(',')})`).run(...values);
      }
    }
  } finally { db.close(); }
  for (const object of vectors.store.objects) await writeFile(join(directory, 'objects', object.name), Buffer.from(object.base64, 'base64'));
}

test('R11/R21: the shared contract vectors reproduce both fingerprints and the documented harvest states', async t => {
  const vectors = JSON.parse(await readFile(VECTORS, 'utf8'));
  assert.equal(storeKeyFor(vectors.store.origin.repositoryKey, vectors.store.origin.featureId), vectors.store.origin.storeKey);
  assert.equal(sha256Hex(vectors.storeKeyInput), vectors.store.origin.storeKey);
  const directory = join(await scratch(t), vectors.store.origin.storeKey);
  await buildVectorStore(directory, vectors);
  const live = await storeFingerprint(directory);
  assert.deepEqual(live, vectors.expected.liveFingerprint);
  assert.equal(live.databases['workflow.sqlite.current-8'].tables.views.sha256, sha256Hex(''), 'an empty table digests the empty string');
  const origin = vectors.store.origin;
  const receipt = fingerprint => ({ state: 'present', receipt: { ...vectors.sampleReceipt, fingerprint } });
  assert.equal(harvestState({ origin, receipt: receipt(vectors.expected.receiptEveryObjectUploaded), live }).state, vectors.expected.harvestState.everyObjectUploaded);
  assert.equal(harvestState({ origin, receipt: { state: 'present', receipt: vectors.sampleReceipt }, live }).state, vectors.expected.harvestState.skippedObjectLeftOut);
  assert.equal(fingerprintId(live).length, 12);
});

test('R11: a WAL checkpoint changes no fingerprint value, a lower current database is not included, and a views change is seen', async t => {
  const vectors = JSON.parse(await readFile(VECTORS, 'utf8'));
  const directory = join(await scratch(t), 'store');
  await buildVectorStore(directory, vectors);
  const before = await storeFingerprint(directory);
  const db = new DatabaseSync(join(directory, 'workflow.sqlite.current-8'));
  db.exec('PRAGMA journal_mode = WAL'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close();
  assert.deepEqual(await storeFingerprint(directory), before);
  await writeFile(join(directory, 'workflow.sqlite.current-7'), 'older');
  assert.deepEqual(Object.keys((await storeFingerprint(directory)).databases), ['workflow.sqlite.current-8']);
  const writer = new DatabaseSync(join(directory, 'workflow.sqlite.current-8'));
  writer.prepare("INSERT INTO views VALUES ('v1','{}',0)").run(); writer.close();
  assert.notDeepEqual(await storeFingerprint(directory), before, 'a change that appends no event changes the fingerprint');
});

test('R12: receipt currency needs the schema, storeId, storeKey, 1 database entry and the object list; extra fields and .tmp files are ignored', async t => {
  const vectors = JSON.parse(await readFile(VECTORS, 'utf8'));
  const base = await scratch(t); const root = join(base, 'run-stores'); await ensureRoot(root);
  const directory = join(root, 'stores', vectors.store.origin.storeKey);
  await buildVectorStore(directory, vectors);
  const origin = await readOrigin(directory), live = await storeFingerprint(directory);
  const write = value => writeFile(receiptPath(root, origin.storeKey), JSON.stringify(value));
  const state = async () => harvestState({ origin, receipt: await readReceipt(root, origin.storeKey), live }).state;
  assert.equal(await state(), 'never harvested');
  await writeFile(join(root, 'receipts', '.tmp-123'), 'partial');
  await write({ ...vectors.sampleReceipt, fingerprint: live, machine: 'ignored' });
  assert.equal(await state(), 'harvested');
  await write({ ...vectors.sampleReceipt, fingerprint: live, storeId: '00000000-0000-4000-8000-000000000000' });
  assert.equal(await state(), 'receipt unreadable');
  await write({ ...vectors.sampleReceipt, fingerprint: { ...live, databases: { ...live.databases, 'workflow.sqlite.current-7': live.databases['workflow.sqlite.current-8'] } } });
  assert.equal(await state(), 'receipt unreadable', 'a receipt with more than 1 database entry is not the schema');
  const changed = structuredClone(live); changed.databases['workflow.sqlite.current-8'].runs['run-a'] = 1;
  await write({ ...vectors.sampleReceipt, fingerprint: changed });
  assert.equal(await state(), 'changed since harvest');
  await writeFile(receiptPath(root, origin.storeKey), '{broken');
  assert.equal(await state(), 'receipt unreadable');
  // Fields outside the schema are ignored at every level, and the schema is
  // checked field by field (review round 1).
  const nested = structuredClone(live); nested.databases['workflow.sqlite.current-8'].extra = 1; nested.databases['workflow.sqlite.current-8'].tables.views.note = 'x'; nested.objects.note = 'x';
  await write({ ...vectors.sampleReceipt, fingerprint: nested });
  assert.equal(await state(), 'harvested', 'extra nested fields are ignored');
  const { harvesterVersion, ...noVersion } = vectors.sampleReceipt;
  await write({ ...noVersion, fingerprint: live });
  assert.equal(await state(), 'receipt unreadable', 'harvesterVersion is required');
  const missingTable = structuredClone(live); delete missingTable.databases['workflow.sqlite.current-8'].tables.jobs;
  await write({ ...vectors.sampleReceipt, fingerprint: missingTable });
  assert.equal(await state(), 'receipt unreadable', 'every table digest is required');
  const badRuns = structuredClone(live); badRuns.databases['workflow.sqlite.current-8'].runs['run-a'] = 'two';
  await write({ ...vectors.sampleReceipt, fingerprint: badRuns });
  assert.equal(await state(), 'receipt unreadable', 'run sequences are integers');
});

// A child process that takes the lock and then waits to be killed.
function holder(root) {
  const script = `import { withRootLock } from ${JSON.stringify(new URL('../../plugin-src/shared/resources/storage/run-stores.js', import.meta.url).href)};
await withRootLock(${JSON.stringify(root)}, async () => { process.stdout.write('held\\n'); await new Promise(() => setInterval(() => {}, 1000)); });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise(resolve => child.stdout.once('data', () => resolve(child)));
}

test('R13: the lock is published whole, waits for a live holder and takes over a gone one within 10 seconds', async t => {
  const base = await scratch(t); const root = join(base, 'run-stores'); await ensureRoot(root);
  const child = await holder(root);
  const owner = JSON.parse(await readFile(join(root, LOCK, 'owner.json'), 'utf8'));
  assert.equal(owner.processId, child.pid, 'the published lock names its holder');
  let entered = false;
  const takeovers = [], report = { onTakeover: info => takeovers.push(info) };
  const waiting = withRootLock(root, async () => { entered = true; }, report);
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(entered, false, 'a live holder is waited for');
  const started = Date.now();
  child.kill('SIGKILL');
  await Promise.all([waiting, withRootLock(root, async () => {}, report)]);
  assert.ok(entered); assert.ok(Date.now() - started < 10_000);
  assert.equal(takeovers.length, 1, 'exactly 1 takeover of the gone holder is reported');
  assert.equal(takeovers[0].holder.processId, child.pid);
  await assert.rejects(lstat(join(root, LOCK)), { code: 'ENOENT' }, 'the lock is released');
});

test('R13: a lock with no owner record fails after 5 seconds, naming its path', async t => {
  const base = await scratch(t); const root = join(base, 'run-stores'); await ensureRoot(root);
  // An empty, ownerless lock folder: a rename could replace it, so it must be refused instead.
  await mkdir(join(root, LOCK));
  const started = Date.now();
  await assert.rejects(withRootLock(root, async () => {}), error => error.message.includes(join(root, LOCK)));
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 5000 && elapsed < 6500, `failed after ${elapsed} ms`);
});

test('R13: a process killed during acquisition (before its rename) leaves no lock, and the next acquirer cleans its staging', async t => {
  const base = await scratch(t); const root = join(base, 'run-stores'); await ensureRoot(root);
  const staging = join(root, `${LOCK}.dead`);
  await mkdir(staging); await writeFile(join(staging, 'owner.json'), JSON.stringify({ kind: RUN_STORES_KIND, processId: 2 ** 22 + 7, processStartedAt: 'never' }));
  await withRootLock(root, async () => {}, { probe: async () => null });
  await assert.rejects(lstat(staging), { code: 'ENOENT' });
});
