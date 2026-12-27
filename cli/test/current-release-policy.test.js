import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { writeFile, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fixture, branchWith, candidate, gates, human } from './helpers/lightweight-fixture.js';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { deploymentSnapshot, releasePolicy } from '../../plugin-src/shared/resources/protocol/current/release-policy.js';
import { observeProjects, releaseRisk } from '../../plugin-src/shared/resources/protocol/current/release-observation.js';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const base = { version: 1, repository: 'fixture/project', branch: 'main' };
const only = { ...base, mode: 'integration-only' };
const external = { ...base, mode: 'external', targets: ['one', 'two'],
  publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
const artifact = 'sha256:' + 'a'.repeat(64);
const policyFile = f => join(f.repo, '.git', 'gatereeve-release.json');
const snapshotFile = f => join(f.repo, '.git', 'gatereeve-deployment.json');
const configure = (f, data) => writeFile(policyFile(f), JSON.stringify(data));
const payload = integrationSha => ({ kind: 'gatereeve/deployment/1', repository: base.repository, branch: base.branch,
  integrationSha, artifact, observedAt: Date.now(), status: 'success',
  targets: external.targets.map(name => ({ name, artifact, status: 'success' })) });
function signed(data, key = privateKey) {
  const bytes = Buffer.from(JSON.stringify(data));
  return { payload: bytes.toString('base64'), signature: sign(null, bytes, key).toString('base64') };
}
const publish = (f, data) => writeFile(snapshotFile(f), JSON.stringify(signed(data)));

test('project policy rejects unsafe metadata, unsupported modes, wrong identities and incomplete verifiers', async t => {
  const f = await fixture(t), repo = f.context.repositories[0];
  const policy = (owner = base.repository) => releasePolicy(repo, owner);
  await rm(policyFile(f));
  await assert.rejects(policy(), /gatereeve-release.json/);
  const builtin = await policy('TrentBrown/gatereeve');
  assert.equal(builtin.mode, 'managed');
  await configure(f, builtin);
  assert.deepEqual(await policy('TrentBrown/gatereeve'), builtin);
  await configure(f, { ...builtin, mode: 'integration-only' });
  await assert.rejects(policy('TrentBrown/gatereeve'), /managed/);
  for (const invalid of [{ mode: 'managed' }, { mode: 'typo' }, { version: 2 }, { branch: 'other' },
    { repository: 'other/project' }, { extra: true }, { publicKey: 'broken' }, { targets: [] }, { targets: ['x', 'x'] }]) {
    await configure(f, { ...external, ...invalid });
    await assert.rejects(policy());
  }
  await writeFile(policyFile(f), '{"mode":"external","mode":"integration-only"}');
  await assert.rejects(policy(), /duplicate/);
  await rm(policyFile(f));
  await symlink(join(f.repo, 'app.js'), policyFile(f));
  await assert.rejects(policy(), /Symlink/);
});

test('signed deployment evidence binds exact identity, age, status, artifact and complete target set', async t => {
  const f = await fixture(t), repo = f.context.repositories[0];
  const data = payload(f.base), [one, two] = data.targets;
  const verify = (at = data.observedAt - 3600000) => deploymentSnapshot(repo, external, f.base, new Date(at).toISOString());
  await assert.rejects(verify(), /gatereeve-deployment.json/);
  await publish(f, data);
  assert.equal((await verify()).deadline, data.observedAt + 900000);
  await assert.rejects(verify(data.observedAt), /follow integration/);
  await assert.rejects(verify(data.observedAt + 1), /follow integration/);
  for (const invalid of [{ kind: 'other' }, { repository: 'other/project' }, { branch: 'dev' }, { integrationSha: '0'.repeat(40) },
    { observedAt: data.observedAt - 900001 }, { observedAt: data.observedAt + 3600000 }, { observedAt: null },
    { artifact: 'unknown' }, { status: 'pending' }, { targets: [one] }, { targets: [one, one] },
    { targets: [one, two, { ...two, name: 'three' }] }, { targets: [one, { ...two, status: 'failed' }] },
    { targets: [one, { ...two, artifact: 'sha256:' + 'b'.repeat(64) }] }]) {
    await publish(f, { ...data, ...invalid });
    await assert.rejects(verify(), /Deployment/);
  }
  await writeFile(snapshotFile(f), JSON.stringify(signed(data, generateKeyPairSync('ed25519').privateKey)));
  await assert.rejects(verify(), /signature/);
});

async function integrated(t, mode) {
  const f = await fixture(t, { integration: 'main' });
  await rm(policyFile(f));
  const head = await branchWith(f, 'topic', 'export const answer = 42;\n');
  await candidate(f, 'FEATURE', head);
  await gates(f);
  const subject = (await f.core.state()).state.candidate.hash;
  await f.request('human.decide', { kind: 'accept', subject, authority: human, reason: 'Fixture approval',
    consequences: 'Accept exact feature' }, 'accept');
  await git(f.repo, ['push', 'origin', 'HEAD:refs/heads/main']);
  await f.request('integration.observe', { repository: 'app' }, 'integration');
  // Existing integrated run without an action pin. No policy or deployment was needed to record integration.
  await configure(f, mode);
  f.core.runtime.observeRelease = () => assert.fail('Conductor must not run');
  return { ...f, head };
}

for (const policy of [only, external]) test(`recover integrated run with ${policy.mode} and enforce freshness through completion`, async t => {
  const f = await integrated(t, policy);
  const release = id => f.request('gate.execute', { gates: ['release'] }, id);
  const check = () => f.request('milestone.check', { name: 'completion' });
  if (policy === external) await publish(f, payload(f.head));
  const first = await release('observe');
  const result = await f.core.store.json(first.event.payload.results[0]);
  assert.equal(result.outcome, 'PASS', result.summary);
  assert.deepEqual(result.observations[0].policy, policy);
  assert.equal((await release('reuse')).reused, true);
  assert.match((await check()).missing.join(), /finalization/);
  await f.request('gate.execute', { gates: ['finalization'], configuration: { checks: [
    { repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Fixture finalization' }] } }, 'finalize');
  await f.request('gate.execute', { gates: ['retention'] }, 'retain');
  const passed = await check();
  assert.equal(passed.allowed, true, passed.missing.join());
  const { state } = await f.core.state();
  if (policy === external) {
    const now = Date.now;
    try {
      Date.now = () => result.observations[0].evidence.deployment.deadline + 1;
      assert.throws(() => f.core.assertLiveDeadlines(passed.liveInputs), /expired/);
    } finally { Date.now = now; }
    await publish(f, payload(f.head));
    await assert.rejects(f.core.assertLiveInputs(state, 'completion', passed.liveInputs), /changed/);
    assert.equal((await check()).allowed, false);
    const refreshed = await release('replace');
    assert.equal((await f.core.store.json(refreshed.event.payload.results[0])).outcome, 'PASS');
    await rm(snapshotFile(f));
    await assert.rejects(f.request('milestone.pass', { name: 'completion' }, 'stale'), /blocked/);
    await publish(f, payload(f.head));
    await release('refresh');
  } else {
    assert.equal(result.observations[0].evidence.deployment, undefined);
    await git(f.repo, ['push', '--force', 'origin', `${f.base}:refs/heads/main`]);
    await assert.rejects(f.core.assertLiveInputs(state, 'completion', passed.liveInputs), /Cannot verify integration/);
    assert.equal((await check()).allowed, false);
    await git(f.repo, ['push', 'origin', 'HEAD:refs/heads/main']);
    await rm(policyFile(f));
    await assert.rejects(f.core.assertLiveInputs(state, 'completion', passed.liveInputs), /gatereeve-release/);
    await configure(f, only);
  }
  await f.request('gate.execute', { gates: ['retention'] }, 'retain-current');
  await f.request('milestone.pass', { name: 'completion' }, 'complete');
  assert.equal((await f.core.state()).state.phase, 'COMPLETE');
});

test('mixed projects refresh independently and legacy managed receipts still require current Conductor facts', async t => {
  const a = await fixture(t), b = await fixture(t), c = await fixture(t);
  const repositories = [a, b, c].map((f, index) => ({ ...f.context.repositories[0], alias: ['api', 'web', 'tools'][index] }));
  await rm(policyFile(c));
  await configure(a, only);
  await configure(b, external);
  await publish(b, payload(b.base));
  const pin = { hash: 'candidate' }, candidate = { scope: 'FEATURE', repositories };
  const integrations = Object.fromEntries(repositories.map(({ alias }) => [alias, {
    repository: alias, branch: 'main', candidate: pin, integrationSha: alias === 'api' ? a.base : b.base, receipt: { hash: alias } }]));
  const state = { candidate: pin, integrations, decisions: [] };
  let digest = 'original', expire = false;
  const now = Date.now;
  const core = { context: { repositories }, store: { json: async ref => ({ candidate: pin, repository: ref.hash,
    observedAt: new Date(0).toISOString(), proof: { passed: true, data: { status: 'verified', integrationSha: integrations[ref.hash].integrationSha } } }) },
  runtime: {
    git: async root => root === c.repo ? 'ssh://git@github.com/TrentBrown/gatereeve.git' : 'https://github.com/fixture/project.git',
    observeRelease: async request => {
      assert.equal(request.input.evidence.repositoryRoot, c.repo);
      if (expire) Date.now = () => now() + 900001;
      return { outcome: 'PASS', observedInputFingerprint: request.input.inputFingerprint, evidence: {
        featureMergeInputSha: b.base, sharedReceipt: { artifactId: 1, digest, stateSha256: 'fixture' },
        retainedDiscovery: { latest: { stage: 'COMPLETE' } } } };
    } } };
  const observe = previous => observeProjects(core, state, candidate, { fingerprint: 'input', previous });
  const observations = await observe();
  assert.deepEqual(observations.map(item => item.policy.mode), ['integration-only', 'external', 'managed']);
  delete observations[2].policy;
  await observe({ observations });
  await assert.rejects(observe({ observations: observations.slice(1) }), /incomplete/);
  await assert.rejects(observe({ observations: [observations[1], ...observations.slice(1)] }), /Missing/);
  for (const previous of [undefined, { observations }]) {
    expire = true;
    try { await assert.rejects(observe(previous), /expired during validation/); }
    finally { Date.now = now; expire = false; }
  }
  const readGit = core.runtime.git;
  core.runtime.git = async root => {
    if (root === c.repo) Date.now = () => now() + 900001;
    return readGit(root);
  };
  try { await assert.rejects(releaseRisk(core, state, candidate), /expired during validation/); }
  finally { Date.now = now; core.runtime.git = readGit; }
  // A waiver for a missing external reading must still track the managed
  // project's independent live receipt, including an explicit artifact pin.
  await rm(snapshotFile(b));
  const managed = core.runtime.observeRelease;
  core.runtime.observeRelease = request => {
    assert.equal(request.input.evidence.releaseArtifactId, 1);
    return managed(request);
  };
  const risk = () => releaseRisk(core, state, candidate, [], { tools: 1 });
  const before = await risk();
  assert.equal(before[2].deployment.digest, 'original');
  assert.deepEqual(await risk(), before);
  digest = 'changed';
  assert.notDeepEqual(await risk(), before);
  core.runtime.observeRelease = () => { throw new Error('Expired artifact'); };
  assert.notDeepEqual(await risk(), before);
  core.runtime.observeRelease = managed;
  await writeFile(snapshotFile(b), JSON.stringify(observations[1].evidence.deployment.envelope));
  await assert.rejects(observe({ observations }), /mutable provider/);
  integrations.api.branch = 'feature-int';
  await assert.rejects(observe(), /release branch/);
  integrations.api.branch = 'main';
  state.decisions.push({ kind: 'authorize-merge', subject: pin.hash,
    action: { repository: 'api', baseBranch: 'main', ownerRepo: 'fixture/project', releasePolicy: external } });
  await assert.rejects(observe(), /authorized merge/);
});


test('a release waiver for absent evidence cannot cover failed targets or a changed release report', async t => {
  const f = await integrated(t, external);
  const release = id => f.request('gate.execute', { gates: ['release'] }, id);
  const outcome = async () => (await f.request('milestone.check', { name: 'completion' })).outcomes.find(row => row.id === 'release');
  await release('missing');
  const subject = (await f.core.state()).state.candidate.hash;
  await f.request('human.decide', { kind: 'waive', gates: ['release'], subject, authority: human,
    reason: 'Verifier unavailable', consequences: 'Deployment unconfirmed' }, 'missing-waiver');
  assert.ok((await outcome()).exception);
  const data = payload(f.head);
  data.targets[1].status = 'failed';
  await publish(f, data);
  assert.equal((await outcome()).satisfied, false);
  await release('failed-target');
  assert.equal((await outcome()).satisfied, false);
  await rm(snapshotFile(f));
  assert.equal((await outcome()).satisfied, false);
  const current = payload(f.head);
  await publish(f, current);
  await f.request('human.decide', { kind: 'waive', gates: ['release'], subject, authority: human,
    reason: 'Checked the replacement reading', consequences: 'Release report remains failed' }, 'replacement-waiver');
  const checked = await f.request('milestone.check', { name: 'completion' });
  assert.ok(checked.outcomes.find(row => row.id === 'release').exception);
  const now = Date.now;
  try {
    Date.now = () => current.observedAt + 900001;
    assert.throws(() => f.core.assertLiveDeadlines(checked.liveInputs), /expired/);
  } finally { Date.now = now; }
});

test('release waiver risk changes with operator policy and refuses a governed downgrade', async t => {
  const f = await integrated(t, external);
  const { state } = await f.core.state();
  const pinned = await f.core.store.json(state.candidate);
  const risk = () => f.core.waiverRisk(state, pinned, 'release');
  const original = await risk();
  await configure(f, only);
  assert.notEqual(await risk(), original);
  state.integrations.app.releasePolicy = external;
  await assert.rejects(risk(), /authorized merge/);
});
