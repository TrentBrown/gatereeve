import './helpers/private-scratch.js';
// #214 part 2 (narrowed): complete fresh exact-head Verification covering the
// current scope, with green hosted CI, replaces historical coverage records.
// History stays retained but is not required; a still-applicable failure and
// every non-qualifying final Verification keep blocking.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { fixture, candidate } from './helpers/lightweight-fixture.js';
import { selection } from './helpers/paired-review-fixture.js';
import { reviewers, focusedCheck, localVerification } from './helpers/round-fixture.js';

test('local coverage keeps the failed repository and excludes hosted-only failures without relaxing delivery',async()=>{
  const {CurrentCore}=await import('../../plugin-src/shared/resources/protocol/current/core.js');
  const repositories=[{alias:'app'},{alias:'tools'}];
  const candidate={repositories,criteria:['R1'],authorization:{subject:'s'}};
  const checks=repositories.map(({alias})=>({repository:alias,command:'test',args:[]}));
  const receipts=checks.map(check=>({...check,outcome:'PASS'}));
  const runner={receipts,environmentCheck:'unchanged'};
  const input={candidate,configuration:{checks,validation:{kind:'alternative'}}};
  const result={gate:'verification',outcome:'FAIL',input,runner};
  const core={store:{json:async ref=>ref},currentResult:async ref=>ref};
  const expect=async expected=>{
    const localCoverage={};
    await assert.rejects(CurrentCore.prototype.verificationCoverage.call(core,candidate,{results:[result]},
      new Map(),{localCoverage,supersede:true}),/uncovered prior behavior/);
    assert.deepEqual(localCoverage.repositories,expected);
  };
  receipts[1].outcome='FAIL';
  await expect(['tools']);
  receipts[1].outcome='PASS';
  receipts[0].outcome='FAIL';
  await expect(['app']);
  receipts[0].outcome='PASS';
  await expect(['app','tools']);
  input.configuration.validation.kind='ci';
  runner.hostedFailure=true;
  await expect([]);
});

const KEY = 'GATEREEVE_TEST_SUPERSEDED_HOST';
const WORKFLOW = { '.github/workflows/ci.yml': 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps: [{ run: npm test }]\n' };
const job = (name, conclusion = 'success') => ({ id: name.length, name, status: 'completed', conclusion, started_at: '2026-11-24T00:00:00Z', completed_at: '2026-11-24T00:01:00Z', html_url: `https://github.com/fixture/project/actions/runs/7/job/${name}` });
const tree = async (f, sha) => (await git(f.repo, ['rev-parse', `${sha}^{tree}`])).trim();
const acceptance = f => f.request('milestone.check', { name: 'acceptance' });
const verificationMissing = check => check.missing.filter(item => item.startsWith('verification') || /prior behavior/u.test(item));
// A non-qualifying ci Verification is itself the latest verification result, so
// acceptance already blocks on it before coverage; nothing is superseded.
const legacy = { repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0) // Legacy host-bound check'], purpose: 'Legacy host-bound check' };

// An earlier Verification bound to a declared host input, then the converged
// paired review of the current local Verification. Changing the declared
// input afterwards makes only the earlier Verification inapplicable, like a
// host PATH change after it ran.
async function drifted(t, { reviewedChecks = [focusedCheck('Unit tests', { ciCheck: 'test' })], failing = false, drift = true, reviewedDrift = false, findings = {}, rerun = null } = {}) {
  const previous = process.env[KEY];
  t.after(() => { if (previous === undefined) delete process.env[KEY]; else process.env[KEY] = previous; });
  process.env[KEY] = 'original-host';
  const f = await fixture(t, { rigor: 'light' });
  for (const [path, body] of Object.entries({ 'app.js': 'export const answer = 42;\n', ...WORKFLOW })) {
    await mkdir(dirname(join(f.repo, path)), { recursive: true }); await writeFile(join(f.repo, path), body);
  }
  await git(f.repo, ['add', '-A']); await git(f.repo, ['commit', '-q', '-m', 'local change']);
  const head = (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
  await candidate(f, 'SLICE', head, 'candidate');
  await f.request('gate.execute', { gates: ['dependency-scan'] }, 'dependency-scan');
  await f.request('gate.execute', { gates: ['verification'], configuration: { environment: { inherit: [KEY] }, externalRuntimeInputs: { app: [] },
    validation: { kind: 'alternative', reason: 'Earlier host-bound run', scope: 'Legacy check' }, checks: [legacy] } }, 'verify-legacy');
  if (failing) await f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'alternative', reason: 'Earlier failing run', scope: 'Broken check' },
    checks: [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(1) // Broken check'], purpose: 'Broken check' }] } }, 'verify-broken');
  if (rerun) {
    // The same check identity fails, then passes on a later applicable run.
    const flaky = { repository: 'app', command: process.execPath, args: ['-e', `process.exit(require('node:fs').existsSync(${JSON.stringify(rerun)}) ? 0 : 1) // Flaky check`], purpose: 'Flaky check' };
    await f.request('gate.execute', { gates: ['verification'], configuration: { validation: { kind: 'alternative', reason: 'Earlier failing run', scope: 'Flaky check' }, checks: [flaky] } }, 'verify-flaky-fail');
    await writeFile(rerun, 'fixed\n');
    await f.request('gate.execute', { gates: ['verification'], configuration: { validation: { kind: 'alternative', reason: 'Later passing run', scope: 'Flaky check' }, checks: [flaky] } }, 'verify-flaky-pass');
  }
  if (reviewedDrift) await f.request('gate.execute', { gates: ['verification'], configuration: { environment: { inherit: [KEY] }, externalRuntimeInputs: { app: [] },
    validation: { kind: 'alternative', reason: 'Host-bound round evidence', scope: 'Focused suites', ciRequiredChecks: ['test'] }, checks: reviewedChecks } }, 'verify-reviewed');
  else await localVerification(f, 'verify-reviewed', reviewedChecks);
  await f.request('review.select', selection(), 'select');
  const accept = (verdict, request) => { if (request.input.coverageClaims?.length) verdict.coverageDecisions = request.input.coverageClaims.map(claim => ({ id: claim.id, outcome: 'PASS', evidence: 'Fixture assessment of the replacement' })); };
  reviewers(f, { findings, patch: { codex: accept, 'claude-code': accept } });
  const round = await f.request('review.execute', {}, 'round-1');
  assert.ok(round.event.payload.outcomes.every(row => row.status === 'completed'), JSON.stringify(round.event.payload.outcomes));
  if (drift) process.env[KEY] = 'changed-host';
  return { f, head };
}
const ci = (f, operationId, { head, treeId, jobs = [job('test')], alias = 'app' }) => {
  f.core.runtime.fetchValidationRun = async () => ({ head_sha: head, status: 'completed', head_commit: { id: head, tree_id: treeId }, jobs });
  return f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'ci', runs: [{ alias, repository: 'fixture/project', run: 7, attempt: 1, requiredChecks: ['test'] }] }, checks: [] } }, operationId);
};

test('fresh exact-head CI qualifying the reviewed scope supersedes drifted historical coverage, which stays retained', async t => {
  const { f, head } = await drifted(t);
  const before = await acceptance(f);
  assert.match(verificationMissing(before).join('\n'), /uncovered prior behavior/, 'Without fresh CI the drifted history still blocks');
  assert.equal(before.outcomes.find(row=>row.id==='verification').coverageIncomplete,true);
  const run = await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const check = await acceptance(f);
  assert.deepEqual(verificationMissing(check), [], check.missing.join('; '));
  const verification = check.outcomes.find(row => row.id === 'verification');
  assert.equal(verification.outcome, 'PASS');
  assert.equal(verification.coverageIncomplete, undefined);
  const prior=before.outcomes.find(row=>row.id==='verification');
  assert.deepEqual(prior.localCoverageGaps,['app']);
  assert.deepEqual(verification.localCoverageGaps,prior.localCoverageGaps);
  const {limitations}=await import('../../plugin-src/shared/resources/protocol/current/risk-scope.js');
  const target={pin:{alias:'app'},review:{pair:{members:[],outcome:'PASS'}}};
  for (const row of [prior,verification])
    assert.ok(limitations(target,[row],[]).includes('Incomplete verification coverage'));
  assert.equal(verification.exception, null);
  assert.equal(verification.waivedCoverage, undefined, 'Superseded history is not a waiver');
  assert.equal(verification.supersededCoverage.policy, 'fresh-exact-head-ci/1');
  assert.equal(verification.supersededCoverage.verification, run.event.payload.results[0].hash);
  assert.deepEqual(verification.supersededCoverage.checks.map(row => row.args), [legacy.args]);
  const results = (await f.core.state()).state.results;
  const reports = await Promise.all(results.map(ref => f.core.store.json(ref)));
  assert.ok(reports.some(report => report.gate === 'verification' && report.summary !== undefined), 'History is retained');
  assert.equal(results.length, reports.length);
});

test('without drift, ordinary coverage satisfies acceptance unchanged and nothing is superseded', async t => {
  const { f, head } = await drifted(t, { drift: false });
  await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const check = await acceptance(f);
  assert.deepEqual(verificationMissing(check), [], check.missing.join('; '));
  assert.equal(check.outcomes.find(row => row.id === 'verification').supersededCoverage, undefined);
});

test('a still-applicable failed prior check keeps blocking even with qualifying fresh CI', async t => {
  const { f, head } = await drifted(t, { failing: true });
  await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const check=await acceptance(f);
  assert.match(verificationMissing(check).join('\n'), /uncovered prior behavior/);
  const verification=check.outcomes.find(row=>row.id==='verification');
  assert.equal(verification.outcome,'PASS');
  assert.ok(verification.unverifiedLocalChecks.length>0);
});

for (const [name, options, expected] of [
  ['CI on a different commit', async (f, head) => ({ head: 'b'.repeat(40), treeId: await tree(f, head) }), /uncovered prior behavior|verification: (?:UNAVAILABLE|FAIL)/],
  ['a failed required CI job', async (f, head) => ({ head, treeId: await tree(f, head), jobs: [job('test', 'failure')] }), /uncovered prior behavior|verification: (?:UNAVAILABLE|FAIL)/],
  ['a candidate repository without a CI run', async (f, head) => ({ head, treeId: await tree(f, head), alias: 'other' }), /uncovered prior behavior|verification: (?:UNAVAILABLE|FAIL)/],
]) test(`drifted history still blocks with ${name}`, async t => {
  const { f, head } = await drifted(t);
  await ci(f, 'verify-ci', await options(f, head)).catch(() => null);
  const check = await acceptance(f);
  assert.match(verificationMissing(check).join('\n'), expected, check.missing.join('; '));
  assert.equal(check.outcomes.find(row => row.id === 'verification').supersededCoverage, undefined);
});

test('drifted history still blocks when the CI scope does not cover a receipt the converged reviews consumed', async t => {
  const { f, head } = await drifted(t, { reviewedChecks: [focusedCheck('Unit tests', { ciCheck: 'test' }), focusedCheck('Lint changed area')] });
  await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const missing = verificationMissing(await acceptance(f)).join('\n');
  assert.match(missing, /uncovered prior behavior/);
  assert.match(missing, /Lint changed area .* is not covered/);
});

test('drifted history still blocks when the final Verification is local evidence', async t => {
  const { f } = await drifted(t);
  await localVerification(f, 'verify-local-again', [focusedCheck('Unit tests', { ciCheck: 'test' })]);
  const missing = verificationMissing(await acceptance(f)).join('\n');
  assert.match(missing, /uncovered prior behavior/);
});

test('replacement coverage that drifted with the host is superseded too, exactly as in the #213 acceptance', async t => {
  const replacing = focusedCheck('Unit tests', { ciCheck: 'test', replaces: [{ repository: 'app', command: legacy.command, args: legacy.args, reason: 'The unit suite now covers the legacy check' }] });
  const { f, head } = await drifted(t, { reviewedChecks: [replacing], reviewedDrift: true });
  // After the drift, fresh local evidence and a fresh paired round; the
  // replacement the earlier round accepted rests on drifted evidence now.
  await localVerification(f, 'verify-fresh', [focusedCheck('Unit tests', { ciCheck: 'test' })]);
  reviewers(f);
  const fresh = await f.request('review.execute', {}, 'round-2');
  assert.ok(fresh.event.payload.outcomes.every(row => row.status === 'completed'), JSON.stringify(fresh.event.payload.outcomes));
  const before = await acceptance(f);
  assert.match(verificationMissing(before).join('\n'), /uncovered prior behavior/u, 'The drifted replacement no longer covers history');
  await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const check = await acceptance(f);
  assert.deepEqual(verificationMissing(check), [], check.missing.join('; '));
  const superseded = check.outcomes.find(row => row.id === 'verification').supersededCoverage.checks.map(row => row.args[1]);
  assert.ok(superseded.includes(legacy.args[1]), JSON.stringify(superseded));
});

test('a check that failed and later passed on an applicable run does not block under fresh CI', async t => {
  const marker = join(process.env.TMPDIR ?? '/tmp', `superseded-rerun-${process.pid}-${Date.now()}`);
  t.after(() => rm(marker, { force: true }));
  const { f, head } = await drifted(t, { rerun: marker });
  await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const check = await acceptance(f);
  assert.deepEqual(verificationMissing(check), [], check.missing.join('; '));
  const superseded = check.outcomes.find(row => row.id === 'verification').supersededCoverage.checks.map(row => row.args[1]);
  assert.ok(!superseded.some(arg => arg.includes('Flaky check')), 'The re-run check is covered by its passing run, not superseded');
});

test('drifted history is not superseded without a converged PASS pair, even with qualifying fresh CI', async t => {
  const finding = { path: 'app/app.js', evidence: 'A fixture defect [high]', blocking: true };
  const { f, head } = await drifted(t, { findings: { codex: [finding] } });
  await ci(f, 'verify-ci', { head, treeId: await tree(f, head) });
  const check = await acceptance(f);
  assert.match(check.missing.join('\n'), /uncovered prior behavior/);
  assert.equal(check.outcomes.find(row => row.id === 'verification').supersededCoverage, undefined);
});
