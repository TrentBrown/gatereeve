import './helpers/private-scratch.js';
// Spec AC6 / R6: the repair changes (#167, #135) leave every reviewer contract
// unchanged, so results retained by in-flight runs keep their qualification
// and no contract bump is needed (#136 untouched). The fingerprints are the
// values on main at 951cb1f7.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewContract, REVIEW_CONTRACT_VERSION } from '../../plugin-src/shared/resources/protocol/current/execution.js';
import { planningReviewContract } from '../../plugin-src/shared/resources/protocol/current/delegation.js';

test('R6: the review contract version and every reviewer contract fingerprint equal main', () => {
  assert.equal(REVIEW_CONTRACT_VERSION, 'gatereeve-review/2026-12-c3');
  const boundary = {
    review: [['review'], null, 'sha256:9b061e824ea26c05cef6c2d246c5d125e291fe926177d64fdb673097c756d11f'],
    'review (local SLICE)': [['review'], { scope: 'SLICE', sliceDelivery: 'local' }, 'sha256:8f5cc7bcf4e19a2d54461c757235f8c99ea83b189ae82e9d31e28c01039cbad8'],
    'code+spec': [['code', 'spec'], null, 'sha256:c1cd2aec94a11d11da6315aac1e6dac6b6a2e119fc8e225c4e0a83050ee38471'],
    judge: [['judge'], null, 'sha256:ef50d0e86290a7d27c051b631e473c4db11d6e18cf08d329830a1416d270c090'],
    pattern: [['pattern'], null, 'sha256:10066a65b102de428a8d8e849236d0befff770bf867dc38e1166e8bd7d00b3ef'],
    explanation: [['explanation'], null, 'sha256:905fd1bd86c9f53132c19a80d9e2e8339d183953c21cfd4d11d38f0e0481e1db'],
  };
  for (const [name, [gates, candidate, expected]] of Object.entries(boundary)) assert.equal(reviewContract(gates, candidate), expected, name);
  const planning = {
    design: [false, 'sha256:d3dd618ac7dbd92e5d6d45e433a61be1a582ed062df9606d6827194731e21e09'],
    spec: [false, 'sha256:202884f1f88401148c5d8767b665d748da6843771abcd98b98d233f8c7cc287f'],
    brief: [false, 'sha256:3bf6461b3027018baa1305255379672ff7a3374707389f6da5a0b70b285bade7'],
  };
  for (const [artifact, [raised, expected]] of Object.entries(planning)) assert.equal(planningReviewContract(artifact, raised), expected, artifact);
  assert.equal(planningReviewContract('spec', true), 'sha256:e158e1ddaa1e0d9276b0aa37c91edd50158a7e78e29109352769aa1cb60c9b24', 'raised spec');
});
