import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile, utimes, stat, realpath, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { planSweep, sweep, systemTools, discoverRepositories, REGENERABLE, parseStatus } from '../src/worktree-sweep.js';

const run = promisify(execFile);
const OLD = '2026-01-01T00:00:00Z';
async function git(cwd, ...args) {
  return (await run('git', args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } })).stdout;
}
async function commitAt(cwd, message, date) {
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
    ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) };
  await run('git', ['commit', '-q', '--allow-empty', '-m', message], { cwd, env });
}

// One repository with an origin and a worktree per case.
async function world(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'sweep-test-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const origin = join(base, 'origin.git'), code = join(base, 'Code'), repo = join(code, 'app');
  await git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  await mkdir(code); await git(code, 'clone', '-q', origin, 'app');
  await writeFile(join(repo, '.gitignore'), 'node_modules/\n.env\nlocal-cache/\n');
  await git(repo, 'add', '.gitignore'); await commitAt(repo, 'init');
  await git(repo, 'push', '-q', 'origin', 'HEAD:main'); await git(repo, 'remote', 'set-head', 'origin', 'main');
  const add = async (name, { from = 'main' } = {}) => { const path = join(base, name); await git(repo, 'worktree', 'add', '-q', '-b', name, path, from); return path; };
  return { base, code, repo, origin, add };
}
const prs = map => ({ git: systemTools.git, gh: async (_repo, args) => JSON.stringify(Object.entries(map).map(([headRefName, state], number) => ({ headRefName, state, number }))
  .filter(row => !args?.includes('open') || row.state === 'OPEN')) });
const byName = (plan, name) => plan.worktrees.find(item => item.path.endsWith(`/${name}`));

test('discovery finds main checkouts under the root and their worktrees through git', async t => {
  const w = await world(t);
  await w.add('merged-one');
  assert.deepEqual(await discoverRepositories(w.code), [w.repo]);
  const plan = await planSweep({ root: w.code, cwd: w.base, tools: prs({}) });
  assert.equal(byName(plan, 'app').reason, 'main checkout');
  assert.equal(byName(plan, 'merged-one').status, 'candidate');
  assert.deepEqual(byName(plan, 'merged-one').reasons, ['merged into origin/main']);
});

async function previewCli(w) {
  const bin = join(w.base, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'gh'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  const env = { ...process.env, HOME: w.base, PATH: `${bin}:${process.env.PATH}` };
  return async (...args) => {
    const cli = join(import.meta.dirname, '../bin/workflow.js');
    const { stdout } = await run(process.execPath, [cli, 'worktree', 'sweep', '--json', ...args], { cwd: w.base, env });
    return JSON.parse(stdout);
  };
}

test('default sweep finds flat, grouped and ignored nested clones through depth five', async t => {
  const w = await world(t);
  const grouped = join(w.code, 'group', 'project');
  const nested = join(w.repo, 'local-cache', 'team', 'nested');
  const fifth = join(w.code, 'a', 'b', 'c', 'd', 'fifth');
  const sixth = join(fifth, 'sixth');
  for (const path of [grouped, nested, fifth, sixth]) await git(w.base, 'clone', '-q', w.origin, path);
  const linked = join(w.code, 'linked');
  await git(nested, 'worktree', 'add', '-q', '-b', 'feature', linked);
  const preview = await previewCli(w);
  const plan = await preview();
  assert.deepEqual(plan.worktrees.filter(item => item.reason === 'main checkout').map(item => item.path),
    [w.repo, grouped, nested, fifth].sort());
  assert.equal(byName(plan, 'linked').repository, nested);
  assert.equal(byName(plan, 'linked').status, 'candidate');
  assert.equal(plan.applied, false);
  assert.deepEqual(plan.removed, []);
  assert.ok((await stat(linked)).isDirectory());

  const shallow = await preview('--root', w.code, '--depth', '1');
  assert.deepEqual(shallow.worktrees.map(item => item.path), [w.repo]);
  assert.equal(byName(await preview('--depth', '6'), 'sixth').reason, 'main checkout');
  const explicit = await preview('--depth', '1', sixth);
  assert.deepEqual(explicit.worktrees.map(item => item.path), [sixth]);
});

test('discovery prunes excluded subtrees, including linked checkouts used as roots', async t => {
  const w = await world(t);
  const linked = join(w.code, 'linked');
  await git(w.repo, 'worktree', 'add', '-q', '-b', 'feature', linked);
  for (const parent of [linked, join(w.code, '.hidden'), join(w.code, 'node_modules'), join(w.repo, 'node_modules')]) {
    await mkdir(join(parent, 'excluded', '.git'), { recursive: true });
  }
  await symlink(w.repo, join(w.code, 'alias'));
  const indirect = join(w.code, 'indirect');
  await mkdir(join(indirect, 'excluded', '.git'), { recursive: true });
  await symlink(join(w.repo, '.git'), join(indirect, '.git'));
  assert.deepEqual(await discoverRepositories(w.code), [w.repo]);
  assert.deepEqual(await discoverRepositories(linked), []);
  assert.deepEqual(await discoverRepositories(join(w.base, 'absent')), []);
});

test('discovery skips a search-only checkout even at the depth limit', async t => {
  const w = await world(t);
  await chmod(w.repo, 0o111);
  try {
    assert.ok((await stat(join(w.repo, '.git'))).isDirectory());
    if (process.getuid() === 0) return t.skip('Root can list search-only directories');
    assert.deepEqual(await discoverRepositories(w.code), []);
    assert.deepEqual(await discoverRepositories(w.code, 1), []);
  } finally {
    await chmod(w.repo, 0o755);
  }
});

test('overlapping Git inventories report each path exactly once', async t => {
  const w = await world(t);
  const linked = await w.add('linked');
  const plan = await sweep({ repositories: [w.repo, linked], cwd: w.base, tools: prs({}) });
  assert.deepEqual(plan.worktrees.map(item => item.path), [w.repo, linked]);
  assert.equal(plan.worktrees[0].reason, 'main checkout');
  assert.equal(plan.worktrees[1].status, 'candidate');
});

test('sweep rejects invalid depth arguments', async t => {
  const preview = await previewCli(await world(t));
  const limit = await preview('--depth', String(Number.MAX_SAFE_INTEGER));
  assert.equal(byName(limit, 'app').reason, 'main checkout');
  for (const depth of ['0', '-1', '1.5', '2x', '1e2', '9007199254740992']) {
    await assert.rejects(preview('--depth', depth), error => error.code === 1 && /depth.*positive/iu.test(error.stderr));
  }
});

test('candidate rules: merged branch, merged or closed PR, complete GateReeve run, and stale shown separately', async t => {
  const w = await world(t);
  const prMerged = await w.add('pr-merged'); await commitAt(prMerged, 'work'); await git(prMerged, 'push', '-q', '-u', 'origin', 'pr-merged');
  const prClosed = await w.add('pr-closed'); await commitAt(prClosed, 'work'); await git(prClosed, 'push', '-q', '-u', 'origin', 'pr-closed');
  const done = await w.add('run-done'); await commitAt(done, 'work'); await git(done, 'push', '-q', '-u', 'origin', 'run-done');
  // The worktree's own feature (its branch) holds the completed run (issue #173 review).
  const state = join(done, 'docs/issues/run-done/.gatereeve-current'); await mkdir(state, { recursive: true });
  const db = new DatabaseSync(join(state, 'workflow.sqlite.current-8'));
  db.exec('CREATE TABLE events(run_id TEXT, sequence INTEGER, operation_id TEXT, body TEXT)');
  db.prepare('INSERT INTO events VALUES (?,?,?,?)').run('r', 1, 'o', JSON.stringify({ type: 'MILESTONE', payload: { name: 'completion' } })); db.close();
  const old = await w.add('stale-one'); await commitAt(old, 'old work', OLD); await git(old, 'push', '-q', '-u', 'origin', 'stale-one');
  const active = await w.add('active-one'); await commitAt(active, 'fresh'); await git(active, 'push', '-q', '-u', 'origin', 'active-one');
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ 'pr-merged': 'MERGED', 'pr-closed': 'CLOSED' }) });
  assert.deepEqual(byName(plan, 'pr-merged').reasons, ['pull request merged']);
  assert.deepEqual(byName(plan, 'pr-closed').reasons, ['pull request closed']);
  assert.deepEqual(byName(plan, 'run-done').reasons, ['GateReeve run complete']);
  assert.deepEqual(byName(plan, 'run-done').matters.map(item => item.kind), ['workflow-state-not-moved'], 'an old store is listed until it moves (issue #173)');
  assert.equal(byName(plan, 'stale-one').status, 'stale');
  assert.equal(byName(plan, 'active-one').status, 'active');
});

test('always skipped with reasons: main checkout, own directory, open PR, unknown PR state, unpushed development branch', async t => {
  const w = await world(t);
  const mine = await w.add('mine');
  const open = await w.add('has-open-pr');
  const dev = await w.add('development-feature'); await commitAt(dev, 'local only');
  let plan = await planSweep({ repositories: [w.repo], cwd: join(mine, 'sub'), tools: prs({ 'has-open-pr': 'OPEN' }) });
  assert.equal(byName(plan, 'app').reason, 'main checkout');
  assert.equal(byName(plan, 'mine').reason, 'contains the current working directory');
  assert.equal(byName(plan, 'has-open-pr').reason, 'open pull request');
  assert.equal(byName(plan, 'development-feature').reason, 'development branch with commits not on the remote');
  plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: { git: systemTools.git, gh: async () => { throw new Error('gh: not logged in'); } } });
  for (const name of ['mine', 'has-open-pr', 'development-feature']) assert.equal(byName(plan, name).reason, 'pr-state-unknown');
  assert.ok(open);
});

test('the list names what might matter and leaves out exactly the regenerable set', async t => {
  const w = await world(t);
  const path = await w.add('messy');
  await writeFile(join(path, 'notes.txt'), 'keep me');
  await writeFile(join(path, '.gitignore'), 'changed\n');
  await writeFile(join(path, '.env'), 'TOKEN=1');
  await mkdir(join(path, 'node_modules/x'), { recursive: true }); await writeFile(join(path, 'node_modules/x/i.js'), '');
  await mkdir(join(path, 'local-cache')); await writeFile(join(path, 'local-cache/a'), '');
  await mkdir(join(path, 'docs/issues/f/.gatereeve-current'), { recursive: true }); await git(path, 'add', '.gitignore');
  await writeFile(join(path, 'docs/issues/f/keep.md'), 'tracked'); await git(path, 'add', 'docs/issues/f/keep.md'); await commitAt(path, 'docs');
  await writeFile(join(path, '.gitignore'), 'node_modules/\n.env\nlocal-cache/\nlater\n');
  await writeFile(join(path, 'docs/issues/f/.gatereeve-current/workflow.sqlite.current-8'), 'db');
  let plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ messy: 'CLOSED' }) });
  let kinds = byName(plan, 'messy').matters.map(item => `${item.kind}:${item.path ?? item.branch ?? item.count}`);
  assert.ok(kinds.includes('untracked:notes.txt'));
  assert.ok(kinds.includes('modified:.gitignore'));
  assert.ok(kinds.includes('ignored:.env'));
  assert.ok(kinds.includes('ignored:local-cache/'));
  assert.ok(kinds.includes('workflow-state-not-moved:docs/issues/f/.gatereeve-current/'));
  assert.ok(kinds.includes('commits-not-on-remote:1'));
  assert.ok(kinds.includes('branch-without-remote:messy'));
  assert.ok(!kinds.some(item => item.includes('node_modules')));
  await git(path, 'config', '--add', 'gatereeve.sweepRegenerable', 'local-cache');
  plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ messy: 'CLOSED' }) });
  kinds = byName(plan, 'messy').matters.map(item => `${item.kind}:${item.path ?? ''}`);
  assert.ok(!kinds.includes('ignored:local-cache/'), 'a git-config extension joins the regenerable set');
  assert.ok(!kinds.some(item => item.includes('harvested')), 'the retired harvest marker is never read or named');
  // Issue #173: once the old store has moved, only its tracked .gitignore is left, and nothing is listed.
  await rm(join(path, 'docs/issues/f/.gatereeve-current/workflow.sqlite.current-8'));
  await writeFile(join(path, 'docs/issues/f/.gatereeve-current/.gitignore'), '/*\n!/.gitignore\n');
  plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ messy: 'CLOSED' }) });
  assert.ok(!byName(plan, 'messy').matters.some(item => item.kind === 'workflow-state-not-moved'), 'a .gitignore-only run folder is not listed');
});

test('apply removes only confirmed worktrees, prunes, deletes only merged local branches and never touches remotes', async t => {
  const w = await world(t);
  const clean = await w.add('clean-merged');
  const pushed = await w.add('pushed-closed'); await commitAt(pushed, 'unmerged work'); await git(pushed, 'push', '-q', '-u', 'origin', 'pushed-closed');
  const declined = await w.add('declined-merged');
  const tools = prs({ 'pushed-closed': 'CLOSED' });
  const result = await sweep({ repositories: [w.repo], cwd: w.base, tools, apply: true, confirm: async item => !item.path.endsWith('declined-merged') });
  assert.deepEqual(result.removed.map(item => [item.path.split('/').pop(), item.branchDeleted]).sort(), [['clean-merged', true], ['pushed-closed', false]]);
  await assert.rejects(stat(clean)); await assert.rejects(stat(pushed));
  assert.ok(await stat(declined));
  const worktrees = await git(w.repo, 'worktree', 'list', '--porcelain');
  assert.ok(!worktrees.includes('clean-merged') && worktrees.includes('declined-merged'));
  assert.match(await git(w.repo, 'branch', '--list', 'pushed-closed'), /pushed-closed/u, 'an unmerged local branch is kept');
  assert.match(await git(w.origin, 'branch', '--list', 'pushed-closed'), /pushed-closed/u, 'the remote branch is untouched');
});

test('non-interactive apply removes only worktrees with nothing listed, and preview never removes', async t => {
  const w = await world(t);
  const empty = await w.add('empty-merged'); await git(empty, 'push', '-q', '-u', 'origin', 'empty-merged');
  const listed = await w.add('listed-merged'); await writeFile(join(listed, 'notes.txt'), 'keep');
  const tools = prs({});
  const preview = await sweep({ repositories: [w.repo], cwd: w.base, tools });
  assert.equal(preview.applied, false);
  assert.ok(await stat(empty));
  const result = await sweep({ repositories: [w.repo], cwd: w.base, tools, apply: true, yes: true });
  assert.deepEqual(result.removed.map(item => item.path.split('/').pop()), ['empty-merged']);
  assert.ok(result.declined.some(item => item.path === listed));
  assert.ok(await stat(listed));
});

test('every regenerable directory name is omitted at any depth; an ignored file with such a name and .env are listed', async t => {
  // Pinned to the spec's exact list: iterating the constant alone would not
  // notice a name added to or dropped from it.
  assert.deepEqual([...REGENERABLE], ['node_modules', 'dist', 'build', 'out', '.next', '.turbo', '.cache', 'coverage', '__pycache__', '.pytest_cache', '.venv', 'target']);
  const w = await world(t);
  const path = await w.add('regen');
  await writeFile(join(path, '.gitignore'), [...REGENERABLE, '.env', ''].join('\n'));
  await git(path, 'add', '.gitignore'); await commitAt(path, 'ignore');
  for (const name of REGENERABLE) { await mkdir(join(path, 'pkg', 'deep', name), { recursive: true }); await writeFile(join(path, 'pkg', 'deep', name, 'f'), 'x'); }
  await writeFile(join(path, '.env'), 'TOKEN=1');
  await writeFile(join(path, 'dist'), 'a regular file named dist is not regenerable');
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ regen: 'CLOSED' }) });
  const ignored = byName(plan, 'regen').matters.filter(item => item.kind === 'ignored').map(item => item.path).sort();
  assert.deepEqual(ignored, ['.env', 'dist']);
});

test('a staged rename is listed by its new path and its original path is not misparsed', async t => {
  assert.deepEqual(parseStatus('R  new.txt\0old.txt\0?? notes.txt\0'), [{ code: 'R ', path: 'new.txt' }, { code: '??', path: 'notes.txt' }]);
  const w = await world(t);
  const path = await w.add('renamed');
  await writeFile(join(path, 'old.txt'), 'content'); await git(path, 'add', 'old.txt'); await commitAt(path, 'old');
  await git(path, 'mv', 'old.txt', 'new.txt');
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ renamed: 'CLOSED' }) });
  const modified = byName(plan, 'renamed').matters.filter(item => item.kind === 'modified').map(item => item.path);
  assert.deepEqual(modified, ['new.txt']);
});

test('R16: old stores (database, objects only, scratch only) and a moving folder are listed, and never removed in either mode', async t => {
  const w = await world(t);
  const forms = { database: ['workflow.sqlite.current-8'], objects: ['objects/a'], scratch: ['runner-comparison.key'] };
  const paths = {};
  for (const [name, files] of Object.entries(forms)) {
    paths[name] = await w.add(`old-${name}`);
    for (const file of files) { await mkdir(join(paths[name], 'docs/issues/f/.gatereeve-current', file, '..'), { recursive: true }); await writeFile(join(paths[name], 'docs/issues/f/.gatereeve-current', file), 'x'); }
  }
  paths.moving = await w.add('old-moving');
  await mkdir(join(paths.moving, 'docs/issues/f/.gatereeve-moving-abc'), { recursive: true }); await writeFile(join(paths.moving, 'docs/issues/f/.gatereeve-moving-abc/objects'), 'x');
  const states = Object.fromEntries(Object.keys(paths).map(name => [`old-${name}`, 'CLOSED']));
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs(states) });
  for (const name of Object.keys(paths)) assert.ok(byName(plan, `old-${name}`).matters.some(item => item.kind === 'workflow-state-not-moved'), `${name} is listed as not moved`);
  // Interactive --apply, even after a "y", and --apply --yes both keep them.
  for (const options of [{ apply: true, confirm: async () => true }, { apply: true, yes: true }]) {
    const result = await sweep({ repositories: [w.repo], cwd: w.base, tools: prs(states), ...options });
    for (const path of Object.values(paths)) {
      assert.ok(await stat(path), `${path} is kept`);
      assert.ok(result.declined.some(item => item.path === path && /workflow state not moved/u.test(item.reason)));
    }
  }
});

test('R16: completion is read from the run-store root and from an unmoved old store; a conflict is labelled', async t => {
  const w = await world(t);
  const { runStores } = await import('../src/storage.js');
  const writeCompletion = path => {
    const db = new DatabaseSync(path);
    db.exec("CREATE TABLE events(run_id TEXT, sequence INTEGER, operation_id TEXT, body TEXT)");
    db.prepare('INSERT INTO events VALUES (?,?,?,?)').run('r', 1, 'o', JSON.stringify({ type: 'MILESTONE', payload: { name: 'completion' } }));
    db.close();
  };
  // Completion recorded in the root store of a worktree's feature (its branch).
  const moved = await w.add('done-moved');
  const identity = await runStores.storeIdentity({ featureId: 'done-moved', featureHome: join(moved, 'docs/issues/done-moved'), workspaceRoot: moved, repositories: [{ alias: 'r', path: moved, remote: 'origin' }] });
  // A real store, with its origin record: the sweep opens stores through their identity checks.
  const { directory: store } = await runStores.createStore(runStores.runStoreRoot(), identity);
  writeCompletion(join(store, 'workflow.sqlite.current-8'));
  // Completion recorded in an old in-worktree store that hasn't moved.
  const old = await w.add('done-old');
  await mkdir(join(old, 'docs/issues/done-old/.gatereeve-current'), { recursive: true });
  writeCompletion(join(old, 'docs/issues/done-old/.gatereeve-current/workflow.sqlite.current-8'));
  // An old store whose key the root already holds is a conflict.
  const conflicted = await w.add('conflicted');
  await mkdir(join(conflicted, 'docs/issues/conflicted/.gatereeve-current'), { recursive: true });
  await writeFile(join(conflicted, 'docs/issues/conflicted/.gatereeve-current/workflow.sqlite.current-8'), 'db');
  const other = await runStores.storeIdentity({ featureId: 'conflicted', featureHome: join(conflicted, 'docs/issues/conflicted'), workspaceRoot: conflicted, repositories: [{ alias: 'r', path: conflicted, remote: 'origin' }] });
  await runStores.createStore(runStores.runStoreRoot(), other);
  // The same in a detached, unconfigured worktree (review round 4): its key comes from its "origin" remote.
  const detached = await w.add('detached-conflict');
  await git(detached, 'checkout', '-q', '--detach');
  await mkdir(join(detached, 'docs/issues/loose/.gatereeve-current'), { recursive: true });
  await writeFile(join(detached, 'docs/issues/loose/.gatereeve-current/workflow.sqlite.current-8'), 'db');
  const loose = await runStores.storeIdentity({ featureId: 'loose', featureHome: join(detached, 'docs/issues/loose'), workspaceRoot: detached, repositories: [{ alias: 'r', path: detached, remote: 'origin' }] });
  await runStores.createStore(runStores.runStoreRoot(), loose);
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({}) });
  assert.equal(byName(plan, 'detached-conflict').matters?.find(item => item.kind === 'workflow-state-not-moved')?.conflict, true, 'a detached worktree\'s conflict is labelled');
  for (const name of ['done-moved', 'done-old']) assert.ok(byName(plan, name).reasons?.includes('GateReeve run complete'), `${name} completion is read`);
  const conflict = byName(plan, 'conflicted').matters?.find(item => item.kind === 'workflow-state-not-moved') ?? null;
  assert.equal(conflict?.conflict, true);
});

test('an open PR outside the all-states listing still protects its worktree; a full open listing is unknown', async t => {
  const w = await world(t);
  await w.add('old-open');
  const tools = rows => ({ git: systemTools.git, gh: async (_repo, args) => JSON.stringify(args.includes('open') ? rows : []) });
  let plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: tools([{ headRefName: 'old-open', state: 'OPEN', number: 1 }]) });
  assert.equal(byName(plan, 'old-open').reason, 'open pull request');
  plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: tools(Array.from({ length: 10000 }, (_, number) => ({ headRefName: `b${number}`, state: 'OPEN', number }))) });
  assert.equal(byName(plan, 'old-open').reason, 'pr-state-unknown');
});

test('only repository-local git config extends the regenerable set', async t => {
  const w = await world(t);
  const path = await w.add('global-ext');
  await mkdir(join(path, 'local-cache')); await writeFile(join(path, 'local-cache/a'), 'secret');
  const globalConfig = join(w.base, 'global.gitconfig');
  await writeFile(globalConfig, '[gatereeve]\n\tsweepRegenerable = local-cache\n');
  const previous = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  try {
    const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({ 'global-ext': 'CLOSED' }) });
    assert.ok(byName(plan, 'global-ext').matters.some(item => item.kind === 'ignored' && item.path === 'local-cache/'));
  } finally { if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = previous; }
});

test('R16 (review): an earlier completed feature in the same checkout never marks a worktree on another feature complete', async t => {
  const w = await world(t);
  const { runStores } = await import('../src/storage.js');
  const active = await w.add('active-feature');
  await commitAt(active, 'work'); await git(active, 'push', '-q', '-u', 'origin', 'active-feature');
  // Documents and a completed root store for an earlier feature.
  await mkdir(join(active, 'docs/issues/old-feature'), { recursive: true });
  const identity = await runStores.storeIdentity({ featureId: 'old-feature', featureHome: join(active, 'docs/issues/old-feature'), workspaceRoot: active, repositories: [{ alias: 'r', path: active, remote: 'origin' }] });
  const store = runStores.storePath(runStores.runStoreRoot(), identity.storeKey);
  await mkdir(store, { recursive: true });
  const db = new DatabaseSync(join(store, 'workflow.sqlite.current-8'));
  db.exec('CREATE TABLE events(run_id TEXT, sequence INTEGER, operation_id TEXT, body TEXT)');
  db.prepare('INSERT INTO events VALUES (?,?,?,?)').run('r', 1, 'o', JSON.stringify({ type: 'MILESTONE', payload: { name: 'completion' } })); db.close();
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({}) });
  assert.equal(byName(plan, 'active-feature').status, 'active', 'the worktree is judged by its own feature only');
});

test('R16 (review round 2): a completed older-layout database never outweighs the active current one', async t => {
  const w = await world(t);
  const { runStores } = await import('../src/storage.js');
  const path = await w.add('layered');
  await commitAt(path, 'work'); await git(path, 'push', '-q', '-u', 'origin', 'layered');
  const identity = await runStores.storeIdentity({ featureId: 'layered', featureHome: join(path, 'docs/issues/layered'), workspaceRoot: path, repositories: [{ alias: 'r', path, remote: 'origin' }] });
  const { directory } = await runStores.createStore(runStores.runStoreRoot(), identity);
  const events = (name, completed) => {
    const db = new DatabaseSync(join(directory, name));
    db.exec('CREATE TABLE events(run_id TEXT, sequence INTEGER, operation_id TEXT, body TEXT); CREATE TABLE metadata(key TEXT, value TEXT)');
    db.prepare("INSERT INTO metadata VALUES ('active', ?)").run(JSON.stringify({ runId: 'r' }));
    if (completed) db.prepare('INSERT INTO events VALUES (?,?,?,?)').run('r', 1, 'o', JSON.stringify({ type: 'MILESTONE', payload: { name: 'completion' } }));
    db.close();
  };
  events('workflow.sqlite.current-7', true);
  events('workflow.sqlite.current-8', false);
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({}) });
  assert.equal(byName(plan, 'layered').status, 'active');
});

test('R1/R16 (review round 2): an unsafe run-store root stops the sweep with its identity error', async t => {
  const w = await world(t);
  const { chmod } = await import('node:fs/promises');
  const { runStores } = await import('../src/storage.js');
  await runStores.ensureRoot(runStores.runStoreRoot());
  await chmod(runStores.runStoreRoot(), 0o755);
  t.after(() => chmod(runStores.runStoreRoot(), 0o700));
  await assert.rejects(planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({}) }), /group or other permissions/u);
});

test('R6/R4 (review round 5): completion refuses a linked old store and an invalid root origin, skipping the worktree with the reason', async t => {
  const w = await world(t);
  const { runStores } = await import('../src/storage.js');
  // An old store that is a symbolic link to a database elsewhere.
  const linked = await w.add('linked-old');
  const elsewhere = join(w.base, 'elsewhere'); await mkdir(elsewhere);
  const db = new DatabaseSync(join(elsewhere, 'workflow.sqlite.current-8'));
  db.exec('CREATE TABLE events(run_id TEXT, sequence INTEGER, operation_id TEXT, body TEXT)');
  db.prepare('INSERT INTO events VALUES (?,?,?,?)').run('r', 1, 'o', JSON.stringify({ type: 'MILESTONE', payload: { name: 'completion' } }));
  db.close();
  await mkdir(join(linked, 'docs/issues/linked-old'), { recursive: true });
  await symlink(elsewhere, join(linked, 'docs/issues/linked-old/.gatereeve-current'));
  // A root store of a worktree's feature whose origin has a field of the wrong type.
  const invalid = await w.add('invalid-origin');
  const identity = await runStores.storeIdentity({ featureId: 'invalid-origin', featureHome: join(invalid, 'docs/issues/invalid-origin'), workspaceRoot: invalid, repositories: [{ alias: 'r', path: invalid, remote: 'origin' }] });
  const { directory } = await runStores.createStore(runStores.runStoreRoot(), identity);
  const origin = JSON.parse(await readFile(join(directory, 'origin.json'), 'utf8'));
  await writeFile(join(directory, 'origin.json'), JSON.stringify({ ...origin, checkout: 42 }), { mode: 0o600 });
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({}) });
  const first = byName(plan, 'linked-old'), second = byName(plan, 'invalid-origin');
  assert.equal(first.status, 'skipped'); assert.match(first.reason, /not a real directory/u);
  assert.equal(second.status, 'skipped'); assert.ok(second.reason.includes(directory) && /invalid/u.test(second.reason), second.reason);
});

test('R6 (review round 6): the matters list refuses an old-store link that git status lists, skipping the worktree', async t => {
  const w = await world(t);
  // Another feature's folder is tracked, so git status names its old-store link itself.
  const linked = await w.add('listed-link');
  await mkdir(join(linked, 'docs/issues/other'), { recursive: true });
  await writeFile(join(linked, 'docs/issues/other/notes.md'), 'notes\n');
  await git(linked, 'add', 'docs/issues/other/notes.md');
  await git(linked, 'commit', '-q', '-m', 'notes');
  const elsewhere = join(w.base, 'listed-elsewhere'); await mkdir(elsewhere);
  await writeFile(join(elsewhere, 'workflow.sqlite.current-8'), 'db');
  await symlink(elsewhere, join(linked, 'docs/issues/other/.gatereeve-current'));
  const plan = await planSweep({ repositories: [w.repo], cwd: w.base, tools: prs({}) });
  const entry = byName(plan, 'listed-link');
  assert.equal(entry.status, 'skipped');
  assert.ok(/not a real directory/u.test(entry.reason) && entry.reason.includes('docs/issues/other/.gatereeve-current'), entry.reason);
});
