import './helpers/private-scratch.js';
// Issue #173 (AC20): the public-text scanner and the per-commit run-data check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { scanText, pathHits, runDataCommits, localTerms, publicationTerms } from '../../ci/public-text-scan.mjs';

const run = promisify(execFile);

test('R20: seeded local paths are hits; URL paths, relative paths and the documented root are not', () => {
  const seeded = ['/Volumes/Data/work/app', '/mnt/build/repo', 'file:///opt/x/y', 'file:/srv/a', 'C:\\Users\\someone\\repo', '~/projects/other'];
  for (const value of seeded) assert.equal(pathHits(`see ${value} here`).length, 1, `${value} is a hit`);
  const clean = 'https://github.com/owner/repo/pull/1 docs/issues/feat/.gatereeve-current/ ~/.local/share/gatereeve/run-stores `/*` /usr/bin/env node a/b/c';
  assert.deepEqual(pathHits(clean), []);
});

test('R20: host names, other projects and named terms are hits, matched as whole words', async () => {
  const terms = [{ group: 'host name', term: 'build-box-7' }, { group: 'other project', term: 'secretproject' }];
  assert.equal(scanText('deployed to build-box-7 from SecretProject', terms).length, 2);
  assert.equal(scanText('build-box-70 and secretprojects', terms).length, 0, 'only whole words match');
  const local = await localTerms({ extra: ['named-term'] });
  assert.ok(local.some(item => item.group === 'host name'));
  assert.ok(local.some(item => item.term === 'named-term'));
});

test('R20: a commit adding run-store data or a moving folder is reported, even if a later commit removes it', async t => {
  const repo = await mkdtemp(join(tmpdir(), 'public-scan-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const git = (...args) => run('git', ['-c', 'user.email=a@b', '-c', 'user.name=a', '-c', 'commit.gpgsign=false', ...args], { cwd: repo });
  await git('init', '-q', '-b', 'main');
  await mkdir(join(repo, 'docs/issues/f/.gatereeve-current'), { recursive: true });
  await writeFile(join(repo, 'docs/issues/f/.gatereeve-current/.gitignore'), '/*\n');
  await git('add', '-f', '-A'); await git('commit', '-q', '-m', 'base');
  const base = (await git('rev-parse', 'HEAD')).stdout.trim();
  await writeFile(join(repo, 'docs/issues/f/.gatereeve-current/.gitignore'), '/*\n!/.gitignore\n');
  await git('commit', '-qam', 'tracked gitignore change is allowed');
  assert.deepEqual((await runDataCommits(`${base}..HEAD`, { cwd: repo })).hits, []);
  await writeFile(join(repo, 'docs/issues/f/.gatereeve-current/workflow.sqlite.current-8'), 'db');
  await mkdir(join(repo, 'docs/issues/f/.gatereeve-moving-k'), { recursive: true }); await writeFile(join(repo, 'docs/issues/f/.gatereeve-moving-k/objects'), 'x');
  await git('add', '-f', '-A'); await git('commit', '-q', '-m', 'oops');
  await git('rm', '-q', '-r', '--cached', 'docs/issues/f/.gatereeve-current/workflow.sqlite.current-8', 'docs/issues/f/.gatereeve-moving-k'); await git('commit', '-q', '-m', 'remove');
  const result = await runDataCommits(`${base}..HEAD`, { cwd: repo });
  assert.equal(result.commits, 3);
  assert.deepEqual(result.hits.map(hit => hit.path).sort(), ['docs/issues/f/.gatereeve-current/workflow.sqlite.current-8', 'docs/issues/f/.gatereeve-moving-k/objects']);
});

test('R20 (review): forward-slash drive paths, unusual characters, two-letter terms and paths after URLs are hits', () => {
  for (const value of ['C:/Users/someone/repo', '/srv/data#1/x', '/opt/caf\u00e9/project', 'see https://example.test/a/b then /home2/u/x'])
    assert.ok(pathHits(value).length >= 1, `${value} has a hit`);
  assert.equal(scanText('deployed on ab', [{ group: 'host name', term: 'ab' }]).length, 1, 'a two-letter term is a hit');
});

test('R20 (review): a commit renaming a file into a run folder is reported by its destination', async t => {
  const repo = await mkdtemp(join(tmpdir(), 'public-scan-rename-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const git = (...args) => run('git', ['-c', 'user.email=a@b', '-c', 'user.name=a', '-c', 'commit.gpgsign=false', ...args], { cwd: repo });
  await git('init', '-q', '-b', 'main');
  await writeFile(join(repo, 'data.sqlite'), 'db'); await git('add', '-A'); await git('commit', '-q', '-m', 'base');
  const base = (await git('rev-parse', 'HEAD')).stdout.trim();
  await mkdir(join(repo, 'docs/issues/f/.gatereeve-current'), { recursive: true });
  await git('mv', 'data.sqlite', 'docs/issues/f/.gatereeve-current/workflow.sqlite.current-8'); await git('commit', '-q', '-m', 'move');
  assert.deepEqual((await runDataCommits(`${base}..HEAD`, { cwd: repo })).hits.map(hit => hit.path), ['docs/issues/f/.gatereeve-current/workflow.sqlite.current-8']);
});

test('R20 (review round 2): the local terms file, other projects by remote, and paths after ":" are checked', async t => {
  const home = await mkdtemp(join(tmpdir(), 'public-scan-home-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, '.config/gatereeve'), { recursive: true });
  await writeFile(join(home, '.config/gatereeve/public-text-terms'), '# linked machines\nbuild-vps\n');
  const git = (cwd, ...args) => run('git', args, { cwd });
  // A same-named folder whose remote is another project is still another project.
  for (const [name, remote] of [['tool', 'https://github.com/other/tool.git'], ['tool-clone', 'https://github.com/me/tool.git']]) {
    await mkdir(join(home, 'projects', name), { recursive: true }); await git(join(home, 'projects', name), 'init', '-q'); await git(join(home, 'projects', name), 'remote', 'add', 'origin', remote);
  }
  const own = join(home, 'projects', 'tool-clone');
  const terms = await localTerms({ home, cwd: own });
  assert.ok(terms.some(item => item.term === 'build-vps'), 'the local terms file is read');
  assert.ok(terms.some(item => item.group === 'other project' && item.term === 'tool'), 'a folder with a different remote is another project');
  assert.ok(!terms.some(item => item.term === 'tool-clone'), 'a clone of this repository is not');
  assert.equal(pathHits('PATH=/usr/sbin:/opt/secret/bin').length, 2, 'a path after ":" is a hit');
});

test('R20 (review round 3): projects are compared by full canonical remote, so the same owner/repository on another host is another project', async t => {
  const home = await mkdtemp(join(tmpdir(), 'public-scan-home-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const git = (cwd, ...args) => run('git', args, { cwd });
  for (const [name, remote] of [['own', 'https://github.com/me/tool.git'], ['ssh-clone', 'git@github.com:me/tool.git'], ['mirror', 'https://git.example.org/me/tool.git']]) {
    await mkdir(join(home, 'projects', name), { recursive: true }); await git(join(home, 'projects', name), 'init', '-q'); await git(join(home, 'projects', name), 'remote', 'add', 'origin', remote);
  }
  const terms = await localTerms({ home, cwd: join(home, 'projects', 'own') });
  const others = terms.filter(item => item.group === 'other project').map(item => item.term);
  assert.deepEqual(others, ['mirror'], 'another host is another project; an SSH clone of the same remote is not');
});

test('R20 (review round 4): a publication scan needs the linked-environment term list, and reports each group checked', async t => {
  const home = await mkdtemp(join(tmpdir(), 'public-scan-home-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await assert.rejects(publicationTerms({ home, cwd: home }), /No linked-environment term list/u, 'no file: the scan is refused');
  await mkdir(join(home, '.config/gatereeve'), { recursive: true });
  await writeFile(join(home, '.config/gatereeve/public-text-terms'), '');
  const empty = await publicationTerms({ home, cwd: home });
  assert.ok(empty.groups['host name'] >= 1 && empty.groups['local path'] === 1, 'an empty file states there are none');
  await writeFile(join(home, '.config/gatereeve/public-text-terms'), 'build-vps\n');
  const listed = await publicationTerms({ home, cwd: home });
  assert.equal(listed.groups['named term'], 1);
  assert.equal(scanText('deployed on build-vps', listed.terms).length, 1);
});
