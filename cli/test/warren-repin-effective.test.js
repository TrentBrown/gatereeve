import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extendWarrenOperator } from '../../plugin-src/shared/resources/protocol/current/warren-operator.js';
import { OLD, NEW, human, workflow, packageObservation } from './helpers/repin-fixture.js';

// #254 red-before-fix for R3: uses only interfaces that exist before the
// change (the ledger's own `change`, `recordRuntimePin` and the operator's
// `extend`), so on the merge base it fails on the old admission-only package
// comparison, not on a missing module. The recorded re-pin state is written
// directly here; warren-repin.test.js covers the operation that writes it.
test('after a recorded re-pin, operator binding and the runtime pin follow the effective package', async t => {
  const f = await workflow(t, { issueId: 'issue-effective' });
  f.ledger.change(f.id, 'recorded-repin', { kind: 'fixture-repin' }, state => {
    state.packagePin = NEW;
    state.verification = { ...state.verification, package: packageObservation(NEW) };
  });
  const checkpointId = f.ledger.status(f.id).lifecycle.checkpoint.checkpointId;
  const grantPath = join(f.root, 'extend.json');
  await writeFile(grantPath, JSON.stringify({ previousAllowance: 2, newAllowance: 3, checkpointId, authority: human }), { mode: 0o600 });
  const host = config => ({ ledger: f.ledger, config: { instanceId: 'playpen-fixture', projectId: 'prj_fixture', package: config } });
  await assert.rejects(extendWarrenOperator({ host: host(OLD), workflowId: f.id, operationId: 'extend-old', grantPath }), /pinned package differs/);
  assert.equal((await extendWarrenOperator({ host: host(NEW), workflowId: f.id, operationId: 'extend-new', grantPath })).state.allowance, 3);
  const writer = { runId: 'run_2', requestId: 'continue' };
  f.ledger.reserve(f.id, writer.requestId, { failure: 'sha256:' + 'a'.repeat(64), progress: 'sha256:' + 'b'.repeat(64), remedy: 'Run on the fixed package', remediable: true });
  f.ledger.observe(f.id, 'observe-2', writer.requestId, { instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: writer.runId });
  const runtime = pin => { const { fileDigests, ...rest } = packageObservation(pin); return { ...rest, packageRoot: '/opt/p', nodePath: '/opt/node' }; };
  assert.throws(() => f.ledger.recordRuntimePin(f.id, 'old-pin', writer, runtime(OLD)), /differs from admitted package/);
  f.ledger.recordRuntimePin(f.id, 'new-pin', writer, runtime(NEW));
  assert.equal(f.ledger.status(f.id).lifecycle.workloads.at(-1).runtimePin.digest, NEW.digest);
});
