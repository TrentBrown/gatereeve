// A local slice is an accepted checkpoint on the feature branch. It does not
// merge or push a branch, substitute CI evidence, or grant release authority.
import { identity, requireThat, authority } from './contracts.js';
import { checkCandidate } from './evidence.js';
import { configuredGit, qualifyingDecisions, deliveryBranches } from './authorization.js';
import { hasRunAuthority, guardDelegatedAction, isAutonomous } from './delegation.js';
import { allowedRunOutcome } from './autonomous.js';
import { gh, remoteName } from './actions.js';

export function sliceDeliveryPolicy(value) {
  requireThat(['local', 'hosted'].includes(value), 'Slice delivery must be local or hosted');
  return value;
}
export const isLocalSlice = (state, candidate) => state.sliceDelivery === 'local' && candidate?.scope === 'SLICE';
const sha = value => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value);
const safeBranch = branch => branch && branch !== 'development' && !branch.startsWith('development-');

// The next slice starts from the last accepted checkpoint for each repository,
// or its original configured feature base. Scope excludes the release branch.
// A reviewed commit is already checked out: integration advances only the
// recorded checkpoint, not a Git branch via a second, unreviewed merge.
export async function localSlicePins(core, state, candidate) {
  requireThat(isLocalSlice(state, candidate), 'Local integration requires local SLICE delivery');
  requireThat(Array.isArray(candidate.repositories) && candidate.repositories.length > 0, 'Select local slice repositories');
  const run = configuredGit(core), pins = [];
  for (const pin of [...candidate.repositories].sort((a,b) => a.alias.localeCompare(b.alias))) {
    const repo = core.context.repositories.find(item => item.alias === pin.alias);
    requireThat(repo, `Repository is not configured: ${pin.alias}`);
    const branches = deliveryBranches(repo);
    requireThat(branches.release && sha(repo.featureBaseSha), `Configure the release branch and original feature base for local slice: ${pin.alias}`);
    const branch = (await run(repo.path, ['branch', '--show-current'])).trim();
    requireThat(safeBranch(branch) && branch !== branches.release && (branch === core.context.featureId || branches.distinct && branch === branches.integration),
      `Local slice requires the checked-out feature/integration branch, not a release, development or unrelated branch: ${pin.alias}`);
    // Inspecting an already accepted candidate uses its original predecessor.
    const prior = (state.localSlices ?? []).filter(row => candidate.kind !== 'candidate' || row.candidate.hash !== state.candidate?.hash)
      .findLast(row => row.repositories.some(value => value.alias === pin.alias));
    if (prior) await core.store.closure(prior.receipt);
    const previous = prior?.repositories.find(row => row.alias === pin.alias);
    const base = previous?.head ?? repo.featureBaseSha;
    requireThat(pin.base === base && (pin.target ?? pin.base) === base, `Local slice base and target must be the previous accepted checkpoint (${base}): ${pin.alias}`);
    requireThat(sha(pin.head) && pin.head !== base, `Local slice needs a distinct pinned candidate commit: ${pin.alias}`);
    requireThat((await run(repo.path, ['rev-parse', 'HEAD'])).trim() === pin.head, `Local slice head changed: ${pin.alias}`);
    try { await run(repo.path, ['merge-base', '--is-ancestor', base, pin.head]); }
    catch { requireThat(false, `Local slice must descend from the previous accepted checkpoint: ${pin.alias}`); }
    pins.push({ alias: pin.alias, branch, base, head: pin.head });
  }
  return pins;
}

export async function integrateLocalSlice(core, input, operation) {
  requireThat(input && Object.keys(input).every(key => key === 'candidate'), 'Local integration needs only the exact candidate identity');
  let { state } = await core.state();
  requireThat(state.candidate?.hash === input.candidate, 'Local integration must name the current candidate');
  requireThat(state.phase !== 'COMPLETE' && !state.paused, 'Local integration needs an active unpaused run');
  const existing = state.localSlices.find(row => row.candidate.hash === input.candidate);
  if (existing) { await core.store.closure(existing.receipt); return { checkpoint: existing, state }; }
  if (await core.escalateOnTripwire('slice.integrate')) requireThat(false, 'Tripwire raised the run to full rigor; authorize full planning before local integration');
  ({ state } = await core.state());
  const candidate = await checkCandidate(core.store, core.context, state.candidate);
  const pins = await localSlicePins(core, state, candidate);
  const check = await core.check('acceptance', state);
  requireThat(check.allowed && check.outcomes.every(row => row.required === false || allowedRunOutcome(state, row)), 'Local slice acceptance is blocked: current mandatory proof is required', check);
  let authorization;
  const accepted = (await qualifyingDecisions(core, state, 'accept', state.candidate.hash, candidate)).findLast(item => item.authority?.kind === 'human-confirmed' && !item.standingGrant);
  if (accepted) authorization = { kind: 'human-confirmed', decision: accepted.event };
  else {
    requireThat(hasRunAuthority(state) && check.outcomes.every(row => row.required === false || allowedRunOutcome(state, row)),
      'Local slice integration requires explicit candidate acceptance or current unattended authority and mandatory proof');
    await guardDelegatedAction(core, state, 'local slice integration');
    authorization = { kind: isAutonomous(state) ? 'autonomous-evaluator' : 'delegated-evaluator', grant: state.dials.autonomy.event };
  }
  // No PR/merge result or caller-provided proof is accepted. Persist the exact
  // qualified outcomes before recording passage; failed append grants nothing.
  const id = identity({ runId: state.runId, candidate: state.candidate.hash });
  const repositories = await Promise.all(pins.map(async pin => {
    const repo = core.context.repositories.find(row => row.alias === pin.alias);
    // A local-only repository is fine; only an independently identified GitHub
    // destination is eligible for the optional backup action later.
    const destination = await backupDestination(core, repo).catch(() => null);
    return { ...pin, backupRepository: destination?.name ?? null };
  }));
  const receipt = await core.store.putJson({ kind: 'local-slice-integration', id, runId: state.runId, candidate: state.candidate,
    repositories, authorization, outcomes: check.outcomes });
  await core.store.closure(receipt);
  await core.assertLiveInputs(state, 'acceptance', check.liveInputs);
  requireThat(identity(pins) === identity(await localSlicePins(core, state, candidate)), 'Local slice branch or baseline changed during qualification');
  // append uses the expected journal sequence, excluding concurrent authority,
  // candidate, and checkpoint changes. It never writes a Git ref.
  return core.append(state, 'LOCAL_SLICE_INTEGRATED', { id, candidate: state.candidate, repositories, authorization, receipt }, operation);
}

export async function readLocalSlice(core, input) {
  requireThat(input && Object.keys(input).every(key => key === 'checkpoint'), 'Select an accepted checkpoint by identity');
  const { state } = await core.state();
  const checkpoint = state.localSlices.find(row => row.id === input.checkpoint);
  requireThat(checkpoint, 'Unknown accepted local slice');
  await core.store.closure(checkpoint.receipt);
  return { checkpoint, receipt: await core.store.json(checkpoint.receipt), references: state.localSliceReferences.filter(row => row.checkpoint === checkpoint.id) };
}

async function backupDestination(core, repo) {
  const run = configuredGit(core), remote = repo.remote ?? 'origin';
  const raw = (await run(repo.path, ['config', '--get', `remote.${remote}.url`])).trim();
  const push = (await run(repo.path, ['remote','get-url','--push','--all',remote])).trim().split(/\r?\n/u);
  const fetch = (await run(repo.path, ['remote','get-url','--all',remote])).trim().split(/\r?\n/u);
  const name = remoteName(raw);
  requireThat(push.length === 1 && fetch.length === 1 && remoteName(push[0]) === name && remoteName(fetch[0]) === name,
    'Backup raw, effective fetch and push repository identities differ');
  return { name, remote, push: push[0] };
}

async function acceptedReference(core, input, keys) {
  requireThat(input && Object.keys(input).every(key => keys.includes(key)), 'Unsupported local slice reference field');
  const { state } = await core.state();
  requireThat(!state.paused && state.phase !== 'COMPLETE', 'Local slice reference needs an active unpaused run');
  const checkpoint = state.localSlices.find(row => row.id === input.checkpoint);
  const pin = checkpoint?.repositories.find(row => row.alias === input.repository);
  const repo = core.context.repositories.find(row => row.alias === input.repository);
  requireThat(checkpoint && pin && repo, 'Select an accepted local slice and its repository');
  await core.store.closure(checkpoint.receipt);
  const record = await core.store.json(checkpoint.receipt);
  requireThat(record.id === checkpoint.id && record.candidate.hash === checkpoint.candidate.hash && identity(record.repositories) === identity(checkpoint.repositories), 'Local slice receipt differs from its recorded checkpoint');
  await core.assertContext();
  const branches = deliveryBranches(repo);
  requireThat(safeBranch(pin.branch) && branches.release && pin.branch !== branches.release
    && (pin.branch === core.context.featureId || branches.distinct && pin.branch === branches.integration), 'Accepted slice branch is no longer an allowed feature branch');
  const run = configuredGit(core);
  requireThat((await run(repo.path, ['rev-parse', `${pin.head}^{commit}`])).trim() === pin.head, 'Accepted slice source is unavailable');
  return { state, checkpoint, pin, repo, run };
}
const tagName = (checkpoint, pin) => `gatereeve/slice/${checkpoint.id.slice(7)}/${identity(pin.alias).slice(7,19)}`;
const tagMessage = (checkpoint, pin) => `GateReeve accepted local slice ${checkpoint.id}\nRepository: ${pin.alias}\nCommit: ${pin.head}`;

export async function tagLocalSlice(core, input, operation) {
  const { state, checkpoint, pin, repo, run } = await acceptedReference(core, input, ['checkpoint','repository']);
  const tag = tagName(checkpoint, pin), ref = `refs/tags/${tag}`, message = tagMessage(checkpoint, pin);
  const observed = async () => (await run(repo.path, ['for-each-ref', '--format=%(refname)', ref])).trim();
  if (!(await observed())) {
    try { await run(repo.path, ['tag', '--annotate', '--message', message, '--', tag, pin.head]); }
    catch (error) { if (!(await observed())) throw error; }
  }
  requireThat((await run(repo.path, ['cat-file', '-t', ref])).trim() === 'tag'
    && (await run(repo.path, ['rev-parse', `${ref}^{commit}`])).trim() === pin.head
    && (await run(repo.path, ['for-each-ref', '--format=%(contents)', ref])).trim() === message,
  'Existing slice tag conflicts with the accepted checkpoint');
  return core.append(state, 'LOCAL_SLICE_REFERENCE', { kind: 'tag', checkpoint: checkpoint.id, repository: pin.alias, head: pin.head, ref }, operation);
}

export async function backupLocalSlice(core, input, operation) {
  const { state, checkpoint, pin, repo, run } = await acceptedReference(core, input, ['checkpoint','repository','authority']);
  const observedAuthority = authority(input.authority);
  const destination = await backupDestination(core, repo);
  const { remote, name } = destination;
  requireThat(pin.backupRepository === name, 'Backup repository differs from the repository identified at checkpoint acceptance');
  const ref = `refs/heads/${pin.branch}`;
  // Explicit backup permission is distinct from acceptance. Only the exact
  // accepted commit can be pushed to its own feature branch, non-force.
  const existing = (await run(repo.path, ['ls-remote','--heads',remote,ref])).trim();
  // A nonexistent GitHub branch has no branch-protection observation. Do
  // not try to create it with backup credentials (which might bypass rules).
  requireThat(existing, 'Backup destination branch does not exist; protection is unverified. Establish the feature branch separately before backup.');
  const existingSha = existing.split(/\s/u)[0];
  const read = core.runtime.gh ?? gh;
  const branch = JSON.parse(await read(repo.path, ['api', `repos/${name}/branches/${encodeURIComponent(pin.branch)}`]));
  requireThat(branch.name === pin.branch && branch.protected === false, 'Backup destination branch is protected or unverified');
  if (existingSha === pin.head) return core.append(state, 'LOCAL_SLICE_REFERENCE', { kind: 'backup', checkpoint: checkpoint.id, repository: pin.alias, head: pin.head, ref, ownerRepo: name, authority: observedAuthority }, operation);
  const current = (await core.state()).state;
  requireThat(current.eventCount === state.eventCount && !current.paused, 'Workflow state changed before backup');
  requireThat(identity(await backupDestination(core, repo)) === identity(destination), 'Backup remote changed');
  await core.assertContext();
  requireThat((await run(repo.path, ['ls-remote','--heads',remote,ref])).trim() === existing,
    'Backup destination changed since protection was observed; retry after verification');
  await run(repo.path, ['push', '--no-follow-tags', remote, `${pin.head}:${ref}`]);
  requireThat((await run(repo.path, ['ls-remote','--heads',remote,ref])).trim().split(/\s/u)[0] === pin.head, 'Remote did not confirm the exact accepted checkpoint');
  return core.append(state, 'LOCAL_SLICE_REFERENCE', { kind: 'backup', checkpoint: checkpoint.id, repository: pin.alias, head: pin.head, ref, ownerRepo: name, authority: observedAuthority }, operation);
}
