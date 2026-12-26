import { observeReleaseConductor } from '../../release/release-conductor-observer.js';
import { normalizeRemote } from '../../storage/run-stores.js';
import { sourceGit } from './git-source.js';
import { configuredGit } from './authorization.js';
import { decisionHas, identity, requireThat } from './contracts.js';
import { deploymentRisk, deploymentSnapshot, releasePolicy } from './release-policy.js';

function checkConductor(observed, fingerprint, source, receipt) {
  const current = observed.evidence?.sharedReceipt;
  requireThat(observed.observedInputFingerprint === fingerprint && observed.outcome === 'PASS'
    && observed.evidence?.featureMergeInputSha === source && current?.artifactId && current.digest
    && observed.evidence.retainedDiscovery?.latest?.stage === 'COMPLETE', 'Required release is not verified COMPLETE');
  if (receipt) requireThat(current.artifactId === receipt.artifactId && current.digest === receipt.digest
    && current.stateSha256 === receipt.stateSha256, 'Shared release identity or mutable provider facts no longer qualify');
}

function readConductor(core, repository, input, source, receipt) {
  return (core.runtime.observeRelease ?? observeReleaseConductor)({ requestId: input.requestId,
    module: { id: 'gatereeve/release' }, input: { scope: 'FEATURE', inputFingerprint: input.fingerprint,
      evidence: { repositoryRoot: repository.path, workspaceRoot: core.context.workspaceRoot,
        releaseArtifactId: receipt?.artifactId ?? input.releaseArtifacts?.[repository.alias], mergeInputSha: source } } });
}

async function managedObservation(core, repository, input, source, previous) {
  const receipt = previous?.evidence?.sharedReceipt;
  if (previous) requireThat(receipt?.artifactId && receipt.digest, 'Release evidence needs a current shared receipt');
  const observed = await readConductor(core, repository, input, source, receipt);
  if (input.artifacts) input.artifacts.push(await core.store.putJson(observed));
  checkConductor(observed, input.fingerprint, source, receipt);
  return observed;
}

// Partial release failures retain no complete observations array. Re-read
// each managed project even if a different project prevented collection.
// Observation timestamps and transport attempts change on every read.
async function managedRisk(core, repository, source, releaseArtifacts) {
  const fingerprint = identity({ repository: repository.alias, source });
  const input = { requestId: 'release-waiver', fingerprint, releaseArtifacts };
  let observed;
  try {
    observed = await readConductor(core, repository, input, source);
    checkConductor(observed, fingerprint, source);
  } catch (error) {
    const { status, detail, failure, stages, evidence } = observed?.live ?? {};
    return { unavailable: String(error.message ?? error), live: { status: status ?? null, detail: detail ?? null,
      failure: failure ?? null, stages: stages ?? [], evidence: evidence ?? [] } };
  }
  const { artifactId, digest, stateSha256 } = observed.evidence.sharedReceipt;
  return { artifactId, digest, stateSha256: stateSha256 ?? null };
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

// Status and final validation must not fetch into the checkout. An advanced
// branch qualifies when its advertised tip is locally provable as a descendant.
async function requireBranchMembership(repository, integration) {
  const ref = `refs/heads/${integration.branch}`;
  try {
    const remote = await sourceGit(repository, ['ls-remote', '--exit-code', '--refs', repository.remote ?? 'origin', ref]);
    const [tip, name] = remote.trim().split('\t');
    requireThat(name === ref && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(tip), 'Expected one exact release branch');
    if (tip !== integration.integrationSha) await sourceGit(repository, ['merge-base', '--is-ancestor', integration.integrationSha, tip]);
  } catch (cause) {
    throw new Error(`Cannot verify integration on ${repository.alias} release branch ${integration.branch}. Fetch the current branch and confirm it still contains the recorded integration.`, { cause });
  }
}

async function releaseOwner(core, repository) {
  const url = await configuredGit(core)(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`]);
  const match = /^github\.com\/([a-z0-9_.-]+\/[a-z0-9_.-]+)$/u.exec(normalizeRemote(url));
  requireThat(match, 'Release policy requires a GitHub repository');
  return match[1];
}

// Old INTEGRATED runs have no policy in their merge authorization. They can
// acquire fresh proof under the operator's policy without repeating a merge.
async function authorizedPolicy(core, state, repository, integration) {
  const { alias } = repository;
  const owner = await releaseOwner(core, repository);
  const policy = await releasePolicy(repository, owner);
  const action = state.decisions.findLast(item => item.subject === state.candidate.hash
    && decisionHas(item, 'authorize-merge') && item.action?.repository === alias)?.action;
  const expected = integration.releasePolicy ?? action?.releasePolicy;
  if (expected) requireThat(identity(expected) === identity(policy), 'Release policy differs from the authorized merge');
  else if (action) requireThat(action.ownerRepo.toLowerCase() === policy.repository && action.baseBranch === policy.branch,
    'Project differs from the authorized merge');
  if (policy.mode !== 'managed') await requireBranchMembership(repository, integration);
  return policy;
}

// A human may waive a missing release result, but the policy and verified
// integration defining that risk must still be the ones they considered.
export async function releaseRisk(core, state, candidate, deadlines = [], releaseArtifacts) {
  const policies = [];
  for (const { alias } of candidate.repositories) {
    const repository = core.context.repositories.find(item => item.alias === alias);
    const { integration, receipt, source } = await verifiedIntegration(core, state, repository);
    const policy = await authorizedPolicy(core, state, repository, integration);
    let deployment = null;
    if (policy.mode === 'external') deployment = await deploymentRisk(repository, policy, source, receipt.observedAt);
    if (policy.mode === 'managed') deployment = await managedRisk(core, repository, source, releaseArtifacts);
    if (deployment?.valid) deadlines.push(deployment.deadline);
    policies.push({ alias, policy, deployment });
  }
  checkDeadlines(deadlines);
  return policies;
}

function checkDeadlines(deadlines) {
  const now = Date.now();
  requireThat(deadlines.every(deadline => now <= deadline), 'External deployment observation expired during validation');
  return deadlines;
}

export function releaseDeadlines(observations) {
  return checkDeadlines(observations.flatMap(item => item.evidence.deployment ? [item.evidence.deployment.deadline] : []));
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
  releaseDeadlines(observations);
  return observations;
}
