import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, realpath, rm, writeFile, chmod, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPolicyFile, validatePolicy, autoExtendedAllowance, policyCiRemedy, policySnippet, policyOptsOutCodeHealth, policyAuthority, POLICY_MAX_BYTES }
  from '../../plugin-src/shared/resources/protocol/current/warren-policy.js';
import { recordPolicySnapshot } from '../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { WarrenLifecycle } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { admission, ledgerFixture } from './helpers/warren-park-fixture.js';

const valid = { schemaVersion: 1, authority: { instruction: 'Pre-authorize these on Playpen.', context: 'Trent, 2026-12-05' },
  continuationAllowance: { autoExtendBy: 2, maxTotal: 6 }, codeHealthOptOut: { repositories: ['example/project'] },
  ciRemedies: [{ repository: 'example/project', failedJob: 'test', failedStep: 'npm test', remedy: 'Fix the failing test.' }] };
async function write(t, value, mode = 0o600) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'warren-policy-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'policy.json');
  await writeFile(path, typeof value === 'string' ? value : JSON.stringify(value));
  await chmod(path, mode);
  return { root, path };
}

test('a valid policy file loads with its digest (spec R9)', async t => {
  const { path } = await write(t, valid);
  const loaded = await loadPolicyFile(path);
  assert.match(loaded.digest, /^sha256:/u);
  assert.deepEqual(loaded.policy, valid);
});

test('an invalid policy file is refused naming the file and key (spec R9)', async t => {
  const cases = [
    [{ ...valid, extra: 1 }, /\$\.extra: unknown key/],
    [{ ...valid, schemaVersion: 2 }, /schemaVersion: must be 1/],
    [{ ...valid, continuationAllowance: { autoExtendBy: 0, maxTotal: 3 } }, /continuationAllowance\.autoExtendBy/],
    [{ ...valid, ciRemedies: [{ ...valid.ciRemedies[0], extra: 'x' }] }, /ciRemedies\[0\]\.extra: unknown key/],
    [{ ...valid, codeHealthOptOut: { repositories: ['not a repo'] } }, /codeHealthOptOut\.repositories/],
    ['{not json', /malformed JSON/],
  ];
  for (const [value, pattern] of cases) {
    const { path } = await write(t, value);
    await assert.rejects(loadPolicyFile(path), error => pattern.test(error.message) && error.message.includes(path));
  }
  const loose = await write(t, valid, 0o644);
  await assert.rejects(loadPolicyFile(loose.path), /mode must be 0600/);
  const linked = await write(t, valid);
  await link(linked.path, join(linked.root, 'second.json'));
  await assert.rejects(loadPolicyFile(linked.path), /single link/);
  const big = await write(t, { ...valid, authority: { instruction: 'x'.repeat(10), context: 'y'.repeat(POLICY_MAX_BYTES) } });
  await assert.rejects(loadPolicyFile(big.path), /at most 65536 bytes/);
  await assert.rejects(loadPolicyFile('relative/policy.json'), /absolute and canonical/);
});

test('the snapshot is recorded outside the admission identity and never replaced by a later file (spec R10)', async t => {
  const { ledger, workflowId, a } = await ledgerFixture(t);
  const before = ledger.status(workflowId).admission.admissionId;
  const snapshot = { digest: 'sha256:' + 'a'.repeat(64), policy: valid };
  recordPolicySnapshot(ledger, workflowId, snapshot);
  assert.equal(ledger.status(workflowId).admission.admissionId, before, 'admission identity unchanged');
  assert.equal(ledger.registerVerified(a).workflowId, workflowId, 're-registering the same admission still matches');
  assert.equal(recordPolicySnapshot(ledger, workflowId, snapshot).replayed, true);
  assert.throws(() => recordPolicySnapshot(ledger, workflowId, { digest: 'sha256:' + 'b'.repeat(64), policy: { schemaVersion: 1, authority: valid.authority } }),
    /different policy snapshot/);
  assert.equal(ledger.status(workflowId).lifecycle.policy.digest, snapshot.digest);
});

test('explicit per-run input wins over the policy for the same kind and scope (spec R10)', () => {
  const snapshot = { digest: 'sha256:' + 'c'.repeat(64), policy: valid };
  const explicit = { workflowId: 'wf', failedJob: 'test', failedStep: 'npm test', remedy: 'Explicit remedy', authority: { kind: 'human-confirmed', instruction: 'x', context: 'y' } };
  assert.equal(policyCiRemedy(snapshot, { workflowId: 'wf', repository: 'example/project', failedJob: 'test', failedStep: 'npm test', explicit }), explicit);
  const fromPolicy = policyCiRemedy(snapshot, { workflowId: 'wf', repository: 'example/project', failedJob: 'test', failedStep: 'npm test' });
  assert.equal(fromPolicy.remedy, 'Fix the failing test.');
  assert.deepEqual(fromPolicy.authority, policyAuthority(snapshot));
  assert.match(fromPolicy.authority.context, /host policy file snapshot sha256:c+/u);
  assert.equal(policyCiRemedy(snapshot, { workflowId: 'wf', repository: 'other/repo', failedJob: 'test', failedStep: 'npm test' }), null, 'scope is per repository');
  assert.equal(policyCiRemedy(snapshot, { workflowId: 'wf', repository: 'example/project', failedJob: 'lint', failedStep: 'npm test' }), null);
});

test('allowance auto-extension follows the spec arithmetic and never lowers (spec R11)', () => {
  const snapshot = { digest: 'sha256:' + 'd'.repeat(64), policy: valid };
  assert.equal(autoExtendedAllowance(snapshot, 2), 4);
  assert.equal(autoExtendedAllowance(snapshot, 4), 6);
  assert.equal(autoExtendedAllowance(snapshot, 6), null, 'maxTotal reached: park');
  assert.equal(autoExtendedAllowance(snapshot, 5), 6, 'capped at maxTotal');
  assert.equal(autoExtendedAllowance(snapshot, 8), null, 'a larger grant is never lowered');
  assert.equal(autoExtendedAllowance(null, 2), null);
  assert.equal(policyOptsOutCodeHealth(snapshot, 'Example/Project'), true);
  assert.equal(policyOptsOutCodeHealth(snapshot, 'other/repo'), false);
});

test('snippets exist only for policy-expressible authority answers and pre-authorize the same effect (spec R12)', () => {
  const allowance = policySnippet({ kind: 'extend-allowance', by: 2 }, { repository: 'example/project', allowance: 3 });
  const parsed = validatePolicy(JSON.parse(allowance.json));
  assert.equal(autoExtendedAllowance({ policy: parsed }, 3), 5, 'the snippet would have extended by the same amount');
  const ci = policySnippet({ kind: 'remedy', text: 'Fix it.', ci: { failedJob: 'test', failedStep: 'npm test' } }, { repository: 'example/project' });
  const ciPolicy = validatePolicy(JSON.parse(ci.json));
  assert.equal(policyCiRemedy({ digest: 'sha256:' + 'e'.repeat(64), policy: ciPolicy }, { workflowId: 'wf', repository: 'example/project', failedJob: 'test', failedStep: 'npm test' }).remedy, 'Fix it.');
  for (const fragment of [{ kind: 'direction' }, { kind: 'amend' }, { kind: 'cancel' }, { kind: 'handle-in-t3' }, { kind: 'retry' },
    { kind: 'remedy', text: 'No CI' }, { kind: 'accept-risk', followUps: ['F-1'] }, { kind: 'new-work', followUps: ['F-1'] }])
    assert.equal(policySnippet(fragment, { repository: 'example/project' }), null, fragment.kind);
});

export { valid, admission, WarrenLifecycle };

test('dispatch records the policy code-health opt-out on the prepared run before admission (spec R11)', async t => {
  const { fixture } = await import('./helpers/lightweight-fixture.js');
  const { applyDispatchPolicy } = await import('../../plugin-src/shared/resources/protocol/current/warren-operator.js');
  const { codeHealthRequired } = await import('../../plugin-src/shared/resources/protocol/current/code-health.js');
  const f = await fixture(t, { codeHealth: true });
  assert.equal(codeHealthRequired((await f.core.state()).state), true);
  const snapshot = { digest: 'sha256:' + '7'.repeat(64), policy: valid };
  assert.equal(await applyDispatchPolicy({ context: f.context, policy: snapshot, repository: 'other/repo' }), null, 'another repository is out of scope');
  const recorded = await applyDispatchPolicy({ context: f.context, policy: snapshot, repository: 'example/project' });
  const decision = recorded.state.decisions.at(-1);
  assert.equal(decision.kind, 'opt-out-code-health');
  assert.equal(decision.authority.kind, 'human-confirmed');
  assert.match(decision.authority.context, /host policy file snapshot sha256:7+/u);
  assert.equal(codeHealthRequired((await f.core.state()).state), false);
  assert.equal(await applyDispatchPolicy({ context: f.context, policy: snapshot, repository: 'example/project' }), null, 'an existing opt-out is not repeated');
});
