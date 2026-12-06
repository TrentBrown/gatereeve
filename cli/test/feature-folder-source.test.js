import './helpers/private-scratch.js';
// Feature-folder deliverables are application source (issue #236; spec AC6,
// rubric R6). In the current feature's own folder only the workflow's own
// Markdown records are reserved; another feature's folder stays history.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { git, sourceCandidate, checkSource, contentIdentity, excluded } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { sourcePreparation, ensurePins } from '../../plugin-src/shared/resources/protocol/current/source-retention.js';
import { CurrentCore } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { resolveWorkflowContext } from '../../plugin-src/shared/resources/protocol/context.js';
import { evaluator } from './helpers/lightweight-fixture.js';
import { selection, pairedAdapters } from './helpers/paired-review-fixture.js';

const HOME = 'docs/issues/feature';
const SPEC = '# Spec\n\n## Failure model\n\nOne local writer; others are refused with an error.\n\n## Acceptance Criteria\n- **AC1.** Publish the report.\n\n## Rubric\n| # | Criterion | Pass | Fail | Evidence |\n|---|---|---|---|---|\n| R1 | AC1 | report present | missing | review |\n\n## Changes\n';

// One repository whose own feature folder holds the planning records.
async function inRepoFixture(t) {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'gatereeve-feature-folder-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await git(repo, ['init', '-b', 'feature']);
  await git(repo, ['config', 'user.name', 'Fixture']); await git(repo, ['config', 'user.email', 'fixture@example.test']);
  await git(repo, ['config', 'commit.gpgsign', 'false']);
  await writeFile(join(repo, 'app.js'), 'export const answer = 42;\n');
  await git(repo, ['add', 'app.js']); await git(repo, ['commit', '-m', 'fixture']);
  await writeFile(join(repo, '.agentic-workflow.json'), JSON.stringify({ schemaVersion: 1, featureId: 'feature', repositories: { app: { path: '.', integrationBranch: 'main' } } }));
  await mkdir(join(repo, HOME), { recursive: true });
  for (const [name, body] of Object.entries({ 'interview.md': '# Interview\nSettled.\n', 'design.md': '# Design\nApproved fixture.\n', 'spec.md': SPEC,
    'plan.md': '# Plan\n', 'issues.md': '# Issues\n', 'tracker.md': '# Tracker\n', 'scratchpad.md': '# No pending decisions\n', 'decisions.md': '# Decisions\nNo changes.\n' })) await writeFile(join(repo, HOME, name), body);
  const context = await resolveWorkflowContext({ cwd: repo });
  const core = await CurrentCore.at(context);
  const f = { repo, context, core, request: (operation, input = {}, operationId) => core.execute({ operation, input, operationId }) };
  return f;
}
async function put(f, files) {
  for (const [path, body] of Object.entries(files)) { await mkdir(dirname(join(f.repo, path)), { recursive: true }); await writeFile(join(f.repo, path), body); }
}
async function commit(f, label = 'change') {
  await git(f.repo, ['add', '-A', '--', '.', ':!.agentic-workflow.json']); await git(f.repo, ['commit', '-q', '--allow-empty', '-m', label]);
  return (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
}
async function capture(f, run, head) {
  const input = { repositories: [{ alias: 'app', base: head, head }], scope: 'SLICE', criteria: ['R1'] };
  const pins = await sourcePreparation(f.core.store, f.context, input, run, { id: run, hash: head });
  await ensurePins(f.context, pins);
  return (await sourceCandidate(f.core.store, f.context, input, {}, pins)).value;
}

test('R6: the current feature folder\'s non-record Markdown is source; records, artifact areas and other features stay reserved', async t => {
  const f = await inRepoFixture(t);
  const source = [`${HOME}/report.md`, `${HOME}/verification-load.md`, `${HOME}/notes/analysis.md`];
  const reserved = [`${HOME}/brief.md`, `${HOME}/follow-ups.md`, `${HOME}/pattern-status.md`, `${HOME}/learning-recommendations.md`,
    `${HOME}/completion-report.md`, `${HOME}/code-review.md`, `${HOME}/judge.md`, `${HOME}/.gatereeve-current/note.md`,
    `${HOME}/evidence/capture.md`, `${HOME}/pr-3/code-review.md`, `${HOME}/verification/log.md`, 'docs/issues/other/report.md', 'docs/issues/other/notes/x.md'];
  await put(f, Object.fromEntries([...source, ...reserved].map(path => [path, `# ${path}\n`])));
  const head = await commit(f, 'records and deliverables');
  const candidate = await capture(f, 'classification', head);
  const paths = candidate.repositories[0].files.map(file => file.path);
  for (const path of source) assert.ok(paths.includes(path), `${path} is reviewed source`);
  for (const path of reserved) assert.ok(!paths.includes(path), `${path} stays a reserved record`);
  for (const name of ['interview.md', 'design.md', 'spec.md', 'plan.md', 'issues.md', 'tracker.md', 'scratchpad.md', 'decisions.md'])
    assert.equal(excluded(`${HOME}/${name}`, HOME), true, name);
  // Without a feature folder inside the repository nothing changes: every docs/issues Markdown is history.
  assert.equal(excluded(`${HOME}/report.md`, null), true);
  await checkSource(f.core.store, f.context, candidate);
});

test('R6: an uncommitted deliverable makes the source dirty, and the refusal names it and the remedy', async t => {
  const f = await inRepoFixture(t);
  await put(f, { [`${HOME}/report.md`]: '# Report\nDraft.\n' });
  const head = (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
  await assert.rejects(capture(f, 'dirty', head),
    new RegExp(`Application source is dirty: app \\(${HOME}/report\\.md\\)\\. A Markdown file in the feature folder that is not a workflow record is a deliverable and part of the reviewed source: commit it, or move it out of the feature folder`, 'u'));
  // A staged rename of a committed deliverable into a reserved name names the deliverable too.
  await rm(join(f.repo, HOME, 'report.md'));
  await put(f, { [`${HOME}/analysis.md`]: '# Analysis\nCommitted deliverable.\n' });
  const renamed = await commit(f, 'deliverable');
  await git(f.repo, ['mv', `${HOME}/analysis.md`, `${HOME}/verification.md`]);
  await assert.rejects(capture(f, 'renamed', renamed),
    new RegExp(`Renamed application source is dirty: app \\(${HOME}/analysis\\.md\\)\\. A Markdown file in the feature folder .*commit it, or move it out of the feature folder`, 'u'));
  await git(f.repo, ['mv', `${HOME}/verification.md`, `${HOME}/analysis.md`]);
  // An uncommitted workflow record stays bookkeeping, not dirty source.
  await put(f, { [`${HOME}/tracker.md`]: '# Tracker\n', [`${HOME}/follow-ups.md`]: '# Follow-ups\n' });
  await capture(f, 'clean', renamed);
});

test('R6: a candidate recorded under the earlier classification is refused; a fresh candidate of the same commit passes', async t => {
  const f = await inRepoFixture(t);
  await put(f, { [`${HOME}/report.md`]: '# Report\nv1\n' });
  const head = await commit(f, 'report');
  const fresh = await capture(f, 'fresh', head);
  // The earlier classification left the deliverable out of the pinned manifest.
  const earlier = structuredClone(fresh);
  earlier.repositories[0].files = earlier.repositories[0].files.filter(file => file.path !== `${HOME}/report.md`);
  await assert.rejects(checkSource(f.core.store, f.context, earlier), /Pinned source manifest or classification changed/u);
  await checkSource(f.core.store, f.context, fresh);
  assert.notEqual(contentIdentity(earlier), contentIdentity(fresh));
});

test('R6: candidates differing only in a deliverable have different revisions, do not reuse Verification, and count separate rounds', async t => {
  const f = await inRepoFixture(t);
  const authority = { kind: 'human-confirmed', instruction: 'Approve the fixture', context: 'Disposable feature-folder test' };
  await f.request('run.start', { runId: 'feature-folder', implementers: ['fixture'], sliceDelivery: 'hosted' }, 'start');
  await f.request('human.decide', { kind: 'approve-design', subject: (await f.core.store.capture('design.md')).hash, authority, reason: 'Fixture', consequences: 'Validate' }, 'design');
  await f.request('spec.validate', {}, 'spec');
  await f.request('human.decide', { kind: 'authorize-implementation', subject: (await f.core.commitments()).subject, authority, reason: 'Fixture', consequences: 'Implement' }, 'implement');
  const base = (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
  const verify = operationId => f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'Fixture has no hosted CI', scope: 'The report' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Fixture verification' }] } }, operationId);
  evaluator(f);
  const revisions = [];
  for (const version of ['v1', 'v2']) {
    await put(f, { [`${HOME}/report.md`]: `# Report\n${version}\n` });
    const head = await commit(f, version);
    await f.request('candidate.prepare', { repositories: [{ alias: 'app', base, head }], scope: 'SLICE', criteria: ['R1'] }, `candidate-${version}`);
    const { state } = await f.core.state();
    const candidate = await f.core.store.json(state.candidate);
    assert.ok(candidate.repositories[0].files.some(file => file.path === `${HOME}/report.md`), 'the deliverable is in the reviewed candidate');
    revisions.push(contentIdentity(candidate));
    const verified = await verify(`verify-${version}`);
    assert.notEqual(verified.reused, true, `${version} Verification ran on its own tree`);
    if (version === 'v1') await f.request('review.select', selection(), 'select');
    pairedAdapters(f);
    await f.request('review.execute', {}, `review-${version}`);
  }
  assert.notEqual(revisions[0], revisions[1]);
  const { state } = await f.core.state();
  assert.deepEqual(state.reviewScopes.slice.revisions.map(row => [row.round, row.revision]), [[1, revisions[0]], [2, revisions[1]]]);
});
