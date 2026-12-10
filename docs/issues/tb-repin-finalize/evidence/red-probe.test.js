import './helpers/private-scratch.js';
// #277 red-before-fix probe, run by red-before-fix.sh in a detached worktree
// of the merge base and of HEAD: a delivered workflow repinned to rc.46 runs
// host finalization's pre-Verification step (recordHostPreVerification on
// HEAD; on the base, which has none, its only step: the Retry
// continuations), then the exact-head CI Verification.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as finalize from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { lifecycleOf } from './helpers/warren-host-park-fixture.js';
import { repinnedDelivery, hostCore, verify } from './helpers/warren-repin-finalize-fixture.js';

test('R2 repinned finalization passes its implementation check and Verification', async t => {
  const fx = await repinnedDelivery(t), host = await hostCore(fx);
  const step = finalize.recordHostPreVerification ?? finalize.recordHostRetryContinuations;
  console.log(`pre-Verification step: ${step.name}`);
  await step(host.core, lifecycleOf(fx));
  const check = await host.core.check('implementation');
  console.log(`implementation missing: ${JSON.stringify(check.missing)}`);
  assert.deepEqual(check.missing, []);
  const result = await host.core.store.json((await verify(host.core)).event.payload.results[0]);
  assert.equal(result.outcome, 'PASS');
});
