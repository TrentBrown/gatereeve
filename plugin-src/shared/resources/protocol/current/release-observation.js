import { observeReleaseConductor } from '../../release/release-conductor-observer.js';
import { remoteName } from './actions.js';
import { configuredGit } from './authorization.js';
import { decisionHas, identity, requireThat } from './contracts.js';
import { deploymentSnapshot, releasePolicy } from './release-policy.js';

function checkConductor(observed, fingerprint, source, receipt) {
  const current = observed.evidence?.sharedReceipt;
  requireThat(observed.observedInputFingerprint === fingerprint && observed.outcome === 'PASS'
    && observed.evidence?.featureMergeInputSha === source && current?.artifactId && current.digest
    && observed.evidence.retainedDiscovery?.latest?.stage === 'COMPLETE', 'Required release is not verified COMPLETE');
  if (receipt) requireThat(current.artifactId === receipt.artifactId && current.digest === receipt.digest
    && current.stateSha256 === receipt.stateSha256, 'Shared release identity or mutable provider facts no longer qualify');
}

async function managedObservation(core, repository, input, source, previous) {
  const receipt = previous?.evidence?.sharedReceipt;
  if (previous) requireThat(receipt?.artifactId && receipt.digest, 'Release evidence needs a current shared receipt');
  const observed = await (core.runtime.observeRelease ?? observeReleaseConductor)({ requestId: input.requestId,
    module: { id: 'gatereeve/release' }, input: { scope: 'FEATURE', inputFingerprint: input.fingerprint,
      evidence: { repositoryRoot: repository.path, workspaceRoot: core.context.workspaceRoot,
        releaseArtifactId: receipt?.artifactId ?? input.releaseArtifacts?.[repository.alias], mergeInputSha: source } } });
  if (input.artifacts) input.artifacts.push(await core.store.putJson(observed));
  checkConductor(observed, input.fingerprint, source, receipt);
  return observed;
}

async function verifiedIntegration(core, state, repository) {
  const { alias } = repository;
  const integration = state.integrations[alias];
  requireThat(integration?.candidate?.hash === state.candidate.hash && integration.repository === alias
    && integration.branch === (repository.releaseBranch || repository.integrationBranch),
  `Release observation requires actual integration on the release branch for ${alias}`);
  const source = integration.integrationSha;
  const receipt = await core.store.json(integration.receipt);
  requireThat(receipt.candidate.hash === state.candidate.hash && receipt.repository === alias
    && receipt.proof.passed && receipt.proof.data.status === 'verified' && receipt.proof.data.integrationSha === source,
  `Release observation requires verified integration for ${alias}`);
  return { integration, receipt, source };
}

// Old INTEGRATED runs have no policy in their merge authorization. They can
// acquire fresh proof under the operator's policy without repeating a merge.
async function authorizedPolicy(core, state, repository, integration) {
  const { alias } = repository;
  const owner = remoteName(await configuredGit(core)(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`]));
  const policy = await releasePolicy(repository, owner);
  const action = state.decisions.findLast(item => item.subject === state.candidate.hash
    && decisionHas(item, 'authorize-merge') && item.action?.repository === alias)?.action;
  const expected = integration.releasePolicy ?? action?.releasePolicy;
  if (expected) requireThat(identity(expected) === identity(policy), 'Release policy differs from the authorized merge');
  else if (action) requireThat(action.ownerRepo.toLowerCase() === policy.repository && action.baseBranch === policy.branch,
    'Project differs from the authorized merge');
  return policy;
}

function checkPrevious(previous, fingerprint, source, policy, alias) {
  requireThat(previous.outcome === 'PASS' && previous.observedInputFingerprint === fingerprint
    && previous.evidence?.featureMergeInputSha === source
    && (previous.policy ? identity(previous.policy) === identity(policy) : policy.mode === 'managed'),
  `Release policy or observation changed for ${alias}`);
}

async function projectObservation(core, state, alias, input, previous) {
  const repository = core.context.repositories.find(item => item.alias === alias);
  const { integration, receipt, source } = await verifiedIntegration(core, state, repository);
  const policy = await authorizedPolicy(core, state, repository, integration);
  if (previous) checkPrevious(previous, input.fingerprint, source, policy, alias);
  if (policy.mode === 'managed') {
    const observed = await managedObservation(core, repository, input, source, previous);
    return { ...observed, repository: alias, policy };
  }
  const evidence = { featureMergeInputSha: source, integrationReceipt: integration.receipt.hash };
  if (policy.mode === 'external') evidence.deployment = await deploymentSnapshot(repository, policy, source, receipt.observedAt);
  const observed = { repository: alias, policy, observedInputFingerprint: input.fingerprint, outcome: 'PASS', evidence };
  if (previous) requireThat(identity(observed) === identity(previous), `Release evidence changed for ${alias}. Refresh the release gate.`);
  if (input.artifacts) input.artifacts.push(await core.store.putJson(observed));
  return observed;
}

export async function observeProjects(core, state, candidate, input) {
  requireThat(candidate.scope === 'FEATURE', 'Release observation needs complete-feature scope');
  if (input.previous) requireThat(Array.isArray(input.previous.observations)
    && input.previous.observations.length === candidate.repositories.length, 'Release observations are incomplete');
  const observations = [];
  for (const { alias } of candidate.repositories) {
    const previous = input.previous?.observations.find(item => item.repository === alias);
    requireThat(!input.previous || previous, `Missing release observation for ${alias}`);
    observations.push(await projectObservation(core, state, alias, input, previous));
  }
  return observations;
}
