// Outside merge fixtures (issue #199): a PR merged on the fixture host without
// GateReeve, a GitHub double that reports it, and a second repository.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, branchWith, human } from './lightweight-fixture.js';
import { git } from '../../../plugin-src/shared/resources/protocol/current/evidence.js';

export const NUMBER = 12;
const rev = async (repo, ref) => (await git(repo, ['rev-parse', ref])).trim();

// Merge `head` into `base` on the host as GitHub would (a merge commit, or a
// squash), and publish the PR's head ref. Returns the merge commit.
export async function mergeOnHost(repo, { base, head, number = NUMBER, squash = false }) {
  await git(repo, ['fetch', 'origin', `refs/heads/${base}`]);
  const tip = await rev(repo, 'FETCH_HEAD'), tree = await rev(repo, `${head}^{tree}`);
  const merge = (await git(repo, ['commit-tree', tree, '-p', tip, ...(squash ? [] : ['-p', head]), '-m', `Merge pull request #${number}`])).trim();
  await git(repo, ['push', 'origin', `${merge}:refs/heads/${base}`, `${head}:refs/pull/${number}/head`]);
  return merge;
}

// GitHub double: `pr view` answers from `host.prs` (by repository directory and
// number); everything else goes to the fixture's own double.
export function githubPrs(f) {
  const host = { prs: new Map(), views: 0, fail: null };
  const previous = f.core.runtime.gh;
  f.core.runtime.gh = async (root, args) => {
    if (args[0] !== 'pr' || args[1] !== 'view') return previous(root, args);
    host.views++;
    if (host.fail) throw Object.assign(new Error('Command failed: gh pr view'), { stderr: host.fail });
    const pr = host.prs.get(`${root}#${args[2]}`);
    if (!pr) throw Object.assign(new Error('Command failed: gh pr view'), { stderr: 'GraphQL: Could not resolve to a PullRequest' });
    return JSON.stringify(pr);
  };
  return host;
}
export function mergedPr({ repo, number = NUMBER, head, merge, base, branch = 'topic', owner = 'fixture', name = 'project', ...extra }) {
  return { number, state: 'MERGED', mergedAt: new Date().toISOString(), mergeCommit: { oid: merge }, headRefName: branch, headRefOid: head,
    headRepository: { name }, headRepositoryOwner: { login: owner }, isCrossRepository: false, baseRefName: base,
    url: `https://github.com/${owner}/${name}/pull/${number}`, repo, ...extra };
}
export const publish = (host, pr) => host.prs.set(`${pr.repo}#${pr.number}`, pr);

// A full-rigor run with its first repository's change on `topic` and, by
// default, a pinned candidate of `scope`.
export async function outsideRun(t, { scope = 'FEATURE', pinned = true, ...options } = {}) {
  const f = await fixture(t, { rigor: 'full', ...options });
  f.head = await branchWith(f, 'topic', 'export const answer = 42;\n');
  f.host = githubPrs(f);
  f.reconcile = (input, operationId) => f.request('integration.reconcile', { repository: 'app', number: NUMBER, reason: 'Merged on GitHub during an outage', ...input }, operationId);
  f.events = async type => (await f.core.state()).events.filter(event => !type || event.type === type);
  if (pinned) await prepare(f, scope);
  return f;
}
export async function prepare(f, scope, repositories = [{ alias: 'app', repo: f.repo, head: f.head, base: f.base }], operationId = `candidate-${scope}`) {
  const target = scope === 'FEATURE' ? f.release : f.integration;
  const pins = [];
  for (const item of repositories) pins.push({ alias: item.alias, base: item.base, head: item.head,
    target: (await git(item.repo, ['ls-remote', 'origin', `refs/heads/${target}`])).split(/\s/u)[0] });
  return f.request('candidate.prepare', { repositories: pins, scope, criteria: f.criteria }, operationId);
}

// A second configured repository `lib` with its own host and a change on `topic`.
export async function addRepository(f, alias = 'lib') {
  const repo = join(f.root, alias), bare = join(f.root, `${alias}.git`);
  await mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'topic']);
  for (const [key, value] of [['user.email', 'fixture@example.test'], ['user.name', 'Fixture'], ['commit.gpgsign', 'false']]) await git(repo, ['config', key, value]);
  await writeFile(join(repo, 'lib.js'), 'export const lib = 1;\n');
  await git(repo, ['add', '-A']); await git(repo, ['commit', '-m', 'fixture']);
  const base = await rev(repo, 'HEAD');
  await git(f.root, ['init', '--bare', bare]);
  await git(repo, ['remote', 'add', 'origin', `https://github.com/fixture/${alias}.git`]);
  await git(repo, ['config', `url.${bare}.insteadOf`, `https://github.com/fixture/${alias}.git`]);
  for (const branch of new Set([f.integration, f.release])) await git(repo, ['push', 'origin', `HEAD:refs/heads/${branch}`]);
  await writeFile(join(repo, 'lib.js'), 'export const lib = 2;\n');
  await git(repo, ['commit', '-am', 'change on topic']); await git(repo, ['push', 'origin', 'HEAD:refs/heads/topic']);
  f.core.sourceContext.repositories.push({ alias, path: repo, remote: 'origin', featureBaseSha: base, integrationBranch: f.integration, releaseBranch: f.release });
  return { alias, repo, base, head: await rev(repo, 'HEAD') };
}
export const pause = f => f.request('run.pause', { authority: { ...human, instruction: 'Pause this run.' } }, 'pause');
