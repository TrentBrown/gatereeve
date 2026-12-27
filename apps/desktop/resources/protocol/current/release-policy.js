// Project-owned metadata lives outside the candidate and is shared by Git
// worktrees. Neither gate configuration nor a provider error selects a mode.
import { createPublicKey, verify } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { decode } from './bun-json.js';
import { HASH, identity, requireThat } from './contracts.js';
import { sourceGit } from './git-source.js';
import { readSafe } from './store.js';

const POLICY = 'gatereeve-release.json';
const SNAPSHOT = 'gatereeve-deployment.json';
const MAX_AGE = 15 * 60 * 1000;

async function metadata(repository, name, optional = false) {
  const directory = (await sourceGit(repository, ['rev-parse', '--git-common-dir'])).trim();
  const root = await realpath(resolve(repository.path, directory));
  try {
    const bytes = await readSafe(root, name);
    requireThat(bytes.length <= 256 * 1024, 'Limit is 256 KiB');
    return decode(bytes, false);
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    throw new Error(`Cannot read ${name} in the Git common directory for ${repository.alias}: ${error.message}`);
  }
}

function fields(value, names) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key));
}

function binary(value, label) {
  requireThat(typeof value === 'string' && value && Buffer.from(value, 'base64').toString('base64') === value,
    `Expected base64 for ${label}`);
  return Buffer.from(value, 'base64');
}

function verifier(policy) {
  const bytes = binary(policy.publicKey, 'release policy public key');
  let key;
  try { key = createPublicKey({ key: bytes, format: 'der', type: 'spki' }); }
  catch (cause) { throw new Error('External release policy needs a valid DER Ed25519 public key', { cause }); }
  requireThat(key.asymmetricKeyType === 'ed25519' && key.export({ format: 'der', type: 'spki' }).equals(bytes),
    'Release policy requires an Ed25519 public key');
  return key;
}

function checkExternalPolicy(policy) {
  const targets = policy.targets;
  requireThat(Array.isArray(targets) && targets.length > 0 && targets.length <= 256
    && targets.every(name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(name))
    && new Set(targets).size === targets.length, 'External release policy needs 1–256 unique target names');
  verifier(policy); // Fail before merge, without requiring a deployment yet.
}

export async function releasePolicy(repository, ownerRepo) {
  const branch = repository.releaseBranch || repository.integrationBranch;
  const managed = ownerRepo.toLowerCase() === 'trentbrown/gatereeve';
  const base = { version: 1, repository: ownerRepo.toLowerCase(), branch };
  const policy = await metadata(repository, POLICY, managed) ?? { ...base, mode: 'managed' };
  const external = policy.mode === 'external';
  const names = ['version', 'repository', 'branch', 'mode', ...(external ? ['targets', 'publicKey'] : [])];
  requireThat(branch && fields(policy, names) && policy.version === 1 && policy.branch === branch
    && typeof policy.repository === 'string' && policy.repository.toLowerCase() === base.repository
    && (managed ? policy.mode === 'managed' : external || policy.mode === 'integration-only'),
  `Unsupported release policy in ${POLICY} for ${ownerRepo} on ${branch}. Use ${managed ? 'managed' : 'external or integration-only'}.`);
  if (!external) return { ...base, mode: policy.mode };
  checkExternalPolicy(policy);
  return { ...policy, ...base };
}

export async function deploymentSnapshot(repository, policy, integrationSha, integratedAt) {
  return checkSnapshot(await metadata(repository, SNAPSHOT), policy, integrationSha, integratedAt);
}

// A missing snapshot and an adverse reading are different risks even if
// neither qualifies. Bind the live evidence, including changes in freshness.
export async function deploymentRisk(repository, policy, integrationSha, integratedAt) {
  const envelope = await metadata(repository, SNAPSHOT, true);
  if (!envelope) return null;
  const snapshot = identity(envelope);
  try {
    const { deadline } = checkSnapshot(envelope, policy, integrationSha, integratedAt);
    return { snapshot, valid: true, deadline };
  } catch (error) {
    return { snapshot, valid: false, reason: error.message };
  }
}

function checkSnapshot(envelope, policy, integrationSha, integratedAt) {
  requireThat(fields(envelope, ['payload', 'signature']), 'Expected a signed deployment snapshot');
  const bytes = binary(envelope.payload, 'deployment payload');
  const signature = binary(envelope.signature, 'deployment signature');
  requireThat(signature.length === 64 && verify(null, bytes, verifier(policy), signature), 'Invalid deployment signature');
  const data = decode(bytes, false);
  requireThat(fields(data, ['kind', 'repository', 'branch', 'integrationSha', 'artifact', 'observedAt', 'status', 'targets'])
    && data.kind === 'gatereeve/deployment/1' && data.repository === policy.repository && data.branch === policy.branch
    && data.integrationSha === integrationSha && data.status === 'success'
    && typeof data.artifact === 'string' && HASH.test(data.artifact), 'Deployment identity, artifact or status does not match');
  const now = Date.now(), deadline = data.observedAt + MAX_AGE;
  requireThat(Number.isSafeInteger(data.observedAt) && data.observedAt > Date.parse(integratedAt)
    && data.observedAt <= now && now <= deadline, 'Deployment observation must follow integration and be at most 15 minutes old');
  const pending = new Set(policy.targets);
  requireThat(Array.isArray(data.targets) && data.targets.every(row => fields(row, ['name', 'artifact', 'status'])
    && row.status === 'success' && row.artifact === data.artifact && pending.delete(row.name)) && !pending.size,
  'Deployment must verify the same artifact successfully on each configured target exactly once');
  return { envelope, deadline };
}
