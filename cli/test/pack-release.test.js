import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { packRelease, RELEASE_RECORD } from '../scripts/pack-release.js';

// #269: pack:release stamps the release tag's version into the packed CLI
// and adds the release record; everything else matches a plain npm pack.

const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' };
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8' }).trim();

async function repo(t, { prepack = null, tag = null, generated = false } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pack-release-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cli = join(root, 'cli');
  for (const dir of ['cli/resources', 'cli/scripts', 'plugin-src']) await mkdir(join(root, dir), { recursive: true });
  const manifest = { name: '@quality-code/gatereeve', version: '0.1.0', files: ['index.js', 'resources/', 'scripts/'], scripts: prepack ? { prepack } : {} };
  await writeFile(join(cli, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(cli, 'index.js'), 'export const value = 1;\n');
  await writeFile(join(cli, 'resources', 'data.txt'), 'packaged resource\n');
  await writeFile(join(cli, 'scripts', 'pack-release.js'), '// marker\n');
  await writeFile(join(root, 'plugin-src', 'protocol.txt'), 'protocol source\n');
  await writeFile(join(root, '.gitignore'), `node_modules/\n__pycache__/\n*.pyc\n${generated ? 'cli/resources/\n' : ''}`);
  git(root, 'init', '-q', '-b', 'work');
  git(root, 'add', '.');
  git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-m', 'fixture');
  if (tag) git(root, 'tag', tag);
  return { root, cli, destination: join(root, 'out') };
}

async function tree(dir, prefix = '') {
  const out = [];
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    out.push(...entry.isDirectory() ? await tree(dir, path) : [path]);
  }
  return out.sort();
}
function unpack(archive, into) {
  execFileSync('mkdir', ['-p', into]); execFileSync('tar', ['-xzf', archive, '-C', into]);
  return join(into, 'package');
}

for (const tag of ['v0.1.0-rc.46', 'v0.1.0']) test(`${tag} on HEAD packs the tag's version, the record and otherwise the plain files`, async t => {
  const f = await repo(t, { tag }), version = tag.slice(1);
  const result = await packRelease({ cliRoot: f.cli, tag, destination: f.destination });
  assert.equal(result.version, version);
  assert.deepEqual(await readdir(f.destination), [basename(result.archive)]);
  assert.equal(result.archive, join(f.destination, basename(result.archive)));
  assert.equal(result.digest, `sha256:${createHash('sha256').update(await readFile(result.archive)).digest('hex')}`);
  const plainDir = join(f.root, 'plain');
  await mkdir(plainDir);
  execFileSync('npm', ['pack', '--silent', '--pack-destination', plainDir], { cwd: f.cli, env });
  const plain = unpack(join(plainDir, (await readdir(plainDir))[0]), join(f.root, 'plain-files'));
  const stamped = unpack(result.archive, join(f.root, 'stamped-files'));
  assert.deepEqual(await tree(stamped), [...await tree(plain), RELEASE_RECORD].sort());
  for (const path of (await tree(plain)).filter(path => path !== 'package.json')) {
    assert.ok((await readFile(join(plain, path))).equals(await readFile(join(stamped, path))), path);
  }
  const manifest = JSON.parse(await readFile(join(plain, 'package.json'), 'utf8'));
  assert.deepEqual(JSON.parse(await readFile(join(stamped, 'package.json'), 'utf8')), { ...manifest, version });
  const record = { schemaVersion: 1, tag, version, sourceCommit: git(f.root, 'rev-parse', 'HEAD') };
  assert.deepEqual(JSON.parse(await readFile(join(stamped, RELEASE_RECORD), 'utf8')), record);
  assert.deepEqual(result.record, record);
});

async function refuses(t, f, tag, pattern) {
  await assert.rejects(packRelease({ cliRoot: f.cli, tag, destination: f.destination }), pattern);
  await assert.rejects(readdir(f.destination), { code: 'ENOENT' }, 'a refusal writes no archive');
}

test('a tag that is not a canonical release tag refuses', async t => {
  for (const tag of ['v0.1.0-beta.1', 'v0.1.0-rc.46+b1', '0.1.0-rc.46', 'v01.0.0', 'v0.1.0-rc.046', 'v0.1']) {
    await refuses(t, await repo(t), tag, /not a canonical release tag/);
  }
});

test('a tag of another base version refuses', async t => {
  await refuses(t, await repo(t, { tag: 'v0.2.0-rc.1' }), 'v0.2.0-rc.1', /base version 0\.2\.0, but package\.json has 0\.1\.0/);
});

test('a tag that is missing or not on HEAD refuses', async t => {
  await refuses(t, await repo(t), 'v0.1.0-rc.46', /does not point at HEAD/);
  const f = await repo(t, { tag: 'v0.1.0-rc.46' });
  await writeFile(join(f.cli, 'index.js'), 'export const value = 2;\n');
  git(f.root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-am', 'later');
  await refuses(t, f, 'v0.1.0-rc.46', /does not point at HEAD/);
});

test('a changed or untracked file under cli/ or plugin-src/ refuses', async t => {
  for (const path of ['cli/index.js', 'cli/new.js', 'plugin-src/protocol.txt', 'plugin-src/new.txt']) {
    const f = await repo(t, { tag: 'v0.1.0-rc.46' });
    await writeFile(join(f.root, path), 'changed\n');
    await refuses(t, f, 'v0.1.0-rc.46', new RegExp(`uncommitted changes:\n[ ?M]+ ${path.replaceAll('.', '\\.')}`));
  }
});

test('an ignored file under cli/ or plugin-src/ refuses; cli/node_modules/ is never packed and passes', async t => {
  // cli/resources/ is exempt: the real prepack removes and restages it.
  for (const path of ['plugin-src/__pycache__/cache.pyc', 'plugin-src/nested/stale.pyc', 'cli/stale.pyc', 'cli/scripts/__pycache__/x.pyc']) {
    const f = await repo(t, { tag: 'v0.1.0-rc.46' });
    await mkdir(join(f.root, path, '..'), { recursive: true });
    await writeFile(join(f.root, path), 'cached\n');
    await refuses(t, f, 'v0.1.0-rc.46', /uncommitted changes:\n!! /);
  }
  const f = await repo(t, { tag: 'v0.1.0-rc.46' });
  await mkdir(join(f.cli, 'node_modules', 'dep'), { recursive: true });
  await writeFile(join(f.cli, 'node_modules', 'dep', 'index.js'), 'dependency\n');
  assert.equal((await packRelease({ cliRoot: f.cli, tag: 'v0.1.0-rc.46', destination: f.destination })).version, '0.1.0-rc.46');
});

// Like the real CLI: cli/resources/ is ignored and prepack restages it.
const restage = "node -e \"const fs=require('fs');fs.rmSync('resources',{recursive:true,force:true});fs.mkdirSync('resources');fs.copyFileSync('../plugin-src/protocol.txt','resources/protocol.txt')\"";

test('generated resources are restaged even when the host npm ignores scripts, never taken from an earlier staging', async t => {
  const f = await repo(t, { tag: 'v0.1.0-rc.46', generated: true, prepack: restage });
  await writeFile(join(f.cli, 'resources', 'stale.txt'), 'from an earlier staging\n');
  const before = process.env.npm_config_ignore_scripts;
  process.env.npm_config_ignore_scripts = 'true';
  t.after(() => { if (before === undefined) delete process.env.npm_config_ignore_scripts; else process.env.npm_config_ignore_scripts = before; });
  const result = await packRelease({ cliRoot: f.cli, tag: 'v0.1.0-rc.46', destination: f.destination });
  const packed = await tree(unpack(result.archive, join(f.root, 'stamped-files')));
  assert.ok(packed.includes('resources/protocol.txt'));
  assert.ok(!packed.includes('resources/data.txt') && !packed.includes('resources/stale.txt'), packed.join(','));
});

test('a packed directory that ends up empty refuses', async t => {
  await refuses(t, await repo(t, { tag: 'v0.1.0-rc.46', generated: true }), 'v0.1.0-rc.46', /no files under resources\//);
});

test('a failing npm pack refuses', async t => {
  await refuses(t, await repo(t, { tag: 'v0.1.0-rc.46', prepack: 'exit 7' }), 'v0.1.0-rc.46', /npm pack failed/);
});
