import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, mkdir, writeFile, symlink, lstat, rename, chmod, link, utimes } from 'node:fs/promises';
import { tmpdir, uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createScratch, finishScratch, cleanupScratch, inspectScratch, withScratch, processIdentity, linuxOpenFiles } from '../../plugin-src/shared/resources/storage/scratch.js';
import { verifyLocalPackage } from '../../apps/desktop/scripts/verify-local-package.mjs';

const execute = promisify(execFile);
const inactive = { probe: async () => null, inspectActivity: async () => 'inactive' };
async function fixture(t) {
  const parent = await mkdtemp(join(tmpdir(), 'scratch-lifecycle-test-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  return { parent, root: join(parent, 'gatereeve') };
}
async function changeOwner(scratch, changes) {
  const path = join(scratch.path, 'owner.json');
  const owner = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...owner, ...changes }));
}

test('preview is read-only, active work survives apply, unrelated sibling survives cleanup', async t => {
  const { root, parent } = await fixture(t);
  await mkdir(join(parent, 'unrelated')); await writeFile(join(parent, 'unrelated', 'important'), 'keep');
  assert.deepEqual((await inspectScratch({ root })).entries, []);
  await assert.rejects(lstat(root), { code: 'ENOENT' });
  const run = await createScratch({ root, purpose: 'build' });
  await writeFile(join(run.path, 'artifact'), 'payload');
  const before = await readFile(join(run.path, 'owner.json'));
  const preview = await cleanupScratch({ root });
  assert.equal(preview.entries[0].status, 'active');
  assert.equal((await cleanupScratch({ root, apply: true })).removed.length, 0);
  assert.deepEqual(await readFile(join(run.path, 'owner.json')), before);
  assert.equal((await cleanupScratch({ root, apply: true, ...inactive })).removed.length, 1);
  assert.equal(await readFile(join(parent, 'unrelated', 'important'), 'utf8'), 'keep');
});

test('PID reuse alone does not permit deletion; active child and unknown probes protect scratch', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'child' });
  const reused = { probe: async () => 'different process start', inspectActivity: async () => 'active' };
  assert.equal((await cleanupScratch({ root, apply: true, ...reused })).entries[0].status, 'active');
  await changeOwner(run, { children: [{ processId: 123, processStartedAt: 'child-start', group: false }] });
  const child = await cleanupScratch({ root, apply: true, ...inactive, probe: async pid => pid === 123 ? 'child-start' : null });
  assert.equal(child.entries[0].status, 'active');
  assert.equal(child.removed.length, 0);
  const unknown = await cleanupScratch({ root, apply: true, ...inactive, inspectActivity: async () => { throw Error('permission denied'); } });
  assert.equal(unknown.entries[0].status, 'uncertain');
  assert.equal(unknown.removed.length, 0);
});

test('mounted, malformed, unowned and symlink entries are protected', async t => {
  const { root, parent } = await fixture(t), run = await createScratch({ root, purpose: 'mount' });
  const mounted = await cleanupScratch({ root, apply: true, ...inactive, inspectActivity: async () => 'mounted' });
  assert.equal(mounted.entries[0].status, 'mounted');
  assert.equal(mounted.entries[0].bytes, null);
  await mkdir(join(root, 'runs', 'unregistered'));
  await writeFile(join(parent, 'precious'), 'keep');
  await symlink(parent, join(root, 'runs', 'outside'));
  await rm(join(run.path, 'owner.json')); await symlink(join(parent, 'precious'), join(run.path, 'owner.json'));
  const result = await cleanupScratch({ root, apply: true, ...inactive });
  assert.ok(result.entries.every(item => item.status === 'uncertain'));
  assert.equal(result.removed.length, 0);
  assert.equal(await readFile(join(parent, 'precious'), 'utf8'), 'keep');
});

test('root substitution and ownership mismatch cannot redirect cleanup', async t => {
  const { root, parent } = await fixture(t);
  await createScratch({ root, purpose: 'safe' });
  await rename(root, join(parent, 'original'));
  await symlink(join(parent, 'original'), root);
  const observed = await cleanupScratch({ root, apply: true });
  assert.match(observed.error, /Unsafe/u);
  assert.equal(observed.removed.length, 0);
  await rm(root); await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, 'owner.json'), '{}', { mode: 0o600 });
  assert.match((await cleanupScratch({ root, apply: true })).error, /ownership/u);
});

test('readable-by-others root, runs and owner records are rejected without chmod or deletion', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'private' });
  await chmod(root, 0o755);
  assert.match((await cleanupScratch({ root, apply: true, ...inactive })).error, /Unsafe scratch directory/u);
  assert.equal((await lstat(root)).mode & 0o777, 0o755);
  await chmod(root, 0o700); await chmod(run.path, 0o755);
  assert.equal((await cleanupScratch({ root, apply: true, ...inactive })).entries[0].status, 'uncertain');
  await chmod(run.path, 0o700); await chmod(join(run.path, 'owner.json'), 0o644);
  const result = await cleanupScratch({ root, apply: true, ...inactive });
  assert.equal(result.entries[0].status, 'uncertain'); assert.equal(result.removed.length, 0);
});

test('apply rechecks run identity and activity after preview', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'race' });
  let reads = 0;
  const result = await cleanupScratch({ root, apply: true, ...inactive,
    inspectActivity: async () => ++reads === 1 ? 'inactive' : 'active' });
  assert.equal(result.removed.length, 0);
  assert.match(result.errors[0].reason, /no longer eligible/u);
  assert.ok(await lstat(run.path));
});

test('Linux protects a review inode open through an external hard link', { skip: process.platform !== 'linux' }, async t => {
  const { root, parent } = await fixture(t);
  const run = await createScratch({ root, purpose: 'review-source-view' });
  const source = join(run.path, 'source'), external = join(parent, 'outside');
  await writeFile(source, 'protected data');
  await link(source, external);
  const holder = spawn(process.execPath, ['-e', `require('node:fs').openSync(process.env.OPEN_PATH, 'r');
    process.stdout.write('ready'); setInterval(() => {}, 1000);`], {
    env: { ...process.env, OPEN_PATH: external }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const stopped = once(holder, 'exit');
  t.after(async () => { holder.kill(); await stopped; });
  await once(holder.stdout, 'data');
  const finished = await finishScratch(run);
  assert.equal(finished.entries[0].status, 'active');
  assert.equal(finished.removed.length, 0);
  holder.kill();
  await stopped;
  assert.equal((await cleanupScratch({ root, run: run.id, apply: true })).removed.length, 1);
  assert.equal(await readFile(external, 'utf8'), 'protected data');
});

// Regression (libuv SIGABRT): reading an epoll descriptor's /proc fdinfo takes
// that epoll's mutex, which made io_uring punt a test process's batched
// epoll_ctl and libuv abort in uv__epoll_ctl_flush. lsof read every
// descriptor's fdinfo. The inventory reads only links, stat targets and maps:
// each fdinfo entry here is a FIFO, so opening one would hang the test.
test('Linux open-file inventory reads /proc links and maps, never fdinfo', { skip: process.platform !== 'linux', timeout: 20000 }, async t => {
  const { parent } = await fixture(t);
  const tree = join(parent, 'tree'), proc = join(parent, 'proc');
  await mkdir(tree); await writeFile(join(tree, 'held'), 'x'); await writeFile(join(tree, 'mapped'), 'y');
  await link(join(tree, 'held'), join(parent, 'outside'));
  const { dev: device, ino: held } = await lstat(join(tree, 'held'), { bigint: true });
  const { ino: mapped } = await lstat(join(tree, 'mapped'), { bigint: true });
  const major = ((device >> 8n) & 0xfffn) | ((device >> 32n) & ~0xfffn), minor = (device & 0xffn) | ((device >> 12n) & ~0xffn);
  const fake = async (pid, { cwd = parent, fds = {}, maps = '', capabilities = '0000000000000000' } = {}) => {
    const base = join(proc, String(pid));
    await mkdir(join(base, 'fd'), { recursive: true }); await mkdir(join(base, 'fdinfo'));
    await symlink(cwd, join(base, 'cwd')); await symlink('/', join(base, 'root')); await symlink(process.execPath, join(base, 'exe'));
    for (const [fd, target] of Object.entries(fds)) {
      await symlink(target, join(base, 'fd', fd));
      assert.equal(spawnSync('mkfifo', [join(base, 'fdinfo', fd)]).status, 0);
    }
    await writeFile(join(base, 'maps'), maps);
    await writeFile(join(base, 'status'), `Name:\tfake\nCapEff:\t${capabilities}\n`);
  };
  await fake(100, { fds: { 0: '/dev/null', 1: 'socket:[4242]', 5: 'anon_inode:[eventpoll]', 7: join(parent, 'outside') },
    maps: `7f0000000000-7f0000001000 r--p 00000000 ${major.toString(16)}:${minor.toString(16)} ${mapped}                    /elsewhere/mapped\n` +
      '7f0000001000-7f0000002000 rw-p 00000000 00:00 0 \n' });
  const controller = { proc, controller: 100 };
  let inodes = new Set();
  assert.equal(await linuxOpenFiles(tree, device, inodes, controller), false);
  assert.ok(inodes.has(held), 'a descriptor opened through an outside hard link marks its inode');
  assert.ok(inodes.has(mapped), 'a memory-mapped file marks its inode');
  await fake(101, { fds: { 3: join(tree, 'held') } });
  assert.equal(await linuxOpenFiles(tree, device, new Set(), controller), true);
  await rm(join(proc, '101'), { recursive: true });
  await fake(102, { cwd: tree });
  assert.equal(await linuxOpenFiles(tree, device, new Set(), controller), true);
  await rm(join(proc, '102'), { recursive: true });
  await fake(103, { fds: { 4: `${tree} (deleted)` } });
  assert.equal(await linuxOpenFiles(tree, device, new Set(), controller), true);
  await rm(join(proc, '103'), { recursive: true });
  await assert.rejects(linuxOpenFiles(tree, device, new Set(), { proc, controller: 999 }), /Open-file inventory is incomplete/u);
  // A live process of the invoking user that cannot be inspected makes the
  // inventory inconclusive; another user's is outside the 0700 scratch root
  // (S4R2-SCRATCH-1). Root reads through the denial, so skip that half there.
  if (process.getuid() !== 0) {
    await fake(104, { fds: { 3: join(tree, 'held') } });
    await chmod(join(proc, '104', 'fd'), 0o000);
    t.after(() => chmod(join(proc, '104', 'fd'), 0o755).catch(() => {}));
    await assert.rejects(linuxOpenFiles(tree, device, new Set(), controller), /Open-file inventory is incomplete: .*104/u);
    assert.equal(await linuxOpenFiles(tree, device, new Set(), { ...controller, user: process.getuid() + 1 }), false,
      "another user's uninspectable process is skipped, as lsof skips it");
    await writeFile(join(proc, '104', 'status'), 'Name:\tsystemd\nCapEff:\t0000000800000000\n');
    assert.equal(await linuxOpenFiles(tree, device, new Set(), controller), false, 'a process holding capabilities is more privileged than the user');
    await chmod(join(proc, '104', 'fd'), 0o755);
  }
});

test('retention expires into eligibility; run selection leaves other runs alone', async t => {
  const { root } = await fixture(t);
  const run = await createScratch({ root, purpose: 'retained', keepUntil: new Date(Date.now() + 3600000).toISOString() });
  const other = await createScratch({ root, purpose: 'other' });
  assert.equal((await cleanupScratch({ root, apply: true, run: run.id, ...inactive })).entries[0].status, 'retained');
  const result = await cleanupScratch({ root, apply: true, run: run.id, ...inactive, now: Date.now() + 7200000 });
  assert.equal(result.removed.length, 1);
  assert.ok(await lstat(other.path));
  await assert.rejects(cleanupScratch({ root, run: '../reports' }), /Invalid/u);
});

test('quick Doctor inventory does not probe processes, traverse bulk, or mutate records', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'doctor' });
  const before = await readdir(run.path);
  const result = await inspectScratch({ root, quick: true,
    probe: async () => { throw Error('must not probe'); }, inspectActivity: async () => { throw Error('must not probe'); } });
  assert.equal(result.entries[0].status, 'active-or-interrupted');
  assert.equal(result.entries[0].bytes, null);
  assert.equal(result.eligibleBytes, null);
  assert.deepEqual(await readdir(run.path), before);
});

test('interrupted child registration and maintenance locks remain protected', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'interrupted' });
  await changeOwner(run, { supervisionPending: true });
  assert.equal((await cleanupScratch({ root, apply: true, ...inactive })).entries[0].status, 'uncertain');
  // Run creation takes no lock; an interrupted lock is reported by the
  // operations that need it and is never removed by age.
  const second = await createScratch({ root, purpose: 'second' });
  await mkdir(join(root, '.maintenance-lock'), { mode: 0o700 });
  await assert.rejects(finishScratch(second), /maintenance was interrupted/u);
  assert.ok(await lstat(run.path));
  assert.ok(await lstat(join(root, '.maintenance-lock')));
});

test('a waiter on a live lock holder keeps waiting; a gone holder is reported as interrupted', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'waiter' });
  const lockPath = join(root, '.maintenance-lock');
  await mkdir(lockPath, { mode: 0o700 });
  await writeFile(join(lockPath, 'owner.json'), JSON.stringify({ kind: 'gatereeve-scratch/1', processId: process.pid, processStartedAt: await processIdentity(process.pid) }), { mode: 0o600 });
  let settled = false;
  const waiting = finishScratch(run).finally(() => { settled = true; });
  await new Promise(resolveWait => setTimeout(resolveWait, 3500)); // past the observation and unknown-owner windows' first probe
  assert.equal(settled, false, 'a waiter on a live holder must not fail');
  await rm(lockPath, { recursive: true });
  assert.equal((await waiting).removed.length, 1);
  await mkdir(lockPath, { mode: 0o700 });
  await writeFile(join(lockPath, 'owner.json'), JSON.stringify({ kind: 'gatereeve-scratch/1', processId: process.pid, processStartedAt: 'not this process' }), { mode: 0o600 });
  const another = await createScratch({ root, purpose: 'gone holder' });
  await assert.rejects(finishScratch(another), /maintenance was interrupted/u);
  assert.ok(await lstat(lockPath));
});

test('run creation takes no lock and cleanup deletes a tombstone outside the lock', async t => {
  const { root } = await fixture(t), first = await createScratch({ root, purpose: 'first' });
  await mkdir(join(root, '.maintenance-lock'), { mode: 0o700 }); // held by nobody we could wait for
  const runs = await Promise.all(Array.from({ length: 8 }, () => createScratch({ root, purpose: 'lockless' })));
  assert.equal(new Set(runs.map(run => run.id)).size, 8);
  await rm(join(root, '.maintenance-lock'), { recursive: true });
  // Observe the lock state during deletion: the rename happens under the
  // lock, the recursive removal of the tombstone after it is released.
  await writeFile(join(first.path, 'bulk'), 'x');
  await changeOwner(first, { state: 'finished' });
  await rm(join(first.path, '.active'));
  let lockedDuringRemoval = null;
  const removeTree = async path => {
    lockedDuringRemoval = await lstat(join(root, '.maintenance-lock')).then(() => true, () => false);
    assert.match(path, /\/runs\/\.removing-/u);
    await rm(path, { recursive: true });
  };
  const result = await cleanupScratch({ root, run: first.id, apply: true, removeTree, ...inactive });
  assert.equal(lockedDuringRemoval, false);
  assert.deepEqual(result.removed.map(item => item.id), [first.id]);
  assert.deepEqual((await readdir(join(root, 'runs'))).filter(name => name.startsWith('.')), []);
  await assert.rejects(lstat(join(root, '.maintenance-lock')), { code: 'ENOENT' });
  assert.equal((await inspectScratch({ root, quick: true })).tombstones, 0);
});

test('concurrent creators in a new root have unique ownership', async t => {
  const { root } = await fixture(t);
  const runs = await Promise.all(Array.from({ length: 4 }, () => createScratch({ root, purpose: 'concurrent' })));
  assert.equal(new Set(runs.map(run => run.id)).size, 4);
  assert.equal((await cleanupScratch({ root, apply: true })).removed.length, 0);
});

test('success and ordinary failure remove bulk and preserve independent bounded reports', async t => {
  const { root } = await fixture(t);
  for (let index = 0; index < 3; index++) {
    let cleanup;
    const options = { root, purpose: 'repeat', onCleanup: value => { cleanup = value; } };
    const work = async ({ path }) => { await writeFile(join(path, 'bulk'), Buffer.alloc(32768)); if (index === 1) throw Error('original failure'); return 42; };
    if (index === 1) await assert.rejects(withScratch(options, work), /original failure/u);
    else assert.equal(await withScratch(options, work), 42);
    // Hosts without lsof safely retain scratch rather than claiming removal.
    if (cleanup.entries[0].status === 'uncertain') {
      assert.match(cleanup.entries[0].reason, /activity/u);
      await cleanupScratch({ root, apply: true, ...inactive });
    } else assert.equal(cleanup.removed.length, 1);
  }
  assert.deepEqual(await readdir(join(root, 'runs')), []);
  const files = await readdir(join(root, 'reports'));
  assert.equal(files.length, 3);
  const reports = await Promise.all(files.map(name => readFile(join(root, 'reports', name), 'utf8').then(JSON.parse)));
  assert.equal(reports.filter(report => report.outcome === 'FAIL').length, 1);
});

test('report publication failure preserves primary failure and protects bulk', async t => {
  const { root } = await fixture(t);
  await assert.rejects(withScratch({ root, purpose: 'diagnostic-failure' }, async ({ path }) => {
    await writeFile(join(path, 'bulk'), 'retain');
    await rm(join(root, 'reports'), { recursive: true });
    throw Error('primary test failure');
  }), error => error instanceof AggregateError && error.errors[0].message === 'primary test failure');
  assert.equal((await readdir(join(root, 'runs'))).length, 1);
});

test('desktop wrapper exports receipt outside scratch before removing fake build outputs', async t => {
  const { root, parent } = await fixture(t), reportPath = join(parent, 'verification.json');
  const result = await verifyLocalPackage({ reportPath, version: '0.1.0-rc.20', runtime: { root, installerRoot: join(parent, 'installers'),
    packageMacos: async ({ outputRoot, version }) => {
      await mkdir(outputRoot); const dmgPath = join(outputRoot, 'app.dmg'); await writeFile(dmgPath, 'fake');
      return { version, dmgPath, dmgSha256: 'test-hash', dmgBytes: 4 };
    }, createFixture: async () => {}, verifyDmg: async ({ dmgPath }) => { assert.equal(await readFile(dmgPath, 'utf8'), 'fake'); return { smoke: true }; },
  } });
  assert.equal(JSON.parse(await readFile(reportPath, 'utf8')).dmgSha256, 'test-hash');
  assert.equal(result.publicRelease, false);
});

test('CLI preview/Doctor are read-only and scratch wrapper records failed command diagnostics', async t => {
  const { parent } = await fixture(t), cli = fileURLToPath(new URL('../bin/workflow.js', import.meta.url));
  const env = { ...process.env, GATEREEVE_SCRATCH_ROOT: '', GATEREEVE_INSTALLER_ROOT: join(parent, 'installers'), TMPDIR: parent, TMP: parent, TEMP: parent };
  for (const command of ['cleanup', 'doctor']) {
    const result = await execute(process.execPath, [cli, command, '--json'], { env });
    assert.deepEqual(JSON.parse(result.stdout).entries, []);
    await assert.rejects(lstat(join(parent, 'gatereeve')), { code: 'ENOENT' });
  }
  await assert.rejects(execute(process.execPath, [cli, 'scratch', 'run', process.execPath, '-e', 'console.error("failure-marker");process.exit(7)'], { env }), /failure-marker/u);
  const reports = await readdir(join(parent, 'gatereeve', 'reports'));
  assert.equal(reports.length, 1);
  assert.match(await readFile(join(parent, 'gatereeve', 'reports', reports[0]), 'utf8'), /failure-marker/u);
});

test('a terminated owner can be reclaimed by real activity checks without trusting its PID alone', async t => {
  const { root } = await fixture(t);
  const moduleUrl = new URL('../../plugin-src/shared/resources/storage/scratch.js', import.meta.url).href;
  const script = `import {createScratch} from ${JSON.stringify(moduleUrl)}; const run=await createScratch({root:process.env.SCRATCH_TEST_ROOT,purpose:'orphan'}); console.log(run.id);`;
  const child = await execute(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, SCRATCH_TEST_ROOT: root } });
  const id = child.stdout.trim();
  const result = await cleanupScratch({ root, run: id, apply: true });
  if (result.entries[0].status === 'uncertain' && process.platform !== 'darwin') {
    assert.match(result.entries[0].reason, /activity|inventory/u); // unsupported host remains conservative
  } else {
    assert.equal(result.entries[0].status, 'eligible');
    assert.equal(result.removed[0].id, id);
  }
});

test('an interrupted tombstone is reclaimed once its deleter is gone; a live deleter keeps it', async t => {
  const { root } = await fixture(t);
  const runs = join(root, 'runs'), seed = await createScratch({ root, purpose: 'seed' });
  const leftover = async (name, owner) => {
    await mkdir(join(runs, name), { mode: 0o700 }); await writeFile(join(runs, name, 'bulk'), 'x');
    await writeFile(join(runs, `${name}.json`), JSON.stringify({ kind: 'gatereeve-scratch/1', ...owner }), { mode: 0o600 });
  };
  await leftover('.removing-gone', { processId: process.pid, processStartedAt: 'an exited deleter' });
  await leftover('.removing-live', { processId: process.pid, processStartedAt: await processIdentity(process.pid) });
  assert.equal((await inspectScratch({ root, quick: true })).tombstones, 2);
  const result = await cleanupScratch({ root, apply: true, ...inactive, probe: processIdentity });
  assert.equal(result.tombstonesRemoved, 1, JSON.stringify(result.errors));
  const left = (await readdir(runs)).filter(name => name.startsWith('.'));
  assert.deepEqual(left.sort(), ['.removing-live', '.removing-live.json']);
  assert.ok(await lstat(seed.path));
});

test('a run removed by a concurrent cleanup is skipped, not a failure', async t => {
  const { root } = await fixture(t), run = await createScratch({ root, purpose: 'raced' });
  await changeOwner(run, { state: 'finished' }); await rm(join(run.path, '.active'));
  let raced = false;
  const result = await cleanupScratch({ root, run: run.id, apply: true, ...inactive,
    inspectActivity: async path => { if (!raced) { raced = true; } else { await cleanupScratch({ root, run: run.id, apply: true, ...inactive }); } return 'inactive'; } });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.skipped, [{ id: run.id, status: 'removed' }]);
});

test('a leftover tombstone alone is reclaimed; a deletion failure is an error, not a concurrent removal', async t => {
  const { root, parent } = await fixture(t);
  await createScratch({ root, purpose: 'register' }).then(run => cleanupScratch({ root, run: run.id, apply: true, ...inactive }));
  const runs = join(root, 'runs');
  await mkdir(join(runs, '.removing-only'), { mode: 0o700 });
  await writeFile(join(runs, '.removing-only.json'), JSON.stringify({ kind: 'gatereeve-scratch/1', processId: process.pid, processStartedAt: 'an exited deleter' }), { mode: 0o600 });
  await writeFile(join(runs, '.removing-only', 'bulk'), 'x');
  const seen = await inspectScratch({ root, quick: true });
  assert.deepEqual([seen.tombstones, seen.tombstoneFiles], [1, 2]);
  const cli = fileURLToPath(new URL('../bin/workflow.js', import.meta.url));
  const printed = (await execute(process.execPath, [cli, 'cleanup'], { env: { ...process.env, GATEREEVE_SCRATCH_ROOT: root, GATEREEVE_INSTALLER_ROOT: join(parent, 'installers') } })).stdout;
  assert.match(printed, /Interrupted deletions \(tombstones\): 1 \(2 files\)/u);
  assert.doesNotMatch(printed, /No managed scratch runs/u);
  const reclaimed = await cleanupScratch({ root, apply: true, ...inactive });
  assert.equal(reclaimed.tombstonesRemoved, 1, JSON.stringify(reclaimed));
  assert.deepEqual((await readdir(runs)).filter(name => name.startsWith('.')), []);
  const run = await createScratch({ root, purpose: 'failing delete' });
  await changeOwner(run, { state: 'finished' }); await rm(join(run.path, '.active'));
  const failed = await cleanupScratch({ root, run: run.id, apply: true, ...inactive, removeTree: async () => { throw new Error('EBUSY fixture'); } });
  assert.match(failed.errors[0]?.reason ?? '', /EBUSY fixture/u);
  assert.deepEqual(failed.skipped, []);
});

// #159: macOS APFS can renumber a volume's st_dev across a reboot or OS update
// while the directory, inode, owner and mode stay the same.
const beforeThisBoot = () => new Date(Date.now() - uptime() * 1000 - 60000);
test('a device renumbered in an earlier boot keeps the scratch root and its runs; same-boot and replaced roots are refused', async t => {
  const { root, parent } = await fixture(t);
  const run = await createScratch({ root, purpose: 'renumbered' });
  const rootOwner = join(root, 'owner.json'), actual = await lstat(root);
  const recorded = async () => JSON.parse(await readFile(rootOwner, 'utf8'));
  const before = await recorded();
  // A record last written in this boot must still name the current device.
  await writeFile(rootOwner, JSON.stringify({ ...before, dev: actual.dev + 1 }));
  assert.match((await inspectScratch({ root, quick: true })).error, /Scratch root ownership changed/u);
  await assert.rejects(createScratch({ root, purpose: 'same boot' }), /Scratch root ownership changed/u);
  // The same record last written before this boot is a renumbered device.
  await utimes(rootOwner, beforeThisBoot(), beforeThisBoot());
  await changeOwner(run, { state: 'finished', dev: actual.dev + 1 }); await rm(join(run.path, '.active'));
  // Read-only inspection opens the root and accepts the run without writing.
  const preview = await inspectScratch({ root, ...inactive });
  assert.equal(preview.error, undefined);
  assert.equal(preview.entries[0].status, 'eligible', JSON.stringify(preview.entries[0]));
  assert.equal((await recorded()).dev, actual.dev + 1);
  // A writing operation re-records the current device and keeps the inode.
  const cleaned = await cleanupScratch({ root, run: run.id, apply: true, ...inactive });
  assert.deepEqual(cleaned.removed.map(item => item.id), [run.id], JSON.stringify(cleaned));
  assert.deepEqual(await recorded(), { kind: 'gatereeve-scratch/1', uid: process.getuid(), dev: actual.dev, ino: actual.ino });
  // A copied root has the same records but a different inode.
  await rename(root, join(parent, 'original'));
  spawnSync('cp', ['-Rp', join(parent, 'original'), root]);
  assert.notEqual((await lstat(root)).ino, actual.ino);
  assert.match((await cleanupScratch({ root, apply: true, ...inactive })).error, /Scratch root ownership changed/u);
  assert.match((await inspectScratch({ root, quick: true })).error, /Scratch root ownership changed/u);
  // A symlinked root record is refused as unsafe, not followed.
  await rename(rootOwner, join(parent, 'owner.json'));
  await symlink(join(parent, 'owner.json'), rootOwner);
  assert.match((await inspectScratch({ root, quick: true })).error, /Unsafe scratch record/u);
});
