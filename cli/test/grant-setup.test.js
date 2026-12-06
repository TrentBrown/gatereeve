import './helpers/private-scratch.js';
// Grant-time repository setup check (#231) and the explicit Warren dispatch
// model (warren#7). Git is real; the GitHub API is an in-memory fake.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, realpath, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { inspectGrantSetup, workflowFacts, describeGrantSetup, githubApi, CODE_HEALTH_SETUP_PATHS }
  from '../../plugin-src/shared/resources/protocol/current/grant-setup.js';
import { grantCheck, parseGrantCheckArgs } from '../../plugin-src/shared/resources/protocol/grant-check.js';
import { validatePolicy, policySnippet, resolveDispatchModel, DEFAULT_DISPATCH_MODEL }
  from '../../plugin-src/shared/resources/protocol/current/warren-policy.js';
import { workflowAdmission, WarrenLifecycle } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { buildWorkloadRequest } from '../../plugin-src/shared/resources/protocol/current/warren-api.js';
import { readWarrenOperatorGrant, dispatchAdmissionInput, requireDispatchSetup }
  from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';
import { admission as fixtureAdmission, human } from './helpers/warren-park-fixture.js';

const REPO = 'example/project';
const PR_WORKFLOW = 'name: ci\non:\n  pull_request:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n';
const SETUP = Object.fromEntries(CODE_HEALTH_SETUP_PATHS.map(path => [path, '# config\n']));

async function repository(t, files) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'grant-setup-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.email', 'fixture@example.test']);
  await git(root, ['config', 'user.name', 'Fixture']);
  await git(root, ['config', 'commit.gpgsign', 'false']);
  await git(root, ['remote', 'add', 'origin', `https://github.com/${REPO}.git`]);
  await writeFile(join(root, 'app.js'), 'export const value = 1;\n');
  for (const [path, body] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), body); }
  await git(root, ['add', '-A']); await git(root, ['commit', '-m', 'fixture']);
  return root;
}

// Fake `gh api`: `routes` maps a path prefix to a value or an HTTP status.
function fakeApi(routes = {}) {
  const defaults = { [`repos/${REPO}/actions/permissions`]: { enabled: true },
    [`repos/${REPO}/actions/workflows`]: { total_count: 1, workflows: [{ path: '.github/workflows/ci.yml', state: 'active' }] },
    [`repos/${REPO}/actions/secrets`]: { total_count: 0, secrets: [] },
    [`repos/${REPO}/actions/organization-secrets`]: 422,
    [`repos/${REPO}/environments`]: { total_count: 0, environments: [] } };
  const table = { ...defaults, ...routes }, calls = [];
  const api = async path => {
    calls.push(path);
    const key = Object.keys(table).sort((a, b) => b.length - a.length).find(prefix => path.split('?')[0] === prefix);
    const value = table[key];
    if (value === undefined) throw Object.assign(Error(`unrouted ${path}`), { status: 404 });
    if (typeof value === 'number') throw Object.assign(Error(`GitHub API ${path} failed (HTTP ${value})`), { status: value });
    return structuredClone(value);
  };
  api.calls = calls;
  return api;
}
const check = (root, api, extra = {}) => inspectGrantSetup({ root, repository: REPO, api, ...extra });
const ids = report => report.gaps.map(gap => `${gap.id}:${gap.blocking}`);

test('workflow facts find pull-request triggers and referenced secrets, ignoring comments and GITHUB_TOKEN', () => {
  assert.deepEqual(workflowFacts(PR_WORKFLOW), { pullRequest: true, secrets: [] });
  assert.equal(workflowFacts('on: [push, pull_request]\n').pullRequest, true);
  assert.equal(workflowFacts('on: pull_request_target\n').pullRequest, true);
  assert.equal(workflowFacts('on: push\n# pull_request later\n').pullRequest, false);
  assert.equal(workflowFacts("on:\n  workflow_run:\n    workflows: [CI]\njobs:\n  a:\n    if: github.event.workflow_run.event == 'pull_request'\n").pullRequest, false,
    'a workflow_run condition is not a pull-request trigger');
  assert.equal(workflowFacts('on:\n  - push\n  - pull_request\n').pullRequest, true);
  assert.equal(workflowFacts('"on":\n  pull_request:\n    types: [opened]\n').pullRequest, true);
  assert.equal(workflowFacts('on:\n  push:\n    paths: [pull_request]\n').pullRequest, false, 'only direct children of on: count');
  assert.equal(workflowFacts('jobs: {}\n').pullRequest, false);
  assert.equal(workflowFacts('on:\r\n  pull_request:\r\njobs: {}\r\n').pullRequest, true, 'CRLF line endings');
  assert.equal(workflowFacts('on: [push, pull_request]\r\n').pullRequest, true, 'CRLF inline');
  assert.equal(workflowFacts('on:\n- push\n- pull_request\njobs: {}\n').pullRequest, true, 'zero-indent sequence');
  const facts = workflowFacts("on: pull_request\nenv:\n  A: ${{ secrets.API_KEY }}\n  B: ${{ secrets['OTHER'] }}\n  T: ${{ secrets.GITHUB_TOKEN }}\n  # C: ${{ secrets.COMMENTED }}\n");
  assert.deepEqual(facts.secrets, ['API_KEY', 'OTHER']);
});

test('a fully set-up repository is ready with no gaps', async t => {
  const root = await repository(t, { ...SETUP, '.github/workflows/ci.yml': PR_WORKFLOW });
  const report = await check(root, fakeApi());
  assert.equal(report.ready, true);
  assert.equal(report.complete, true);
  assert.equal(report.codeHealth.status, 'configured');
  assert.equal(report.hostedCi.status, 'ready');
  assert.deepEqual(report.hostedCi.pullRequestWorkflows, [{ path: '.github/workflows/ci.yml', state: 'active' }]);
  assert.match(report.commit, /^[0-9a-f]{40}$/u);
  assert.equal(describeGrantSetup(report), '');
});

test('missing code-health setup blocks with the run.start fragment and a valid policy snippet; opt-outs settle it', async t => {
  const root = await repository(t, { '.github/workflows/ci.yml': PR_WORKFLOW });
  const report = await check(root, fakeApi());
  assert.equal(report.ready, false);
  assert.deepEqual(ids(report), ['code-health-setup:true']);
  assert.deepEqual(report.codeHealth.missing, [...CODE_HEALTH_SETUP_PATHS]);
  const [gap] = report.gaps;
  const snippet = JSON.parse(gap.snippets.policyFile);
  assert.deepEqual(snippet.codeHealthOptOut, { repositories: [REPO] });
  validatePolicy(snippet, 'snippet');
  assert.deepEqual(Object.keys(JSON.parse(gap.snippets.runStart).codeHealth), ['optOut', 'authority']);
  assert.match(describeGrantSetup(report), /^BLOCKING code-health-setup: /u);
  assert.match(describeGrantSetup(report), /\n {2}remedy: Set up Habit Hooks/u);
  assert.match(describeGrantSetup(report), /\n {2}grant option: Opt out of code health/u);
  const policy = { digest: 'sha256:' + '1'.repeat(64), policy: { schemaVersion: 1, authority: { instruction: 'x', context: 'y' }, codeHealthOptOut: { repositories: ['Example/Project'] } } };
  const viaPolicy = await check(root, fakeApi(), { policy });
  assert.equal(viaPolicy.ready, true);
  assert.equal(viaPolicy.codeHealth.status, 'opted-out');
  assert.match(viaPolicy.codeHealth.optOut.source, /host policy file snapshot sha256:1+/u);
  const recorded = await check(root, fakeApi(), { codeHealthOptOut: { source: 'recorded on the current run' } });
  assert.equal(recorded.ready, true);
  const partial = await repository(t, { [CODE_HEALTH_SETUP_PATHS[0]]: '# only one\n', '.github/workflows/ci.yml': PR_WORKFLOW });
  assert.deepEqual((await check(partial, fakeApi())).codeHealth.missing, [CODE_HEALTH_SETUP_PATHS[1]]);
});

test('definite hosted-CI gaps block: Actions disabled, no pull-request workflow, none verified active', async t => {
  const root = await repository(t, { ...SETUP, '.github/workflows/ci.yml': PR_WORKFLOW });
  const disabled = await check(root, fakeApi({ [`repos/${REPO}/actions/permissions`]: { enabled: false } }));
  assert.deepEqual(ids(disabled), ['actions-disabled:true']);
  assert.equal(disabled.hostedCi.actionsEnabled, false);
  assert.match(disabled.gaps[0].remedies[0], /actions\/permissions -F enabled=true/u);
  const forked = await check(root, fakeApi({ [`repos/${REPO}/actions/workflows`]: { total_count: 1, workflows: [{ path: '.github/workflows/ci.yml', state: 'disabled_fork' }] } }));
  assert.deepEqual(ids(forked), ['pull-request-workflow-disabled:true']);
  assert.match(forked.gaps[0].summary, /disabled_fork/u);
  assert.match(forked.gaps[0].remedies[0], /gh workflow enable ci\.yml --repo example\/project/u);
  const unlisted = await check(root, fakeApi({ [`repos/${REPO}/actions/workflows`]: { total_count: 0, workflows: [] } }));
  assert.deepEqual(ids(unlisted), ['pull-request-workflow-unlisted:true'], 'a workflow GitHub has not listed is not verified active');
  const pushOnly = await repository(t, { ...SETUP, '.github/workflows/release.yml': 'on: push\n', '.github/workflows/nested/ci.yml': PR_WORKFLOW });
  assert.deepEqual(ids(await check(pushOnly, fakeApi())), ['no-pull-request-workflow:true'], 'nested directories are not workflows');
  const none = await repository(t, SETUP);
  assert.deepEqual(ids(await check(none, fakeApi())), ['no-pull-request-workflow:true']);
  // Every definite gap is reported together, not only the first.
  assert.deepEqual(ids(await check(none, fakeApi({ [`repos/${REPO}/actions/permissions`]: { enabled: false } }))),
    ['actions-disabled:true', 'no-pull-request-workflow:true']);
  assert.deepEqual(ids(await check(none, fakeApi({ [`repos/${REPO}/actions/permissions`]: 403 }))),
    ['hosted-ci-unverified:true', 'no-pull-request-workflow:true']);
  const bare = await repository(t, {});
  assert.deepEqual(ids(await check(bare, fakeApi({ [`repos/${REPO}/actions/permissions`]: { enabled: false } }))),
    ['code-health-setup:true', 'actions-disabled:true', 'no-pull-request-workflow:true']);
});

test('one disabled workflow beside an active one, and a missing secret, are reported without blocking', async t => {
  const secretFlow = 'on: pull_request\njobs:\n  a:\n    steps:\n      - env:\n          KEY: ${{ secrets.API_KEY }}\n          ENV: ${{ secrets.DEPLOY_KEY }}\n          ORG: ${{ secrets.ORG_KEY }}\n';
  const root = await repository(t, { ...SETUP, '.github/workflows/ci.yml': PR_WORKFLOW, '.github/workflows/extra.yaml': secretFlow });
  const api = fakeApi({
    [`repos/${REPO}/actions/workflows`]: { total_count: 2, workflows: [{ path: '.github/workflows/ci.yml', state: 'active' }, { path: '.github/workflows/extra.yaml', state: 'disabled_manually' }] },
    [`repos/${REPO}/actions/organization-secrets`]: { total_count: 1, secrets: [{ name: 'ORG_KEY' }] },
    [`repos/${REPO}/environments`]: { total_count: 1, environments: [{ name: 'prod' }] },
    [`repos/${REPO}/environments/prod/secrets`]: { total_count: 1, secrets: [{ name: 'DEPLOY_KEY' }] } });
  const report = await check(root, api);
  assert.equal(report.ready, true);
  assert.deepEqual(ids(report), ['pull-request-workflow-disabled:false', 'missing-secret:false']);
  assert.deepEqual(report.hostedCi.secrets, { referenced: ['API_KEY', 'DEPLOY_KEY', 'ORG_KEY'], missing: ['API_KEY'], unverified: [] });
  assert.equal(report.hostedCi.status, 'gaps');
  assert.match(report.gaps[1].remedies[0], /gh secret set API_KEY --repo example\/project/u);
});

test('unreadable Actions facts block as unverified; unreadable secrets only warn', async t => {
  const root = await repository(t, { ...SETUP, '.github/workflows/ci.yml': 'on: pull_request\nenv:\n  K: ${{ secrets.API_KEY }}\n' });
  const forbidden = await check(root, fakeApi({ [`repos/${REPO}/actions/permissions`]: 403 }));
  assert.deepEqual(ids(forbidden), ['hosted-ci-unverified:true', 'missing-secret:false']);
  assert.equal(forbidden.hostedCi.actionsEnabled, null);
  assert.match(forbidden.gaps[0].summary, /HTTP 403/u);
  assert.deepEqual(ids(await check(root, fakeApi({ [`repos/${REPO}/actions/workflows`]: 500 }))), ['hosted-ci-unverified:true', 'missing-secret:false']);
  const secrets = await check(root, fakeApi({ [`repos/${REPO}/actions/secrets`]: 403 }));
  assert.equal(secrets.ready, true);
  assert.equal(secrets.complete, false);
  assert.equal(secrets.hostedCi.status, 'unknown');
  assert.deepEqual(secrets.hostedCi.secrets.unverified, ['API_KEY']);
  assert.match(secrets.warnings[0], /Could not verify the referenced secrets \(API_KEY\)/u);
  const orgForbidden = await check(root, fakeApi({ [`repos/${REPO}/actions/organization-secrets`]: 403 }));
  assert.equal(orgForbidden.complete, false, 'a 403 on organization secrets is unverified, not an empty list');
  assert.deepEqual(orgForbidden.hostedCi.secrets.unverified, ['API_KEY']);
  assert.equal(orgForbidden.gaps.some(gap => gap.id === 'missing-secret'), false);
  const paged = await check(root, fakeApi({ [`repos/${REPO}/actions/secrets`]: { total_count: 101, secrets: [{ name: 'OTHER' }] } }));
  assert.equal(paged.complete, false, 'a truncated listing never proves a secret missing');
});

test('the GitHub reader reports the HTTP status and the check refuses a malformed repository', async t => {
  const failing = githubApi({ exec: async () => { throw Object.assign(Error('failed'), { stderr: 'gh: Not Found (HTTP 404)' }); } });
  await assert.rejects(failing('repos/a/b/actions/permissions'), error => error.status === 404 && /HTTP 404/u.test(error.message));
  const ok = githubApi({ exec: async (command, args) => ({ stdout: JSON.stringify({ command, args }) }) });
  assert.deepEqual((await ok('repos/a/b')).args, ['api', '--hostname', 'github.com', 'repos/a/b']);
  const root = await repository(t, SETUP);
  await assert.rejects(inspectGrantSetup({ root, repository: 'not a repo', api: fakeApi() }), /owner\/name/u);
});

test('grant-check derives the repository from origin and parses only its own options', async t => {
  const root = await repository(t, { ...SETUP, '.github/workflows/ci.yml': PR_WORKFLOW });
  const api = fakeApi();
  const report = await grantCheck({ cwd: root }, { api });
  assert.equal(report.repository, REPO);
  assert.equal(report.ready, true);
  assert.deepEqual(parseGrantCheckArgs(['--cwd', '/x', '--policy-file', '/p', '--commit', 'HEAD~1', '--repository', 'a/b']),
    { cwd: '/x', policyFile: '/p', commit: 'HEAD~1', repository: 'a/b' });
  assert.throws(() => parseGrantCheckArgs(['--force', 'x']), /Usage/u);
  assert.throws(() => parseGrantCheckArgs(['--cwd']), /Usage/u);
});

test('dispatch model: policy key validated; grant beats policy beats the Opus 5.5 default', () => {
  const base = { schemaVersion: 1, authority: { instruction: 'x', context: 'y' } };
  assert.equal(validatePolicy({ ...base, model: 'claude-sonnet-5-5' }).model, 'claude-sonnet-5-5');
  assert.throws(() => validatePolicy({ ...base, model: 'bad model!' }), /model: must be a model name/u);
  assert.throws(() => validatePolicy({ ...base, model: '' }), /model/u);
  const policy = { digest: 'sha256:' + '2'.repeat(64), policy: { ...base, model: 'claude-sonnet-5-5' } };
  assert.equal(DEFAULT_DISPATCH_MODEL, 'claude-opus-5-5');
  assert.equal(resolveDispatchModel(), 'claude-opus-5-5');
  assert.equal(resolveDispatchModel({ policy }), 'claude-sonnet-5-5');
  assert.equal(resolveDispatchModel({ grant: { model: 'claude-fable-5-2' }, policy }), 'claude-fable-5-2');
  assert.throws(() => resolveDispatchModel({ grant: { model: 'x y' } }), /Dispatch model/u);
  assert.deepEqual(policySnippet({ kind: 'code-health-opt-out' }, { repository: REPO }).keys, ['codeHealthOptOut']);
});

test('admission pins an optional valid model and the workload request sends it as modelOverride', () => {
  const input = fixtureAdmission();
  const legacy = workflowAdmission(input), pinned = workflowAdmission({ ...input, model: 'claude-opus-5-5' });
  assert.equal(legacy.model, undefined);
  assert.equal(pinned.model, 'claude-opus-5-5');
  assert.equal(pinned.workflowId, legacy.workflowId, 'the model never changes the logical workflow');
  assert.notEqual(pinned.admissionId, legacy.admissionId);
  assert.throws(() => workflowAdmission({ ...input, model: 'bad model' }), /optional valid model/u);
  assert.throws(() => workflowAdmission({ ...input, extra: 1 }), /exact preparation/u);
  const head = input.preparation.source.head;
  const lifecycle = { pending: { requestId: 'dispatch-1' }, checkpoint: { checkpointId: 'c' }, workloads: [], cancelled: false };
  const build = admission => buildWorkloadRequest({ admission, lifecycle, bootstrap: 'Fixed host bootstrap', baseCommit: head, branchName: 'warren/fixture' });
  assert.equal(build(pinned).modelOverride, 'claude-opus-5-5');
  assert.equal(Object.hasOwn(build(legacy), 'modelOverride'), false, 'an admission from before the pin sends no model');
});

test('operator grant accepts an optional model; dispatch input pins it and replays keep the admitted model', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'grant-model-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const grantFile = join(root, 'grant.json'), write = async value => { await writeFile(grantFile, JSON.stringify(value)); await chmod(grantFile, 0o600); };
  const grant = { authority: human, mandate: { goal: 'One fixture PR', constraints: ['No merge'] }, continuationAllowance: 0 };
  await write({ ...grant, model: 'claude-sonnet-5-5' });
  assert.equal((await readWarrenOperatorGrant(grantFile)).model, 'claude-sonnet-5-5');
  await write({ ...grant, model: '../etc' });
  await assert.rejects(readWarrenOperatorGrant(grantFile), /optional valid model/u);
  const ledger = new WarrenLifecycle(join(root, 'ledger')); t.after(() => ledger.close());
  const { preparation, warren, package: pinned } = fixtureAdmission();
  const args = { ledger, preparation, warren, pinned, policy: null };
  const fresh = dispatchAdmissionInput({ ...args, grant });
  assert.equal(fresh.existing, null);
  assert.equal(fresh.input.model, 'claude-opus-5-5');
  assert.equal(dispatchAdmissionInput({ ...args, grant: { ...grant, model: 'claude-sonnet-5-5' } }).input.model, 'claude-sonnet-5-5');
  // A workflow admitted before the pin replays with no model and the same identity.
  const legacy = dispatchAdmissionInput({ ...args, grant }).input;
  delete legacy.model;
  ledger.registerVerified(legacy);
  const replay = dispatchAdmissionInput({ ...args, grant, policy: { digest: 'sha256:' + '3'.repeat(64), policy: { model: 'claude-sonnet-5-5' } } });
  assert.notEqual(replay.existing, null);
  assert.equal(replay.input.model, undefined);
  assert.equal(workflowAdmission(replay.input).admissionId, workflowAdmission(legacy).admissionId);
});

test('Warren dispatch refuses a blocking setup gap, naming it with the policy snippet, and honours a recorded opt-out', async t => {
  const { fixture } = await import('./helpers/lightweight-fixture.js');
  const f = await fixture(t, { codeHealth: true, files: { '.github/workflows/ci.yml': PR_WORKFLOW } });
  const head = (await git(f.repo, ['rev-parse', 'HEAD'])).trim();
  const preparation = { repository: REPO, source: { head } };
  await assert.rejects(requireDispatchSetup({ context: f.context, preparation, policy: null, api: fakeApi(), root: f.repo }),
    error => /dispatch refused/u.test(error.message) && /BLOCKING code-health-setup/u.test(error.message) && /"codeHealthOptOut"/u.test(error.message));
  await assert.rejects(requireDispatchSetup({ context: f.context, preparation, policy: null, root: f.repo,
    api: fakeApi({ [`repos/${REPO}/actions/permissions`]: { enabled: false } }) }),
  error => /BLOCKING actions-disabled/u.test(error.message) && /remedy: Enable Actions/u.test(error.message) && /grant option: /u.test(error.message));
  const optedOut = await fixture(t, { codeHealth: false, files: { '.github/workflows/ci.yml': PR_WORKFLOW } });
  const report = await requireDispatchSetup({ context: optedOut.context, preparation: { repository: REPO, source: { head: (await git(optedOut.repo, ['rev-parse', 'HEAD'])).trim() } },
    policy: null, api: fakeApi(), root: optedOut.repo });
  assert.equal(report.codeHealth.status, 'opted-out');
  assert.equal(report.ready, true);
});
