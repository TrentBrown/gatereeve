import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const exec = promisify(execFile);
const cli = resolve(import.meta.dirname, '../bin/workflow.js');

test('github prepare creates and resumes supervised issue planning without any Warren access', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'gatereeve-issue-preparation-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repository = join(root, 'repo'), bin = join(root, 'bin');
  await mkdir(repository); await mkdir(bin);
  const git = (...args) => exec('git', ['-C', repository, ...args]);
  await git('init', '-b', 'main');
  await git('config', 'user.email', 'fixture@example.test');
  await git('config', 'user.name', 'Fixture');
  await git('config', 'commit.gpgsign', 'false');
  await git('commit', '--allow-empty', '-m', 'base');
  await git('remote', 'add', 'origin', 'https://github.com/example/project.git');
  await git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  await git('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main');
  await git('switch', '-c', 'tb-issue-41');
  // The only external action is a simulated read of GitHub's issue/repo.
  const host = { full_name: 'example/project', default_branch: 'main', node_id: 'repo-node' };
  const issue = { number: 41, node_id: 'issue-node', title: 'Fixture', body: 'Requirement', state: 'open',
    updated_at: '2026-12-01T00:00:00Z', repository_url: 'https://api.github.com/repos/example/project' };
  const issueFile = join(root, 'issue.json');
  await writeFile(issueFile, JSON.stringify(issue));
  await writeFile(join(bin, 'gh'), `#!/bin/sh
case "$*" in
  *repos/example/project/issues/41) cat '${issueFile}';;
  *repos/example/project) printf '%s\\n' '${JSON.stringify(host)}';;
  *) echo 'unexpected GitHub operation' >&2; exit 1;;
esac
`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const invoke = (...args) => exec(process.execPath, [cli, 'github', 'prepare', ...args, '--cwd', repository, '--json'], { env });
  const first = JSON.parse((await invoke('41')).stdout);
  assert.equal(first.phase, 'DESIGNING');
  assert.equal(first.featureId, 'tb-issue-41');
  assert.deepEqual(JSON.parse(await readFile(first.path, 'utf8')), first.issue);
  const second = JSON.parse((await invoke('41')).stdout);
  assert.equal(second.runId, first.runId);
  assert.deepEqual(second.issue, first.issue);
  // #254: a moved updated_at alone (for example from comments) resumes with
  // the recorded snapshot; a changed title is another snapshot.
  await writeFile(issueFile, JSON.stringify({ ...issue, updated_at: '2026-12-07T09:00:00Z' }));
  const moved = JSON.parse((await invoke('41')).stdout);
  assert.deepEqual(moved.issue, first.issue);
  assert.deepEqual(JSON.parse(await readFile(first.path, 'utf8')), first.issue);
  await writeFile(issueFile, JSON.stringify({ ...issue, title: 'Retitled' }));
  await assert.rejects(invoke('41'), /Existing preparation links another issue snapshot/);
  await writeFile(issueFile, JSON.stringify(issue));
  await assert.rejects(invoke('41', '--finalize'), /Preparation must precede candidate implementation|Current human design approval|required|ENOENT/);
  const bare=join(root,'remote.git');
  await exec('git',['init','--bare',bare]);
  await git('config','url.'+bare+'.insteadOf','https://github.com/example/project.git');
  await git('push','origin','refs/heads/main:refs/heads/main');
  await git('switch','main');
  // The legacy root reports empty release/integration branch fields; the
  // command must still pin the actual remote default target.
  const secondTree=join(root,'fresh-worktree');
  const prepared=JSON.parse((await invoke('41','--worktree',secondTree,'--feature','tb-new-issue-41')).stdout);
  assert.equal(prepared.featureId,'tb-new-issue-41');
  assert.equal(prepared.phase,'DESIGNING');
  assert.equal(prepared.cwd,secondTree);
});
