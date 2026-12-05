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
import { CODE_HEALTH_WRAPPER, codeHealthStatus, consumedCodeHealth, isWrapperReceipt } from '../../plugin-src/shared/resources/protocol/current/code-health.js';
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

test('local slice delivery retains default-on code health and refuses missing proof without hosted CI', async t => {
  const f = await started(t, { sliceDelivery: 'local', integration: 'topic' });
  const missing = await round(f, 'local-missing', { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, [focusedCheck('Unit tests')]);
  assert.equal(missing.pair.outcome, 'UNAVAILABLE');
  await f.request('candidate.ready', {});
  const blocked = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.missing.some(item => /code-health/u.test(item)));
  await localVerification(f, 'verify-local-health', [focusedCheck('Unit tests'), healthCheck()]);
  await f.request('review.execute', {}, 'round-local-health');
  const accepted = await f.request('milestone.check', { name: 'acceptance' });
  assert.equal(accepted.allowed, true, accepted.missing.join('; '));
  assert.equal(accepted.outcomes.find(row => row.id === 'code-health').outcome, 'PASS');
  const { state } = await f.core.state();
  await f.request('human.decide', { kind: 'accept', subject: state.candidate.hash,
    authority: human('Accept verified fixture checkpoint'), reason: 'Fixture', consequences: 'Local checkpoint only' });
  const integrated = await f.request('slice.integrate', { candidate: state.candidate.hash });
  assert.equal(integrated.event.type, 'LOCAL_SLICE_INTEGRATED');
  const proof = await f.core.store.json(integrated.event.payload.receipt);
  assert.equal(proof.outcomes.find(row => row.id === 'code-health').outcome, 'PASS');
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

test('every candidate repository needs its own passing code-health receipt (S3-1)', async () => {
  const objects = new Map();
  const put = value => { const hash = `sha256:${String(objects.size).padStart(64, '0')}`; objects.set(hash, value); return { hash }; };
  const verdict = outcome => put(Buffer.from(JSON.stringify({ verdict: outcome, reasons: outcome === 'PASS' ? [] : [{ message: 'regressed' }] })));
  const receipt = (repository, outcome) => ({ repository, purpose: 'code-health', outcome: outcome === 'PASS' ? 'PASS' : 'FAIL', stdout: verdict(outcome) });
  const store = { json: async ref => objects.get(ref.hash), get: async ref => objects.get(ref.hash) };
  const verification = rows => put({ gate: 'verification', runner: put({ receipts: rows }) });
  const mixed = await consumedCodeHealth(store, [verification([receipt('app', 'PASS'), receipt('other', 'FAIL')])], ['app', 'other']);
  assert.equal(mixed.outcome, 'FAIL', 'one repository\'s PASS never hides another\'s FAIL');
  assert.match(mixed.summary, /^other: code-health FAIL/u);
  const absent = await consumedCodeHealth(store, [verification([receipt('app', 'PASS')])], ['app', 'other']);
  assert.equal(absent.outcome, 'UNAVAILABLE');
  assert.match(absent.summary, /no code-health receipt for repository other/u);
  const both = await consumedCodeHealth(store, [verification([receipt('app', 'PASS'), receipt('other', 'PASS')])], ['app', 'other']);
  assert.equal(both.outcome, 'PASS');
  assert.deepEqual(both.repositories, [{ alias: 'app', outcome: 'PASS' }, { alias: 'other', outcome: 'PASS' }]);
});

test('a code-health receipt is recognized from any installation of the wrapper (S3-3)', () => {
  const receipt = path => ({ purpose: 'code-health', args: [path, 'run', '--base', 'x', '--json'] });
  assert.equal(isWrapperReceipt(receipt(CODE_HEALTH_WRAPPER)), true);
  assert.equal(isWrapperReceipt(receipt('/Applications/GateReeve.app/Contents/Resources/code-health/cli.js')), true, 'the desktop copy');
  assert.equal(isWrapperReceipt(receipt('C:\\Program Files\\GateReeve\\resources\\code-health\\cli.js')), true);
  assert.equal(isWrapperReceipt(receipt('/tmp/other/cli.js')), false);
  assert.equal(isWrapperReceipt({ ...receipt(CODE_HEALTH_WRAPPER), purpose: 'Unit tests' }), false);
  assert.equal(isWrapperReceipt({ purpose: 'code-health', args: [CODE_HEALTH_WRAPPER, 'init'] }), false);
});

test('the code-health waiver that qualified a round also excuses its CI coverage (S3-2, AC5)', async t => {
  const f = await started(t);
  const { head } = await round(f, 'r1', { 'src/a.js': 'SMELL:oversized-function:eslint:x\nSMELL:oversized-function:eslint:x\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  const { state } = await f.core.state();
  await f.request('human.decide', { kind: 'waive', subject: state.candidate.hash, gates: ['code-health'], authority: human('Waive the code-health regression for this candidate.'),
    reason: 'Accepted for this slice', consequences: 'Regression tracked separately' }, 'waive-health');
  const treeId = (await git(f.repo, ['rev-parse', `${head}^{tree}`])).trim();
  f.core.runtime.fetchValidationRun = async () => ({ head_sha: head, status: 'completed', head_commit: { id: head, tree_id: treeId },
    jobs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', started_at: '2026-11-24T00:00:00Z', completed_at: '2026-11-24T00:01:00Z', html_url: 'https://github.com/fixture/project/actions/runs/7/job/1' }] });
  await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'ci', runs: [{ alias: 'app', repository: 'fixture/project', run: 7, attempt: 1, requiredChecks: ['test'] }] }, checks: [] } }, 'ci-waived');
  const acceptance = await f.request('milestone.check', { name: 'acceptance' });
  const verification = acceptance.outcomes.find(row => row.id === 'verification');
  assert.equal(verification.ciQualification.outcome, 'PASS', verification.ciQualification.reason);
  assert.ok(verification.ciQualification.covered.some(row => row.by === 'code-health-waiver'));
  assert.ok(!acceptance.missing.some(item => /not covered/u.test(item)), acceptance.missing.join('\n'));
});

test('opting the run out after a failing round leaves no code-health coverage to owe in CI (S3R3-OPT-1)', async t => {
  const f = await started(t);
  const { head } = await round(f, 'r1', { 'src/a.js': 'SMELL:oversized-function:eslint:x\nSMELL:oversized-function:eslint:x\n' }, [focusedCheck('Unit tests', { ciCheck: 'test' }), healthCheck()]);
  const status = await f.request('status');
  await f.request('human.decide', { kind: 'opt-out-code-health', subject: status.codeHealth.optOutSubject, authority: human('Turn the code-health check off for this run.'),
    reason: 'Project not ready for code health', consequences: 'No code-health check for the rest of the run' }, 'opt-out');
  const treeId = (await git(f.repo, ['rev-parse', `${head}^{tree}`])).trim();
  f.core.runtime.fetchValidationRun = async () => ({ head_sha: head, status: 'completed', head_commit: { id: head, tree_id: treeId },
    jobs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', started_at: '2026-11-24T00:00:00Z', completed_at: '2026-11-24T00:01:00Z', html_url: 'https://github.com/fixture/project/actions/runs/7/job/1' }] });
  await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'ci', runs: [{ alias: 'app', repository: 'fixture/project', run: 7, attempt: 1, requiredChecks: ['test'] }] }, checks: [] } }, 'ci-opted-out');
  const acceptance = await f.request('milestone.check', { name: 'acceptance' });
  const verification = acceptance.outcomes.find(row => row.id === 'verification');
  assert.equal(verification.ciQualification.outcome, 'PASS', verification.ciQualification.reason);
  assert.ok(verification.ciQualification.covered.some(row => row.by === 'code-health-opt-out'));
  assert.ok(!acceptance.missing.some(item => /not covered/u.test(item)), acceptance.missing.join('\n'));
});

test('an approval-bound code-health command leaves no obligation for later candidates (CH-S3R1-02)', async t => {
  const f = await started(t);
  await revise(f, { '.habit-hooks/gatereeve.json': '{"governedPaths":["custom/**"]}\n' }, 'r1', [focusedCheck('Unit tests'), healthCheck()]);
  const record = JSON.parse((await f.core.store.get((await receipts(f)).receipts.find(row => row.purpose === 'code-health').stdout)).toString());
  await f.request('human.decide', { kind: 'approve-code-health-config', subject: record.governed.subject, authority: human('Approve this governed-path setting.'), reason: 'Extra governed path', consequences: 'Wrapper accepts the change' }, 'approve-config');
  await revise(f, { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, 'r2', [focusedCheck('Unit tests'), healthCheck()]);
  const { state } = await f.core.state();
  await f.core.verificationCoverage(await f.core.store.json(state.candidate), state, new Map());
});

test('a Verification whose code-health receipt did not pass is never reused (CH-S3R1-03)', async t => {
  const f = await fixture(t, { codeHealth: true, files: SETUP });
  const previous = process.env.PATH;
  process.env.PATH = '/usr/bin:/bin';
  t.after(() => { process.env.PATH = previous; });
  await revise(f, { 'src/a.js': 'SMELL:oversized-function:eslint:x\n// touched\n' }, 'r1', [focusedCheck('Unit tests'), healthCheck()]);
  const first = (await receipts(f)).receipts.find(row => row.purpose === 'code-health');
  assert.equal(JSON.parse((await f.core.store.get(first.stdout)).toString()).verdict, 'UNAVAILABLE');
  process.env.PATH = `${tools.directory}${delimiter}${previous}`;
  const again = await localVerification(f, 'verify-after-install', [focusedCheck('Unit tests'), healthCheck()]);
  assert.notEqual(again.reused, true, 'installing the tools re-runs the check');
  const second = (await receipts(f)).receipts.find(row => row.purpose === 'code-health');
  assert.equal(JSON.parse((await f.core.store.get(second.stdout)).toString()).verdict, 'PASS');
});

test.after(async () => { const { rmSync } = await import('node:fs'); rmSync(tools.directory, { recursive: true, force: true }); });

test('Warren final CI retains the exact independently reviewed code-health receipt without host execution', async t => {
  const {candidate:prepare}=await import('./helpers/lightweight-fixture.js');
  const {WARREN_FINAL_SOURCE}=await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  const {identity}=await import('../../plugin-src/shared/resources/protocol/current/contracts.js');
  const {retainedWarrenCodeHealth}=await import('../../plugin-src/shared/resources/protocol/current/warren-host-receipts.js');
  const {frozenWarrenRunnerProofs,warrenFinalVerificationOperation}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const f=await started(t,{canonicalRemote:true});
  const {join:fixtureJoin}=await import('node:path');
  await git(f.repo,['config',`url.${fixtureJoin(f.root,'host.git')}.insteadOf`,'https://github.com/fixture/project.git']);
  const head=await revise(f,{'src/a.js':'SMELL:oversized-function:eslint:x\n// touched\n'},'managed-health',[focusedCheck('Unit tests',{ciCheck:'test'}),healthCheck()]);
  await prepare(f,'FEATURE',head,'feature-health');
  await localVerification(f,'feature-health-checks',[focusedCheck('Unit tests',{ciCheck:'test'}),healthCheck()]);
  await f.request('review.select',selection(),'select-health');reviewers(f);
  await f.request('review.execute',{},'review-health');
  const {state}=await f.core.state(),candidate=await f.core.store.json(state.candidate);
  const pair=await boundaryReviews(f.core,state,candidate);
  assert.equal(pair.outcome,'PASS');
  const reviews=pair.members.map(m=>m.ref);
  const reviewInput=await f.core.store.json((await f.core.store.json(reviews[0])).input);
  const verification=reviewInput.consumed[0];
  const handoff={outcomes:[
    {id:'verification',outcome:'PASS',satisfied:true,result:verification},
    {id:'code-health',required:true,outcome:'PASS',satisfied:true,result:verification},
    {id:'review',outcome:'PASS',satisfied:true,reviews}
  ]};
  const retained=await retainedWarrenCodeHealth(f.core.store,handoff,state,candidate);
  assert.equal(retained.verification.hash,verification.hash);
  assert.equal(retained.receipts[0].head,head);
  await assert.rejects(retainedWarrenCodeHealth(f.core.store,handoff,state,{...candidate,repositories:[{...candidate.repositories[0],head:'f'.repeat(40)}]}),/exact delivered candidate/);
  await assert.rejects(retainedWarrenCodeHealth(f.core.store,handoff,{...state,codeHealth:{...state.codeHealth,approvals:['sha256:'+'a'.repeat(64)]}},candidate),/candidate and approvals/);
  const badHandoff={outcomes:handoff.outcomes.map(r=>r.id==='code-health'?{...r,outcome:'FAIL'}:r)};
  await assert.rejects(retainedWarrenCodeHealth(f.core.store,badHandoff,state,candidate),/passing independently reviewed/);
  // Exercise the actual full hosted inventory path before finalization.
  const {observeWarrenHostedSet}=await import('../../plugin-src/shared/resources/protocol/current/warren-ci-host.js');
  const pr={number:1,head,target:'main',state:'open'},proof={branch:'topic',checkpointId:'checkpoint'};
  const observedJob={id:1,name:'test',status:'completed',conclusion:'success',started_at:'2026-11-24T00:00:00Z',completed_at:'2026-11-24T00:01:00Z',html_url:'https://github.com/fixture/project/actions/runs/7/job/1'};
  const tracker={observeActionsRuns:async()=>[{run:'7',attempt:'1'}],observeCommitChecks:async()=>({checks:[],statuses:[]})};
  const observed=await observeWarrenHostedSet({workflowId:'wf-fixture',tracker,fetchRun:async()=>({id:7,run_attempt:1,head_sha:head,head_branch:'topic',status:'completed',conclusion:'success',jobs:[observedJob]})},
    {observeDelivery:async()=>({admission:{preparation:{repository:'fixture/project'}},store:f.core.store,handoff,candidate,pr,proof,state,lifecycle:{revision:1}})});
  assert.equal(observed.blocker,null);assert.deepEqual(observed.uncovered,[]);assert.deepEqual(observed.retainedCodeHealth,retained);
  // Exercise the real immutable host checkpoint publication seam using a
  // controlled governed-delivery ledger, not a fake runner result.
  const {join}=await import('node:path');
  const {mkdir}=await import('node:fs/promises');
  const {WarrenLifecycle}=await import('../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js');
  const {exportWorkflowCheckpoint,retainWarrenCheckpoint,retainWarrenHostFinalCheckpoint}=await import('../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js');
  const {CurrentStore}=await import('../../plugin-src/shared/resources/protocol/current/store.js');
  const root=join(f.root,'warren-host-checkpoint');await mkdir(root,{mode:0o700});
  const ledger=new WarrenLifecycle(join(root,'ledger'));t.after(()=>ledger.close());
  const opts={runId:state.runId,storeId:f.core.store.resolved.origin.storeId,storeKey:f.core.store.resolved.storeKey};
  const stable={tracker:'github',host:'github.com',repositoryId:'repo-id',issueId:'issue-id',number:1};
  const snapshot={stable,repository:'fixture/project',title:'Fixture',body:null,state:'open',updatedAt:'2026-12-03T00:00:00Z'};
  const prepared={schemaVersion:1,kind:'gatereeve-issue-preparation',featureId:'feature',repository:'fixture/project',
    issue:{schemaVersion:1,stable,snapshot,snapshotId:identity(snapshot)},source:{branch:'feature',target:'main',head:f.base,base:f.base},
    artifacts:Object.fromEntries(['design.md','spec.md','issue-preparation.json'].map(name=>[name,{hash:identity(name),bytes:1,path:name}])),
    authority:{runId:opts.runId,store:{storeId:opts.storeId,storeKey:opts.storeKey},approvals:{design:identity('design'),spec:identity('spec'),validation:{hash:identity('validation')}}}};
  const admission={preparation:{...prepared,preparationId:identity(prepared)},warren:{instanceId:'fixture',projectId:'prj_fixture'},
    package:{version:'0.1.0',digest:identity('package')},mandate:{goal:'Controlled fixture',constraints:[]},authority:human('Fixture only'),continuationAllowance:1};
  const {workflowId}=ledger.registerVerified(admission);
  const seed=await retainWarrenCheckpoint({ledger,root,workflowId,operationId:'seed',checkpoint:await exportWorkflowCheckpoint(f.core.store.area,opts)});
  const writer={runId:'run_fixture',requestId:'dispatch'};
  ledger.reserve(workflowId,'dispatch');ledger.beginDispatch(workflowId,'submit','dispatch');
  ledger.observe(workflowId,'observe','dispatch',{...admission.warren,runId:writer.runId});
  const payload={...handoff,candidate:state.candidate,commit:head};
  const event=(await f.core.append(state,'WARREN_DELIVERY_READY',payload,{id:'fixture-handoff',hash:identity(payload)})).event;
  const locked=await retainWarrenCheckpoint({ledger,root,workflowId,writer,operationId:'handoff',prior:seed.state.checkpoint.checkpointId,
    checkpoint:await exportWorkflowCheckpoint(f.core.store.area,opts)});
  const proofPin={kind:'warren-qualified-local-handoff',schemaVersion:1,workflowId,runId:writer.runId,checkpointId:locked.state.checkpoint.checkpointId,
    eventId:event.hash,candidate:state.candidate,commit:head,branch:'feature',target:f.base,targetBranch:'main'};
  const authorization={commit:head,branch:'feature',openPr:true,expectedRemoteSha:f.base};
  ledger.reserveDelivery(workflowId,'reserve-delivery',writer,proofPin,authorization);
  const now='2026-12-03T00:00:00Z',run={id:writer.runId,projectId:admission.warren.projectId,branch:'feature',deliveryMode:'governed',state:'running',agentEndedAt:null,
    deliveryAuthorization:{...authorization,authorizedAt:now}};
  ledger.acknowledgeDelivery(workflowId,'ack',writer,run);
  ledger.observeDelivery(workflowId,'terminal-delivery',writer.runId,{...run,state:'succeeded',deliveryResult:{outcome:'delivered',branch:'feature',commit:head,tree:'c'.repeat(40),headAtFinalize:head,headMatchesCommit:true,expectedRemoteSha:f.base,at:now}});
  ledger.ended(workflowId,'terminal-execution',writer.runId,'succeeded');
  const cap={repositoryPath:f.repo,originalPath:f.repo,repositoryKey:'github.com/fixture/project',sourceBindings:[],
    candidates:new Set([identity(candidate)]),runnerProofs:await frozenWarrenRunnerProofs(f.core.store,handoff),retainedCodeHealth:retained};
  f.core.runtime[WARREN_FINAL_SOURCE]=cap;
  const treeId=(await git(f.repo,['rev-parse',head+'^{tree}'])).trim();
  const finalInput={gates:['verification'],configuration:{checks:[],validation:{kind:'ci',runs:[{alias:'app',repository:'fixture/project',run:7,attempt:1,requiredChecks:['test']}]}}};
  const baseOp='host-ci-'+identity({head,run:7,attempt:1}).slice(7);
  f.core.runtime.fetchValidationRun=async()=>{throw Error('Transient fixture CI observation unavailable')};
  const interrupted=await f.request('gate.execute',finalInput,baseOp);
  const nonpassing=await f.core.store.json(interrupted.event.payload.results[0]);
  assert.equal(nonpassing.outcome,'UNAVAILABLE');
  const failedCheckpoint=await retainWarrenHostFinalCheckpoint({ledger,root,workflowId,operationId:'host-ci-unavailable',
    prior:proofPin.checkpointId,proof:proofPin,checkpoint:await exportWorkflowCheckpoint(f.core.store.area,opts)});
  const failedStore=new CurrentStore(failedCheckpoint.state.checkpoint.directory,failedCheckpoint.state.checkpoint.directory);
  const retryOp=await warrenFinalVerificationOperation(failedStore,await failedStore.events(opts.runId),baseOp);
  assert.notEqual(retryOp,baseOp);
  f.core.runtime.fetchValidationRun=async()=>({head_sha:head,status:'completed',head_commit:{id:head,tree_id:treeId},
    jobs:[{id:1,name:'test',status:'completed',conclusion:'success',started_at:'2026-11-24T00:00:00Z',completed_at:'2026-11-24T00:01:00Z',html_url:'https://github.com/fixture/project/actions/runs/7/job/1'}]});
  const final=await f.request('gate.execute',finalInput,retryOp);
  const finalRef=final.event.payload.results[0],report=await f.core.store.json(finalRef),runner=await f.core.store.json(report.runner);
  assert.equal(report.outcome,'PASS');assert.deepEqual(runner.receipts,[]);assert.deepEqual(runner.retainedCodeHealth,retained);
  const published=await retainWarrenHostFinalCheckpoint({ledger,root,workflowId,operationId:'host-ci-publish',
    prior:failedCheckpoint.state.checkpoint.checkpointId,proof:proofPin,checkpoint:await exportWorkflowCheckpoint(f.core.store.area,opts)});
  assert.equal(published.state.hostFinalization.commit,head);
  const retainedStore=new CurrentStore(published.state.checkpoint.directory,published.state.checkpoint.directory);
  assert.deepEqual((await retainedStore.json((await retainedStore.json(finalRef)).runner)).retainedCodeHealth,retained);
  assert.equal(await warrenFinalVerificationOperation(retainedStore,await retainedStore.events(opts.runId),baseOp),retryOp);
  assert.equal((await retainedStore.json(interrupted.event.payload.results[0])).outcome,'UNAVAILABLE');
  assert(published.state.checkpoint.histories[opts.runId].length>locked.state.checkpoint.histories[opts.runId].length);
  // The host's review.publish also records REVIEW_PUBLISHED for the exact
  // delivered candidate and commit (issue #220); finalization retains it.
  const publishedState=(await f.core.state()).state;
  await f.core.append(publishedState,'REVIEW_PUBLISHED',{repository:'app',number:12,head,candidate:publishedState.candidate.hash,review:finalRef},
    {id:'host-publication-record',hash:identity({head,review:finalRef})});
  const recorded=await retainWarrenHostFinalCheckpoint({ledger,root,workflowId,operationId:'host-publication',
    prior:published.state.checkpoint.checkpointId,proof:proofPin,checkpoint:await exportWorkflowCheckpoint(f.core.store.area,opts)});
  assert.equal(recorded.state.hostFinalization.commit,head);

  const check=await f.request('milestone.check',{name:'acceptance'});
  const outcome=check.outcomes.find(r=>r.id==='verification');
  assert.equal(outcome.ciQualification?.outcome,'PASS',JSON.stringify(check.missing));
  assert.ok(outcome.ciQualification.covered.some(r=>r.by==='warren-retained-same-tree-receipt'));
  assert.equal(check.outcomes.find(r=>r.id==='code-health').outcome,'PASS');
  // #212 R13: the host execution context changes (PATH) for the same
  // candidate and CI attempt. The retained PASS stops applying; the chooser
  // gives a distinct identity and a fresh qualified Verification passes.
  const {finalVerificationApplies}=await import('../../plugin-src/shared/resources/protocol/current/warren-finalize.js');
  const chooser=async()=>warrenFinalVerificationOperation(f.core.store,await f.core.store.events(opts.runId),baseOp,result=>finalVerificationApplies(f.core,candidate,result));
  assert.equal(await chooser(),retryOp,'Unchanged context replays the retained PASS');
  const originalPath=process.env.PATH;
  t.after(()=>{process.env.PATH=originalPath});
  process.env.PATH=originalPath+':/nonexistent-host-drift';
  const drifted=await f.request('milestone.check',{name:'acceptance'});
  assert.equal(await finalVerificationApplies(f.core,candidate,await f.core.store.json(finalRef)),false,'The retained PASS no longer applies');
  assert.notEqual(drifted.outcomes.find(r=>r.id==='verification').result?.hash,finalRef.hash,'Acceptance no longer selects the drifted host PASS');
  const healOp=await chooser();
  assert.notEqual(healOp,retryOp);assert.notEqual(healOp,baseOp);
  const healed=await f.request('gate.execute',finalInput,healOp);
  const healedRef=healed.event.payload.results[0];
  assert.equal((await f.core.store.json(healedRef)).outcome,'PASS');
  assert.equal(await chooser(),healOp,'The fresh PASS replays while the context holds');
  const afterHeal=await f.request('milestone.check',{name:'acceptance'});
  const healedOutcome=afterHeal.outcomes.find(r=>r.id==='verification');
  assert.equal(healedOutcome.outcome,'PASS',JSON.stringify(afterHeal.missing));
  assert.equal(healedOutcome.result.hash,healedRef.hash,'Acceptance selects the fresh host PASS');
  assert.equal(healedOutcome.ciQualification?.outcome,'PASS',JSON.stringify(afterHeal.missing));
  const results=(await f.core.state()).state.results.map(ref=>ref.hash);
  assert.ok(results.includes(finalRef.hash)&&results.includes(healedRef.hash),'Historical results are kept');
  process.env.PATH=originalPath;
  assert.equal(await chooser(),retryOp,'Back on the original context, the original PASS applies again');
  const current=(await f.core.state()).state;
  f.core.runtime[WARREN_FINAL_SOURCE]={...cap,retainedCodeHealth:{...retained,receipts:[{...retained.receipts[0],head:'f'.repeat(40)}]}};
  await assert.rejects(f.core.currentResult(finalRef,candidate,current),/exact trusted Warren/);
  // Even a wrong trusted fixture result cannot advance the durable ledger:
  // publication recomputes the reference from the frozen original handoff.
  const wrong=await f.request('gate.execute',{gates:['verification'],configuration:{checks:[],validation:{kind:'ci',runs:[{alias:'app',repository:'fixture/project',run:7,attempt:1,requiredChecks:['test']}]}}},'wrong-retained-final');
  assert.equal((await f.core.store.json(wrong.event.payload.results[0])).outcome,'PASS');
  await assert.rejects(retainWarrenHostFinalCheckpoint({ledger,root,workflowId,operationId:'reject-wrong-health',
    prior:recorded.state.checkpoint.checkpointId,proof:proofPin,checkpoint:await exportWorkflowCheckpoint(f.core.store.area,opts)}),/exactly the qualified original code-health reference/);
  assert.equal(ledger.status(workflowId).lifecycle.checkpoint.checkpointId,recorded.state.checkpoint.checkpointId);

});
