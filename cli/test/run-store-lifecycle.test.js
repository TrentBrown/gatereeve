import './helpers/private-scratch.js';
// Issue #173: migration of old in-worktree stores, recovery, conflicts, the
// shared run, the write re-check, and the cleanup sweep (spec AC5 to AC10,
// AC14, AC15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename as fsRename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { CurrentStore } from '../../plugin-src/shared/resources/protocol/current/store.js';
import { executeCurrentRequest } from '../../plugin-src/shared/resources/protocol/current/adapter.js';
import { identity as hashIdentity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { DATABASE_NAME } from '../../plugin-src/shared/resources/protocol/current/workflow-database.js';
import { resolveRunStore } from '../../plugin-src/shared/resources/protocol/current/run-store.js';
import {
  runStoreRoot, storeIdentity, storePath, readOrigin, storeFingerprint, receiptPath, ensureRoot, incomingPath, intentPath,
} from '../../plugin-src/shared/resources/storage/run-stores.js';
import {
  migrateFeature, openJobs, describeStore, previewStores, removeStore, sweepMaintenance, filesystem, STALE_DAYS,
} from '../../plugin-src/shared/resources/storage/run-store-lifecycle.js';
import { migrateStores, sweepStores } from '../src/commands/store.js';

const run = promisify(execFile);
const DAY = 86_400_000;
const git = async (cwd, ...args) => (await run('git', args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } })).stdout;
const op = id => ({ id, hash: hashIdentity(id) });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const exists = path => lstat(path).then(() => true, () => false);

// A repository on feature branch `feat` whose old in-worktree store was
// written before #173 (database, objects and a tracked .gitignore).
async function world(t, { feature = 'feat', remote = `/srv/fixture/${Math.random().toString(36).slice(2)}.git`, form = 'database' } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'run-store-life-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repo = join(base, 'repo'); await mkdir(repo);
  await git(repo, 'init', '-q', '-b', 'main'); await git(repo, 'config', 'commit.gpgsign', 'false');
  await git(repo, 'remote', 'add', 'origin', remote);
  await writeFile(join(repo, 'app.js'), 'export const answer = 42;\n');
  await git(repo, 'add', '-A'); await git(repo, 'commit', '-q', '-m', 'init');
  await git(repo, 'checkout', '-q', '-b', feature);
  const home = join(repo, 'docs/issues', feature), legacy = join(home, '.gatereeve-current');
  await mkdir(legacy, { recursive: true });
  await writeFile(join(legacy, '.gitignore'), '/*\n!/.gitignore\n');
  await git(repo, 'add', '-f', join(legacy, '.gitignore')); await git(repo, 'commit', '-q', '-m', 'run folder gitignore');
  const context = { featureId: feature, featureHome: home, workspaceRoot: repo, repositories: [{ alias: 'repository', path: repo, remote: 'origin' }] };
  if (form === 'database') {
    const store = await CurrentStore.at(home, repo, legacy);
    await store.append('old-run', 0, 'STARTED', { featureId: feature, implementers: ['old'], optionalGates: [] }, op('start'));
    await store.activate('old-run');
    await store.put(Buffer.from('retained object\n'));
  } else if (form === 'objects') {
    await mkdir(join(legacy, 'objects')); await writeFile(join(legacy, 'objects', sha('x')), 'x');
  } else if (form === 'scratch') {
    await writeFile(join(legacy, 'runner-comparison.key'), Buffer.alloc(32, 1), { mode: 0o600 });
    await mkdir(join(legacy, 'progress')); await writeFile(join(legacy, 'progress/x.codex.jsonl'), '{}\n');
  }
  const root = runStoreRoot();
  const identity = await storeIdentity(context);
  return { base, repo, home, legacy, context, root, identity, store: storePath(root, identity.storeKey) };
}
const request = (w, operation, input = {}, operationId = `${operation.replace('.', '-')}-${Math.random().toString(36).slice(2)}`) => executeCurrentRequest({ operation, input, operationId, cwd: w.repo }, { entryPoints: { adapter: null, cli: null } });
async function tree(path, base = path, out = {}) {
  for (const name of await readdir(path).catch(() => [])) {
    const full = join(path, name), info = await lstat(full);
    if (info.isDirectory()) await tree(full, base, out); else out[full.slice(base.length + 1)] = sha(await readFile(full));
  }
  return out;
}
const tracked = async repo => ({ diff: await git(repo, 'diff', 'HEAD'), files: await git(repo, 'ls-files', '-s') });

// ---------------------------------------------------------------- AC6

test('R6: the first write moves an old store by rename; tracked files are unchanged and the run continues', async t => {
  const w = await world(t);
  const before = await tracked(w.repo), source = await tree(w.legacy);
  const read = await request(w, 'status');
  assert.equal(read.data.runStore.location, 'legacy', 'a read-only operation reads the old store in place');
  assert.ok(await exists(join(w.legacy, DATABASE_NAME)), 'and never moves it');
  const write = await request(w, 'decision.ask', { kind: 'approve-design', question: 'Approve?' });
  assert.ok(write.ok, write.error?.message);
  assert.deepEqual(await tracked(w.repo), before, 'every tracked file is unchanged');
  assert.deepEqual(await readdir(w.legacy), ['.gitignore'], 'the worktree keeps only its .gitignore');
  const moved = await tree(w.store);
  // The database then took this write, so it is checked by its events below.
  for (const [path, hash] of Object.entries(source)) if (!path.startsWith('workflow.sqlite')) assert.equal(moved[path], hash, `${path} moved unchanged`);
  const origin = await readOrigin(w.store);
  assert.equal(origin.workspace, w.repo); assert.equal(origin.migratedFrom.method, 'rename'); assert.equal(origin.migratedFrom.stateFolder, w.legacy);
  const status = await request(w, 'status');
  assert.equal(status.data.runStore.location, 'root'); assert.equal(status.data.events.count, 2, 'the old run continues');
  assert.ok(status.data.database.path.startsWith(status.data.runStore.directory));
});

for (const form of ['objects', 'scratch']) {
  test(`R6: an old store holding ${form} only moves too`, async t => {
    const w = await world(t, { form });
    const source = await tree(w.legacy);
    const result = await migrateFeature(w.context);
    assert.equal(result.outcome, 'moved (rename)');
    assert.deepEqual(await readdir(w.legacy), ['.gitignore']);
    const moved = await tree(w.store);
    for (const [path, hash] of Object.entries(source)) assert.equal(moved[path], hash);
  });
}

function addJob(legacy, jobId, owner) {
  const db = new DatabaseSync(join(legacy, DATABASE_NAME));
  db.prepare('INSERT INTO jobs(id,claimed) VALUES (?,1)').run(jobId);
  if (owner !== undefined) {
    const last = db.prepare("SELECT MAX(sequence) AS n FROM events WHERE run_id='old-run'").get().n;
    db.prepare('INSERT INTO events VALUES (?,?,?,?)').run('old-run', last + 100, `job-${jobId}`, JSON.stringify({ type: 'JOB_STARTED', payload: { jobId, owner } }));
  }
  db.close();
}

test('R6: an open job refuses for a live owner, moves for a gone one, and needs --open-jobs when unrecorded', async t => {
  const { processIdentity } = await import('../../plugin-src/shared/resources/storage/scratch.js');
  const alive = await world(t);
  addJob(alive.legacy, 'live', { processId: process.pid, processStartedAt: await processIdentity(process.pid) });
  assert.match((await migrateFeature(alive.context)).outcome, /^refused: .*running job/u);
  assert.match((await migrateFeature(alive.context, { allowUnownedJobs: true })).outcome, /^refused: .*running job/u, '--open-jobs never overrides a live owner');
  assert.ok(await exists(join(alive.legacy, DATABASE_NAME)));
  const gone = await world(t);
  addJob(gone.legacy, 'gone', { processId: process.pid, processStartedAt: 'a previously exited process with this PID' });
  assert.equal((await migrateFeature(gone.context)).outcome, 'moved (rename)');
  const unrecorded = await world(t);
  addJob(unrecorded.legacy, 'unowned');
  assert.match((await migrateFeature(unrecorded.context)).outcome, /^refused: .*--open-jobs/u);
  assert.equal((await migrateFeature(unrecorded.context, { allowUnownedJobs: true })).outcome, 'moved (rename)');
});

test('R6/R8: a symbolic link at each of the 4 old-store path kinds is refused, naming it, and is not followed', async t => {
  // 1. the run folder itself
  const a = await world(t, { form: 'objects' });
  await rm(a.legacy, { recursive: true }); await mkdir(join(a.base, 'elsewhere')); await symlink(join(a.base, 'elsewhere'), a.legacy);
  assert.match((await migrateFeature(a.context)).outcome, /^refused: .*not a real directory/u);
  // 2. an entry inside it
  const b = await world(t, { form: 'objects' });
  await symlink('/etc', join(b.legacy, 'objects', 'link'));
  assert.match((await migrateFeature(b.context)).outcome, /^refused: .*symbolic link/u);
  // 3. a component of the feature home
  const c = await world(t, { form: 'objects' });
  await fsRename(join(c.repo, 'docs'), join(c.base, 'docs-real')); await symlink(join(c.base, 'docs-real'), join(c.repo, 'docs'));
  assert.match((await migrateFeature(c.context)).outcome, /^refused: .*symbolic link/u);
  // 4. another worktree's run folder, met when a store would be created
  const d = await world(t, { form: 'objects' });
  const other = join(d.base, 'other'); await git(d.repo, 'worktree', 'add', '-q', '-b', 'other-branch', other);
  await mkdir(join(other, 'docs/issues'), { recursive: true });
  await mkdir(join(d.base, 'outside')); await symlink(join(d.base, 'outside'), join(other, 'docs/issues/sym-feature'));
  await assert.rejects(resolveRunStore({ ...d.context, featureId: 'sym-feature', featureHome: join(d.repo, 'docs/issues/sym-feature') }, { mode: 'create' }),
    error => /symbolic link/u.test(error.message) && error.message.includes(join(other, 'docs/issues/sym-feature')));
});

// ---------------------------------------------------------------- AC7

// A filesystem whose rename into the run-store root fails across devices.
const crossDevice = (extra = {}) => ({ ...filesystem, async rename(from, to) {
  if (to.includes(`${join('stores', '.incoming-')}`) && !from.includes('stores')) { const error = new Error('EXDEV: cross-device link'); error.code = 'EXDEV'; throw error; }
  return (extra.rename ?? filesystem.rename)(from, to);
} });

test('R7: across devices the store is copied under BEGIN EXCLUSIVE, verified, and a waiting writer fails', async t => {
  const w = await world(t);
  const earlier = new DatabaseSync(join(w.legacy, 'workflow.sqlite.current-7')); earlier.exec("CREATE TABLE metadata(key TEXT, value TEXT); INSERT INTO metadata VALUES ('active','{}')"); earlier.close();
  const source = await tree(w.legacy);
  let busy = null;
  const hooks = { graceMs: 20, async after(phase) {
    if (phase !== 'copied') return;
    // A writer that opened the detached database must wait behind the lock and fail.
    const moving = join(w.home, `.gatereeve-moving-${w.identity.storeKey}`);
    const db = new DatabaseSync(join(moving, DATABASE_NAME));
    try { db.exec('PRAGMA busy_timeout = 100'); db.exec('BEGIN IMMEDIATE'); busy = false; db.exec('ROLLBACK'); } catch (error) { busy = /locked|busy/iu.test(error.message); } finally { db.close(); }
  } };
  const result = await migrateFeature(w.context, { fs: crossDevice(), hooks });
  assert.equal(result.outcome, 'moved (copy)');
  assert.equal(busy, true, 'the detached database is held exclusively during the copy');
  const moved = await tree(w.store);
  for (const [path, hash] of Object.entries(source)) {
    if (path.endsWith('-shm') || path === '.gitignore') continue;
    assert.equal(moved[path], hash, `${path} copied byte for byte`);
  }
  assert.ok(!Object.keys(moved).some(path => path.endsWith('-shm')), '-shm is not copied');
  assert.equal(moved['.gitignore'], source['.gitignore']);
  assert.equal((await readOrigin(w.store)).migratedFrom.method, 'copy');
  assert.deepEqual(await readdir(w.legacy), ['.gitignore']);
  assert.ok(!(await readdir(w.home)).some(name => name.startsWith('.gatereeve-moving-')), 'the detached source is deleted');
});

class Crash extends Error {}
async function interrupted(t, { mode, phase, during = null }) {
  const w = await world(t);
  const before = await tracked(w.repo), source = await tree(w.legacy);
  let renames = 0;
  const fs = mode === 'copy' ? crossDevice({ rename: async (from, to) => { await filesystem.rename(from, to); if (during === 'rename' && ++renames === 1) throw new Crash('after the detach rename'); } })
    : { ...filesystem, async rename(from, to) { await filesystem.rename(from, to); if (during === 'rename' && ++renames === 1) throw new Crash('after the detach rename'); } };
  const hooks = { graceMs: 5, async after(step) {
    if (step !== phase) return;
    if (during === 'origin') await writeFile(join(incomingPath(w.root, w.identity.storeKey), 'origin.json'), '{"partial":');
    throw new Crash(step);
  } };
  await assert.rejects(migrateFeature(w.context, { fs, hooks }), Crash);
  const recovered = await migrateFeature(w.context);
  assert.ok(['recovered', 'moved (rename)', 'moved (copy)', 'already moved'].includes(recovered.outcome), recovered.outcome);
  const origin = await readOrigin(w.store);
  assert.equal(origin.storeKey, w.identity.storeKey);
  const moved = await tree(w.store);
  for (const [path, hash] of Object.entries(source)) if (!path.endsWith('-shm')) assert.equal(moved[path], hash, `${path} complete after recovery (${mode}, ${phase ?? during})`);
  assert.deepEqual(await readdir(w.legacy), ['.gitignore']);
  assert.ok(!(await readdir(w.home)).some(name => name.startsWith('.gatereeve-moving-')));
  assert.deepEqual(await tracked(w.repo), before);
  assert.ok(!await exists(intentPath(w.root, w.identity.storeKey)), 'no intent is left');
}
for (const phase of ['detaching', 'detached', 'published']) test(`R7: a same-device migration interrupted at ${phase} recovers to 1 complete store`, t => interrupted(t, { mode: 'rename', phase }));
for (const phase of ['detaching', 'detached', 'copied', 'verified', 'published']) test(`R7: a copy-mode migration interrupted at ${phase} recovers to 1 complete store`, t => interrupted(t, { mode: 'copy', phase }));
for (const mode of ['rename', 'copy']) {
  test(`R7: a ${mode} migration interrupted between its detach rename and the phase update recovers`, t => interrupted(t, { mode, phase: null, during: 'rename' }));
  test(`R7: a ${mode} migration killed during its origin.json write recovers with a valid origin`, t => interrupted(t, { mode, phase: mode === 'copy' ? 'verified' : 'detached', during: 'origin' }));
}

// ---------------------------------------------------------------- AC8

test('R8: an old store in another linked worktree refuses creation, naming it', async t => {
  const w = await world(t, { form: 'objects' });
  const other = join(w.base, 'second'); await git(w.repo, 'worktree', 'add', '-q', '-b', 'second', other);
  const context = { ...w.context, featureHome: join(other, 'docs/issues/feat'), workspaceRoot: other, repositories: [{ alias: 'repository', path: other, remote: 'origin' }] };
  await assert.rejects(resolveRunStore(context, { mode: 'create' }), error => error.message.includes(w.legacy) && /store migrate/u.test(error.message));
  assert.ok(!await exists(w.store));
});

test('R8: a conflict refuses writes from the old worktree, is reported by status, and moves or deletes nothing', async t => {
  const w = await world(t);
  await ensureRoot(w.root);
  await mkdir(w.store); await writeFile(join(w.store, 'origin.json'), JSON.stringify({ originVersion: 1, storeId: '11111111-1111-4111-8111-111111111111',
    storeKey: w.identity.storeKey, repositoryKey: w.identity.repositoryKey, featureId: 'feat', checkout: w.repo, workspace: w.repo, createdAt: new Date().toISOString(), migratedFrom: null }));
  const source = await tree(w.legacy), root = await tree(w.store);
  const write = await request(w, 'decision.ask', { kind: 'approve-design', question: 'Approve?' });
  assert.equal(write.ok, false); assert.match(write.error.message, /Conflict/u);
  assert.ok(write.error.message.includes(w.legacy) && write.error.message.includes(w.store));
  const status = await request(w, 'status');
  assert.match(status.data.runStore.conflict, /conflicts with/u);
  assert.deepEqual(await tree(w.legacy), source); assert.deepEqual(await tree(w.store), root);
  assert.match((await migrateFeature(w.context)).outcome, /^conflict$/u);
});

test('R8: a multi-repository workspace whose root is not a git repository creates its store', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'run-store-multi-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repos = [];
  for (const name of ['one', 'two']) { const path = join(base, name); await mkdir(path); await git(path, 'init', '-q'); await git(path, 'remote', 'add', 'origin', `https://github.com/fixture/${name}-${Math.random().toString(36).slice(2)}.git`); repos.push({ alias: name, path }); }
  const context = { featureId: 'multi-feature', featureHome: join(base, 'docs/issues/multi-feature'), workspaceRoot: base, repositories: repos };
  const resolved = await resolveRunStore(context, { mode: 'create' });
  assert.equal(resolved.location, 'root');
  assert.match((await readOrigin(resolved.directory)).repositoryKey, /^multi\//u);
  assert.equal((await readOrigin(resolved.directory)).checkout, base);
});

// ---------------------------------------------------------------- AC9

test('R9: store migrate moves the current feature, --all moves every idle old store, and reports outcomes', async t => {
  const w = await world(t);
  const single = await migrateStores({ cwd: w.repo });
  assert.equal(single.stores[0].outcome, 'moved (rename)');
  assert.equal((await migrateStores({ cwd: w.repo })).stores[0].outcome, 'already moved');
  const other = join(w.base, 'second'); await git(w.repo, 'worktree', 'add', '-q', '-b', 'second', other);
  await mkdir(join(other, 'docs/issues/second/.gatereeve-current/objects'), { recursive: true });
  await writeFile(join(other, 'docs/issues/second/.gatereeve-current/objects', sha('y')), 'y');
  await mkdir(join(other, 'docs/issues/nested/feature/.gatereeve-current'), { recursive: true });
  await writeFile(join(other, 'docs/issues/nested/feature/.gatereeve-current/runner-comparison.key'), 'k');
  const all = await migrateStores({ all: w.repo });
  const outcomes = Object.fromEntries(all.stores.map(row => [row.featureId, row.outcome]));
  assert.equal(outcomes.second, 'moved (rename)');
  assert.equal(outcomes['nested/feature'], 'moved (rename)', 'a feature ID with "/" is found and moved');
});

test('R9 (review round 3): store migrate --all moves an idle old store in a detached, unconfigured worktree', async t => {
  const w = await world(t);
  const detached = join(w.base, 'detached'); await git(w.repo, 'worktree', 'add', '-q', '--detach', detached);
  await mkdir(join(detached, 'docs/issues/loose/.gatereeve-current/objects'), { recursive: true });
  await writeFile(join(detached, 'docs/issues/loose/.gatereeve-current/objects', sha('z')), 'z');
  const row = (await migrateStores({ all: w.repo })).stores.find(item => item.featureId === 'loose');
  assert.equal(row.outcome, 'moved (rename)');
  const identity = await storeIdentity({ featureId: 'loose', featureHome: join(detached, 'docs/issues/loose'), workspaceRoot: detached, repositories: [{ alias: 'repository', path: detached, remote: 'origin' }] });
  assert.equal(identity.repositoryKey, (await storeIdentity(w.context)).repositoryKey, 'keyed by the repository remote, as on a branch');
  assert.ok(await exists(join(storePath(w.root, identity.storeKey), 'objects', sha('z'))));
});

test('R6/R9 (final review): store migrate --all reports linked old stores, linked docs folders and dangling links as refused, never following them', async t => {
  const w = await world(t);
  const elsewhere = join(w.base, 'elsewhere-tree');
  await mkdir(join(elsewhere, 'issues/hidden/.gatereeve-current/objects'), { recursive: true });
  await writeFile(join(elsewhere, 'issues/hidden/.gatereeve-current/objects', sha('h')), 'h');
  // 1. A worktree whose docs folder is a link: discovery must not read it.
  const linkedDocs = join(w.base, 'linked-docs'); await git(w.repo, 'worktree', 'add', '-q', '-b', 'linked-docs', linkedDocs);
  await rm(join(linkedDocs, 'docs'), { recursive: true, force: true });
  await symlink(elsewhere, join(linkedDocs, 'docs'));
  // 2. A worktree whose old store is a link, beside a real old store that moves.
  const leaf = join(w.base, 'leaf-link'); await git(w.repo, 'worktree', 'add', '-q', '-b', 'leaf-link', leaf);
  await mkdir(join(leaf, 'docs/issues/linked'), { recursive: true });
  await symlink(join(elsewhere, 'issues/hidden/.gatereeve-current'), join(leaf, 'docs/issues/linked/.gatereeve-current'));
  await mkdir(join(leaf, 'docs/issues/real/.gatereeve-current/objects'), { recursive: true });
  await writeFile(join(leaf, 'docs/issues/real/.gatereeve-current/objects', sha('r')), 'r');
  // 3. A feature-home folder that is a directory link, and 4. a dangling link:
  // both refused without resolving them (final review round 2).
  await symlink(join(elsewhere, 'issues'), join(leaf, 'docs/issues/component'));
  await symlink(join(w.base, 'gone'), join(leaf, 'docs/issues/dangling'));
  const rows = (await migrateStores({ all: w.repo })).stores;
  const at = path => rows.find(row => row.path === path);
  assert.match(at(join(linkedDocs, 'docs'))?.outcome ?? '', /^refused: .*symbolic link on the path to old run stores; it is not followed$/u);
  assert.match(at(join(leaf, 'docs/issues/linked/.gatereeve-current'))?.outcome ?? '', /^refused: .*old run store that is a symbolic link/u);
  assert.equal(at(join(leaf, 'docs/issues/linked/.gatereeve-current')).featureId, 'linked');
  assert.match(at(join(leaf, 'docs/issues/component'))?.outcome ?? '', /^refused: .*symbolic link under docs\/issues/u);
  assert.match(at(join(leaf, 'docs/issues/dangling'))?.outcome ?? '', /^refused: .*symbolic link under docs\/issues/u);
  assert.equal(rows.find(row => row.featureId === 'real')?.outcome, 'moved (rename)');
  assert.ok(!rows.some(row => row.featureId === 'hidden' || row.featureId === 'component/hidden'), 'nothing behind a link is discovered');
  assert.ok(await exists(join(elsewhere, 'issues/hidden/.gatereeve-current/objects', sha('h'))), 'the linked store is untouched');
});

// ---------------------------------------------------------------- AC10

test('R10: a write whose store is renamed while it waits for the lock fails with 0 rows committed', async t => {
  const w = await world(t);
  await migrateFeature(w.context);
  const store = await CurrentStore.at(w.home, w.repo, w.store);
  const before = (await store.events('old-run')).length;
  const moved = `${w.store}.away`;
  // A child holds the write lock, renames the store while holding it, then releases.
  const script = `import { DatabaseSync } from 'node:sqlite'; import { renameSync } from 'node:fs';
const db = new DatabaseSync(${JSON.stringify(join(w.store, DATABASE_NAME))}); db.exec('BEGIN EXCLUSIVE'); process.stdout.write('locked\\n');
setTimeout(() => { renameSync(${JSON.stringify(w.store)}, ${JSON.stringify(moved)}); db.exec('COMMIT'); db.close(); }, 600);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(resolve => child.stdout.once('data', resolve));
  await assert.rejects(store.append('old-run', before, 'OBSERVATION', { kind: 'late' }, op('late')), /moved or was removed/u);
  await new Promise(resolve => child.once('exit', resolve));
  const db = new DatabaseSync(join(moved, DATABASE_NAME), { readOnly: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events WHERE run_id='old-run'").get().n, before, '0 rows committed');
  db.close();
});

// ---------------------------------------------------------------- AC5

test('R5: 2 linked worktrees share 1 store and run; 2 concurrent processes append 40 new events with an intact chain', async t => {
  const w = await world(t, { form: 'none' });
  await rm(w.legacy, { recursive: true });
  const started = await request(w, 'run.start', { runId: 'shared', implementers: ['a'] });
  assert.ok(started.ok, started.error?.message);
  // A sequential delivery branch of the same feature (<featureId>-NN-<description>).
  const second = join(w.base, 'second'); await git(w.repo, 'worktree', 'add', '-q', '-b', 'feat-02-copy', second);
  // The second worktree works on the same feature through a configuration naming it.
  await writeFile(join(second, '.agentic-workflow.json'), JSON.stringify({ schemaVersion: 1, featureId: 'feat', repositories: { repository: { path: '.', remote: 'origin', integrationBranch: 'main' } } }));
  const two = { ...w, repo: second };
  const status = await request(two, 'status');
  assert.equal(status.data.runStore.directory, w.store, 'the second worktree resolves the same store');
  assert.equal(status.data.current.runId, 'shared');
  const again = await request(two, 'run.start', { runId: 'other', implementers: ['b'] });
  assert.equal(again.ok, false); assert.match(again.error.message, /run\.resume-current/u);
  const startCount = status.data.events.count;
  const adapter = new URL('../../plugin-src/shared/resources/protocol/current/adapter.js', import.meta.url).href;
  const worker = (cwd, tag) => new Promise((resolve, reject) => {
    const script = `import { executeCurrentRequest } from ${JSON.stringify(adapter)};
let ok = 0, failed = 0; const kinds = new Set();
while (ok < 20) {
  const result = await executeCurrentRequest({ operation: 'decision.ask', operationId: ${JSON.stringify(tag)} + '-' + ok + '-' + failed, input: { kind: 'approve-design', question: 'q' }, cwd: ${JSON.stringify(cwd)} }, { entryPoints: { adapter: null, cli: null } });
  if (result.ok) ok += 1;
  else if (/Concurrent update/u.test(result.error.message)) { failed += 1; kinds.add('concurrent update'); }
  else if (/database is locked/u.test(result.error.message)) { failed += 1; kinds.add('database is locked'); }
  else { console.error(result.error.message); process.exit(3); }
}
process.stdout.write(JSON.stringify({ ok, failed, kinds: [...kinds] }));`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    // Issue #190: the failure names the worker's own error (its stderr), not just its exit code.
    let out = '', err = ''; child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
    child.on('error', reject);
    child.on('close', (code, signal) => code === 0 ? resolve(JSON.parse(out))
      : reject(new Error(`worker ${tag} exited ${code ?? signal}: ${err.trim().split('\n').slice(-20).join('\n') || '(no stderr)'}`)));
  });
  const results = await Promise.all([worker(w.repo, 'one'), worker(second, 'two')]);
  assert.deepEqual(results.map(row => row.ok), [20, 20]);
  // Each failed attempt is refused by the event-sequence check ("Concurrent
  // update") and records nothing, as the exact total shows.
  for (const row of results) assert.deepEqual(row.kinds.filter(kind => kind !== 'concurrent update'), [], `only Concurrent update refusals (${row.kinds.join(', ')})`);
  const store = await CurrentStore.at(w.home, w.repo, w.store);
  const events = await store.events('shared');
  assert.equal(events.length, startCount + 40, 'exactly 40 new events');
  events.forEach((event, index) => { assert.equal(event.sequence, index + 1); if (index) assert.equal(event.previous, events[index - 1].hash); });
});

// ---------------------------------------------------------------- AC14, AC15

// A store under the root with a real run, harvested as it is now.
async function harvested(t, { complete = false, objectsSkipped = 0 } = {}) {
  const w = await world(t);
  await migrateFeature(w.context);
  const store = await CurrentStore.at(w.home, w.repo, w.store);
  if (complete) await store.append('old-run', 1, 'MILESTONE', { name: 'completion' }, op('complete'));
  const live = await storeFingerprint(w.store);
  const origin = await readOrigin(w.store);
  const receipt = { receiptVersion: 1, harvestedAt: new Date().toISOString(), harvesterVersion: 'test', storeId: origin.storeId, storeKey: origin.storeKey,
    repositoryKey: origin.repositoryKey, featureId: origin.featureId, fingerprint: objectsSkipped ? { ...live, objects: { count: live.objects.count - objectsSkipped, sha256: 'f'.repeat(64) } } : live };
  await writeFile(receiptPath(w.root, origin.storeKey), JSON.stringify(receipt));
  return { ...w, store: w.store, runStore: store, origin, receipt };
}
const later = days => () => Date.now() + days * DAY;

test('only a later same-run abandonment settles a claimed job for inspection and sweep', async t => {
  const h = await harvested(t);
  const { runStore, root, origin } = h;
  const jobId = 'a'.repeat(64);
  const job = { jobId, gates: ['verification'], owner: { verificationClaim: 'fixture' } };
  const abandoned = { jobId, basis: 'local-verification-owner-gone' };
  await runStore.append('old-run', 1, 'JOB_ABANDONED', abandoned, op('premature'));
  await runStore.append('old-run', 2, 'JOB_STARTED', job, op('claim'));
  for (let i = 0; i < 3; i++) await runStore.append('other-run', i, 'OBSERVATION', {}, op('pad-' + i));
  await runStore.append('other-run', 3, 'JOB_ABANDONED', abandoned, op('other'));
  await runStore.append('old-run', 3, 'JOB_ABANDONED', { ...abandoned, jobId: 'b'.repeat(64) }, op('different'));
  const harvest = async () => {
    const fingerprint = await storeFingerprint(h.store);
    await writeFile(receiptPath(root, origin.storeKey), JSON.stringify({ ...h.receipt, fingerprint }));
  };
  await harvest();
  const pending = await describeStore(root, origin.storeKey, { now: later(31) });
  assert.deepEqual(pending.reasons, ['1 open job(s)']);
  assert.equal((await runStore.inspect()).openJobs, 1);
  assert.deepEqual((await openJobs(h.store)).map(row => row.jobId), [jobId]);
  await runStore.append('old-run', 4, 'JOB_ABANDONED', abandoned, op('settle'));
  await runStore.append('old-run', 5, 'MILESTONE', { name: 'completion' }, op('complete'));
  assert.equal((await runStore.inspect()).openJobs, 0);
  assert.deepEqual(await openJobs(h.store), []);
  assert.equal(await runStore.claimJob(jobId), false, 'the original claim still prevents replay');
  assert.equal(await runStore.job(jobId), null, 'no fabricated outcome');
  assert.equal((await describeStore(root, origin.storeKey)).removable, false, 'harvest must cover settlement');
  await harvest();
  const ready = await describeStore(root, origin.storeKey);
  assert.equal(ready.openJobs, 0);
  assert.equal(ready.removable, true);
  assert.equal((await removeStore(root, origin.storeKey, ready.fingerprintId)).outcome, 'removed');
});

test('missing or duplicate starts and earlier database layouts keep their claims open', async t => {
  const h = await harvested(t);
  const jobId = 'c'.repeat(64);
  await h.runStore.claimJob(jobId);
  await h.runStore.append('old-run', 1, 'JOB_ABANDONED', { jobId }, op('orphan'));
  assert.equal((await h.runStore.inspect()).openJobs, 1);
  await h.runStore.append('old-run', 2, 'JOB_STARTED', { jobId }, op('start-job'));
  await h.runStore.append('old-run', 3, 'JOB_ABANDONED', { jobId }, op('end-job'));
  assert.equal((await h.runStore.inspect()).openJobs, 0);
  await cp(join(h.store, DATABASE_NAME), join(h.store, 'workflow.sqlite.current-7'));
  assert.deepEqual((await openJobs(h.store)).map(row => row.database), ['workflow.sqlite.current-7']);
  await h.runStore.append('other-run', 0, 'JOB_STARTED', { jobId }, op('duplicate'));
  assert.equal((await h.runStore.inspect()).openJobs, 1);
});

test('R1 (review round 3): status fails on an unsafe root, naming the root and the reason', async t => {
  const w = await world(t);
  await migrateFeature(w.context);
  await chmod(w.root, 0o755);
  t.after(() => chmod(w.root, 0o700));
  const status = await request(w, 'status');
  assert.equal(status.ok, false, 'the operation fails rather than returning a snapshot');
  assert.ok(status.error.message.includes(w.root), status.error.message);
  assert.match(status.error.message, /group or other permissions/u);
});

test('R1/R4 (review rounds 4-6): status fails on a dangling root link and on an invalid or unreadable origin, naming the root or store', async t => {
  const w = await world(t);
  await migrateFeature(w.context);
  const origin = join(w.store, 'origin.json'), saved = await readFile(origin);
  await rm(origin);
  t.after(() => writeFile(origin, saved, { mode: 0o600 }));
  const missing = await request(w, 'status');
  assert.equal(missing.ok, false);
  assert.ok(missing.error.message.includes(w.store) && /no origin\.json/u.test(missing.error.message), missing.error.message);
  // A parseable origin with a field of the wrong type (review round 5).
  await writeFile(origin, JSON.stringify({ ...JSON.parse(saved), checkout: 42 }), { mode: 0o600 });
  const typed = await request(w, 'status');
  assert.equal(typed.ok, false);
  assert.ok(typed.error.message.includes(w.store) && /invalid checkout/u.test(typed.error.message), typed.error.message);
  // A storeId that only coerces to a UUID, an array holding one (review round 6).
  const parsed = JSON.parse(saved);
  await writeFile(origin, JSON.stringify({ ...parsed, storeId: [parsed.storeId] }), { mode: 0o600 });
  const coerced = await request(w, 'status');
  assert.equal(coerced.ok, false);
  assert.ok(coerced.error.message.includes(w.store) && /invalid storeId/u.test(coerced.error.message), coerced.error.message);
  // An origin that can't be read (review round 6). Root reads it anyway.
  await writeFile(origin, saved, { mode: 0o600 });
  if (process.getuid?.() !== 0) {
    await chmod(origin, 0o000);
    const unreadable = await request(w, 'status');
    await chmod(origin, 0o600);
    assert.equal(unreadable.ok, false);
    assert.ok(unreadable.error.message.includes(w.store) && /can't be read/u.test(unreadable.error.message), unreadable.error.message);
  }
  // A root override that is a dangling symbolic link.
  const dangling = join(w.base, 'dangling-root'); await symlink(join(w.base, 'gone'), dangling);
  const previous = process.env.GATEREEVE_RUN_STORE_ROOT;
  process.env.GATEREEVE_RUN_STORE_ROOT = dangling;
  try {
    const status = await request(w, 'status');
    assert.equal(status.ok, false);
    assert.ok(status.error.message.includes(dangling) && /dangling/u.test(status.error.message), status.error.message);
  } finally { process.env.GATEREEVE_RUN_STORE_ROOT = previous; }
});

test('R4 (review round 3): the sweep refuses a store whose origin names another folder, and never removes it', async t => {
  const h = await harvested(t, { complete: true });
  const key = createHash('sha256').update(`copy-${Math.random()}`).digest('hex'), copy = storePath(h.root, key);
  await cp(h.store, copy, { recursive: true });
  t.after(() => rm(copy, { recursive: true, force: true }));
  const row = (await previewStores(h.root)).stores.find(item => item.storeKey === key);
  assert.equal(row.state, 'invalid'); assert.equal(row.removable, false);
  assert.match(row.reasons[0], /names store key/u);
  assert.equal((await removeStore(h.root, key, row.fingerprintId)).outcome, 'kept');
  assert.ok(await exists(copy));
  // A receipt under the copy's key is an orphan: the copied origin names another key.
  await writeFile(receiptPath(h.root, key), JSON.stringify(h.receipt));
  t.after(() => rm(receiptPath(h.root, key), { force: true }));
  assert.ok((await previewStores(h.root)).orphanReceipts.some(item => item.storeKey === key));
});

test('R14: harvest states follow the 5 ordered rules, and non-removable reasons are listed', async t => {
  const fresh = await world(t); await migrateFeature(fresh.context);
  assert.equal((await describeStore(fresh.root, fresh.identity.storeKey)).harvest, 'never harvested');
  const h = await harvested(t);
  assert.equal((await describeStore(h.root, h.origin.storeKey)).harvest, 'harvested');
  await writeFile(receiptPath(h.root, h.origin.storeKey), '{bad');
  assert.equal((await describeStore(h.root, h.origin.storeKey)).harvest, 'receipt unreadable');
  const skipped = await harvested(t, { objectsSkipped: 1 });
  assert.equal((await describeStore(skipped.root, skipped.origin.storeKey)).harvest, 'objects not harvested: 1');
  const changed = await harvested(t);
  await changed.runStore.append('old-run', 1, 'OBSERVATION', { kind: 'after' }, op('after'));
  assert.equal((await describeStore(changed.root, changed.origin.storeKey)).harvest, 'changed since harvest');
  await writeFile(join(changed.store, 'workflow.sqlite'), 'earlier');
  await writeFile(join(changed.store, 'surprise.txt'), 'x');
  const reasons = (await describeStore(changed.root, changed.origin.storeKey)).reasons.join('\n');
  assert.match(reasons, /earlier-layout database \(workflow\.sqlite\): not harvested by design/u);
  assert.match(reasons, /unexpected entry: surprise\.txt/u);
});

test('R14: the 6 age tests: 29 and 31 days, a checkpoint, a progress file, a views change and a runner-key-only store', async t => {
  const h = await harvested(t);
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(29) })).removable, false, '29 days is too recent');
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(31) })).removable, true, '31 days is old enough');
  const future = new Date(Date.now() + 31 * DAY);
  await utimes(join(h.store, DATABASE_NAME), future, future);
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(31) })).removable, true, 'a database-file time never counts');
  await mkdir(join(h.store, 'progress'), { recursive: true });
  await writeFile(join(h.store, 'progress/x.codex.jsonl'), '{}\n');
  const yesterday = new Date(Date.now() + 30 * DAY); await utimes(join(h.store, 'progress/x.codex.jsonl'), yesterday, yesterday);
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(31) })).removable, false, 'a progress file a day old blocks age');
  await rm(join(h.store, 'progress'), { recursive: true });
  // A views change appends no event: the old receipt no longer matches, and a newer one dates the store.
  const db = new DatabaseSync(join(h.store, DATABASE_NAME)); db.prepare("INSERT INTO views VALUES ('v','{}',0)").run(); db.close();
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(40) })).removable, false, 'not removable before a newer receipt');
  const live = await storeFingerprint(h.store);
  await writeFile(receiptPath(h.root, h.origin.storeKey), JSON.stringify({ ...h.receipt, fingerprint: live, harvestedAt: new Date(Date.now() + 39 * DAY).toISOString() }));
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(40) })).removable, false, 'dated by the newer harvestedAt');
  assert.equal((await describeStore(h.root, h.origin.storeKey, { now: later(70) })).removable, true);
  // A store holding only a runner key is dated by its move, but has no harvestable content.
  const key = await world(t, { form: 'scratch' });
  await rm(join(key.legacy, 'progress'), { recursive: true });
  await migrateFeature(key.context);
  const row = await describeStore(key.root, key.identity.storeKey, { now: later(31) });
  assert.equal(row.removable, false);
  assert.ok(row.reasons.includes('no harvestable content: not removable'));
});

test('R14: a preview changes 0 files and lists interrupted removals and orphan receipts', async t => {
  const h = await harvested(t, { complete: true });
  await mkdir(join(h.root, 'stores', `.removing-${'a'.repeat(64)}-x`));
  await writeFile(receiptPath(h.root, 'b'.repeat(64)), JSON.stringify(h.receipt));
  const before = await tree(h.root);
  const preview = await previewStores(h.root);
  assert.deepEqual(await tree(h.root), before);
  assert.equal(preview.interrupted.length, 1);
  assert.deepEqual(preview.orphanReceipts.map(row => row.storeKey), ['b'.repeat(64)]);
  assert.ok(preview.stores.find(row => row.storeKey === h.origin.storeKey).removable, 'a complete, harvested store is removable');
});

test('R15: removal is bound to the confirmed fingerprint; a covered write restores the store even after a fresh receipt', async t => {
  const h = await harvested(t, { complete: true });
  const confirmed = (await describeStore(h.root, h.origin.storeKey)).fingerprintId;
  await h.runStore.append('old-run', 2, 'OBSERVATION', { kind: 'late write' }, op('late'));
  const live = await storeFingerprint(h.store);
  await writeFile(receiptPath(h.root, h.origin.storeKey), JSON.stringify({ ...h.receipt, fingerprint: live }));
  const result = await removeStore(h.root, h.origin.storeKey, confirmed);
  assert.equal(result.outcome, 'kept'); assert.deepEqual(result.reasons, ['changed since confirmation']);
  assert.ok(await exists(h.store), 'the store is still published');
  const now = (await describeStore(h.root, h.origin.storeKey)).fingerprintId;
  assert.equal((await removeStore(h.root, h.origin.storeKey, now)).outcome, 'removed');
  assert.ok(!await exists(h.store)); assert.ok(!await exists(receiptPath(h.root, h.origin.storeKey)), 'the matching receipt is deleted');
});

test('R15: a progress write restores an incomplete store; a rewritten handoff report does not block a complete one', async t => {
  const incomplete = await harvested(t);
  const confirmed = (await describeStore(incomplete.root, incomplete.origin.storeKey, { now: later(31) })).fingerprintId;
  await mkdir(join(incomplete.store, 'progress'), { recursive: true }); await writeFile(join(incomplete.store, 'progress/new.codex.jsonl'), '{}\n');
  const future = new Date(Date.now() + 31 * DAY); await utimes(join(incomplete.store, 'progress/new.codex.jsonl'), future, future);
  assert.equal((await removeStore(incomplete.root, incomplete.origin.storeKey, confirmed, { now: later(31) })).outcome, 'kept');
  const complete = await harvested(t, { complete: true });
  const id = (await describeStore(complete.root, complete.origin.storeKey)).fingerprintId;
  await mkdir(join(complete.store, 'handoff/x'), { recursive: true }); await writeFile(join(complete.store, 'handoff/x/report.html'), 'rewritten');
  assert.equal((await removeStore(complete.root, complete.origin.storeKey, id)).outcome, 'removed');
});

test('R15: interrupted .removing- folders are restored and .deleting- folders finished, by a mutating sweep, a protocol write and store migrate', async t => {
  for (const via of ['sweep', 'write', 'migrate']) {
    const h = await harvested(t, { complete: true });
    const removing = join(h.root, 'stores', `.removing-${h.origin.storeKey}-${h.origin.storeId}`);
    await fsRename(h.store, removing);
    const status = await request(h, 'status');
    assert.match(status.data.runStore.conflict ?? '', /interrupted removal/u, 'status reports it, read-only');
    assert.ok(await exists(removing));
    if (via === 'sweep') await sweepMaintenance(h.root);
    else if (via === 'write') assert.ok((await request(h, 'decision.ask', { kind: 'approve-design', question: 'q' })).ok);
    else await migrateStores({ cwd: h.repo });
    assert.ok(await exists(h.store), `restored by ${via}`); assert.ok(!await exists(removing));
    const deleting = join(h.root, 'stores', `.deleting-${h.origin.storeKey}-${h.origin.storeId}`);
    await fsRename(h.store, deleting);
    if (via === 'sweep') await sweepMaintenance(h.root);
    else if (via === 'write') await request(h, 'decision.ask', { kind: 'approve-design', question: 'q' });
    else await migrateStores({ cwd: h.repo });
    assert.ok(!await exists(deleting), `a committed removal is finished by ${via}`);
    assert.ok(!await exists(receiptPath(h.root, h.origin.storeKey)));
  }
});

test('R15: a mutating sweep prunes orphan receipts and keeps matching ones; --remove needs the ID and refuses a bare key', async t => {
  const h = await harvested(t, { complete: true });
  const orphan = receiptPath(h.root, 'c'.repeat(64));
  await writeFile(orphan, JSON.stringify({ ...h.receipt, storeKey: 'c'.repeat(64) }));
  const result = await sweepStores({ root: h.root, remove: [`${h.origin.storeKey}:000000000000`] });
  assert.ok(!await exists(orphan), 'the orphan receipt is pruned');
  assert.ok(await exists(receiptPath(h.root, h.origin.storeKey)), 'a receipt whose store exists is kept');
  assert.deepEqual(result.kept[0].reasons, ['changed since confirmation'], 'a mismatched ID removes nothing');
  await assert.rejects(sweepStores({ root: h.root, remove: [h.origin.storeKey] }), /fingerprint ID/u);
  const id = (await describeStore(h.root, h.origin.storeKey)).fingerprintId;
  const removed = await sweepStores({ root: h.root, remove: [`${h.origin.storeKey}:${id}`] });
  assert.deepEqual(removed.removed.map(row => row.storeKey), [h.origin.storeKey]);
});

test('R15: --apply removes only stores the human confirms at the prompt, and the prompt says removal is permanent', async t => {
  const h = await harvested(t, { complete: true });
  const declined = await sweepStores({ root: h.root, apply: true, ask: async () => false });
  assert.deepEqual(declined.removed, []); assert.ok(await exists(h.store));
  const { PERMANENT } = await import('../src/commands/store.js');
  assert.match(PERMANENT, /permanent/u); assert.match(PERMANENT, /redacted/u); assert.match(PERMANENT, /not a backup/u);
  const accepted = await sweepStores({ root: h.root, apply: true, ask: async row => row.storeKey === h.origin.storeKey });
  assert.deepEqual(accepted.removed.map(row => row.storeKey), [h.origin.storeKey]);
  assert.equal(STALE_DAYS, 30);
});

// ---------------------------------------------------------------- review round 1

test('R6 (review): read-only operations (inspect, milestone check, coverage, follow-ups) never move an old store', async t => {
  const w = await world(t);
  for (const operation of ['database.inspect', 'milestone.check', 'coverage.status', 'database.history']) {
    await request(w, operation, operation === 'milestone.check' ? { name: 'implementation' } : {});
    assert.ok(await exists(join(w.legacy, DATABASE_NAME)), `${operation} leaves the old store in place`);
    assert.ok(!await exists(w.store), `${operation} creates no store`);
  }
});

test('R14 (review): only the active run decides completion; a superseded completed run does not', async t => {
  const h = await harvested(t, { complete: true });
  // A second run supersedes the completed one and is still open.
  const store = h.runStore;
  await store.append('new-run', 0, 'STARTED', { featureId: 'feat', implementers: ['new'], optionalGates: [] }, op('new-start'));
  const head = await store.activationHead();
  await store.supersedeActive('new-run', head);
  const live = await storeFingerprint(h.store);
  await writeFile(receiptPath(h.root, h.origin.storeKey), JSON.stringify({ ...h.receipt, fingerprint: live }));
  const row = await describeStore(h.root, h.origin.storeKey);
  assert.equal(row.phase, 'in progress');
  assert.equal(row.removable, false, 'an open active run needs 30 idle days');
});

test('R9 (review): store migrate --all uses each worktree\'s configured remote, never an assumed origin', async t => {
  const w = await world(t, { form: 'objects' });
  await git(w.repo, 'remote', 'add', 'upstream', '/srv/fixture/upstream-only.git');
  await writeFile(join(w.repo, '.agentic-workflow.json'), JSON.stringify({ schemaVersion: 1, featureId: 'feat', repositories: { repository: { path: '.', remote: 'upstream', integrationBranch: 'main' } } }));
  const rows = (await migrateStores({ all: w.repo })).stores;
  assert.equal(rows.find(row => row.featureId === 'feat').outcome, 'moved (rename)');
  const expected = await storeIdentity({ ...w.context, repositories: [{ alias: 'repository', path: w.repo, remote: 'upstream' }] });
  assert.equal(rows.find(row => row.featureId === 'feat').storeKey, expected.storeKey, 'the key comes from the configured upstream remote');
  const status = await request(w, 'status');
  assert.equal(status.data.runStore.location, 'root', 'the protocol then finds the moved store');
});
