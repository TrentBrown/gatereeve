import { Command } from 'commander';
import { open, lstat, realpath, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { executeProtocolRequest } from '../protocol/client.js';
import { resolveWorkflowContext } from '../storage.js';

const exec = promisify(execFile);
const git = async (cwd, args) => (await exec('git', ['-C', cwd, ...args], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 })).stdout.trim();
const identifier = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const ensure = (condition, reason) => { if (!condition) throw new Error(reason); };

async function modules() {
  for (const base of [new URL('../../../plugin-src/shared/resources/protocol/current/', import.meta.url),
    new URL('../../resources/protocol/current/', import.meta.url)]) {
    try {
      await lstat(new URL('issue-preparation.js', base));
      return { ...await import(new URL('issue-preparation.js', base)), ...await import(new URL('github-issues.js', base)) };
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw new Error('GateReeve issue preparation resources are missing; reinstall or stage CLI resources');
}

async function prepare(reference, options) {
  const { githubIssueTracker, githubRepository, inspectIssuePreparation, sameIssueContent } = await modules();
  let cwd = await realpath(resolve(options.cwd));
  let context = await resolveWorkflowContext({ cwd });
  ensure(context.repositories.length === 1, 'Preparation supports exactly one repository');
  let repository = context.repositories[0];
  const remote = repository.remote ?? 'origin';
  const slug = githubRepository(await git(repository.path, ['config', '--get', `remote.${remote}.url`]), repository.path);
  const tracker = githubIssueTracker();
  let issue = await tracker.retrieve(reference, slug);
  if (options.finalize) {
    ensure(!options.worktree && !options.feature, 'Finalize in the existing prepared feature worktree');
    const manifest = await inspectIssuePreparation(context, reference, { tracker });
    return { status: 'prepared', manifest };
  }
  if (options.worktree) {
    ensure(identifier.test(options.feature ?? '') && !/^development(?:-|$)/u.test(options.feature), '--worktree requires a distinct safe --feature topic branch name');
    const target = repository.releaseBranch || repository.integrationBranch || await git(repository.path, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]).then(value => value.slice(remote.length + 1));
    ensure(target && target !== options.feature, 'Preparation topic must differ from the release target');
    const remoteTarget = await git(repository.path, ['ls-remote', '--heads', remote, `refs/heads/${target}`]);
    const [head, ref] = remoteTarget.split('\t');
    ensure(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(head) && ref === `refs/heads/${target}`, 'Cannot pin the remote release branch');
    const tracking = `refs/remotes/${remote}/${target}`;
    await git(repository.path, ['fetch', '--no-tags', remote, `refs/heads/${target}:${tracking}`]);
    ensure(await git(repository.path, ['rev-parse', tracking]) === head, 'Release target changed during preparation; retry before creating the topic');
    const worktree = resolve(options.worktree);
    await git(repository.path, ['worktree', 'add', '-b', options.feature, worktree, head]);
    cwd = await realpath(worktree);
    context = await resolveWorkflowContext({ cwd });
    repository = context.repositories[0];
  } else ensure(!options.feature || options.feature === context.featureId, '--feature must name this worktree, or supply --worktree for a new workspace');
  const branch = await git(repository.path, ['symbolic-ref', '--short', 'HEAD']);
  ensure(branch === context.featureId && branch !== (repository.releaseBranch ?? repository.integrationBranch)
    && !/^development(?:-|$)/u.test(branch), 'Use a named feature branch or --worktree <path> --feature <topic>');
  let state = await executeProtocolRequest({ cwd, operation: 'status', input: {} });
  ensure(state.ok, state.error?.message ?? 'Cannot inspect workflow');
  if (!state.data.current) {
    ensure(state.data.mode === 'current-entry' && !state.data.runStore?.directory, 'Existing workflow history requires deliberate resumption; preparation will not replace it');
    const started = await executeProtocolRequest({ cwd, operation: 'run.start', input: { implementers: ['interactive-issue-preparation'] } });
    ensure(started.ok, started.error?.message ?? 'Cannot start the supervised preparation run');
    context = await resolveWorkflowContext({ cwd });
    state = await executeProtocolRequest({ cwd, operation: 'status', input: {} });
  }
  ensure(state.ok && state.data.current && state.data.dials.autonomy === 'supervised' && state.data.dials.rigor === 'full'
    && ['DESIGNING', 'SPECIFYING', 'PLANNING', 'IMPLEMENTING'].includes(state.data.current.phase)
    && !state.data.current.candidate, 'Preparation requires the supervised planning workflow, before implementation candidates');
  ensure(context.mode === 'configured' && await realpath(context.featureHome) === context.featureHome, 'Preparation requires the canonical configured feature folder');
  const path = join(context.featureHome, 'issue-preparation.json');
  const bytes = Buffer.from(JSON.stringify(issue, null, 2) + '\n');
  try {
    const file = await open(path, 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // #254: resuming keeps the recorded snapshot while the issue's content is
    // unchanged; a moved updatedAt alone (for example from comments) is not
    // another snapshot. The record is never rewritten.
    const info = await lstat(path);
    ensure(info.isFile() && !info.isSymbolicLink(), 'Existing preparation links another issue snapshot; do not overwrite approved requirements');
    let recorded = null;
    try { recorded = JSON.parse(await readFile(path, 'utf8')); } catch { recorded = null; }
    ensure(sameIssueContent(recorded, issue), 'Existing preparation links another issue snapshot; do not overwrite approved requirements');
    issue = recorded;
  }
  return { status: 'planning', cwd, featureId: context.featureId, issue, runId: state.data.current.runId,
    phase: state.data.current.phase, path,
    next: 'Use the existing supervised design interview and specification validation. Record human approve-design and approve-spec decisions bound to this issue snapshot; plan/issues are optional before dispatch. Commit and push the approved artifacts, then run github prepare --finalize.' };
}

export function githubCommands() {
  const root = new Command('github').description('Prepare and inspect GitHub issues independently of execution backends');
  root.command('prepare').description('Create/resume a supervised issue preparation and inspect its pinned handoff')
    .argument('<issue>', 'Issue number, owner/repository#number, or URL')
    .option('--cwd <path>', 'Repository/worktree directory', process.cwd())
    .option('--worktree <path>', 'Create a separate preparation worktree from the release target')
    .option('--feature <topic>', 'Named feature branch for a new worktree')
    .option('--finalize', 'Inspect the actual approved, committed and remotely accessible preparation')
    .option('--json', 'Print the structured preparation record')
    .action(async (reference, options) => {
      const result = await prepare(reference, options);
      if (options.json || options.finalize) console.log(JSON.stringify(result, null, 2));
      else console.log(`${result.featureId} (${result.runId}): ${result.phase}\n${result.path}\n${result.next}`);
    });
  return root;
}
