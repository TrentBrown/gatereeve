import './helpers/private-scratch.js';
// CLI forwarding for tb-lifecycle-gaps (R1: reconcile-merge, issue #199; R4:
// abandon-job authority, issue #198). Each refusal comes from the operation
// itself, which shows the CLI sent the documented inputs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { currentFixture } from './helpers/current-fixture.js';
import { establishCurrentRun } from './helpers/established-current-run.js';

const exec = promisify(execFile);
const cliPath = resolve(import.meta.dirname, '../bin/workflow.js');
async function cli(f, ...args) {
  try { return JSON.parse((await exec(process.execPath, [cliPath, ...args, '--cwd', f.repo, '--json'])).stdout); }
  catch (error) { if (error.stdout) return JSON.parse(error.stdout); throw error; }
}

test('R1: reconcile-merge sends integration.reconcile with the repository, number and reason', async t => {
  const f = await currentFixture(t);
  await establishCurrentRun(f.core);
  const unknown = await cli(f, 'reconcile-merge', '--number', '7', '--source-repository', 'nope', '--reason', 'Merged on GitHub');
  assert.equal(unknown.ok, false);
  assert.match(unknown.error.message, /Repository nope is not configured/u);
  const zero = await cli(f, 'reconcile-merge', '--number', '0', '--source-repository', 'app', '--reason', 'Merged on GitHub');
  assert.match(zero.error.message, /needs the merged PR number/u);
  // The operation got past its input checks for a valid request (this fixture has no GitHub remote).
  const valid = await cli(f, 'reconcile-merge', '--number', '7', '--source-repository', 'app', '--reason', 'Merged on GitHub');
  assert.match(valid.error.message, /GitHub remote/u);
  await assert.rejects(exec(process.execPath, [cliPath, 'reconcile-merge', '--number', '7', '--source-repository', 'app', '--cwd', f.repo]), /required option '--reason <text>'/u);
});

test('R4: abandon-job builds human-confirmed authority from --instruction and --instruction-context', async t => {
  const f = await currentFixture(t);
  await establishCurrentRun(f.core);
  const jobId = '2'.repeat(64);
  const { state } = await f.core.state();
  await f.core.append(state, 'JOB_STARTED', { jobId, input: state.candidate, gates: ['verification'] }, { id: `start_${jobId}`, hash: `sha256:${'2'.repeat(64)}` });
  const without = await cli(f, 'abandon-job', '--job', jobId, '--reason', 'Stale');
  assert.match(without.error.message, /predates owner records.*needs an observed human instruction/u);
  // With the authority, the only remaining refusal is the 24-hour age of this fresh job.
  const withAuthority = await cli(f, 'abandon-job', '--job', jobId, '--reason', 'Stale', '--instruction', 'Abandon it', '--instruction-context', 'Left over from the old runner host');
  assert.match(withAuthority.error.message, /can be abandoned 24 hours after that/u);
  const noContext = await cli(f, 'abandon-job', '--job', jobId, '--reason', 'Stale', '--instruction', 'Abandon it');
  assert.match(noContext.error.message, /Instruction context/u);
});
