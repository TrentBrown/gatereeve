import './helpers/private-scratch.js';
import { bunFiles } from './helpers/bun-fixture.js';
import { digest } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { spawnSync } from 'node:child_process';
import { auditFindings, checkPythonProof, probePython } from '../../plugin-src/shared/resources/protocol/current/python-audit.js';
// Dependency-scan gate (tb-dependency-scan-gate spec AC2-AC6, rubric R2-R6).
// vulnicide is a `core.runtime.vulnicide` stub except in one test, which puts a
// real shebang stub on PATH to prove the default stdin path. No Snyk call runs.
import assert from 'node:assert/strict';
import { isolatedTests } from './helpers/isolated-tests.js';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, realpath, chmod, lstat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, isAbsolute } from 'node:path';
import { git, checkCandidate } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { treeEntries } from '../../plugin-src/shared/resources/protocol/current/git-source.js';
import { gate } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import {
  qualifyDependencyScan, planDependencyScan, planApplicability, parseDeclaration, validateResponse, decide, buildRequest, reuseKey, supportedVersion,
  blockingFindings, stripUserinfo, ScanUnavailable, CHECK, REUSE_MS, MIN_VULNICIDE, DECLARATION_PATH, TARGET_UNAVAILABLE_REASONS,
  DEPENDENCY_SCAN_CONFIGURATION, compactDependencyScan, dependencyScanLines, nextSteps,
} from '../../plugin-src/shared/resources/protocol/current/dependency-scan.js';
import { fixture, branchWith, candidate, gates, human, delegate, openPr } from './helpers/lightweight-fixture.js';
import { project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { checkIdentity } from '../../plugin-src/shared/resources/protocol/current/coverage.js';
import { currentSnapshot } from '../../plugin-src/shared/resources/protocol/current/adapter.js';
import { withDependencyScan, publishedSection, SUMMARY_START, SUMMARY_END } from '../../plugin-src/shared/resources/protocol/current/publication.js';

const test = isolatedTests(import.meta.url);

const pkg = (dependencies, extra = {}) => `${JSON.stringify({ name: 'app', version: '1.0.0', ...extra, ...(dependencies ? { dependencies } : {}) }, null, 2)}\n`;
const lock = version => `${JSON.stringify({ name: 'app', lockfileVersion: 3, packages: { '': {}, 'node_modules/lodash': { version } } })}\n`;
const finding = (vulnId, packageName, severity, extra = {}) => ({ vulnId, package: packageName, version: '1.0.0', severity, dev: false, direct: true,
  title: `${severity} issue`, cvss: 7.5, fixedIn: ['1.0.1'], paths: [['app@1.0.0', `${packageName}@1.0.0`]], upgradeAdvice: [], branchIgnore: null, ...extra });

// A two-commit repository and candidate-shaped value, as in current-tripwires.test.js.
async function diff(t, before, after) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'gatereeve-depscan-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.email', 'fixture@example.test']); await git(root, ['config', 'user.name', 'Fixture']);
  await git(root, ['config', 'commit.gpgsign', 'false']);
  const commit = async files => {
    for (const [path, body] of Object.entries(files)) {
      if (body === null) { await git(root, ['rm', '-q', path]); continue; }
      if (typeof body.link === 'string') { await symlink(body.link, join(root, path)); continue; }
      await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), body);
    }
    await git(root, ['add', '-A']); await git(root, ['commit', '--allow-empty', '-m', 'step']);
    return (await git(root, ['rev-parse', 'HEAD'])).trim();
  };
  const base = await commit({ 'README.md': '# Fixture\n', ...before });
  const head = await commit(after);
  const repository = { alias: 'app', path: root };
  const value = { repositories: [{ alias: 'app', base, head, baseFiles: await treeEntries(repository, base, 'sha1'), files: await treeEntries(repository, head, 'sha1') }] };
  return planDependencyScan({ repositories: [repository] }, value);
}
const reasons = plan => plan.unavailable.map(item => item.reason);

// --- R2: applicability (pure planning) -----------------------------------------

test('R2: nothing touched, dependency-free and unchanged-dependency package.json edits do not count', async t => {
  const none = await diff(t, { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20') }, { 'app.js': 'x\n' });
  assert.equal(planApplicability(none), 'no-dependency-change');
  assert.deepEqual(none.manifests, []);
  // Only package.json changed, no lockfile at base or head, no dependency field either side.
  const free = await diff(t, { 'tools/package.json': '{"type":"module"}\n' }, { 'tools/package.json': '{"type":"module","engines":{"node":">=20"}}\n' });
  assert.equal(planApplicability(free), 'no-dependency-change');
  assert.deepEqual(free.skipped.map(item => item.rule), ['dependency-free']);
  // Empty dependency fields declare nothing.
  const empty = await diff(t, {}, { 'tools/package.json': '{"type":"module","dependencies":{}}\n' });
  assert.deepEqual(empty.skipped.map(item => item.rule), ['dependency-free']);
  // Identical dependency fields at base and head, lockfile unchanged.
  const same = await diff(t, { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20') },
    { 'package.json': pkg({ lodash: '^4.0.0' }, { description: 'edited' }) });
  assert.equal(planApplicability(same), 'no-dependency-change');
  assert.deepEqual(same.skipped.map(item => item.rule), ['dependencies-unchanged']);
  // The same edit with a changed lockfile does count.
  const locked = await diff(t, { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20') },
    { 'package.json': pkg({ lodash: '^4.0.0' }, { description: 'edited' }), 'package-lock.json': lock('4.17.21') });
  assert.equal(planApplicability(locked), null);
  assert.deepEqual(locked.manifests.map(item => item.manifest), ['app/package.json']);
  // A deleted manifest is not scanned.
  const deleted = await diff(t, { 'old/package.json': pkg({ lodash: '^4.0.0' }), 'old/package-lock.json': lock('4.17.20') }, { 'old/package.json': null, 'old/package-lock.json': null });
  assert.equal(planApplicability(deleted), 'no-dependency-change');
});

test('R2/R5: non-npm manifests and a dependency package.json without a lockfile are UNAVAILABLE, never no-change', async t => {
  const python = await diff(t, {}, { 'requirements.txt': 'requests==2.0.0\n', 'service/go.mod': 'module x\n' });
  assert.equal(planApplicability(python), null);
  assert.deepEqual(reasons(python), ['unsupported-manifest', 'unsupported-manifest']);
  assert.deepEqual(python.unsupported.map(item => item.ecosystem).sort(), ['go', 'python']);
  assert.match(python.unavailable[0].detail, /npm and pinned Python/u);
  const unlocked = await diff(t, {}, { 'web/package.json': pkg({ lodash: '^4.0.0' }) });
  assert.deepEqual(reasons(unlocked), ['missing-lockfile']);
  assert.match(unlocked.unavailable[0].detail, /web\/package\.json declares dependencies but has no lockfile/u);
  // Mixed: the npm manifest is still planned alongside the unsupported one.
  const mixed = await diff(t, {}, { 'package.json': pkg({ lodash: '^4.0.0' }), 'yarn.lock': '# yarn\n', 'Cargo.toml': '[package]\n' });
  assert.deepEqual(mixed.manifests.map(item => [item.manifest, item.head.lockfile, item.base]), [['app/package.json', 'yarn.lock', null]]);
  assert.deepEqual(reasons(mixed), ['unsupported-manifest']);
});

test('R2: the base declaration decides; a branch-only declaration has no effect; malformed or reasonless is UNAVAILABLE', async t => {
  const declined = await diff(t, { [DECLARATION_PATH]: '{"scanner":"none","reason":"Vendored fork scanned upstream"}\n' },
    { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20') });
  assert.equal(planApplicability(declined), 'declined-by-repository');
  assert.equal(declined.repositories[0].declaration.reason, 'Vendored fork scanned upstream');
  const branchOnly = await diff(t, {}, { [DECLARATION_PATH]: '{"scanner":"none","reason":"Opting out on the branch"}\n',
    'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20') });
  assert.equal(planApplicability(branchOnly), null);
  assert.equal(branchOnly.repositories[0].declaration.scanner, 'snyk');
  assert.equal(branchOnly.repositories[0].branchDeclarationChanged, true);
  assert.equal(branchOnly.manifests.length, 1);
  const devOff = await diff(t, { [DECLARATION_PATH]: '{"devDependencies":false,"reason":"Dev tools never ship"}\n' },
    { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20') });
  assert.equal(devOff.manifests[0].includeDev, false);
  for (const body of ['{"scanner":"none"}', '{"devDependencies":false}', '{"scanner":"trivy","reason":"x"}', 'not json', '[]', '{"scanner":"snyk","extra":1}', '{"reason":""}',
    // An explicit null or wrong type never falls back to the default.
    '{"scanner":null}', '{"devDependencies":null}', '{"reason":null}', '{"scanner":1}', '{"devDependencies":"false","reason":"x"}', '{"reason":5}',
    // Unknown keys are rejected, so a misspelling can't silently keep the default.
    '{"devDependecies":false,"reason":"typo"}']) {
    const bad = await diff(t, { [DECLARATION_PATH]: `${body}\n` }, { 'app.js': 'x\n' });
    assert.deepEqual(reasons(bad), ['malformed-declaration'], body);
    assert.equal(planApplicability(bad), null, body);
  }
  assert.deepEqual(parseDeclaration(Buffer.from('{}')), { scanner: 'snyk', devDependencies: true, reason: null });
});

test('R2/R3: planning records base and head inputs, lockfile choice, policies and new manifests', async t => {
  const plan = await diff(t, { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20'), '.snyk': 'version: v1.25.0\nignore: {}\n' },
    { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21'), '.snyk': 'version: v1.25.0\nignore: {head: true}\n',
      'packages/new/package.json': pkg({ chalk: '^5.0.0' }), 'packages/new/pnpm-lock.yaml': 'lockfileVersion: 9\n' });
  assert.deepEqual(plan.manifests.map(item => item.manifest), ['app/package.json', 'app/packages/new/package.json']);
  const [root, added] = plan.manifests;
  assert.equal(root.base.lockfile, 'package-lock.json'); assert.ok(root.basePolicy && root.headPolicy && root.basePolicy !== root.headPolicy);
  assert.equal(added.base, null); assert.equal(added.head.lockfile, 'pnpm-lock.yaml'); assert.equal(added.baseUnscannable, null);
  assert.equal(root.baseUnscannable, null);
  // A base package.json with no lockfile is compared as an empty base, but it is not new.
  const unlocked = await diff(t, { 'package.json': pkg({ lodash: '^4.0.0' }) }, { 'package-lock.json': lock('4.17.21') });
  assert.equal(unlocked.manifests[0].base, null); assert.equal(unlocked.manifests[0].baseUnscannable, 'no-lockfile');
  const key = versions => reuseKey(plan, versions, { app: 'https://github.com/fixture/project.git' });
  const versions = { tool: { name: 'vulnicide', version: '1.3.0' }, scanner: { name: 'snyk', version: '1.1305.2' } };
  assert.equal(key(versions), key(structuredClone(versions)));
  assert.notEqual(key(versions), key({ ...versions, tool: { name: 'vulnicide', version: '1.3.1' } }));
  assert.notEqual(key(versions), key({ ...versions, scanner: { name: 'snyk', version: '1.1306.0' } }));
  const headPolicyChanged = structuredClone(plan); headPolicyChanged.manifests[0].headPolicy = 'a'.repeat(40);
  assert.notEqual(key(versions), reuseKey(headPolicyChanged, versions, { app: 'https://github.com/fixture/project.git' }));
});

// --- R3/R4/R5: contract and verdict (pure) ---------------------------------------

test('R3: requests are complete schemaVersion 1 values; responses are validated against them', () => {
  const request = buildRequest({ includeDev: true, policyPath: '/tmp/p/base/.snyk', annotatePolicyPath: null, remoteRepoUrl: null,
    targets: [{ key: 'app/package.json#base', dir: '/tmp/t/0-base', lockfile: 'package-lock.json' }] });
  assert.deepEqual(Object.keys(request).sort(), ['annotatePolicyPath', 'includeDev', 'policyPath', 'remoteRepoUrl', 'schemaVersion', 'targets']);
  assert.throws(() => buildRequest({ ...request, targets: [{ key: 'k', dir: 'relative', lockfile: 'package-lock.json' }] }), /absolute/u);
  assert.throws(() => buildRequest({ ...request, targets: [{ key: 'k', dir: '/abs', lockfile: 'sub/package-lock.json' }] }), /bare/u);
  assert.throws(() => buildRequest({ ...request, includeDev: undefined }), /includeDev/u);
  assert.throws(() => buildRequest({ ...request, policyPath: 'relative/.snyk' }), /absolute/u);
  const ok = { schemaVersion: 1, tool: { name: 'vulnicide', version: '1.3.0' }, scanner: { name: 'snyk', version: '1.1305.2' },
    targets: [{ key: 'app/package.json#base', status: 'ok', unavailable: null, testsConsumed: 1, isPrivate: false, findings: [finding('SNYK-1', 'lodash', 'high')] }] };
  assert.equal(validateResponse(ok, request).targets[0].findings[0].vulnId, 'SNYK-1');
  const failure = (value, reason) => assert.throws(() => validateResponse(value, request), error => error instanceof ScanUnavailable && error.scanReason === reason);
  failure({ ...ok, schemaVersion: 2 }, 'unknown-schema');
  failure({ ...ok, schemaVersion: undefined }, 'unknown-schema');
  failure({ ...ok, targets: [] }, 'malformed-response');
  failure({ ...ok, tool: null }, 'malformed-response');
  failure({ ...ok, targets: [{ ...ok.targets[0], key: 'other' }] }, 'malformed-response');
  failure({ ...ok, targets: [{ ...ok.targets[0], findings: [{ ...finding('S', 'p', 'severe') }] }] }, 'malformed-response');
  failure({ ...ok, targets: [{ ...ok.targets[0], status: 'unavailable', unavailable: { reason: 'cosmic-rays' } }] }, 'malformed-response');
  failure({ ...ok, targets: [{ ...ok.targets[0], testsConsumed: -1 }] }, 'malformed-response');
  // Every field is pinned to the v1 contract.
  const target = ok.targets[0], first = target.findings[0];
  const bad = { 'testsConsumed 2': { ...target, testsConsumed: 2 }, 'testsConsumed 1.5': { ...target, testsConsumed: 1.5 }, 'testsConsumed "1"': { ...target, testsConsumed: '1' },
    'isPrivate string': { ...target, isPrivate: 'yes' }, 'status missing': { ...target, status: undefined },
    'ok with unavailable': { ...target, unavailable: { reason: 'network', detail: 'x' } }, 'ok without unavailable': { ...target, unavailable: undefined },
    'unavailable with findings': { ...target, status: 'unavailable', unavailable: { reason: 'network', detail: 'x' } },
    'unavailable without detail': { ...target, status: 'unavailable', unavailable: { reason: 'network' }, findings: [] },
    'findings missing': { ...target, findings: undefined }, 'target not an object': 'app/package.json#base',
    // Combinations the contract makes impossible.
    'ok with testsConsumed 0': { ...target, testsConsumed: 0 },
    'duplicate (vulnId, package, version)': { ...target, findings: [first, { ...first, severity: 'low' }] } };
  for (const [field, value] of [['severity', null], ['severity', 'severe'], ['dev', undefined], ['direct', 'yes'], ['title', 5], ['cvss', '7.5'], ['vulnId', ''],
    ['fixedIn', ['1.0.1', 2]], ['paths', [['a', 3]]], ['paths', undefined], ['upgradeAdvice', undefined], ['branchIgnore', undefined], ['branchIgnore', 'ignored'],
    ['branchIgnore', { reason: 'x', expires: null }], ['branchIgnore', { reason: 3, expires: null, path: '*' }], ['branchIgnore', { reason: null, expires: 7, path: '*' }]])
    bad[`finding ${field} ${JSON.stringify(value)}`] = { ...target, findings: [{ ...first, [field]: value }] };
  for (const [label, value] of Object.entries(bad)) assert.throws(() => validateResponse({ ...ok, targets: [value] }, request),
    error => error instanceof ScanUnavailable && error.scanReason === 'malformed-response', label);
  // dev can't be true when the request excluded dev dependencies.
  const noDev = buildRequest({ ...request, includeDev: false });
  assert.throws(() => validateResponse({ ...ok, targets: [{ ...target, findings: [{ ...first, dev: true }] }] }, noDev),
    error => error.scanReason === 'malformed-response' && /excluded dev dependencies/u.test(error.message));
  assert.equal(validateResponse({ ...ok, targets: [{ ...target, findings: [{ ...first, dev: true }] }] }, request).targets[0].findings[0].dev, true);
  assert.equal(validateResponse({ ...ok, targets: [{ ...target, findings: [first, { ...first, version: '1.0.1' }] }] }, request).targets[0].findings.length, 2,
    'a second version of the same vulnerable package is a separate finding');
  const twoTargets = buildRequest({ ...request, targets: [...request.targets, { key: 'app/package.json#head', dir: '/tmp/t/0-head', lockfile: 'package-lock.json' }] });
  failure({ ...ok, targets: [target, target] }, 'malformed-response');
  assert.throws(() => validateResponse({ ...ok, targets: [target, target] }, twoTargets), /one to one/u, 'duplicate keys never stand in for a missing target');
  // Accepted: a null scanner version (Snyk can't start; targets say why), branchIgnore with its three fields, unknown extra fields.
  const lenient = validateResponse({ ...ok, scanner: { name: 'snyk', version: null }, extra: true,
    targets: [{ ...target, extra: 1, findings: [{ ...first, extra: 'x', branchIgnore: { reason: null, expires: '2027-01-01T00:00:00.000Z', path: 'a > b' } }] }] }, request);
  assert.equal(lenient.scanner.version, null);
  assert.deepEqual(lenient.targets[0].findings[0].branchIgnore, { reason: null, expires: '2027-01-01T00:00:00.000Z' });
  assert.equal(validateResponse({ ...ok, targets: [{ key: target.key, status: 'unavailable', unavailable: { reason: 'scanner-error', detail: 'bad output' }, testsConsumed: 1, isPrivate: null, findings: [] }] }, request).targets[0].testsConsumed, 1);
  assert.equal(supportedVersion('1.3.0'), true); assert.equal(supportedVersion('1.10.0'), true); assert.equal(supportedVersion('2.0.0'), true);
  assert.equal(supportedVersion('1.2.9'), false); assert.equal(supportedVersion('1.3.0-rc.1'), false); assert.equal(supportedVersion('garbage'), false);
  assert.equal(MIN_VULNICIDE, '1.3.0');
  assert.equal(stripUserinfo('https://user:secret@github.com/o/r.git'), 'https://github.com/o/r.git');
  assert.equal(stripUserinfo('git@github.com:o/r.git'), 'git@github.com:o/r.git');
});

test('R4: introduced high/critical FAIL; both sides, medium and pre-existing do not block; branch ignores stay blocking', () => {
  const manifest = { repository: 'app', manifest: 'app/package.json', base: {}, head: {} };
  const side = (key, findings) => ({ key, status: 'ok', unavailable: null, testsConsumed: 1, isPrivate: false,
    findings: findings.map(item => ({ ...item, fixedIn: item.fixedIn ?? [], branchIgnore: item.branchIgnore ?? null })) });
  const plan = { unavailable: [], repositories: [] };
  const verdict = decide(plan, [{ manifest,
    base: side('app/package.json#base', [finding('SNYK-BOTH', 'a', 'high'), finding('SNYK-FIXED', 'b', 'critical'), finding('SNYK-OLDLOW', 'c', 'low')]),
    head: side('app/package.json#head', [finding('SNYK-BOTH', 'a', 'high', { version: '1.0.5' }), finding('SNYK-NEW', 'd', 'critical'),
      finding('SNYK-MED', 'e', 'medium'), finding('SNYK-IGN', 'f', 'high', { branchIgnore: { reason: 'Not reachable', expires: null, path: '*' } })]) }]);
  assert.equal(verdict.outcome, 'FAIL');
  assert.deepEqual(verdict.introduced.map(item => [item.vulnId, item.severity, item.suppressedOnBranch?.reason ?? null]),
    [['SNYK-IGN', 'high', 'Not reachable'], ['SNYK-NEW', 'critical', null]]);
  assert.deepEqual(verdict.preExisting.map(item => [item.vulnId, item.status]), [['SNYK-BOTH', 'present'], ['SNYK-FIXED', 'fixed']]);
  assert.equal(verdict.testsConsumed, 2);
  const findings = blockingFindings(verdict.introduced);
  assert.deepEqual(findings.map(item => item.id), ['dependency-scan:app/package.json:SNYK-IGN:f', 'dependency-scan:app/package.json:SNYK-NEW:d']);
  assert.ok(findings.every(item => item.blocking && item.criterion === 'gate:dependency-scan' && item.path === 'app/package.json'));
  assert.match(findings[0].evidence, /suppressed on this branch: Not reachable/u);
  // A path-scoped head ignore annotating one of two versions: still blocking, and the label names that version only.
  const partial = decide(plan, [{ manifest, base: side('p#base', []),
    head: side('p#head', [finding('SNYK-TWO', 'g', 'high', { version: '1.0.0' }),
      finding('SNYK-TWO', 'g', 'high', { version: '2.0.0', branchIgnore: { reason: 'Only the CLI copy', expires: null, path: 'x > g' } })]) }]);
  assert.equal(partial.outcome, 'FAIL');
  assert.deepEqual(partial.introduced[0].versions, ['1.0.0', '2.0.0']);
  assert.deepEqual(partial.introduced[0].suppressedOnBranch.versions, ['2.0.0']);
  assert.match(blockingFindings(partial.introduced)[0].evidence, /suppressed on this branch \(2\.0\.0 only\): Only the CLI copy/u);
  assert.ok(blockingFindings(partial.introduced)[0].blocking);
  // Present on both sides (a new path or a version bump inside the same vuln) and introduced medium: PASS.
  const pass = decide(plan, [{ manifest, base: side('k#base', [finding('SNYK-BOTH', 'a', 'high')]),
    head: side('k#head', [finding('SNYK-BOTH', 'a', 'critical', { version: '2.0.0' }), finding('SNYK-MED', 'e', 'medium')]) }]);
  assert.equal(pass.outcome, 'PASS'); assert.deepEqual(pass.introduced, []);
  // A manifest new on the branch has no base: every head high is introduced.
  const fresh = decide(plan, [{ manifest: { ...manifest, base: null }, base: null, head: side('k#head', [finding('SNYK-H', 'h', 'high')]) }]);
  assert.equal(fresh.outcome, 'FAIL'); assert.equal(fresh.testsConsumed, 1);
});

test('R5: an unavailable target keeps its vulnicide reason and other manifests still list introduced findings', () => {
  const ok = (key, findings = []) => ({ key, status: 'ok', unavailable: null, testsConsumed: 1, isPrivate: true, findings: findings.map(item => ({ ...item, branchIgnore: null })) });
  for (const reason of TARGET_UNAVAILABLE_REASONS) {
    const verdict = decide({ unavailable: [], repositories: [] }, [
      { manifest: { repository: 'app', manifest: 'app/a/package.json' }, base: ok('a#base'), head: ok('a#head', [finding('SNYK-NEW', 'x', 'high')]) },
      { manifest: { repository: 'app', manifest: 'app/b/package.json' }, base: ok('b#base'),
        head: { key: 'b#head', status: 'unavailable', unavailable: { reason, detail: `vulnicide said ${reason}` }, testsConsumed: 0, isPrivate: null, findings: [] } }]);
    assert.equal(verdict.outcome, 'UNAVAILABLE', reason);
    assert.deepEqual(verdict.unavailable.map(item => [item.reason, item.targetReason]), [['target-unavailable', reason]]);
    assert.match(verdict.unavailable[0].detail, new RegExp(`b#head: ${reason} \\(vulnicide said ${reason}\\)`, 'u'));
    assert.deepEqual(verdict.introduced.map(item => item.vulnId), ['SNYK-NEW'], reason);
  }
});

// --- R3-R6: executable gate ------------------------------------------------------

const VERSIONS = { tool: { name: 'vulnicide', version: '1.3.0' }, scanner: { name: 'snyk', version: '1.1305.2' } };
// A vulnicide stub. `findings[key]` lists findings per target key; `respond`
// overrides the whole result. Each call records the parsed request and, while
// the scratch inputs still exist, what each target and policy path holds.
function stub(f, { findings = {}, versions = VERSIONS, unavailable = {}, respond = null, isPrivate = false } = {}) {
  const calls = [];
  f.core.runtime.vulnicide = async (args, options) => {
    const request = options.input ? JSON.parse(options.input) : null;
    const call = { args, request, cwd: options.cwd, timeoutMs: options.timeoutMs, environment: options.environment, files: {}, policies: {} };
    calls.push(call);
    for (const target of request?.targets ?? []) call.files[target.key] = (await readdir(target.dir)).sort();
    for (const name of ['policyPath', 'annotatePolicyPath']) if (request?.[name]) call.policies[name] = await readFile(request[name], 'utf8');
    if (respond) { const value = await respond(call, calls.length); if (value) return value; }
    const stdout = JSON.stringify({ schemaVersion: 1, ...versions, targets: (request?.targets ?? []).map(target => unavailable[target.key]
      ? { key: target.key, status: 'unavailable', unavailable: unavailable[target.key], testsConsumed: 0, isPrivate: null, findings: [] }
      : { key: target.key, status: 'ok', unavailable: null, testsConsumed: 1, isPrivate, findings: findings[target.key] ?? [] }) });
    return { outcome: 'PASS', exitCode: 0, timeoutMs: options.timeoutMs, termination: null, stdout, stderr: '' };
  };
  return calls;
}
const scans = calls => calls.filter(call => call.request?.targets?.length);
async function scan(f, operationId, extra = {}) {
  const outcome = await f.request('gate.execute', { gates: ['dependency-scan'], ...extra }, operationId);
  const [ref] = outcome.event.payload.results;
  return { ref, result: await f.core.store.json(ref) };
}
async function qualifies(f, ref) {
  const { state } = await f.core.state();
  const value = await checkCandidate(f.core.store, f.core.context, state.candidate);
  return f.core.currentResult(ref, value, state);
}
const BASE = { 'package.json': pkg({ lodash: '^4.0.0' }), 'package-lock.json': lock('4.17.20'), '.snyk': 'version: v1.25.0\nignore: {base: true}\n' };
async function dependencyChange(t, changes = {}, files = BASE) {
  const f = await fixture(t, { files });
  const head = await branchWith(f, 'topic-deps', { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21'), ...changes });
  await candidate(f, 'SLICE', head);
  return { f, head };
}

test('R2: a no-change PASS calls no vulnicide, has zero receipts and qualifies', async t => {
  const f = await fixture(t, { files: BASE });
  const calls = stub(f);
  const head = await branchWith(f, 'topic-plain', { 'app.js': 'export const answer = 42;\n' });
  await candidate(f, 'SLICE', head);
  const { ref, result } = await scan(f, 'scan-none');
  assert.equal(calls.length, 0);
  assert.equal(result.outcome, 'PASS'); assert.equal(result.dependencyScan.applicability, 'no-dependency-change');
  assert.deepEqual((await f.core.store.json(result.runner)).receipts, []);
  assert.equal((await qualifies(f, ref)).outcome, 'PASS');
  assert.equal(gate('dependency-scan').role, 'runner'); assert.equal(gate('dependency-scan').waivable, true);
  assert.ok(!(await f.request('milestone.check', { name: 'acceptance' })).missing.some(item => item.startsWith('dependency-scan')));
  // Configuration is fixed: supplied checks are refused, `{}` accepted, forceRescan only for this gate.
  await assert.rejects(f.request('gate.execute', { gates: ['dependency-scan'], configuration: { checks: [{ repository: 'app', command: 'vulnicide', args: [], purpose: 'x' }] } }, 'scan-config'), /fixed built-in configuration/u);
  assert.equal((await scan(f, 'scan-empty', { configuration: {} })).result.outcome, 'PASS');
  await assert.rejects(f.request('gate.execute', { gates: ['context'], forceRescan: true }, 'context-force'), /forceRescan/u);
});

test('R2: base scanner none declines with its reason; a branch-only declaration is ignored; malformed is UNAVAILABLE', async t => {
  const declined = await dependencyChange(t, {}, { ...BASE, [DECLARATION_PATH]: '{"scanner":"none","reason":"Scanned by the upstream monorepo"}\n' });
  const calls = stub(declined.f);
  const { ref, result } = await scan(declined.f, 'scan-declined');
  assert.equal(calls.length, 0);
  assert.equal(result.outcome, 'PASS'); assert.equal(result.dependencyScan.applicability, 'declined-by-repository');
  assert.match(result.summary, /Scanned by the upstream monorepo/u);
  assert.equal((await qualifies(declined.f, ref)).outcome, 'PASS');
  const branch = await dependencyChange(t, { [DECLARATION_PATH]: '{"scanner":"none","reason":"Branch opts out"}\n' });
  const branchCalls = stub(branch.f);
  const opted = await scan(branch.f, 'scan-branch-declaration');
  assert.equal(scans(branchCalls).length, 1);
  assert.equal(opted.result.dependencyScan.applicability, null);
  assert.equal(opted.result.dependencyScan.declarations[0].branchDeclarationChanged, true);
  const bad = await dependencyChange(t, {}, { ...BASE, [DECLARATION_PATH]: '{"devDependencies":false}\n' });
  const badCalls = stub(bad.f);
  const malformed = await scan(bad.f, 'scan-malformed');
  assert.equal(badCalls.length, 0);
  assert.equal(malformed.result.outcome, 'UNAVAILABLE');
  assert.deepEqual(malformed.result.dependencyScan.unavailable.map(item => item.reason), ['malformed-declaration']);
  assert.match(malformed.result.summary, /needs a reason/u);
});

test('R3/R4/R6: the request, scratch inputs, clean checkout and a FAIL with blocking findings and quota record', async t => {
  const { f, head } = await dependencyChange(t, { '.snyk': 'version: v1.25.0\nignore: {head: true}\n' },
    { ...BASE, [DECLARATION_PATH]: '{"devDependencies":false,"reason":"Dev tools never ship"}\n' });
  const calls = stub(f, { isPrivate: false, findings: {
    'app/package.json#base': [finding('SNYK-OLD', 'lodash', 'high')],
    'app/package.json#head': [finding('SNYK-OLD', 'lodash', 'high'), finding('SNYK-NEW', 'left', 'critical'),
      finding('SNYK-IGN', 'lodash', 'high', { branchIgnore: { reason: 'Unreachable in our use', expires: null, path: '*' } })] } });
  const status = await git(f.repo, ['status', '--porcelain', '--untracked-files=all']);
  const { ref, result } = await scan(f, 'scan-fail');
  assert.equal(await git(f.repo, ['status', '--porcelain', '--untracked-files=all']), status);
  assert.equal((await git(f.repo, ['rev-parse', 'HEAD'])).trim(), head);
  // Probe first (zero targets), then one call for the manifest with base and head.
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].request, { schemaVersion: 1, includeDev: true, policyPath: null, annotatePolicyPath: null, remoteRepoUrl: null, targets: [] });
  const [call] = scans(calls);
  assert.deepEqual(call.args, ['deps', 'gate', '--json']);
  assert.deepEqual(Object.keys(call.request).sort(), ['annotatePolicyPath', 'includeDev', 'policyPath', 'remoteRepoUrl', 'schemaVersion', 'targets']);
  assert.equal(call.request.schemaVersion, 1); assert.equal(call.request.includeDev, false);
  assert.equal(call.request.remoteRepoUrl, 'https://github.com/fixture/project.git');
  assert.deepEqual(call.request.targets.map(item => [item.key, item.lockfile]), [['app/package.json#base', 'package-lock.json'], ['app/package.json#head', 'package-lock.json']]);
  assert.ok(call.request.targets.every(item => isAbsolute(item.dir) && !item.dir.startsWith(f.repo)));
  assert.ok(isAbsolute(call.request.policyPath) && isAbsolute(call.request.annotatePolicyPath));
  assert.ok(call.request.targets.every(item => !call.request.policyPath.startsWith(`${item.dir}/`) && !call.request.annotatePolicyPath.startsWith(`${item.dir}/`)));
  assert.match(call.policies.policyPath, /base: true/u); assert.match(call.policies.annotatePolicyPath, /head: true/u);
  // Target dirs hold only the manifest and lockfile: never a .snyk (head or base).
  assert.deepEqual(call.files, { 'app/package.json#base': ['package-lock.json', 'package.json'], 'app/package.json#head': ['package-lock.json', 'package.json'] });
  assert.equal(call.timeoutMs, 2 * 600000 + 60000);
  assert.ok(!Object.keys(call.environment).some(name => /^GATEREEVE_/u.test(name)));
  // The verdict.
  assert.equal(result.outcome, 'FAIL');
  const record = result.dependencyScan;
  assert.deepEqual(record.introduced.map(item => [item.vulnId, item.suppressedOnBranch?.reason ?? null]), [['SNYK-IGN', 'Unreachable in our use'], ['SNYK-NEW', null]]);
  assert.deepEqual(record.preExisting.map(item => [item.vulnId, item.status]), [['SNYK-OLD', 'present']]);
  assert.deepEqual(result.findings.map(item => item.id), ['dependency-scan:app/package.json:SNYK-IGN:lodash', 'dependency-scan:app/package.json:SNYK-NEW:left']);
  assert.ok(result.findings.every(item => item.blocking));
  assert.match(result.summary, /vulnicide deps build.*vulnicide deps explain.*remediate-vuln/u);
  assert.equal(record.testsConsumed, 2);
  assert.deepEqual(record.targets.map(item => [item.side, item.isPrivate, item.testsConsumed]), [['base', false, 1], ['head', false, 1]]);
  assert.ok(Number.isFinite(Date.parse(record.scannedAt))); assert.equal(record.reusedFrom, null);
  assert.deepEqual(record.tool, VERSIONS.tool); assert.deepEqual(record.scanner, VERSIONS.scanner);
  // The receipt carries the fixed identity and no SHAs or paths in args.
  const runner = await f.core.store.json(result.runner);
  assert.equal(runner.receipts.length, 1);
  assert.deepEqual([runner.receipts[0].repository, runner.receipts[0].command, runner.receipts[0].args], ['app', 'vulnicide', ['deps', 'gate', '--json']]);
  assert.deepEqual(await f.core.store.json(runner.receipts[0].request), call.request);
  const input = await f.core.store.json(result.input);
  assert.deepEqual(input.configuration, DEPENDENCY_SCAN_CONFIGURATION);
  assert.deepEqual(CHECK, { command: 'vulnicide', args: ['deps', 'gate', '--json'] });
  // Not part of verification coverage.
  assert.equal((await qualifies(f, ref)).outcome, 'FAIL');
  await assert.doesNotReject(f.core.verificationCoverage(await checkCandidate(f.core.store, f.core.context, (await f.core.state()).state.candidate), (await f.core.state()).state, new Map()));
});

test('R3: the default runner pipes the request to a real vulnicide executable on PATH', async t => {
  const { f } = await dependencyChange(t);
  const bin = await realpath(await mkdtemp(join(tmpdir(), 'gatereeve-vulnicide-bin-')));
  t.after(() => rm(bin, { recursive: true, force: true }));
  const log = join(bin, 'requests.jsonl');
  const script = `#!${process.execPath}
const { appendFileSync, readdirSync } = require('node:fs');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const request = JSON.parse(input);
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), request, files: request.targets.map(t => readdirSync(t.dir).sort()) }) + '\\n');
  process.stdout.write(JSON.stringify({ schemaVersion: 1, tool: { name: 'vulnicide', version: '1.3.0' }, scanner: { name: 'snyk', version: '1.1305.2' },
    targets: request.targets.map(t => ({ key: t.key, status: 'ok', unavailable: null, testsConsumed: 1, isPrivate: false, findings: [] })) }));
});
`;
  await writeFile(join(bin, 'vulnicide'), script); await chmod(join(bin, 'vulnicide'), 0o755);
  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous}`;
  try {
    const { ref, result } = await scan(f, 'scan-real');
    assert.equal(result.outcome, 'PASS', result.summary);
    const lines = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    assert.equal(lines.length, 2);
    assert.deepEqual(lines.map(line => line.argv), [['deps', 'gate', '--json'], ['deps', 'gate', '--json']]);
    assert.deepEqual(lines[0].request.targets, []);
    assert.deepEqual(lines[1].request.targets.map(item => item.key), ['app/package.json#base', 'app/package.json#head']);
    assert.deepEqual(lines[1].files, [['package-lock.json', 'package.json'], ['package-lock.json', 'package.json']]);
    assert.equal(result.dependencyScan.testsConsumed, 2);
    assert.equal((await qualifies(f, ref)).outcome, 'PASS');
  } finally { process.env.PATH = previous; }
});

const ran = (stdout, extra = {}) => ({ outcome: 'PASS', exitCode: 0, timeoutMs: 1, termination: null, stdout, stderr: '', ...extra });
const exited = code => ({ outcome: 'FAIL', exitCode: code, timeoutMs: 1, termination: { kind: 'exit', reason: `Process exited with code ${code}` }, stdout: '', stderr: 'boom' });

test('R5: every vulnicide failure cause is UNAVAILABLE with its reason and never PASS', async t => {
  const { f } = await dependencyChange(t);
  const scanCall = call => call.request?.targets?.length > 0;
  const cases = [
    ['vulnicide-missing', () => ({ outcome: 'UNAVAILABLE', exitCode: null, timeoutMs: 1, termination: { kind: 'process-error', reason: 'Process could not complete', code: 'ENOENT' }, stdout: '', stderr: '' }), /not installed/u],
    ['vulnicide-outdated', call => call.request ? ran(JSON.stringify({ schemaVersion: 1, tool: { name: 'vulnicide', version: '1.2.9' }, scanner: VERSIONS.scanner, targets: [] })) : null, /1\.2\.9 is older than 1\.3\.0/u],
    ['vulnicide-outdated', call => call.args[0] === '--version' ? ran('vulnicide 1.2.0\n') : exited(1), /1\.2\.0 is older than 1\.3\.0/u],
    ['malformed-request', call => scanCall(call) ? exited(2) : null, /malformed \(exit 2\)/u],
    ['vulnicide-failed', call => scanCall(call) ? exited(3) : null, /exit(ed with code)? 3/u],
    ['timeout', call => scanCall(call) ? { outcome: 'UNAVAILABLE', exitCode: null, timeoutMs: call.timeoutMs, termination: { kind: 'timeout', reason: 'Timed out', timeoutMs: call.timeoutMs }, stdout: '', stderr: '' } : null, /timed out after 1260000 ms/u],
    ['unknown-schema', call => scanCall(call) ? ran(JSON.stringify({ schemaVersion: 2, ...VERSIONS, targets: [] })) : null, /schemaVersion 2/u],
    ['malformed-response', call => scanCall(call) ? ran(JSON.stringify({ schemaVersion: 1, ...VERSIONS })) : null, /targets must be an array/u],
    ['malformed-response', call => scanCall(call) ? ran('Snyk said no') : null, /not JSON/u],
    ['result-reading', call => { if (scanCall(call)) throw new Error('stub exploded while reading'); return null; }, /stub exploded while reading/u],
    // Exit 0 with clean JSON, but the runner reports scratch finalization failed:
    // the receipt never qualifies, so the scan must not report PASS.
    ['vulnicide-failed', call => scanCall(call) ? ran(JSON.stringify({ schemaVersion: 1, ...VERSIONS, targets: call.request.targets.map(target =>
      ({ key: target.key, status: 'ok', unavailable: null, testsConsumed: 1, isPrivate: false, findings: [] })) }),
    { outcome: 'UNAVAILABLE', termination: { kind: 'process-error', reason: 'Process could not complete; scratch finalization failed' } }) : null, /scratch finalization failed/u],
  ];
  for (const [index, [reason, respond, detail]] of cases.entries()) {
    stub(f, { respond });
    const { result } = await scan(f, `scan-failure-${index}`, { forceRescan: true });
    assert.equal(result.outcome, 'UNAVAILABLE', reason);
    assert.deepEqual(result.dependencyScan.unavailable.map(item => item.reason), [reason], reason);
    assert.match(result.summary, detail, reason);
    assert.ok(['timeout', 'contract', 'missing-evidence'].includes(result.unavailableReason), reason);
  }
  for (const reason of TARGET_UNAVAILABLE_REASONS) {
    stub(f, { unavailable: { 'app/package.json#head': { reason, detail: `detail for ${reason}` } } });
    const { result } = await scan(f, `scan-target-${reason}`, { forceRescan: true });
    assert.equal(result.outcome, 'UNAVAILABLE', reason);
    assert.deepEqual(result.dependencyScan.unavailable.map(item => item.targetReason), [reason]);
    assert.match(result.summary, new RegExp(`${reason} \\(detail for ${reason}\\)`, 'u'));
  }
  // The checkout is unchanged throughout.
  assert.equal(await git(f.repo, ['status', '--porcelain', '--untracked-files=all']), '');
});

test('R5: input causes (missing lockfile, non-npm, bad package.json) are UNAVAILABLE; mixed runs still list introduced findings', async t => {
  const f = await fixture(t, { files: BASE });
  const calls = stub(f, { findings: { 'app/package.json#head': [finding('SNYK-NEW', 'left', 'high')] } });
  const first = await branchWith(f, 'topic-mixed', { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21'),
    'requirements.txt': 'requests==2.0.0\n', 'web/package.json': pkg({ chalk: '^5.0.0' }) });
  await candidate(f, 'SLICE', first);
  const { result } = await scan(f, 'scan-mixed');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.deepEqual(result.dependencyScan.unavailable.map(item => item.reason).sort(), ['missing-lockfile', 'unsupported-manifest']);
  assert.deepEqual(result.dependencyScan.unsupported.map(item => item.path), ['requirements.txt']);
  assert.deepEqual(result.dependencyScan.introduced.map(item => item.vulnId), ['SNYK-NEW']);
  assert.deepEqual(result.findings.map(item => item.id), ['dependency-scan:app/package.json:SNYK-NEW:left']);
  assert.equal(scans(calls).length, 1);
  const second = await branchWith(f, 'topic-broken', { 'package.json': '{ not json', 'package-lock.json': lock('4.17.22') });
  await candidate(f, 'SLICE', second, 'candidate-broken');
  const broken = await scan(f, 'scan-broken');
  assert.equal(broken.result.outcome, 'UNAVAILABLE');
  // The branch builds on the mixed one, so its earlier causes remain alongside.
  assert.deepEqual(broken.result.dependencyScan.unavailable.map(item => item.reason).sort(), ['input-preparation', 'missing-lockfile', 'unsupported-manifest']);
  assert.match(broken.result.summary, /not a valid JSON object/u);
});

test('R6: reuse within 24 hours, fresh scans on every invalidating change, age limit and forceRescan', async t => {
  const { f } = await dependencyChange(t);
  let clock = Date.now();
  f.core.runtime.dependencyScanClock = () => clock;
  let calls = stub(f, { isPrivate: true });
  const first = await scan(f, 'scan-first');
  assert.equal(first.result.outcome, 'PASS'); assert.equal(scans(calls).length, 1);
  assert.equal(first.result.dependencyScan.testsConsumed, 2);
  assert.ok(first.result.dependencyScan.targets.every(item => item.isPrivate === true));
  // Same inputs, an hour later: reused, naming the scan and its time, with zero tests.
  clock += 60 * 60 * 1000;
  calls = stub(f, { isPrivate: true });
  const reused = await scan(f, 'scan-reused');
  assert.equal(scans(calls).length, 0); assert.equal(calls.length, 1); // Only the version probe.
  assert.equal(reused.result.outcome, 'PASS');
  assert.deepEqual(reused.result.dependencyScan.reusedFrom.result, first.ref);
  assert.equal(reused.result.dependencyScan.scannedAt, first.result.dependencyScan.scannedAt);
  assert.equal(reused.result.dependencyScan.testsConsumed, 0);
  assert.ok(reused.result.dependencyScan.targets.every(item => item.testsConsumed === 0 && item.isPrivate === true));
  assert.match(reused.result.summary, /reused scan from/u);
  assert.equal((await qualifies(f, reused.ref)).outcome, 'PASS');
  const fresh = async (operationId, options = {}, extra = {}) => {
    const recorded = stub(f, options);
    const done = await scan(f, operationId, extra);
    assert.equal(scans(recorded).length, 1, operationId);
    assert.equal(done.result.dependencyScan.reusedFrom, null, operationId);
    assert.ok(done.result.dependencyScan.testsConsumed > 0, operationId);
    return done;
  };
  const reuses = async (operationId, options, prior) => {
    const recorded = stub(f, options);
    const done = await scan(f, operationId);
    assert.equal(scans(recorded).length, 0, operationId);
    assert.deepEqual(done.result.dependencyScan.reusedFrom.result, prior.ref, operationId);
    assert.equal((await qualifies(f, done.ref)).outcome, 'PASS', operationId);
    return done;
  };
  const V2 = { tool: { name: 'vulnicide', version: '1.3.1' }, scanner: { name: 'snyk', version: '1.1306.0' } };
  await fresh('scan-force', {}, { forceRescan: true });
  await fresh('scan-tool-upgrade', { versions: { ...VERSIONS, tool: V2.tool } });
  const upgraded = await fresh('scan-snyk-upgrade', { versions: V2 });
  await reuses('scan-upgraded-reused', { versions: V2 }, upgraded);
  // 24 hours or more after the latest fresh scan: scan again.
  clock += REUSE_MS;
  const aged = await fresh('scan-aged', { versions: V2 });
  // Within the window and with the same versions, a changed lockfile and a
  // head-.snyk-only change each need a fresh scan.
  const lockfile = await branchWith(f, 'topic-deps', { 'package-lock.json': lock('4.17.30') });
  await candidate(f, 'SLICE', lockfile, 'candidate-lockfile');
  assert.ok(aged.result.dependencyScan.reuseKey);
  const lockScan = await fresh('scan-lockfile', { versions: V2 });
  assert.notEqual(lockScan.result.dependencyScan.reuseKey, aged.result.dependencyScan.reuseKey);
  const policy = await branchWith(f, 'topic-deps', { '.snyk': 'version: v1.25.0\nignore: {changed: true}\n' });
  await candidate(f, 'SLICE', policy, 'candidate-policy');
  const policyScan = await fresh('scan-policy', { versions: V2 });
  // An unrelated source change on the same manifests reuses that scan.
  const unrelated = await branchWith(f, 'topic-deps', { 'app.js': 'export const answer = 43;\n' });
  await candidate(f, 'SLICE', unrelated, 'candidate-unrelated');
  const carried = await reuses('scan-unrelated', { versions: V2 }, policyScan);
  assert.equal(carried.result.dependencyScan.scannedAt, policyScan.result.dependencyScan.scannedAt);
  // An UNAVAILABLE scan is never a reuse source: the earlier complete scan is.
  stub(f, { versions: V2, unavailable: { 'app/package.json#head': { reason: 'network', detail: 'offline' } } });
  assert.equal((await scan(f, 'scan-offline', { forceRescan: true })).result.outcome, 'UNAVAILABLE');
  await reuses('scan-after-offline', { versions: V2 }, policyScan);
  await lstat(f.repo);
});

// --- R1: required at acceptance, waivable --------------------------------------

const missing = async f => (await f.request('milestone.check', { name: 'acceptance' })).missing.join('; ');
const outcomeOf = async (f, id) => (await f.request('milestone.check', { name: 'acceptance' })).outcomes.find(item => item.id === id);
const failing = { 'app/package.json#head': [finding('SNYK-NEW', 'left', 'critical')] };
const NEW_FINDING = 'dependency-scan:app/package.json:SNYK-NEW:left';
const waive = (f, operationId, extra = {}) => f.core.state().then(({ state }) => f.request('human.decide', { kind: 'waive', subject: state.candidate.hash, gates: ['dependency-scan'],
  authority: { ...human, instruction: 'Waive the dependency scan for this candidate.' }, reason: 'Reviewed the vulnerability', consequences: 'Ships with the named risk', ...extra }, operationId));

for (const rigor of ['light', 'full']) test(`R1 ${rigor}: acceptance is blocked until dependency-scan has a current PASS`, async t => {
  const f = await fixture(t, { rigor, files: BASE });
  const head = await branchWith(f, 'topic-plain', { 'app.js': 'export const answer = 42;\n' });
  await candidate(f, 'SLICE', head);
  const { events } = await f.core.state();
  assert.deepEqual(events[0].payload.introducedGates, ['dependency-scan']);
  assert.ok((await f.request('status', {})).obligations.some(item => item.id === 'dependency-scan'));
  assert.match(await missing(f), /dependency-scan: /u);
  const calls = stub(f);
  await scan(f, 'scan');
  assert.equal(calls.length, 0);
  assert.doesNotMatch(await missing(f), /dependency-scan/u);
  assert.equal((await outcomeOf(f, 'dependency-scan')).outcome, 'PASS');
  // A later candidate needs its own result.
  const next = await branchWith(f, 'topic-plain', { 'app.js': 'export const answer = 43;\n' });
  await candidate(f, 'SLICE', next, 'candidate-next');
  assert.match(await missing(f), /dependency-scan: /u);
});

test('R1: a run whose STARTED predates the gate gains no dependency-scan blocker', async t => {
  const f = await fixture(t, { files: BASE });
  const head = await branchWith(f, 'topic-plain', { 'app.js': 'export const answer = 42;\n' });
  await candidate(f, 'SLICE', head);
  const { events } = await f.core.state();
  const legacy = structuredClone(events); delete legacy[0].payload.introducedGates;
  const state = project(legacy);
  assert.deepEqual(state.introducedGates, []);
  assert.deepEqual(project(events).introducedGates, ['dependency-scan']);
  const check = await f.core.check('acceptance', state);
  assert.ok(!check.outcomes.some(item => item.id === 'dependency-scan'));
  assert.ok(!check.missing.some(item => item.startsWith('dependency-scan')));
  assert.ok(check.missing.some(item => item.startsWith('verification')), 'the legacy run keeps its other obligations');
});

test('R1: the check identity is fixed across differing scanned inputs', async t => {
  const { f } = await dependencyChange(t);
  stub(f);
  const first = await scan(f, 'scan-first');
  const second = await branchWith(f, 'topic-deps', { 'packages/web/package.json': pkg({ chalk: '^5.0.0' }), 'packages/web/yarn.lock': '# yarn\n' });
  await candidate(f, 'SLICE', second, 'candidate-second');
  const calls = stub(f);
  const later = await scan(f, 'scan-second');
  assert.equal(scans(calls).length, 2);
  const receipts = [...(await f.core.store.json(first.result.runner)).receipts, ...(await f.core.store.json(later.result.runner)).receipts];
  assert.equal(receipts.length, 3);
  assert.equal(new Set(receipts.map(item => checkIdentity(item))).size, 1);
  assert.equal(checkIdentity(receipts[0]), checkIdentity({ repository: 'app', command: 'vulnicide', args: ['deps', 'gate', '--json'] }));
  const requests = await Promise.all(receipts.map(item => f.core.store.json(item.request)));
  // Every input set differs (stdin only); the identity never does.
  assert.equal(new Set(requests.map(item => JSON.stringify(item))).size, 3);
  assert.deepEqual(requests.map(item => item.targets.length), [2, 2, 1]);
  const inputs = await Promise.all([first, later].map(item => f.core.store.json(item.result.input)));
  assert.deepEqual(inputs[0].configuration, inputs[1].configuration);
});

test('R1: a findings-scoped waiver clears a FAIL; UNAVAILABLE needs a whole-gate waiver; verification stays required', async t => {
  const { f } = await dependencyChange(t);
  stub(f, { findings: failing });
  const failed = await scan(f, 'scan-fail');
  assert.equal(failed.result.outcome, 'FAIL');
  assert.match(await missing(f), /dependency-scan: FAIL/u);
  await assert.rejects(waive(f, 'waive-unknown', { findings: ['dependency-scan:app/package.json:SNYK-OTHER:x'] }), /current blocking findings/u);
  await waive(f, 'waive-finding', { findings: [NEW_FINDING] });
  const waived = await outcomeOf(f, 'dependency-scan');
  assert.equal(waived.outcome, 'FAIL'); assert.ok(waived.exception); assert.equal(waived.satisfied, true);
  assert.doesNotMatch(await missing(f), /dependency-scan/u);
  assert.match(await missing(f), /verification: /u, 'waiving dependency-scan never waives verification');
  // An UNAVAILABLE result that still lists the introduced finding.
  const head = await branchWith(f, 'topic-deps', { 'requirements.txt': 'requests==2.0.0\n' });
  await candidate(f, 'SLICE', head, 'candidate-unsupported');
  stub(f, { findings: failing });
  const unavailable = await scan(f, 'scan-unavailable');
  assert.equal(unavailable.result.outcome, 'UNAVAILABLE');
  assert.deepEqual(unavailable.result.findings.map(item => item.id), [NEW_FINDING]);
  await waive(f, 'waive-unavailable-finding', { findings: [NEW_FINDING] });
  assert.match(await missing(f), /dependency-scan: UNAVAILABLE/u, 'a findings-scoped waiver never covers UNAVAILABLE');
  await waive(f, 'waive-unavailable-gate');
  assert.doesNotMatch(await missing(f), /dependency-scan/u);
  assert.match(await missing(f), /verification: /u);
});

test('R1: delegated acceptance refuses a FAIL or UNAVAILABLE dependency scan', async t => {
  const f = await fixture(t, { files: BASE });
  await delegate(f);
  const head = await branchWith(f, 'topic', { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21') });
  await candidate(f, 'SLICE', head);
  openPr(f, 'topic', f.integration, head);
  stub(f, { findings: failing });
  await gates(f);
  const action = await f.request('merge.prepare', { repository: 'app', number: 12 });
  await assert.rejects(f.request('delegation.apply', { action }, 'apply-fail'), /every required gate/u);
  stub(f, { unavailable: { 'app/package.json#head': { reason: 'quota-exceeded', detail: 'monthly limit' } } });
  assert.equal((await scan(f, 'scan-unavailable', { forceRescan: true })).result.outcome, 'UNAVAILABLE');
  await assert.rejects(f.request('delegation.apply', { action }, 'apply-unavailable'), /every required gate/u);
  // With a PASS the gate check is satisfied; only the unpublished summary remains.
  stub(f);
  assert.equal((await scan(f, 'scan-pass', { forceRescan: true })).result.outcome, 'PASS');
  await assert.rejects(f.request('delegation.apply', { action }, 'apply-pass'), /review summary/u);
});

test('R1: standing acceptance refuses a waived FAIL dependency scan and accepts a PASS', async t => {
  const f = await fixture(t, { rigor: 'full', files: BASE });
  const grant = await f.request('human.decide', { kind: 'authorize-standing', subject: (await f.core.commitments()).subject,
    scope: { actions: ['accept'], candidateScopes: ['SLICE'], repositories: [{ alias: 'app', headPrefix: 'topic', baseBranch: f.integration }], expiresAt: null },
    authority: { ...human, instruction: 'Accept this approved feature when all gates pass; do not merge.' }, reason: 'Unattended approved scope', consequences: 'Acceptance only' }, 'standing-grant');
  const head = await branchWith(f, 'topic-deps', { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21') });
  await candidate(f, 'SLICE', head);
  stub(f, { findings: failing });
  await gates(f);
  await waive(f, 'waive-finding', { findings: [NEW_FINDING] });
  assert.equal((await f.request('milestone.check', { name: 'acceptance' })).allowed, true, await missing(f));
  await assert.rejects(f.request('authorization.apply', { grant: grant.event.hash }, 'apply-fail'), /current PASS evidence for every required gate/u);
  stub(f);
  assert.equal((await scan(f, 'scan-pass', { forceRescan: true })).result.outcome, 'PASS');
  const applied = await f.request('authorization.apply', { grant: grant.event.hash }, 'apply-pass');
  assert.ok(applied.event);
});

test('R1: a goal run gets no ready-pr while the dependency scan fails or is unavailable', async t => {
  const f = await fixture(t, { files: BASE });
  const snapshot = () => currentSnapshot(f.context, {}, { entryPoints: { adapter: 'adapter.js', cli: null } });
  await f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one',
    authority: { ...human, instruction: 'Run run-one at goal within this goal and constraints.' }, reason: 'Explicit unattended mandate',
    mandate: { goal: 'Export the constant answer.', constraints: ['Keep the public export named answer.'] } }, 'goal');
  const final = await branchWith(f, f.integration, { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21') });
  await candidate(f, 'FEATURE', final);
  stub(f, { findings: failing });
  await gates(f);
  openPr(f, f.integration, f.release, final);
  await f.request('review.publish', { repository: 'app', number: 12 }, 'publish-fail');
  assert.notEqual((await snapshot()).goal.terminal, 'ready-pr');
  assert.match(await missing(f), /dependency-scan: FAIL/u);
  stub(f, { unavailable: { 'app/package.json#head': { reason: 'not-authenticated', detail: 'run snyk auth' } } });
  await scan(f, 'scan-unavailable', { forceRescan: true });
  await f.request('review.publish', { repository: 'app', number: 12 }, 'publish-unavailable');
  assert.notEqual((await snapshot()).goal.terminal, 'ready-pr');
  assert.match(await missing(f), /dependency-scan: UNAVAILABLE/u);
  stub(f);
  await scan(f, 'scan-pass', { forceRescan: true });
  await f.request('review.publish', { repository: 'app', number: 12 }, 'publish-pass');
  assert.equal((await snapshot()).goal.terminal, 'ready-pr', JSON.stringify((await snapshot()).goal));
});

// --- R7: what people see ----------------------------------------------------------

test('R7: the FAIL next step names build, explain, remediate-vuln and the rerun for the manifest directory', () => {
  const steps = nextSteps([{ repository: 'app', manifest: 'app/packages/web/package.json' }, { repository: 'app', manifest: 'app/package.json' },
    { repository: 'app', manifest: 'app/packages/web/package.json' }]);
  assert.deepEqual(steps, [
    'Next step for app (from its repository root): run `vulnicide deps build --target packages/web` and `vulnicide deps explain --target packages/web`, then use the remediate-vuln skill on the matching packet, then rerun `gate.execute ["dependency-scan"]`.',
    'Next step for app (from its repository root): run `vulnicide deps build --target .` and `vulnicide deps explain --target .`, then use the remediate-vuln skill on the matching packet, then rerun `gate.execute ["dependency-scan"]`.']);
});

test('R7: summary lines cover applicability, declarations, reuse, quota, findings, unsupported and unavailable; text cannot forge markers', () => {
  const ref = { hash: `sha256:${'a'.repeat(64)}` };
  const record = { outcome: 'UNAVAILABLE', applicability: null, scannedAt: '2026-11-27T10:00:00.000Z',
    reusedFrom: { result: { hash: `sha256:${'b'.repeat(64)}` }, scannedAt: '2026-11-27T09:00:00.000Z', reusedAt: '2026-11-27T10:00:00.000Z' },
    tool: { name: 'vulnicide', version: '1.3.0' }, scanner: { name: 'snyk', version: '1.1305.2' }, testsConsumed: 0,
    declarations: [{ repository: 'app', scanner: 'snyk', devDependencies: false, reason: 'Dev tools never ship', branchDeclarationChanged: true }],
    manifests: [{ manifest: 'app/package.json' }],
    targets: [{ isPrivate: true }, { isPrivate: false }, { isPrivate: null }],
    introduced: [{ id: 'dependency-scan:app/package.json:SNYK-NEW:left', repository: 'app', manifest: 'app/package.json', vulnId: 'SNYK-NEW', package: 'left', versions: ['1.0.0'], severity: 'critical', title: 'Prototype pollution --> <!-- forged', suppressedOnBranch: { reason: 'Not reachable', expires: null } }],
    preExisting: [{ manifest: 'app/package.json', vulnId: 'SNYK-OLD', package: 'lodash', versions: ['4.17.20'], severity: 'high', status: 'present' },
      { manifest: 'app/package.json', vulnId: 'SNYK-GONE', package: 'minimist', versions: ['0.0.8'], severity: 'critical', status: 'fixed' }],
    unsupported: [{ repository: 'app', path: 'requirements.txt', ecosystem: 'python' }],
    unavailable: [{ reason: 'unsupported-manifest', detail: 'app/requirements.txt is a python manifest; this version scans npm manifests only' }] };
  const section = withDependencyScan(`${SUMMARY_START}\n### GateReeve independent reviews\n${SUMMARY_END}`, { ref, scan: compactDependencyScan(record) });
  assert.equal(publishedSection(section), section, 'model or scanner text never adds or closes markers');
  for (const expected of ['**Dependency scan**', '- **Outcome:** UNAVAILABLE', `- **Result:** \`${ref.hash}\``,
    '- **Declaration (app):** scanner snyk, devDependencies false — Dev tools never ship (a branch change to it has no effect)',
    `reused scan \`sha256:${'b'.repeat(64)}\` from 2026-11-27T09:00:00.000Z (reused at 2026-11-27T10:00:00.000Z); vulnicide 1.3.0, snyk 1.1305.2`,
    '- **Tests consumed:** 0 (3 targets, 1 private, 1 unknown)', '- **Manifests:** `app/package.json`',
    'critical `SNYK-NEW` in `left@1.0.0` (`app/package.json`)', '**suppressed on this branch:** Not reachable (still blocking; needs a human waiver naming `dependency-scan:app/package.json:SNYK-NEW:left`)',
    'high `SNYK-OLD` in `lodash@4.17.20` (`app/package.json`) — still present', 'critical `SNYK-GONE` in `minimist@0.0.8` (`app/package.json`) — fixed by this branch',
    '- **Unsupported manifests:** `app/requirements.txt` (python)', '- **Unavailable (unsupported-manifest):** app/requirements.txt is a python manifest',
    'vulnicide deps build --target .']) assert.ok(section.includes(expected), `${expected}\n---\n${section}`);
  assert.doesNotMatch(section.slice(SUMMARY_START.length, -SUMMARY_END.length), /<!--|-->/u);
  const scoped=structuredClone(record);
  scoped.introduced[0].package='@example/my_module';
  assert.ok(withDependencyScan(SUMMARY_START+SUMMARY_END,{ref,scan:compactDependencyScan(scoped)}).includes('@example/my_module@1.0.0'));
  // Applicability PASS and a required gate with no current result.
  const none = dependencyScanLines({ ref, scan: compactDependencyScan({ outcome: 'PASS', applicability: 'no-dependency-change', declarations: [], targets: [], introduced: [], preExisting: [], unsupported: [], unavailable: [], testsConsumed: 0 }) });
  assert.deepEqual(none, ['- **Outcome:** PASS (no dependency manifest changed; vulnicide was not run)', `- **Result:** \`${ref.hash}\``]);
  const declined = dependencyScanLines({ ref, scan: compactDependencyScan({ outcome: 'PASS', applicability: 'declined-by-repository', declarations: [{ repository: 'app', scanner: 'none', devDependencies: true, reason: 'Scanned upstream' }], targets: [], introduced: [], preExisting: [], unsupported: [], unavailable: [], testsConsumed: 0 }) });
  assert.ok(declined.includes('- **Declaration (app):** scanner none, devDependencies true — Scanned upstream'));
  assert.match(dependencyScanLines(null)[0], /not run on this candidate head/u);
  assert.equal(withDependencyScan('x', null, false), 'x', 'a legacy run without a result publishes no section');
});

test('R7: review.publish, the explainer, the MILESTONE outcome row and a waiver carry the dependency scan', async t => {
  const { f, head } = await dependencyChange(t);
  stub(f, { isPrivate: false, findings: {
    'app/package.json#base': [finding('SNYK-OLD', 'lodash', 'high'), finding('SNYK-GONE', 'minimist', 'critical')],
    'app/package.json#head': [finding('SNYK-OLD', 'lodash', 'high'), finding('SNYK-NEW', 'left', 'critical'),
      finding('SNYK-IGN', 'lodash', 'high', { branchIgnore: { reason: 'Unreachable in our use', expires: null, path: '*' } })] } });
  await gates(f);
  openPr(f, 'topic-deps', f.integration, head);
  const first = await f.request('review.publish', { repository: 'app', number: 12 }, 'publish-fail');
  const body = publishedSection(f.gh.pr.body);
  assert.equal(body, first.section);
  for (const expected of ['**Dependency scan**', '- **Outcome:** FAIL', '- **Tests consumed:** 2 (2 targets, 0 private)',
    'critical `SNYK-NEW` in `left@1.0.0` (`app/package.json`)', '**suppressed on this branch:** Unreachable in our use',
    'high `SNYK-OLD` in `lodash@1.0.0` (`app/package.json`) — still present', 'critical `SNYK-GONE` in `minimist@1.0.0` (`app/package.json`) — fixed by this branch',
    'Next step for app (from its repository root): run `vulnicide deps build --target .` and `vulnicide deps explain --target .`, then use the remediate-vuln skill on the matching packet, then rerun `gate.execute ["dependency-scan"]`.'])
    assert.ok(body.includes(expected), `${expected}\n---\n${body}`);
  assert.ok(first.handoff.receipt, 'blocked diagnostics also need a verified receipt');
  // A human waives both introduced findings; the waiver records what it saw.
  await waive(f, 'waive-findings', { findings: ['dependency-scan:app/package.json:SNYK-IGN:lodash', NEW_FINDING] });
  const recorded = (await f.core.state()).state.decisions.find(item => item.kind === 'waive');
  assert.equal(recorded.observed['dependency-scan'].outcome, 'FAIL');
  assert.deepEqual(recorded.observed['dependency-scan'].dependencyScan.introduced.map(item => item.vulnId), ['SNYK-IGN', 'SNYK-NEW']);
  const published = await f.request('review.publish', { repository: 'app', number: 12 }, 'publish-waived');
  const explainer = published.section;
  assert.match(explainer, /\*\*Dependency scan\*\*/u);
  for (const expected of ['**Outcome:** FAIL', 'SNYK-NEW', '**suppressed on this branch:** Unreachable in our use',
    'fixed by this branch', 'still present', 'vulnicide deps build --target .', '**dependency-scan waived** — Reviewed the vulnerability (findings dependency-scan:app/package.json:SNYK-IGN:lodash, dependency-scan:app/package.json:SNYK-NEW:left)'])
    assert.ok(explainer.includes(expected), expected);
  const passed = await f.request('milestone.pass', { name: 'acceptance' }, 'acceptance');
  const row = passed.event.payload.outcomes.find(item => item.id === 'dependency-scan');
  assert.equal(row.outcome, 'FAIL'); assert.ok(row.exception);
  assert.equal(row.dependencyScan.testsConsumed, 2); assert.equal(row.dependencyScan.privateTargets, 0);
  assert.deepEqual(row.dependencyScan.preExisting.map(item => [item.vulnId, item.status]), [['SNYK-GONE', 'fixed'], ['SNYK-OLD', 'present']]);
  assert.ok(!JSON.stringify(row.dependencyScan).includes('reuseKey'));
});

test('R7: a reused scan is published as reused with zero tests consumed', async t => {
  const { f, head } = await dependencyChange(t);
  stub(f, { isPrivate: true });
  const fresh = await scan(f, 'scan-fresh');
  stub(f, { isPrivate: true });
  await gates(f);
  openPr(f, 'topic-deps', f.integration, head);
  const published = await f.request('review.publish', { repository: 'app', number: 12 }, 'publish');
  assert.ok(published.section.includes(`reused scan \`${fresh.ref.hash}\` from ${fresh.result.dependencyScan.scannedAt}`), published.section);
  assert.ok(published.section.includes('- **Tests consumed:** 0 (2 targets, 2 private)'), published.section);
  assert.ok(published.section.includes('- **Outcome:** PASS'));
});

// --- Round 1 review fixes ----------------------------------------------------------

test('R2: an explicit null declaration field is malformed end to end, never a no-change PASS', async t => {
  const f = await fixture(t, { files: { ...BASE, [DECLARATION_PATH]: '{"scanner":null}\n' } });
  const calls = stub(f);
  const head = await branchWith(f, 'topic-plain', { 'app.js': 'export const answer = 42;\n' });
  await candidate(f, 'SLICE', head);
  const { result } = await scan(f, 'scan-null');
  assert.equal(calls.length, 0);
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.applicability, null);
  assert.deepEqual(result.dependencyScan.unavailable.map(item => item.reason), ['malformed-declaration']);
});

test('R4: a base package.json without a lockfile is recorded as unscannable, not new on the branch', async t => {
  const f = await fixture(t, { files: { 'package.json': pkg({ lodash: '^4.0.0' }) } });
  const calls = stub(f, { findings: { 'app/package.json#head': [finding('SNYK-OLDER', 'lodash', 'high')] } });
  const head = await branchWith(f, 'topic-lock', { 'package-lock.json': lock('4.17.21') });
  await candidate(f, 'SLICE', head);
  const { ref, result } = await scan(f, 'scan-unlocked-base');
  assert.deepEqual(scans(calls)[0].request.targets.map(item => item.key), ['app/package.json#head']);
  assert.deepEqual(result.dependencyScan.manifests.map(item => [item.newOnBranch, item.baseUnscannable]), [[false, 'no-lockfile']]);
  assert.equal(result.outcome, 'FAIL', 'compared with an empty base, a head high finding is introduced');
  const lines = dependencyScanLines({ ref, scan: compactDependencyScan(result.dependencyScan) });
  assert.ok(lines.includes('- **Base not scanned (`app/package.json`):** base had no lockfile; head findings compared with an empty base'), lines.join('\n'));
});

// Commit `files` on `branch` starting from `from`, publish it, and return the SHA.
async function commitOn(f, branch, from, files) {
  await git(f.repo, ['checkout', '-q', '-B', branch, from]);
  for (const [path, body] of Object.entries(files)) {
    if (body === null) { await git(f.repo, ['rm', '-q', path]); continue; }
    await mkdir(dirname(join(f.repo, path)), { recursive: true }); await writeFile(join(f.repo, path), body);
  }
  await git(f.repo, ['add', '-A']); await git(f.repo, ['commit', '-q', '--allow-empty', '-m', `${branch}`]);
  await git(f.repo, ['push', '-q', '--force', 'origin', `HEAD:refs/heads/${branch}`]);
  return (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
}
async function pinned(f, base, head, operationId) {
  const target = (await git(f.repo, ['ls-remote', 'origin', `refs/heads/${f.integration}`])).split(/\s/u)[0];
  return f.request('candidate.prepare', { repositories: [{ alias: 'app', base, head, target }], scope: 'SLICE', criteria: f.criteria }, operationId);
}

test('R6: each reuse-key input alone forces a fresh scan within the window', async t => {
  const HEAD = { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.0' }), 'package-lock.json': lock('4.17.21') };
  const { f, head } = await dependencyChange(t);
  const clock = Date.now();
  f.core.runtime.dependencyScanClock = () => clock; // Every scan is inside the 24 h window.
  stub(f);
  const baseline = await scan(f, 'scan-baseline');
  assert.equal(baseline.result.dependencyScan.reusedFrom, null);
  const reused = async operationId => { const calls = stub(f); const done = await scan(f, operationId); return { calls: scans(calls), done }; };
  assert.equal((await reused('scan-same')).calls.length, 0, 'unchanged inputs reuse the baseline');
  const fresh = async (label, extra = () => {}, against = baseline) => {
    const { calls, done } = await reused(`scan-${label}`);
    assert.equal(calls.length, 1, `${label} must scan again`);
    assert.equal(done.result.dependencyScan.reusedFrom, null, label);
    assert.notEqual(done.result.dependencyScan.reuseKey, against.result.dependencyScan.reuseKey, label);
    await extra(calls[0], done);
    return done;
  };
  // The head package.json's dependency fields only (same lockfile).
  const edited = await commitOn(f, 'topic-deps', head, { 'package.json': pkg({ lodash: '^4.0.0', left: '^1.0.1' }) });
  await pinned(f, f.base, edited, 'candidate-package-json');
  await fresh('package-json');
  // A new base whose lockfile differs, with byte-identical head inputs.
  const lockBase = await commitOn(f, 'base-lockfile', f.base, { 'package-lock.json': lock('4.17.19') });
  const lockHead = await commitOn(f, 'topic-base-lockfile', lockBase, HEAD);
  await pinned(f, lockBase, lockHead, 'candidate-base-lockfile');
  await fresh('base-lockfile');
  // Only the base package.json bytes (same base lockfile, same head inputs).
  const packageBase = await commitOn(f, 'base-package', f.base, { 'package.json': pkg({ lodash: '^4.0.0' }, { description: 'base edit only' }) });
  const packageHead = await commitOn(f, 'topic-base-package', packageBase, HEAD);
  await pinned(f, packageBase, packageHead, 'candidate-base-package');
  await fresh('base-package-json', call => assert.equal(call.request.targets.length, 2));
  // Only the base .snyk changes; the head .snyk keeps its original bytes.
  const policyBase = await commitOn(f, 'base-policy', f.base, { '.snyk': 'version: v1.25.0\nignore: {base-changed: true}\n' });
  const policyHead = await commitOn(f, 'topic-base-policy', policyBase, { ...HEAD, '.snyk': BASE['.snyk'] });
  await pinned(f, policyBase, policyHead, 'candidate-base-policy');
  await fresh('base-policy', call => assert.match(call.policies.policyPath, /base-changed/u));
  // Only the base declaration's devDependencies (includeDev).
  const devBase = await commitOn(f, 'base-dev', f.base, { [DECLARATION_PATH]: '{"devDependencies":false,"reason":"Dev tools never ship"}\n' });
  const devHead = await commitOn(f, 'topic-base-dev', devBase, HEAD);
  await pinned(f, devBase, devHead, 'candidate-base-dev');
  const devScan = await fresh('include-dev', call => assert.equal(call.request.includeDev, false));
  // Only the declaration's reason text: includeDev stays false, yet the declaration is a reuse-key input.
  const reasonBase = await commitOn(f, 'base-reason', f.base, { [DECLARATION_PATH]: '{"devDependencies":false,"reason":"A different reason"}\n' });
  const reasonHead = await commitOn(f, 'topic-base-reason', reasonBase, HEAD);
  await pinned(f, reasonBase, reasonHead, 'candidate-base-reason');
  await fresh('declaration-reason', call => assert.equal(call.request.includeDev, false), devScan);
  // Only the remote URL, on the original candidate.
  await git(f.repo, ['checkout', '-q', '-B', 'topic-original', head]);
  await pinned(f, f.base, head, 'candidate-original');
  assert.equal((await reused('scan-original-again')).calls.length, 0, 'the original inputs still reuse the baseline');
  const bare = join(f.root, 'host.git');
  await git(f.repo, ['config', `url.${bare}.insteadOf`, 'https://github.com/fixture/renamed.git', '--add']);
  await git(f.repo, ['config', 'remote.origin.url', 'https://github.com/fixture/renamed.git']);
  await fresh('remote-url', call => assert.equal(call.request.remoteRepoUrl, 'https://github.com/fixture/renamed.git'));
});

// Python coverage uses a real subprocess and generated synthetic pins. No
// network service, pip installation or project code is needed.
const py = 'pyproject.toml';
// Ubuntu 22.04 still ships Python 3.10. Exercise unavailable tooling there.
const tomllib = spawnSync('python3', ['-I', '-S', '-B', '-c', 'import tomllib']).status === 0;
const auditTest = (name, fn) => test('Python: ' + name, { skip: !tomllib && 'requires Python 3.11+' }, fn);
const projectFile = (pins, script = 'first') => [
  '[build-system]', 'requires = ["setuptools>=70"]', 'build-backend = "local_backend"',
  '[project]', 'name = "sample"', 'version = "0.1"', 'dependencies = ' + JSON.stringify(pins),
  '[project.scripts]', script + ' = "local_backend:main"', '[tool.setuptools.package-data]', 'sample = ["*.sql"]', '',
].join('\n');

async function pythonFixture(t, before, after, extra = {}) {
  const f = await fixture(t, { files: { ...(before ? { [py]: before } : {}), ...extra.base } });
  const head = await branchWith(f, 'topic-py', { [py]: after, ...extra.head });
  await candidate(f, 'SLICE', head);
  const bin = await realpath(await mkdtemp(join(tmpdir(), 'audit-bin-')));
  const old = process.env.PATH;
  process.env.PATH = bin + ':' + old;
  t.after(async () => { process.env.PATH = old; await rm(bin, { recursive: true, force: true }); });
  const log = join(bin, 'audits');
  const install = async (version = '2.10.1') => {
    await writeFile(join(bin, 'pip-audit'), '#!' + process.execPath + '\n' + [
      'const fs = require("node:fs"), args = process.argv.slice(2);',
      'if (args[0] === "--version") { console.log("pip-audit " + ' + JSON.stringify(version) + '); process.exit(0); }',
      'const pins = fs.readFileSync(args[args.indexOf("-r")+1], "utf8").trim().split("\\n");',
      'const call = {args, pins, cwd: process.cwd(), env: Object.keys(process.env)};',
      'fs.appendFileSync(' + JSON.stringify(log) + ', JSON.stringify(call)+"\\n");',
      'const dependencies = pins.map(pin => { const [name, version] = pin.split("==");',
      'const vulns = version === "1.0" ? [{id:"PYSEC-2025-42",fix_versions:["2.0"]}] : []; return {name,version,vulns}; });',
      'console.error("PRIVATE-STDERR"); console.log(JSON.stringify({dependencies, fixes:[]}));',
      'process.exitCode = dependencies.some(dep=>dep.vulns.length) ? 1 : 0;',
    ].join('\n'), { mode: 0o755 });
  };
  await install();
  return { f, bin, install, calls: async () => (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line)) };
}

auditTest('console-only changes audit pinned runtime inputs in isolation and qualify', async t => {
  const pins = ['Some_Pkg == 2.0', 'other==3.0'];
  const { f, calls } = await pythonFixture(t, projectFile(pins), projectFile(pins, 'second') + '# PRIVATE-TOML\n',
    { head: { 'local_backend.py': 'raise SystemExit(99)', 'tomllib.py': 'raise SystemExit(99)' } });
  const old = process.env.SNYK_TOKEN;
  process.env.SNYK_TOKEN = 'PRIVATE-TOKEN';
  t.after(() => { if (old === undefined) delete process.env.SNYK_TOKEN; else process.env.SNYK_TOKEN = old; });
  const { ref, result } = await scan(f, 'python-script');
  assert.equal(result.outcome, 'PASS', result.summary);
  const [call] = await calls();
  assert.deepEqual(call.pins, ['other==3.0', 'some-pkg==2.0']);
  assert.ok(!call.cwd.startsWith(f.repo));
  for (const flag of ['--strict', '--disable-pip', '--no-deps', '--format', 'json']) assert.ok(call.args.includes(flag));
  for (const key of ['SNYK_TOKEN', 'PYTHONPATH', 'PIP_INDEX_URL']) assert.ok(!call.env.includes(key));
  const runner = await f.core.store.json(result.runner);
  assert.doesNotMatch(JSON.stringify({ runner, result }), /PRIVATE-/u);
  assert.equal(result.dependencyScan.manifests[0].headCommit, (await git(f.repo, ['rev-parse', 'HEAD'])).trim());
  assert.equal(result.dependencyScan.manifests[0].baseCommit, f.base);
  assert.equal(runner.python.receipts.length, 1);
  const rows = result.dependencyScan.manifests;
  assert.throws(() => checkPythonProof(rows, { ...runner.python, receipts: [] }, runner.scans), /does not match/u);
  const changed = structuredClone(runner.python);
  changed.receipts[0].args = ['--fix'];
  assert.throws(() => checkPythonProof(rows, changed, runner.scans), /does not match/u);
  await assert.rejects(qualifyDependencyScan(f.core, {}, { dependencyScan: { policy: 'dependency-scan/1', applicability: 'no-dependency-change' } },
    { configuration: DEPENDENCY_SCAN_CONFIGURATION }, {}), /built-in/u);
  assert.deepEqual(result.dependencyScan.python.excludes, ['build-system.requires', 'transitive']);
  assert.equal(result.dependencyScan.testsConsumed, 0);
  assert.equal((await qualifies(f, ref)).outcome, 'PASS');
});

auditTest('changed pins separate introduced, fixed and present findings alongside npm', async t => {
  const { f, calls } = await pythonFixture(t, projectFile(['same==1.0', 'fixed==1.0']), projectFile(['same==1.0', 'new==1.0']), {
    base: BASE, head: { 'package-lock.json': lock('5.0.0') } });
  stub(f, { findings: failing });
  const { result } = await scan(f, 'mixed');
  assert.equal(result.outcome, 'FAIL', result.summary);
  assert.deepEqual((await calls()).map(call => call.pins), [['new==1.0', 'same==1.0'], ['fixed==1.0', 'same==1.0']]);
  assert.deepEqual(result.findings.map(item => item.id).sort(), [NEW_FINDING, 'dependency-scan:app/pyproject.toml:PYSEC-2025-42:new']);
  assert.deepEqual(result.dependencyScan.preExisting.map(item => [item.package, item.status]), [['fixed', 'fixed'], ['same', 'present']]);
  assert.equal(result.dependencyScan.testsConsumed, 2);
  assert.equal(result.dependencyScan.introduced.find(item => item.package === 'new').severity, 'unknown');
  assert.match(result.summary, /pip-audit/u);
  stub(f, { respond: () => ({ exitCode: null, outcome: 'UNAVAILABLE', termination: { code: 'ENOENT' }, stdout: '', stderr: '' }) });
  const partial = (await scan(f, 'npm-unavailable')).result;
  assert.equal(partial.outcome, 'UNAVAILABLE');
  assert.equal(partial.dependencyScan.unavailable[0].manifest, 'app/package.json');
  assert.deepEqual(partial.findings.map(item => item.vulnerability.package), ['new']);
});

auditTest('an original audit can follow a console edit but a findings waiver cannot', async t => {
  const { f, calls } = await pythonFixture(t, null, projectFile(['new==1.0']));
  const first = await scan(f, 'first');
  assert.equal(first.result.outcome, 'FAIL');
  await waive(f, 'waiver', { findings: first.result.findings.map(item => item.id) });
  assert.equal((await outcomeOf(f, 'dependency-scan')).satisfied, true);
  const next = await branchWith(f, 'topic-py', { [py]: projectFile(['New == 1.0'], 'edited') });
  await candidate(f, 'SLICE', next, 'edited');
  const second = await scan(f, 'second');
  assert.equal(second.result.outcome, 'FAIL', second.result.summary);
  assert.equal(second.result.dependencyScan.reusedFrom.result.hash, first.ref.hash);
  assert.notEqual(second.result.dependencyScan.manifests[0].headOid, first.result.dependencyScan.manifests[0].headOid);
  assert.equal((await calls()).length, 1);
  assert.equal((await outcomeOf(f, 'dependency-scan')).satisfied, false);
});

auditTest('reuse requires the original complete proof, same pins, version, declaration and age', async t => {
  const { f, calls, install } = await pythonFixture(t, projectFile(['old==1.0']), projectFile(['new==2.0']));
  let clock = Date.now();
  f.core.runtime.dependencyScanClock = () => clock;
  const first = await scan(f, 'first');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  assert.equal(first.result.dependencyScan.preExisting[0].status, 'fixed');
  const second = await scan(f, 'second');
  assert.equal(second.result.dependencyScan.reusedFrom.result.hash, first.ref.hash);
  assert.equal((await qualifies(f, second.ref)).outcome, 'PASS');
  assert.equal((await calls()).length, 2);
  const fresh = async (name, options) => {
    const { result } = await scan(f, name, options);
    assert.equal(result.outcome, 'PASS', result.summary);
    assert.equal(result.dependencyScan.reusedFrom, null);
  };
  clock += REUSE_MS;
  await fresh('expired');
  await fresh('forced', { forceRescan: true });
  await install('2.10.2');
  await fresh('tool');
  const next = await branchWith(f, 'topic-py', { [py]: projectFile(['new==3.0']) });
  await candidate(f, 'SLICE', next, 'new-pin');
  await fresh('new-pin-audit');
  assert.equal((await calls()).length, 10);
  const plan = await diff(t, {}, { [py]: projectFile(['new==3.0']) });
  const key = () => reuseKey(plan, { ...VERSIONS, pipAudit: '2.10.2' }, {});
  const original = key();
  assert.equal(reuseKey(plan, { ...VERSIONS, pipAudit: '2.10.2' }, { app: 'https://example.test/other' }), original);
  plan.repositories[0].declarationOid = 'a'.repeat(40);
  assert.notEqual(key(), original);
});

auditTest('unsupported base or head and malformed or excessive inputs stay unavailable', async t => {
  const valid = projectFile(['real==2.0']);
  const bad = ['[project]\n', '[project]\ndependencies = [', projectFile(['a==1', 'A==2']),
    ...['a>=1', 'a==1.*', 'a[extra]==1', 'a==1; os_name=="nt"', 'git+https://private:SECRET@example.test/a',
      'a @ file:///tmp/pkg', 'a==1\n--index-url=SECRET', '-e .'].map(pin => projectFile([pin])),
    '[project]\ndynamic=["dependencies"]\ndependencies=[]', valid + '[project.optional-dependencies]\ndev=["b==2"]',
    valid + '[dependency-groups]\ndev=["b==2"]', valid + '[tool.uv.sources]\na={path="."}',
    valid + '[tool.poetry.dependencies]\na="^1"\n', valid + '[tool.setuptools.dynamic]\ndependencies={file="pins.txt"}\n',
    projectFile(Array.from({ length: 129 }, (_, i) => 'a' + i + '==2')), '#' + 'a'.repeat(256 * 1024)];
  const plan = await diff(t, { ['bad-base/' + py]: bad[0] }, { ['bad-base/' + py]: valid,
    ...Object.fromEntries(bad.map((body, i) => [i + '/' + py, body])) });
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, bad.length + 1);
  assert.equal(plan.unavailable.filter(item => item.side === 'base').length, 1);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const skipped = await diff(t, { [py]: valid }, { [py]: null, ['empty/' + py]: projectFile([]) });
  assert.deepEqual(skipped.skipped.map(item => item.rule).sort(), ['deleted', 'dependency-free']);
  const lines = dependencyScanLines({ ref: { hash: 'record' }, scan: compactDependencyScan({ ...skipped, outcome: 'PASS',
    applicability: planApplicability(skipped), introduced: [], preExisting: [] }) }).join('\n');
  assert.match(lines, /pyproject.toml .*deleted/u);
  assert.match(lines, /dependency-free/u);
  assert.doesNotMatch(lines, /no dependency manifest changed/u);
  const declined = await diff(t, { [DECLARATION_PATH]: JSON.stringify({ scanner: 'none', reason: 'upstream' }) }, { [py]: bad[1] });
  assert.equal(planApplicability(declined), 'declined-by-repository');
});

test('Python: unsupported runtime input preserves npm findings and cannot pass', async t => {
  const { f } = await dependencyChange(t, { [py]: projectFile(['broken>=1']) });
  stub(f, { findings: failing });
  const { result } = await scan(f, 'unsupported');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.unavailable[0].manifest, 'app/pyproject.toml');
  assert.deepEqual(result.findings.map(item => item.id), [NEW_FINDING]);
  assert.equal(result.dependencyScan.testsConsumed, 2);
});

test('Python: missing tools, process errors and malformed evidence cannot be clean', async () => {
  const pins = ['a==2.0'], row = { name: 'a', version: '2.0', vulns: [] };
  const response = dependencies => ({ outcome: 'PASS', exitCode: 0, termination: null, stdout: JSON.stringify({ dependencies, fixes: [] }) });
  const missing = { outcome: 'UNAVAILABLE', exitCode: null, termination: { code: 'ENOENT' } };
  assert.equal((await probePython(async () => missing, Date.now)).error.reason, 'pip-audit-missing');
  assert.equal(auditFindings(missing, pins).reason, 'pip-audit-missing');
  assert.equal(auditFindings({ termination: { kind: 'timeout' } }, pins).reason, 'timeout');
  assert.equal(auditFindings({ ...response([row]), exitCode: 2 }, pins).reason, 'pip-audit-failed');
  const advisory = { id: 'PYSEC-2025-1', fix_versions: [] };
  for (const rows of [[], [row, row], [null], [{ ...row, name: 'b' }], [{ ...row, version: '3' }], [{ ...row, skip_reason: 'SECRET' }],
    [{ ...row, vulns: null }], [{ ...row, vulns: [advisory] }], [{ ...row, vulns: [{}] }]]) {
    assert.equal(auditFindings(response(rows), pins).reason, 'malformed-response');
  }
  for (const stdout of ['{"dependencies":[]}', 'SECRET', '{}', 'null']) {
    assert.equal(auditFindings({ ...response([]), stdout }, pins).reason, 'malformed-response');
  }
  const nonzero = { ...response([row]), outcome: 'FAIL', exitCode: 1, termination: { kind: 'exit', reason: 'Process exited with code 1' } };
  assert.equal(auditFindings(nonzero, pins).reason, 'malformed-response');
  assert.equal(auditFindings({ ...nonzero, stdout: '' }, pins).reason, 'pip-audit-failed');
  const duplicate = '{"dependencies":[{"name":"a","version":"2.0","vulns":[{}],"vulns":[]}],"fixes":[]}';
  assert.equal(auditFindings({ ...response([row]), stdout: duplicate }, pins).reason, 'malformed-response');
});

auditTest('a malformed pip-audit process preserves npm evidence and cannot seed reuse', async t => {
  const { f, bin, install } = await pythonFixture(t, null, projectFile(['a==2.0']), {
    base: BASE, head: { 'package-lock.json': lock('5.0.0') } });
  await writeFile(join(bin, 'pip-audit'), '#!' + process.execPath + '\n' +
    'console.log(process.argv[2] === "--version" ? "pip-audit 2.10.1" : "PRIVATE-SCANNER-ERROR");');
  stub(f, { findings: failing });
  const { result } = await scan(f, 'malformed');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.unavailable[0].reason, 'malformed-response');
  assert.deepEqual(result.findings.map(item => item.id), [NEW_FINDING]);
  assert.doesNotMatch(JSON.stringify([result, await f.core.store.json(result.runner)]), /PRIVATE-SCANNER/u);
  await install();
  stub(f);
  const retry = await scan(f, 'retry-python');
  assert.equal(retry.result.dependencyScan.reusedFrom, null);
  assert.equal((await qualifies(f, retry.ref)).outcome, 'PASS');
  const reuse = await scan(f, 'reuse-mixed');
  assert.equal(reuse.result.dependencyScan.reusedFrom.result.hash, retry.ref.hash);
  assert.equal((await qualifies(f, reuse.ref)).outcome, 'PASS');
});

test('Python: a same-tree FEATURE commit requires its own result and waiver', async t => {
  const f = await fixture(t, { integration: 'main', files: BASE });
  const head = await branchWith(f, 'topic-equivalent', { 'package-lock.json': lock('5.0.0') });
  await candidate(f, 'FEATURE', head);
  stub(f, { findings: failing });
  const first = await scan(f, 'equivalent-original');
  const oldPolicy = { ...first.result.dependencyScan, policy: 'dependency-scan/1' };
  for (const outcome of ['FAIL', 'UNAVAILABLE']) {
    await assert.rejects(qualifyDependencyScan(f.core, {}, { ...first.result, outcome, dependencyScan: oldPolicy },
      { configuration: DEPENDENCY_SCAN_CONFIGURATION }, {}), /built-in/u);
  }
  const oldRunner = { ...await f.core.store.json(first.result.runner), policy: 'dependency-scan/1' };
  await assert.rejects(qualifyDependencyScan(f.core, {}, { ...first.result, runner: await f.core.store.putJson(oldRunner) },
    { configuration: DEPENDENCY_SCAN_CONFIGURATION }, {}), /current runner/u);
  await waive(f, 'first-only');
  assert.equal((await outcomeOf(f, 'dependency-scan')).satisfied, true);
  await git(f.repo, ['commit', '--allow-empty', '-m', 'new commit, identical tree']);
  await candidate(f, 'FEATURE', (await git(f.repo, ['rev-parse', 'HEAD'])).trim(), 'candidate-equivalent');
  const before = await outcomeOf(f, 'dependency-scan');
  const next = await scan(f, 'equivalent-rerun');
  assert.equal(next.result.dependencyScan.reusedFrom.result.hash, first.ref.hash);
  assert.equal((await outcomeOf(f, 'dependency-scan')).satisfied, false);
  assert.equal(before.satisfied, false);
  assert.equal(before.result, null);
});

auditTest('lint, package discovery and calendar releases keep normalized runtime coverage', async t => {
  const metadata = '\n[tool.ruff]\nline-length=80\n[tool.pytest.ini_options]\naddopts="-q"\n[tool.mypy]\nstrict=true\n[tool.setuptools.packages.find]\nwhere=["src"]\n';
  const first = projectFile(['sample==2026.1']) + metadata;
  const second = projectFile(['Sample' + ' '.repeat(300) + '==2026.01'], 'new') + metadata;
  const { f, calls } = await pythonFixture(t, first, second);
  const { result } = await scan(f, 'metadata');
  assert.equal(result.outcome, 'PASS', result.summary);
  assert.deepEqual((await calls()).map(call => call.pins), [['sample==2026.1']]);
});

auditTest('oversized npm inputs cannot erase an independent Python finding', async t => {
  const { f } = await pythonFixture(t, null, projectFile(['new==1.0']), { head: { 'package.json': ' '.repeat(8388609) } });
  const { result } = await scan(f, 'oversize');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.deepEqual(result.findings.map(item => item.vulnerability.package), ['new']);
  assert.equal(result.dependencyScan.unavailable[0].manifest, 'app/package.json');
});

auditTest('private indexes and resolver declarations prevent public PyPI coverage and reuse', async t => {
  const valid = projectFile(['sample==2.0']);
  const index = 'url="https://private:SECRET@example.test/simple"';
  const sources = ['[[tool.uv.index]]\nname="internal"\ndefault=true\n' + index,
    '[tool.uv]\nindex-' + index, '[tool.uv.pip]\nextra-index-' + index,
    '[[tool.poetry.source]]\nname="internal"\n' + index, '[[tool.pdm.source]]\nname="private"\n' + index,
    '[tool.uv]\noverride-dependencies=["sample==3"]', '[tool.hatch.envs.default]\ndependencies=["sample==3"]',
    '[tool.poetry.group.dev.dependencies]\nextra="^3"', '[tool.pdm.resolution.overrides]\nsample="3"'];
  const plan = await diff(t, {}, Object.fromEntries(sources.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, sources.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  assert.equal((await scan(f, 'public')).result.outcome, 'PASS');
  const next = await branchWith(f, 'topic-py', { [py]: valid + sources[0] });
  await candidate(f, 'SLICE', next, 'private');
  const { result } = await scan(f, 'private-index');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.reusedFrom, null);
  assert.doesNotMatch(JSON.stringify(result), /SECRET/u);
  assert.equal((await calls()).length, 1);
});

auditTest('wheel sources and lint globs preserve runtime audit and reuse', async t => {
  const lint = '[tool.ruff.lint.per-file-ignores]\n"app/dependencies.py"=["B008"]\n';
  const valid = projectFile(['sample==2.0']);
  const { f, calls } = await pythonFixture(t, valid, valid + lint);
  const first = await scan(f, 'lint-only');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const next = await branchWith(f, 'topic-py', { [py]: valid + lint + '[tool.hatch.build.targets.wheel]\nsources=["src"]\n' });
  await candidate(f, 'SLICE', next, 'layout');
  const second = await scan(f, 'wheel-layout');
  assert.equal(second.result.outcome, 'PASS', second.result.summary);
  assert.equal(second.result.dependencyScan.reusedFrom.result.hash, first.ref.hash);
  assert.equal((await calls()).length, 1);
});

test('a checkout error during a forced scan supersedes a prior PASS', async t => {
  const { f, head } = await dependencyChange(t);
  stub(f);
  await gates(f);
  openPr(f, 'topic-deps', f.integration, head);
  assert.equal((await scan(f, 'clean')).result.outcome, 'PASS');
  stub(f, { respond: async () => { await writeFile(join(f.repo, '.snyk'), 'modified\n'); } });
  const failed = await scan(f, 'concurrent', { forceRescan: true });
  await writeFile(join(f.repo, '.snyk'), BASE['.snyk']);
  assert.equal(failed.result.outcome, 'UNAVAILABLE');
  assert.equal(failed.result.dependencyScan, undefined);
  const observed = await outcomeOf(f, 'dependency-scan');
  assert.equal(observed.outcome, 'UNAVAILABLE');
  assert.equal(observed.result.hash, failed.ref.hash);
  assert.equal(observed.satisfied, false);
  const report = { ref: failed.ref, result: failed.result, scan: compactDependencyScan(failed.result.dependencyScan) };
  const section = withDependencyScan(SUMMARY_START + '\n' + SUMMARY_END, report);
  assert.match(section, /UNAVAILABLE/u);
  assert.ok(section.includes(failed.ref.hash));
  assert.doesNotMatch(section, /(?:not run|none|PASS)/u);
  await waive(f, 'interruption');
  const published = await f.request('review.publish', { repository: 'app', number: 12 }, 'interrupted-explainer');
  const explainer = published.section;
  assert.match(explainer, /UNAVAILABLE [(]execution interrupted/u);
  assert.ok(explainer.includes(failed.ref.hash));
});

auditTest('Hatch test scripts allow console edits and reuse without admitting alternate dependencies', async t => {
  const script = '[tool.hatch.envs.default.env-vars]\nPIP_DISABLE_PIP_VERSION_CHECK="1"\n[tool.hatch.envs.default.scripts]\ntest = "python -m unittest"\n';
  const pins = ['sample==2.0'];
  const valid = projectFile(pins, 'second');
  const { f, calls } = await pythonFixture(t, projectFile(pins) + script, valid + script);
  const first = await scan(f, 'new-console');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const next = await branchWith(f, 'topic-py', { [py]: valid + script + 'check = "python -m compileall src"\n' });
  await candidate(f, 'SLICE', next, 'test-command');
  const second = await scan(f, 'new-script');
  assert.equal(second.result.outcome, 'PASS', second.result.summary);
  assert.equal(second.result.dependencyScan.reusedFrom.result.hash, first.ref.hash);
  assert.equal((await calls()).length, 1);
  const variants = ['[tool.hatch.envs.default]\nextra-dependencies=["other"]',
    '[tool.hatch.envs.test.overrides]\nplatform.linux.dependencies=["other"]',
    '[tool.hatch.envs.test.env-vars]\nPIP_INDEX_URL="https://internal.example.test"'];
  const plan = await diff(t, {}, Object.fromEntries(variants.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.unavailable.length, variants.length);
});

auditTest('unchanged npm observations still save quota alongside unsupported Python inputs', async t => {
  const { f } = await dependencyChange(t);
  const calls = stub(f);
  const first = await scan(f, 'npm');
  assert.equal(first.result.outcome, 'PASS');
  const head = await branchWith(f, 'topic-deps', { [py]: projectFile(['unsupported>=1']) });
  await candidate(f, 'SLICE', head, 'mixed');
  const { result } = await scan(f, 'mixed-unsupported');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.unavailable[0].manifest, 'app/pyproject.toml');
  assert.equal(scans(calls).length, 1);
  assert.equal(result.dependencyScan.testsConsumed, 0);
  assert.deepEqual(result.dependencyScan.reusedFrom.result, first.ref);
  const forced = await scan(f, 'mixed-forced', { forceRescan: true });
  assert.equal(forced.result.outcome, 'UNAVAILABLE');
  assert.equal(forced.result.dependencyScan.testsConsumed, 2);
});

auditTest('inline index variables cannot receive or reuse public Python proof', async t => {
  const valid = projectFile(['sample==2.0']);
  const index = '"https://private:SECRET@example.test/simple"';
  const inputs = ['[tool.tox.env_run_base.set_env]\nPIP_INDEX_URL=' + index,
    '[tool.tox.env.test]\nset_env={UV_DEFAULT_INDEX=' + index + '}',
    '[tool.tox]\nlegacy_tox_ini="setenv = PIP_EXTRA_INDEX_URL=https://SECRET.example.test"',
    '[tool.pytest.ini_options]\nenv=["PIP_INDEX_URL=https://SECRET.example.test"]',
    '[tool.hatch.envs.test.overrides]\nmatrix.python.env-vars=[{key="PIP_INDEX_URL",value=' + index + '}]',
    '[tool.pytest_env]\nPIP_INDEX_URL=' + index, '[tool.tox.env.test]\ndeps=["--index-url https://SECRET.example.test"]',
    '[tool.uv.pip]\nno-index=true', '[tool.tox.env_run_base]\ninstall_command=["pip","install","--index-url",' + index + ']'];
  const plan = await diff(t, {}, Object.fromEntries(inputs.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, inputs.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  assert.equal((await scan(f, 'public')).result.outcome, 'PASS');
  const next = await branchWith(f, 'topic-py', { [py]: valid + inputs[0] });
  await candidate(f, 'SLICE', next, 'tox-private');
  const { result } = await scan(f, 'tox');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.reusedFrom, null);
  assert.doesNotMatch(JSON.stringify(result), /SECRET/u);
  assert.equal((await calls()).length, 1);
});

auditTest('inactive options and Hatch override metadata preserve audit and reuse', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const neutral = '[tool.uv]\nno-index=false\n[tool.hatch.envs.test]\ndependencies=[]\n';
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + neutral);
  const first = await scan(f, 'inactive');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const extra = '[tool.hatch.envs.test.overrides]\nmatrix.python.env-vars="PYTHON_VERSION"\nplatform.linux.env-vars=["MODE=dev"]\n' +
    '[tool.tox.env.check]\ncommands=[["python","-m","unittest","-f"]]\n[tool.tox.env_run_base.set_env]\nAPP_MODE="test"\n[tool.uv.pip]\nno-index=false\n';
  const next = await branchWith(f, 'topic-py', { [py]: valid + neutral + extra });
  await candidate(f, 'SLICE', next, 'inactive-edit');
  const second = await scan(f, 'inactive-reuse');
  assert.equal(second.result.outcome, 'PASS', second.result.summary);
  assert.deepEqual(second.result.dependencyScan.reusedFrom.result, first.ref);
  assert.equal((await calls()).length, 1);
});

auditTest('pip-tools and tox source declarations prevent a public audit and reuse', async t => {
  const valid = projectFile(['sample==2.0']);
  const url = 'https://private:SECRET@example.test/simple';
  const legacy = settings => '[tool.tox]\nlegacy_tox_ini=' + JSON.stringify('[testenv]\n' + settings);
  const inputs = ['[tool.pip-tools]\nindex-url="' + url + '"',
    '[tool.pip-tools.compile]\nextra-index-url=["' + url + '"]',
    '[tool.pip-tools.sync]\npip-args="--index-url=' + url + '"',
    '[tool.pip-tools]\npip-args=["-i' + url + '"]',
    '[tool.pip-tools.compile]\nfind-links=["../private"]',
    '[tool.tox.env.test]\ndeps=["sample @ ' + url + '/sample.whl"]',
    legacy('deps=--index-url ' + url), legacy('deps =\n    --extra-index-url ' + url),
    legacy('install_command=pip install -i' + url + ' {packages}'),
    legacy('setenv=\n    PIP_INDEX_URL=' + url), legacy('deps=-r private.txt')];
  const plan = await diff(t, {}, Object.fromEntries(inputs.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, inputs.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  assert.equal((await scan(f, 'public')).result.outcome, 'PASS');
  for (const [i, setting] of [inputs[0], inputs[6]].entries()) {
    const next = await branchWith(f, 'topic-py', { [py]: valid + setting });
    await candidate(f, 'SLICE', next, 'source-' + i);
    const { result } = await scan(f, 'refuse-' + i);
    assert.equal(result.outcome, 'UNAVAILABLE');
    assert.equal(result.dependencyScan.reusedFrom, null);
    assert.doesNotMatch(JSON.stringify(result), /SECRET/u);
  }
  assert.equal((await calls()).length, 1);
});

auditTest('legacy tox commands and forwarded variable names preserve console audit and reuse', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const commands = '[tool.tox]\nlegacy_tox_ini=' + JSON.stringify('[testenv]\ncommands = python -m unittest -f\n    sphinx-apidoc -i src\npassenv = PIP_INDEX_URL') + '\n';
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + commands);
  const first = await scan(f, 'legacy');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const extra = '[tool.tox.env.test]\npass_env=["PIP_INDEX_URL"]\n[tool.pip-tools.compile]\npip-args="--quiet"\nno-index=false\n';
  const next = await branchWith(f, 'topic-py', { [py]: valid + commands + extra });
  await candidate(f, 'SLICE', next, 'pass-env');
  const second = await scan(f, 'pass-env-reuse');
  assert.equal(second.result.outcome, 'PASS', second.result.summary);
  assert.deepEqual(second.result.dependencyScan.reusedFrom.result, first.ref);
  assert.equal((await calls()).length, 1);
});

auditTest('setuptools dependency fields in either spelling prevent public audit and reuse', async t => {
  const valid = projectFile(['sample==2.0']);
  const fields = ['install_requires=["sample==3"]', 'extras_require={dev=["sample==3"]}',
    'dependency_links=["https://private:SECRET@example.test/simple"]'];
  const inputs = fields.flatMap(field => [field, field.replaceAll('_', '-')]).map(field => '[tool.setuptools]\n' + field);
  const plan = await diff(t, {}, Object.fromEntries(inputs.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, inputs.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  const first = await scan(f, 'setuptools-clean');
  assert.equal(first.result.outcome, 'PASS');
  const next = await branchWith(f, 'topic-py', { [py]: valid + inputs[0] });
  await candidate(f, 'SLICE', next, 'conflicting-setuptools');
  const { result } = await scan(f, 'setuptools-conflict');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.reusedFrom, null);
  assert.equal((await calls()).length, 1);
});

auditTest('private tox installer values and legacy indexes prevent public audit and reuse', async t => {
  const valid = projectFile(['sample==2.0']);
  const url = 'https://private:SECRET@example.test/simple';
  const legacy = text => '[tool.tox]\nlegacy_tox_ini=' + JSON.stringify(text);
  const inputs = [legacy('[testenv]\ninstall_command=env PIP_INDEX_URL=' + url + ' pip install {packages}'),
    legacy('[tox]\nindexserver=\n    default = ' + url),
    legacy('[testenv]\ninstall_command=pip install ' + url + '/sample.whl {packages}'),
    '[tool.tox.env.test]\ninstall_command=["env","UV_DEFAULT_INDEX=' + url + '","pip","install","{packages}"]',
    '[tool.tox.env_run_base]\ninstall_command=["pip","install","' + url + '/sample.whl","{packages}"]',
    '[tool.tox.env_pkg_base]\ninstall_command=["pip","install","../sample.whl"]',
    '[tool.tox.env.deps.set_env]\nPIP_INDEX_URL="' + url + '"',
    '[tool.pip-tools.compile]\npip-args="' + url + '/sample.whl"'];
  const plan = await diff(t, { ['base/' + py]: valid + inputs[0] }, { ['base/' + py]: valid,
    ...Object.fromEntries(inputs.map((body, i) => [i + '/' + py, valid + body])) });
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, inputs.length + 1);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  assert.equal((await scan(f, 'without-installer')).result.outcome, 'PASS');
  const next = await branchWith(f, 'topic-py', { [py]: valid + inputs[0] });
  await candidate(f, 'SLICE', next, 'tox-installer');
  const { result } = await scan(f, 'with-installer');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.reusedFrom, null);
  assert.doesNotMatch(JSON.stringify(result), /SECRET/u);
  assert.equal((await calls()).length, 1);
});

auditTest('tox option names are inert as environment names and variable names', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const env = '[tool.tox.env.deps]\ncommands=[["python","-m","unittest"]]\n';
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + env);
  const first = await scan(f, 'env-name');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const vars = '[tool.tox.env_run_base.set_env]\nDEPS="test"\nCONSTRAINTS="local"\nINSTALL_COMMAND="test"\n';
  const extra = '[tool.tox.env.constraints]\ncommands=[["pytest"]]\n[tool.tox.env.install_command]\ncommands=[["pytest"]]\n';
  const next = await branchWith(f, 'topic-py', { [py]: valid + env + vars + extra });
  await candidate(f, 'SLICE', next, 'env-var-names');
  const second = await scan(f, 'var-names');
  assert.equal(second.result.outcome, 'PASS', second.result.summary);
  assert.deepEqual(second.result.dependencyScan.reusedFrom.result, first.ref);
  assert.equal((await calls()).length, 1);
});

auditTest('nonempty tox dependencies including plain test tools explain the exclusion', async t => {
  const valid = projectFile(['sample==2.0']);
  const inputs = ['[tool.tox.env.test]\ndeps=["pytest"]', '[tool.tox]\nlegacy_tox_ini="[testenv]\\ndeps=pytest"',
    '[tool.tox.env_run_base]\nconstraints=["sample==3"]'];
  const plan = await diff(t, {}, Object.fromEntries(inputs.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, inputs.length);
  for (const item of plan.unavailable) assert.match(item.detail, /tox deps or constraints/u);
});

auditTest('pip-tools output destinations preserve audit and reuse without masking alternate sources', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const options = args => '[tool.pip-tools.compile]\npip-args=' + JSON.stringify(args) + '\n';
  const cache = options('--cache-dir=/var/cache/pip');
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + cache);
  const first = await scan(f, 'cache-only');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  for (const [i, args] of ['--log logs/pip.log', '--quiet --cache-dir "cache files/pip" --log=logs/pip.log',
    ['--cache-dir', './cache', '--log', '/tmp/pip.log']].entries()) {
    const next = await branchWith(f, 'topic-py', { [py]: valid + options(args) });
    await candidate(f, 'SLICE', next, 'destination-' + i);
    const second = await scan(f, 'destination-scan-' + i);
    assert.equal(second.result.outcome, 'PASS', second.result.summary);
    assert.deepEqual(second.result.dependencyScan.reusedFrom.result, first.ref);
  }
  const url = 'https://private:SECRET@example.test/simple';
  const sources = ['--log logs/pip.log --index-url=' + url, '--cache-dir=/tmp/cache ../sample.whl',
    '--find-links local --log=logs/pip.log', '--cache-dir --extra-index-url ' + url,
    ['--log', './log', '-i', url], '--log "unfinished'];
  const plan = await diff(t, {}, Object.fromEntries(sources.map((args, i) => [i + '/' + py, valid + options(args)])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, sources.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  assert.equal((await calls()).length, 1);
});

auditTest('Hatch task names and commands are independent of installation settings', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const scripts = '[tool.hatch.envs.test.scripts]\ninstall-command="python scripts/test.py"\npip-args="pip install -e ."\n';
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + scripts);
  const first = await scan(f, 'hatch-commands');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const next = await branchWith(f, 'topic-py', { [py]: valid + scripts + 'env="echo PIP_INDEX_URL"\n' });
  await candidate(f, 'SLICE', next, 'hatch-edit');
  const second = await scan(f, 'hatch-reuse');
  assert.equal(second.result.outcome, 'PASS', second.result.summary);
  assert.deepEqual(second.result.dependencyScan.reusedFrom.result, first.ref);
  assert.equal((await calls()).length, 1);
});

auditTest('Hatch test dependencies and matrix overrides explain the exclusion', async t => {
  const valid = projectFile(['sample==2.0']);
  const inputs = ['[tool.hatch.envs.test]\ndependencies=["pytest"]',
    '[tool.hatch.envs.test]\nextra-dependencies=["pytest"]',
    '[tool.hatch.envs.test.overrides]\nplatform.linux.dependencies=["pytest"]'];
  const plan = await diff(t, {}, Object.fromEntries(inputs.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, inputs.length);
  for (const item of plan.unavailable) assert.match(item.detail, /Hatch environment/u);
});

auditTest('pip certificate and output options preserve argument boundaries and later source checks', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const options = args => '[tool.pip-tools.compile]\npip-args=' + JSON.stringify(args) + '\n';
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + options('--cert /etc/ssl/certs/ca.pem'));
  const first = await scan(f, 'cert');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  const neutral = ['--cert=./certs/ca.pem --client-cert keys/client.pem', '-t build/deps --log-file=logs/pip.log',
    ['--log', 'build logs/pip.log', '--cache-dir', 'cache dir/pip', '--cert', './a path/ca.pem'],
    '--local-log "build logs/pip.log" --source-dir=build/src', '-tbuild/deps --report=logs/results.json'];
  for (const [i, args] of neutral.entries()) {
    const next = await branchWith(f, 'topic-py', { [py]: valid + options(args) });
    await candidate(f, 'SLICE', next, 'option-path-' + i);
    const reused = await scan(f, 'argument-scan-' + i);
    assert.equal(reused.result.outcome, 'PASS', reused.result.summary);
    assert.deepEqual(reused.result.dependencyScan.reusedFrom.result, first.ref);
  }
  const sources = ['--cert ./ca.pem --extra-index-url=https://SECRET.example.test', '--client-cert --index-url=private',
    ['--log', 'build logs/pip.log', '--find-links', './private'], '--log-file=logs/log.txt -r pins.txt',
    '-tbuild/deps --pypi-url private', '--cert=certs/ca.pem --group private'];
  const plan = await diff(t, {}, Object.fromEntries(sources.map((args, i) => [i + '/' + py, valid + options(args)])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, sources.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  assert.equal((await calls()).length, 1);
});

auditTest('Hatch matrix dimension names cannot hide private index overrides or reuse public evidence', async t => {
  const valid = projectFile(['sample==2.0']);
  const matrix = name => '[tool.hatch.envs.test.overrides]\nmatrix.' + name +
    '.env-vars=[{key="PIP_INDEX_URL",value="https://SECRET.example.test"}]\n';
  const names = ['scripts', 'commands', 'tasks', 'pip-args', 'envs', 'python'];
  const plan = await diff(t, {}, Object.fromEntries(names.map(name => [name + '/' + py, valid + matrix(name)])));
  assert.equal(plan.python.length, 0);
  assert.equal(plan.unavailable.length, names.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  assert.equal((await scan(f, 'public')).result.outcome, 'PASS');
  const next = await branchWith(f, 'topic-py', { [py]: valid + matrix('scripts') });
  await candidate(f, 'SLICE', next, 'private-override');
  const { result } = await scan(f, 'private-matrix');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.reusedFrom, null);
  assert.equal((await calls()).length, 1);
});

auditTest('pip proxy and build settings are not package sources and cannot mask one', async t => {
  const valid = projectFile(['sample==2.0'], 'second');
  const options = args => '[tool.pip-tools.compile]\npip-args=' + JSON.stringify(args) + '\n';
  const proxy = 'http://user:SECRET@proxy.example.test:3128';
  const { f, calls } = await pythonFixture(t, projectFile(['sample==2.0']), valid + options('--proxy=' + proxy));
  const first = await scan(f, 'proxy');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  assert.doesNotMatch(JSON.stringify([first.result, await f.core.store.json(first.result.runner)]), /SECRET/u);
  const neutral = [['--proxy', proxy, '--config-settings', 'setup-args=-Dblas=/usr/lib'],
    '-Cbuild-dir=build/cache --build-option=--path=/src --global-option=--prefix=/dist',
    '--log=-build/log --report=-', ['--report', '-', '--log', 'build logs/test.log']];
  for (const [i, args] of neutral.entries()) {
    const head = await branchWith(f, 'topic-py', { [py]: valid + options(args) });
    await candidate(f, 'SLICE', head, 'transport-' + i);
    const { result } = await scan(f, 'transport-scan-' + i);
    assert.equal(result.outcome, 'PASS', result.summary);
    assert.deepEqual(result.dependencyScan.reusedFrom.result, first.ref);
    assert.doesNotMatch(JSON.stringify(result), /SECRET/u);
  }
  const unsafe = [['--proxy', proxy, '--index-url', 'private'], '--proxy --extra-index-url private',
    '--report=- --find-links ../wheelhouse', ['-C', 'config=/dir', '../private.whl'],
    '--quiet --unrecognized-option', '--no-deps another==2.0', '-vvi private'];
  const plan = await diff(t, {}, Object.fromEntries(unsafe.map((args, i) => [i + '/' + py, valid + options(args)])));
  assert.equal(plan.unavailable.length, unsafe.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  assert.equal((await calls()).length, 1);
});

auditTest('inactive no-index variables and package-data names preserve public pin coverage', async t => {
  const valid = projectFile(['sample==2.0']);
  const extra = 'pip_args=["templates/*.html"]\ninstall_command=["data/*.csv"]\n';
  const neutral = [extra, '[tool.tox.env_run_base.set_env]\nPIP_NO_INDEX="0"',
    '[tool.hatch.envs.test.env-vars]\nPIP_NO_INDEX="false"',
    '[tool.pytest.ini_options]\nenv=["PIP_NO_INDEX=off"]',
    '[tool.hatch.envs.test.overrides]\nmatrix.python.set-env-vars=[{key="PIP_NO_INDEX",value="0"}]'];
  const plan = await diff(t, {}, Object.fromEntries(neutral.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(plan.python.length, neutral.length);
  const active = ['[tool.tox.env.test.set_env]\nPIP_NO_INDEX="1"',
    '[tool.hatch.envs.test.env-vars]\nPIP_NO_INDEX="true"',
    '[tool.pytest.ini_options]\nenv=["PIP_NO_INDEX=0","PIP_INDEX_URL=https://SECRET.example.test"]'];
  const unsafe = await diff(t, {}, Object.fromEntries(active.map((body, i) => [i + '/' + py, valid + body])));
  assert.equal(unsafe.unavailable.length, active.length);
  assert.doesNotMatch(JSON.stringify(unsafe), /SECRET/u);
});

auditTest('Hatch set overrides cannot hide dependency or private index changes', async t => {
  const valid = projectFile(['sample==2.0']);
  const overrides = ['set-env-vars=["PIP_INDEX_URL=https://SECRET.example.test"]',
    'set-dependencies=["extra==1"]', 'set-extra-dependencies=["test"]', 'set-features=["test"]',
    'set-dependency-groups=["test"]', 'dependencies=["other"]\nmatrix.python.set-dependencies=[]'];
  const inputs = overrides.map(option => valid + '[tool.hatch.envs.test.overrides]\nmatrix.python.' + option);
  const plan = await diff(t, {}, Object.fromEntries(inputs.map((body, i) => [i + '/' + py, body])));
  assert.equal(plan.unavailable.length, inputs.length);
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/u);
  const { f, calls } = await pythonFixture(t, null, valid);
  assert.equal((await scan(f, 'no-override')).result.outcome, 'PASS');
  const next = await branchWith(f, 'topic-py', { [py]: inputs[0] });
  await candidate(f, 'SLICE', next, 'set-override');
  const { result } = await scan(f, 'override-scan');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.reusedFrom, null);
  assert.equal((await calls()).length, 1);
});

test('Bun discovery includes lock-only changes, scoped refusals and real empty comparisons', async t => {
  const before = bunFiles(), after = bunFiles(true);
  const plan = await diff(t, before, { 'bun.lock': before['bun.lock'].replace('2.0.3', '2.0.2') });
  const [{ bun }] = plan.manifests;
  assert.notEqual(bun.base.conversion.digest, bun.head.conversion.digest);
  assert.equal(bun.base.packageJson, bun.head.packageJson);
  const changed = structuredClone(plan);
  changed.manifests[0].bun.head.conversion.version = 'other';
  assert.notEqual(reuseKey(plan, VERSIONS, {}), reuseKey(changed, VERSIONS, {}));
  for (const [base, head, reason] of [
    [before, { 'bun.lockb': 'bytes' }, /binary/u],
    [before, { 'yarn.lock': 'mixed' }, /mixed/u],
    [{ ...before, 'package-lock.json': '{}' }, after, /base mixed/u],
    [{ ...before, 'bun.lock': '{}' }, after, /base bun.lock/u],
    [before, { 'package.json': after['package.json'] }, /head bun.lock/u],
    [before, { 'bun.lock': null }, /no lockfile/u],
    [{}, { 'bun.lock': '{}' }, /without package.json/u],
  ]) {
    const failed = await diff(t, base, head);
    assert.equal(failed.manifests.length, 0);
    assert.equal(failed.unavailable[0].manifest, 'app/package.json');
    assert.match(failed.unavailable[0].detail, reason);
  }
  for (const base of [{}, { 'package.json': before['package.json'] }]) {
    const [item] = (await diff(t, base, after)).manifests;
    assert.equal(item.base, null);
    assert.equal(item.bun.base.lockfileOid, null);
    assert.equal(Boolean(item.bun.base.packageJson), Boolean(base['package.json']));
    assert.equal(item.baseUnscannable, base['package.json'] ? 'no-lockfile' : null);
  }
  const unrelated = await diff(t, before, { 'package.json': before['package.json'].replace('literal', 'metadata') });
  assert.equal(unrelated.skipped[0].rule, 'dependencies-unchanged');
  assert.equal((await diff(t, before, { 'package.json': null, 'bun.lock': null })).skipped[0].rule, 'deleted');
  assert.throws(() => buildRequest({ includeDev: true, policyPath: null, annotatePolicyPath: null, remoteRepoUrl: null,
    targets: [{ key: 'a', dir: '/target', lockfile: 'bun.lock' }] }), /lockfile/u);
});

test('Bun pinned side scratch, source proof, policy upgrade, reuse and forced rescan', async t => {
  const before = bunFiles(), after = bunFiles(true);
  const f = await fixture(t, { files: { ...before, '.snyk': 'base',
    [DECLARATION_PATH]: JSON.stringify({ devDependencies: false, reason: 'runtime' }) } });
  const head = await branchWith(f, 'promote', { ...after, '.snyk': 'head' });
  await candidate(f, 'SLICE', head);
  const projections = [];
  const calls = stub(f, { respond: async ({ request }) => {
    if (!request.targets.length) return;
    const pair = [];
    for (const target of request.targets) {
      const input = await readFile(join(target.dir, 'package.json'), 'utf8');
      const output = await readFile(join(target.dir, 'package-lock.json'), 'utf8');
      pair.push({ key: target.key, lockfile: target.lockfile, input, output });
    }
    projections.push(pair);
  } });
  const first = await scan(f, 'bun-first');
  assert.equal(first.result.outcome, 'PASS', first.result.summary);
  assert.equal((await qualifies(f, first.ref)).outcome, 'PASS');
  const [call] = scans(calls);
  assert.equal(call.request.includeDev, false);
  assert.deepEqual(call.policies, { policyPath: 'base', annotatePolicyPath: 'head' });
  const record = first.result.dependencyScan;
  assert.equal(record.policy, 'dependency-scan/3');
  assert.equal(record.testsConsumed, 2);
  const { bun } = record.manifests[0];
  for (const [index, side, files, revision] of [[0, 'base', before, f.base], [1, 'head', after, head]]) {
    const { key, lockfile, input, output } = projections[0][index];
    assert.equal(key, 'app/package.json#' + side);
    assert.equal(lockfile, 'package-lock.json');
    assert.deepEqual(call.files[key], ['package-lock.json', 'package.json']);
    assert.equal(input, files['package.json']);
    assert.equal(JSON.parse(output).packages['node_modules/promoted'].dev, index === 0 ? true : undefined);
    assert.equal(bun[side].conversion.digest, digest(output));
    assert.equal(bun[side].packageJson, (await git(f.repo, ['rev-parse', revision + ':package.json'])).trim());
    assert.equal(bun[side].lockfileOid, (await git(f.repo, ['rev-parse', revision + ':bun.lock'])).trim());
    await assert.rejects(lstat(call.request.targets[index].dir), /ENOENT/u);
  }
  const { state } = await f.core.state();
  const pin = await checkCandidate(f.core.store, f.core.context, state.candidate);
  const qualify = dependencyScan => qualifyDependencyScan(f.core, state, { ...first.result, dependencyScan },
    { configuration: DEPENDENCY_SCAN_CONFIGURATION }, pin);
  for (const legacy of [record, { ...record, manifests: [], applicability: 'no-dependency-change' }])
    await assert.rejects(qualify({ ...legacy, policy: 'dependency-scan/2' }), /built-in policy/u);
  await assert.rejects(qualify({ ...record, manifests: [], applicability: 'no-dependency-change' }), /Bun proof/u);
  const bad = structuredClone(record);
  bad.manifests[0].bun.base.conversion.digest = bun.head.conversion.digest;
  await assert.rejects(qualify(bad), /Bun proof/u);
  const reused = await scan(f, 'bun-reuse');
  assert.deepEqual(reused.result.dependencyScan.reusedFrom.result, first.ref);
  assert.equal((await qualifies(f, reused.ref)).outcome, 'PASS');
  assert.equal(projections.length, 1);
  const forced = await scan(f, 'bun-force', { forceRescan: true });
  assert.equal(forced.result.dependencyScan.reusedFrom, null);
  assert.equal(projections.length, 2);
  assert.deepEqual(projections[0], projections[1]);
  assert.equal((await git(f.repo, ['status', '--porcelain'])).trim(), '');
});

test('Bun malformed base is unavailable with no request or false empty comparison', async t => {
  const f = await fixture(t, { files: { ...bunFiles(), 'bun.lock': '{}' } });
  await candidate(f, 'SLICE', await branchWith(f, 'fix', bunFiles(true)));
  const calls = stub(f);
  const { result } = await scan(f, 'invalid-bun');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(calls.length, 0);
  assert.match(result.dependencyScan.unavailable[0].detail, /base bun.lock/u);
});

test('Bun metadata skip precedes conversion while peer metadata changes and size limits are enforced', async t => {
  const files = bunFiles(), manifest = JSON.parse(files['package.json']);
  const metadata = { 'package.json': JSON.stringify({ ...manifest, description: 'only description' }) };
  for (const locks of [{ 'bun.lockb': 'binary' }, { 'bun.lock': '{}' }, { 'bun.lock': '{}', 'yarn.lock': 'mixed' }]) {
    const plan = await diff(t, { 'package.json': files['package.json'], ...locks }, metadata);
    assert.equal(plan.skipped[0].rule, 'dependencies-unchanged');
    assert.equal(planApplicability(plan), 'no-dependency-change');
  }
  delete manifest.peerDependenciesMeta;
  const stale = await diff(t, files, { 'package.json': JSON.stringify(manifest) });
  assert.match(stale.unavailable[0].detail, /workspace dependencies/u);
  const huge = await diff(t, files, { 'bun.lock': ' '.repeat(8 * 1024 * 1024 + 1) });
  assert.match(huge.unavailable[0].detail, /exceeds/u);
});

test('Bun migration validates manifests on the other side before scanner submission', async t => {
  for (const invalid of ['{"peerDependenciesMeta":[]}', '{"peerDependenciesMeta":{"plugin":{"optional":"false"}}}', '{', '{"name":"first","name":"second"}', '{"dependencies":null}']) {
    const files = { 'package.json': invalid, 'package-lock.json': lock('1.0.0') };
    const migrated = await diff(t, files, { ...bunFiles(), 'package-lock.json': null });
    assert.equal(migrated.manifests.length, 0);
    assert.match(migrated.unavailable[0].detail, /base package.json/u);
    const reverse = await diff(t, bunFiles(), { ...files, 'bun.lock': null });
    assert.equal(reverse.manifests.length, 0);
    assert.match(reverse.unavailable[0].detail, /head package.json/u);
  }
  const native = { ...BASE, 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: {
    '': { dependencies: { lodash: '^4.0.0' } }, 'node_modules/lodash': { version: '4.17.20' } } }) };
  const valid = await diff(t, native, { ...bunFiles(), 'package-lock.json': null });
  assert.equal(valid.manifests[0].bun.base.lockfile, 'package-lock.json');
  assert.equal(valid.manifests[0].bun.head.lockfile, 'bun.lock');
});

test('Bun distinguishes changed orphan inputs from deleted manifests and ignores untouched symlinks', async t => {
  const old = bunFiles();
  for (const name of ['bun.lock', 'bun.lockb']) {
    const files = { 'package.json': old['package.json'], [name]: old['bun.lock'] };
    assert.equal((await diff(t, files, { 'package.json': null })).skipped[0].rule, 'deleted');
    const orphan = await diff(t, files, { 'package.json': null, [name]: 'changed' });
    assert.match(orphan.unavailable[0].detail, /without package.json/u);
    files[name] = { link: 'absent' };
    const same = await diff(t, files, { 'package.json': old['package.json'].replace('literal', 'description') });
    assert.equal(same.skipped[0].rule, 'dependencies-unchanged');
    const changed = await diff(t, files, { 'package.json': bunFiles(true)['package.json'] });
    assert.match(changed.unavailable[0].detail, /nonregular/u);
  }
});

test('Bun format changes refuse malformed or unverifiable native lock counterparts', async t => {
  for (const [name, contents] of [['package-lock.json', '{'], ['npm-shrinkwrap.json', '[]'],
    ['package-lock.json', '{"lockfileVersion":3,"packages":{"":{}}}'], ['yarn.lock', 'unknown'], ['pnpm-lock.yaml', 'unknown']]) {
    const native = { 'package.json': BASE['package.json'], [name]: contents };
    for (const [before, after] of [[native, { ...bunFiles(), [name]: null }], [bunFiles(), { ...native, 'bun.lock': null }]]) {
      const plan = await diff(t, before, after);
      assert.equal(plan.manifests.length, 0);
      assert.equal(plan.unavailable[0].reason, 'input-preparation');
    }
  }
});

test('Bun ignores unchanged stale peer declarations only for unrelated edits', async t => {
  const before = bunFiles();
  const manifest = JSON.parse(before['package.json']);
  manifest.peerDependenciesMeta.retired = { optional: true };
  before['package.json'] = JSON.stringify(manifest);
  const skip = await diff(t, before, { 'package.json': JSON.stringify({ ...manifest, description: 'only this changes' }) });
  assert.equal(skip.skipped[0].rule, 'dependencies-unchanged');
  assert.equal(planApplicability(skip), 'no-dependency-change');
  const selected = await diff(t, before, { 'bun.lock': before['bun.lock'] + '\n' });
  assert.match(selected.unavailable[0].detail, /peer metadata/u);
});

test('Bun migration checks direct and transitive destinations in native npm graphs', async t => {
  const root = { dependencies: { lodash: '^4.0.0' } };
  for (const record of [null, { version: '4.17.20', dependencies: { missing: '*' } }, { version: '5.0.0' }]) {
    const packages = { '': root };
    if (record) packages['node_modules/lodash'] = record;
    const native = { 'package.json': BASE['package.json'], 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages }) };
    for (const [base, head] of [[native, { ...bunFiles(), 'package-lock.json': null }], [bunFiles(), { ...native, 'bun.lock': null }]]) {
      const plan = await diff(t, base, head);
      assert.equal(plan.manifests.length, 0);
      assert.match(plan.unavailable[0].detail, /missing dependency target|does not satisfy/u);
    }
  }
});

test('Bun migrations preserve preferred native locks in both directions', async t => {
  const preferred = JSON.stringify({ lockfileVersion: 3, packages: {
    '': { dependencies: { lodash: '^4.0.0' } }, 'node_modules/lodash': { version: '4.17.20' } } });
  for (const name of ['package-lock.json', 'npm-shrinkwrap.json']) {
    const native = { 'package.json': BASE['package.json'], 'yarn.lock': 'old', 'package-lock.json': 'stale', [name]: preferred };
    const removeNative = { ...bunFiles(), 'yarn.lock': null, 'package-lock.json': null, [name]: null };
    const forward = await diff(t, native, removeNative);
    const reverse = await diff(t, bunFiles(), { ...native, 'bun.lock': null });
    assert.equal(forward.manifests[0].base.lockfile, name);
    assert.equal(reverse.manifests[0].head.lockfile, name);
  }
});

test('Bun migrations refuse unsupported installed npm declarations and metadata', async t => {
  for (const extra of [{ devDependencies: { hidden: '*' } }, { resolved: {} }, { resolved: 'file:local' },
    { integrity: [] }, { dev: true }, { optional: null }, { link: false }, { bin: 1 }, { cpu: 2 }]) {
    const packages = { '': { dependencies: { lodash: '^4.0.0' } }, 'node_modules/lodash': { version: '4.17.20', ...extra } };
    if (extra.devDependencies) packages['node_modules/hidden'] = { version: '1.0.0' };
    const native = { 'package.json': BASE['package.json'], 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages }) };
    const plan = await diff(t, native, { ...bunFiles(), 'package-lock.json': null });
    assert.equal(plan.manifests.length, 0);
    assert.match(plan.unavailable[0].detail, /base package-lock.json/u);
  }
});

test('Bun overflow is scoped and cannot discard a sibling scan', async t => {
  const files = bunFiles();
  const f = await fixture(t, { files: { ...files, 'sibling/package.json': BASE['package.json'], 'sibling/package-lock.json': BASE['package-lock.json'] } });
  await candidate(f, 'SLICE', await branchWith(f, 'overflow', {
    'package.json': files['package.json'].replace('"left": "1"', '"left": 1e400'), 'sibling/package-lock.json': lock('4.17.21') }));
  const calls = stub(f);
  const { result } = await scan(f, 'overflow');
  assert.equal(result.outcome, 'UNAVAILABLE');
  assert.equal(result.dependencyScan.unavailable[0].manifest, 'app/package.json');
  assert.match(result.dependencyScan.unavailable[0].detail, /non-finite/u);
  assert.deepEqual(scans(calls)[0].request.targets.map(row => row.key), ['app/sibling/package.json#base', 'app/sibling/package.json#head']);
});

test('Bun migration rejects bundled and unknown sources and malformed native roots in both directions', async t => {
  const identity = { name: 'app', version: '1.0.0' };
  const root = { ...identity, dependencies: { lodash: '^4.0.0' }, license: 'MIT', engines: { node: '>=22' } };
  const native = (rootDelta, installedDelta, lockDelta) => ({ 'package.json': BASE['package.json'],
    'package-lock.json': JSON.stringify({ ...identity, lockfileVersion: 3, requires: true, packages: {
      '': { ...root, ...rootDelta }, 'node_modules/lodash': { version: '4.17.20', dependencies: { nested: '*' } },
      'node_modules/nested': { version: '1.0.0', ...installedDelta } }, ...lockDelta }) });
  const target = { ...bunFiles(), 'package-lock.json': null };
  const control = await diff(t, native(), target);
  assert.equal(control.manifests.length, 1);
  for (const bad of [
    ...[{ name: [] }, { version: {} }, { name: 'wrong' }, { version: '2.0.0' }, { resolved: {} },
      { integrity: [] }, { engines: [] }, { inBundle: true }, { bundleDependencies: ['lodash'] }].map(delta => native(delta)),
    ...[{ inBundle: true }, { inBundle: [] }, { hasShrinkwrap: true }, { source: 'elsewhere' }].map(delta => native({}, delta)),
    native({}, {}, { requires: [] }), native({}, {}, { name: {} }),
  ]) {
    for (const [base, head] of [[bad, target], [bunFiles(), { ...bad, 'bun.lock': null }]]) {
      const plan = await diff(t, base, head);
      assert.equal(plan.manifests.length, 0);
      assert.equal(plan.unavailable[0].manifest, 'app/package.json');
      assert.match(plan.unavailable[0].detail, /package-lock.json/u);
    }
  }
});

test('Bun migration needs an existing registry URL for a native root latest edge', async t => {
  const resolved = 'https://registry.npmjs.org/tool/-/tool-1.0.0.tgz';
  const integrity = 'sha512-' + Buffer.alloc(64, 42).toString('base64');
  for (const [group, flags] of [['dependencies', {}], ['devDependencies', { dev: true }], ['optionalDependencies', { optional: true }], ['peerDependencies', { peer: true }]]) {
    const root = { name: 'app', version: '1.0.0', [group]: { tool: 'latest' } };
    for (const location of [undefined, resolved, 'file:alternate']) {
      const packages = { '': root, 'node_modules/tool': { version: '1.0.0', resolved: location, integrity, ...flags } };
      const native = { 'package.json': JSON.stringify(root), 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages }) };
      for (const [base, head] of [[native, { ...bunFiles(), 'package-lock.json': null }], [bunFiles(), { ...native, 'bun.lock': null }]]) {
        const plan = await diff(t, base, head);
        if (location === resolved) {
          assert.equal(plan.manifests.length, 1);
          assert.deepEqual(plan.unavailable, []);
        } else {
          assert.equal(plan.manifests.length, 0);
          assert.match(plan.unavailable[0].detail, /registry resolution/u);
        }
      }
    }
  }
});
