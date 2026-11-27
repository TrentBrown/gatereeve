import './helpers/private-scratch.js';
// Code-health requirement in the core (feature tb-code-health-step, spec
// AC3-AC5, rubric R5-R8): default-on for runs started under code-health/1,
// the core-built wrapper command, round qualification, scoped waivers, the
// config-approval and opt-out decisions, and CI coverage by a same-tree re-run.
import assert from 'node:assert/strict';
import { delimiter } from 'node:path';
import { test } from 'node:test';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { boundaryReviews } from '../../plugin-src/shared/resources/protocol/current/boundary-review.js';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { CODE_HEALTH_WRAPPER, codeHealthStatus } from '../../plugin-src/shared/resources/protocol/current/code-health.js';
import { withCodeHealth, SUMMARY_START, SUMMARY_END } from '../../plugin-src/shared/resources/protocol/current/publication.js';
import { fixture } from './helpers/lightweight-fixture.js';
import { selection } from './helpers/paired-review-fixture.js';
import { revise, reviewers, focusedCheck, localVerification } from './helpers/round-fixture.js';
import { BASE_CONFIG, fakeTools } from './helpers/code-health-fixture.js';

const human = instruction => ({ kind: 'human-confirmed', instruction, context: 'code-health test' });
const tools = fakeTools();
const SETUP = { '.habit-hooks/config.toml': BASE_CONFIG, '.habit-hooks/gatereeve/config.toml': 'sensors = []\n', 'src/a.js': 'SMELL:oversized-function:eslint:x\n' };
const healthCheck = (extra = {}) => ({ repository: 'app', command: '/bin/false', args: ['--narrow', 'nothing'], purpose: 'code-health', ciCheck: 'test', ...extra });

// The core runs the real wrapper; the fake habit-sensors and habit-mapper are
// found on PATH exactly as installed tools would be.
function withFakeTools(t) {
  const previous = process.env.PATH;
  process.env.PATH = `${tools.directory}${delimiter}${previous}`;
  t.after(() => { process.env.PATH = previous; });
}

async function started(t, options = {}) {
  withFakeTools(t);
  return fixture(t, { codeHealth: true, files: SETUP, ...options });
}

async function round(f, label, files, checks) {
  const head = await revise(f, files, label, checks);
  if (!(await f.core.state()).state.reviewerSelection) await f.request('review.select', selection(), 'select');
  reviewers(f);
  await f.request('review.execute', {}, `round-${label}`);
  const { state } = await f.core.state();
  return { head, pair: await boundaryReviews(f.core, state, await f.core.store.json(state.candidate)) };
}

async function receipts(f) {
  const { state } = await f.core.state();
  for (const ref of [...state.results].reverse()) {
    const report = await f.core.store.json(ref);
    if (report.gate === 'verification' && report.runner) return { report, receipts: (await f.core.store.json(report.runner)).receipts };
  }
  return null;
}

test('a new run requires code health; a run started before the policy does not', async t => {
  withFakeTools(t);
  const f = await fixture(t, { codeHealth: true, files: SETUP });
  const status = await f.request('status');
  assert.equal(status.codeHealth.required, true);
  assert.equal(status.codeHealth.policy, 'code-health/1');
  assert.match(status.codeHealth.optOutSubject, /^sha256:[a-f0-9]{64}$/u);
  assert.ok(status.obligations.some(row => row.id === 'code-health'));
  const legacy = project([{ type: 'STARTED', runId: 'old', hash: 'sha256:' + '0'.repeat(64), recordedAt: '2026-01-01T00:00:00Z',
    payload: { featureId: 'feature', implementers: ['x'], optionalGates: [], dials: {} } }]);
  assert.equal(legacy.codeHealth, null);
  assert.equal(codeHealthStatus(legacy).required, false);
  assert.equal(legacy.optionalGates.includes('code-health'), false);
});

test('run.start refuses an opt-out without a human instruction and code-health as a selectable optional gate', async t => {
  const f = await fixture(t, { codeHealth: true, authorize: false });
  const bad = [
    [{ runId: 'run-two', implementers: ['x'], codeHealth: { optOut: true } }, /Human authority must be an object|observed human instruction/u],
    [{ runId: 'run-two', implementers: ['x'], codeHealth: { optOut: true, authority: { kind: 'autonomous-evaluator', delegation: 'sha256:' + '1'.repeat(64), evaluation: 'sha256:' + '2'.repeat(64) } } }, /observed human instruction/u],
    [{ runId: 'run-two', implementers: ['x'], codeHealth: { optOut: false, authority: human('no') } }, /accepts only/u],
    [{ runId: 'run-two', implementers: ['x'], optionalGates: ['code-health'] }, /on by default/u],
  ];
  for (const [input, message] of bad) await assert.rejects(f.core.execute({ operation: 'run.start', input, operationId: `bad-${JSON.stringify(input).length}` }), message);
});

test('the core builds the wrapper command: agent arguments and ciCheck are ignored', async t => {
  const f = await started(t);
  await revise(f, { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, 'r1', [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  const { report, receipts: rows } = await receipts(f);
  const health = rows.find(row => row.purpose === 'code-health');
  assert.equal(health.command, process.execPath);
  assert.deepEqual(health.args.slice(0, 4), [CODE_HEALTH_WRAPPER, 'run', '--base', f.base]);
  assert.ok(health.args.includes('--json'));
  assert.ok(!health.args.includes('--narrow'));
  assert.equal(health.ciCheck, undefined);
  assert.equal(health.outcome, 'PASS', (await f.core.store.get(health.stdout)).toString());
  assert.equal(report.outcome, 'PASS');
});

test('a round without a PASS code-health receipt is not qualifying, naming code-health', async t => {
  const f = await started(t);
  const missing = await round(f, 'r1', { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' })]);
  assert.equal(missing.pair.outcome, 'UNAVAILABLE');
  assert.ok(missing.pair.members.every(member => /code-health: the consumed Verification has no code-health receipt/u.test(member.qualification)));

  const failing = await round(f, 'r2', { 'src/a.js': 'SMELL:oversized-function:eslint:x\nSMELL:oversized-function:eslint:x\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  const { report, receipts: rows } = await receipts(f);
  assert.equal(rows.find(row => row.purpose === 'code-health').outcome, 'FAIL');
  assert.equal(report.outcome, 'PASS', 'a code-health FAIL does not fail the tests\' Verification');
  assert.ok(failing.pair.members.every(member => /code-health FAIL: src\/a\.js oversized-function 1→2/u.test(member.qualification)));
  const acceptance = await f.request('milestone.check', { name: 'acceptance' });
  const outcome = acceptance.outcomes.find(row => row.id === 'code-health');
  assert.equal(outcome.outcome, 'FAIL');
  assert.ok(acceptance.missing.some(item => item.startsWith('code-health: FAIL')));

  const { state } = await f.core.state();
  await f.request('human.decide', { kind: 'waive', subject: state.candidate.hash, gates: ['code-health'], authority: human('Waive the code-health regression for this candidate.'),
    reason: 'Accepted for this slice', consequences: 'Regression tracked separately' }, 'waive-health');
  const after = await f.core.state();
  const waived = await boundaryReviews(f.core, after.state, await f.core.store.json(after.state.candidate));
  assert.ok(waived.members.every(member => !/code-health/u.test(member.qualification ?? '')), JSON.stringify(waived.members.map(member => member.qualification)));
  const accepted = (await f.request('milestone.check', { name: 'acceptance' })).outcomes.find(row => row.id === 'code-health');
  assert.equal(accepted.outcome, 'FAIL', 'the waiver keeps the original outcome');
  assert.ok(accepted.exception);
});

test('a repository without code-health setup is UNAVAILABLE with the way forward', async t => {
  withFakeTools(t);
  const f = await fixture(t, { codeHealth: true });
  const result = await round(f, 'r1', { 'app.js': 'export const answer = 42;\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  assert.ok(result.pair.members.every(member => /code-health UNAVAILABLE: Code health is not set up/u.test(member.qualification)));
  const rows = (await receipts(f)).receipts;
  const record = JSON.parse((await f.core.store.get(rows.find(row => row.purpose === 'code-health').stdout)).toString());
  assert.match(record.reasons[0].remedy, /code-health init --preset moderate/u);
  assert.match(record.reasons[0].remedy, /opt-out-code-health/u);
});

test('a passing code-health receipt qualifies the round', async t => {
  const f = await started(t);
  const result = await round(f, 'r1', { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  assert.equal(result.pair.outcome, 'PASS', JSON.stringify(result.pair.members.map(member => member.qualification)));
});

test('a governed change passes only after a human approves its exact subject', async t => {
  const f = await started(t);
  await revise(f, { '.habit-hooks/gatereeve.json': '{"governedPaths":["custom/**"]}\n' }, 'r1', [focusedCheck('Unit tests'), healthCheck()]);
  let rows = (await receipts(f)).receipts;
  const record = JSON.parse((await f.core.store.get(rows.find(row => row.purpose === 'code-health').stdout)).toString());
  assert.equal(record.verdict, 'UNAVAILABLE');
  const subject = record.governed.subject;
  for (const authority of [
    { kind: 'autonomous-evaluator', delegation: 'sha256:' + '1'.repeat(64), evaluation: 'sha256:' + '2'.repeat(64) },
    { kind: 'delegated-evaluator', delegation: 'sha256:' + '1'.repeat(64), evaluation: 'sha256:' + '2'.repeat(64) },
  ]) {
    await assert.rejects(f.request('human.decide', { kind: 'approve-code-health-config', subject, authority, reason: 'x', consequences: 'y' }, `refused-${authority.kind}`));
  }
  await f.request('human.decide', { kind: 'approve-code-health-config', subject, authority: human('Approve this governed-path setting.'), reason: 'Extra governed path', consequences: 'Wrapper accepts the change' }, 'approve-config');
  assert.deepEqual((await f.request('status')).codeHealth.approvals, [subject]);
  await localVerification(f, 'verify-approved', [focusedCheck('Unit tests'), healthCheck()]);
  rows = (await receipts(f)).receipts;
  const health = rows.find(row => row.purpose === 'code-health');
  assert.ok(health.args.includes(subject));
  assert.equal(health.outcome, 'PASS', (await f.core.store.get(health.stdout)).toString());
});

test('a human opt-out removes the requirement and is shown; other authority is refused', async t => {
  const f = await started(t);
  const status = await f.request('status');
  const decision = authority => ({ kind: 'opt-out-code-health', subject: status.codeHealth.optOutSubject, authority, reason: 'Not for this run', consequences: 'No code-health receipt' });
  await assert.rejects(f.request('human.decide', decision({ kind: 'autonomous-evaluator', delegation: 'sha256:' + '1'.repeat(64), evaluation: 'sha256:' + '2'.repeat(64) }), 'agent-opt-out'));
  await assert.rejects(f.request('human.decide', { ...decision(human('Opt out.')), subject: 'sha256:' + '3'.repeat(64) }, 'wrong-subject'), /Opt-out subject must be/u);
  await f.request('human.decide', decision(human('Opt this run out of the code-health check.')), 'opt-out');
  const after = await f.request('status');
  assert.equal(after.codeHealth.required, false);
  assert.equal(after.codeHealth.optOut.authority.instruction, 'Opt this run out of the code-health check.');
  assert.ok(!after.obligations.some(row => row.id === 'code-health'));
  const result = await round(f, 'r1', { 'src/a.js': 'SMELL:oversized-function:eslint:x\nSMELL:oversized-function:eslint:x\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' })]);
  assert.equal(result.pair.outcome, 'PASS', 'an opted-out run needs no code-health receipt');
  const section = withCodeHealth(`${SUMMARY_START}\n- x\n${SUMMARY_END}`, after.codeHealth);
  assert.match(section, /Code health:\*\* opted out for this run by a human decision \(decision\) — human instruction: "Opt this run out of the code-health check\."/u);
  await assert.rejects(f.request('human.decide', decision(human('Again.')), 'opt-out-again'), /already opted out/u);
});

test('a workspace setting cannot switch the check off', async t => {
  withFakeTools(t);
  const f = await fixture(t, { codeHealth: true, files: SETUP });
  f.core.sourceContext.repositories[0].codeHealth = false;
  f.core.sourceContext.repositories[0].codeHealthOptOut = true;
  assert.equal((await f.request('status')).codeHealth.required, true);
});

test('a consumed code-health receipt is covered by a same-tree re-run in the final Verification', async t => {
  const f = await started(t);
  const { head } = await round(f, 'r1', { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  const treeId = (await git(f.repo, ['rev-parse', `${head}^{tree}`])).trim();
  f.core.runtime.fetchValidationRun = async () => ({ head_sha: head, status: 'completed', head_commit: { id: head, tree_id: treeId },
    jobs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', started_at: '2026-11-24T00:00:00Z', completed_at: '2026-11-24T00:01:00Z', html_url: 'https://github.com/fixture/project/actions/runs/7/job/1' }] });
  const ci = checks => f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'ci', runs: [{ alias: 'app', repository: 'fixture/project', run: 7, attempt: 1, requiredChecks: ['test'] }] }, checks } }, `ci-${checks.length}`);
  await ci([]);
  let acceptance = await f.request('milestone.check', { name: 'acceptance' });
  assert.match(acceptance.missing.join('\n'), /code-health .* is not covered/u);
  await ci([healthCheck()]);
  acceptance = await f.request('milestone.check', { name: 'acceptance' });
  const verification = acceptance.outcomes.find(row => row.id === 'verification');
  assert.equal(verification.ciQualification.outcome, 'PASS', verification.ciQualification.reason);
  assert.ok(verification.ciQualification.covered.some(row => row.by === 'same-tree-receipt'));
  assert.equal(acceptance.outcomes.find(row => row.id === 'code-health').outcome, 'PASS');
});

test.after(async () => { const { rmSync } = await import('node:fs'); rmSync(tools.directory, { recursive: true, force: true }); });
