import { mkdtempSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executePluginRequest } from '../../../plugin-src/shared/resources/protocol/plugin-adapter.js';
import { git } from '../../../plugin-src/shared/resources/protocol/current/evidence.js';
import { CurrentCore } from '../../../plugin-src/shared/resources/protocol/current/core.js';
import { resolveWorkflowContext } from '../../../plugin-src/shared/resources/protocol/context.js';

// Desktop tests use this fixture without the CLI's private-scratch helper, so
// make sure no fixture ever resolves the real per-user run-store root (#173).
if (!process.env.GATEREEVE_RUN_STORE_ROOT) process.env.GATEREEVE_RUN_STORE_ROOT = join(mkdtempSync(join(tmpdir(), 'gatereeve-run-stores-')), 'run-stores');

export async function currentFixture(t, { releaseBranch = null } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'gatereeve-current-surface-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, 'app'); const home = join(root, 'docs/issues/feature');
  await mkdir(repo, { recursive: true }); await mkdir(home, { recursive: true });
  // The branch names the configured feature (WORKSPACE-CONTEXT.md: the first
  // delivery branch may use the exact feature ID), so run.start uses the
  // configuration unchanged rather than refusing another feature's (spec AC6).
  await git(repo, ['init', '-b', 'feature']);
  await git(repo, ['config', 'user.name', 'Fixture']); await git(repo, ['config', 'user.email', 'fixture@example.test']);
  await git(repo, ['config', 'commit.gpgsign', 'false']);
  await writeFile(join(repo, 'app.js'), 'export const answer = 42;\n');
  await git(repo, ['add', 'app.js']); await git(repo, ['commit', '-m', 'fixture']);
  await writeFile(join(root, '.agentic-workflow.json'), JSON.stringify({ schemaVersion: 1, featureId: 'feature', repositories: { app: { path: 'app', integrationBranch: 'main', ...(releaseBranch ? { releaseBranch } : {}) } } }));
  for (const [name, body] of Object.entries({ 'interview.md': '# Interview\nSettled scope.\n', 'design.md': '# Design\nApproved fixture.\n', 'spec.md': '# Spec\n\n## Failure model\n\nOne local writer; others are refused with an error.\n\n## Acceptance Criteria\n- **AC1.** Export answer 42.\n\n## Rubric\n| # | Criterion | Pass | Fail | Evidence |\n|---|---|---|---|---|\n| R1 | AC1 | 42 | other | test |\n\n## Changes\n', 'plan.md': '# Plan\n', 'issues.md': '# Issues\n', 'decisions.md': '# Decisions\nNo changes.\n', 'events.jsonl': 'historical bytes\n' })) await writeFile(join(home, name), body);
  const request = (operation, input = {}, operationId) => executePluginRequest({ operation, input, operationId, cwd: repo });
  const context = await resolveWorkflowContext({ cwd: repo });
  // `reopen` resolves the run store again, as a new operation does (issue #173).
  const holder = { core: await CurrentCore.at(context) };
  return { root: context.workspaceRoot, repo: context.repositories[0].path, home: context.featureHome, request, context,
    get core() { return holder.core; }, set core(value) { holder.core = value; },
    async reopen() { holder.core = await CurrentCore.at(await resolveWorkflowContext({ cwd: repo })); return holder.core; } };
}
