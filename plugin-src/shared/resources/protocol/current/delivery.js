import { observeClosure, observeHead } from './publication.js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { identity, requireThat, decisionHas, autonomousValue, unattendedValue } from './contracts.js';
import { prepareMerge, merge, observeIntegration } from './actions.js';
import { closureText } from './outside-merge.js';
import { configuredGit, qualifyingDecisions, standingValidity } from './authorization.js';

const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; } };
const status = (state, reason, nextAction = null, details = {}) => ({ status: state, reason, nextAction, ...details });

// An earlier write may have succeeded. Only after observing the PR still
// open can a new authorization replace the claimed policy. Persist it before
// the write so recovery always sees the policy that governed that attempt.
async function renewPolicyClaim(core, state, claim, input) {
  const next = await prepareMerge(core, input);
  const { releasePolicy: priorPolicy, method: priorMethod, ...prior } = claim.action;
  const { releasePolicy: nextPolicy, method: nextMethod, ...current } = next;
  requireThat(identity(prior) === identity(current), 'Recovered source/target changed; reassess the action');
  if (priorMethod === nextMethod && identity(priorPolicy ?? null) === identity(nextPolicy ?? null)) return claim.action;
  const candidate = await core.store.json(state.candidate);
  const authorized = await qualifyingDecisions(core, state, 'authorize-merge', state.candidate.hash, candidate);
  requireThat(authorized.some(item => identity(item.action) === identity(next)), 'Authorize the changed release policy or method before retrying');
  const payload = { ...claim, action: next };
  await core.append(state, 'ACTION_CLAIMED', payload, { id: `renew_${claim.owner}`, hash: identity(payload) });
  return next;
}

// A PR selected by branch and the same PR selected by number share a claim.
// Preserve the recorded key across retries. A lost response can leave no
// open PR to discover, so use only an unambiguous claim for this candidate.
function mergeClaimKey({ candidate, actions }, input) {
  const matching = Object.values(actions).filter(claim => claim.candidate.hash === candidate?.hash
    && claim.action.repository === input.repository
    && (input.number === undefined || claim.action.number === input.number));
  requireThat(matching.length <= 1, 'Ambiguous merge recovery. Select one claimed PR by number.');
  return matching[0]?.id ?? identity({ candidate, input });
}

// Claim before the first external write. A recovered call observes the unique
// PR resource before retrying; it never assumes a lost response meant failure.
export async function protectedMerge(core, input, operation) {
  let { state } = await core.state();
  const key = mergeClaimKey(state, input);
  const prior = state.actions[key];
  if (prior?.running && (prior.host !== hostname() || (core.runtime.processAlive ?? alive)(prior.pid))) {
    return status('running', 'The existing protected merge still owns this action.', 'observe', { actionId: key });
  }
  const action = prior?.action ?? await prepareMerge(core, input);
  if (prior) requireThat(state.candidate?.hash === prior.candidate.hash, 'Recovered merge candidate changed');
  const owner = randomUUID();
  const claim = { id: key, owner, pid: process.pid, host: hostname(), candidate: state.candidate, action, operation };
  const claimed = await core.append(state, 'ACTION_CLAIMED', claim, { id: `claim_${owner}`, hash: identity({ key, owner }) });
  let expected = action;
  try {
    if (prior) {
      const repository = core.context.repositories.find(item => item.alias === action.repository);
      const run = core.runtime.gh ?? (await import('./actions.js')).gh;
      const observed = JSON.parse(await run(repository.path, ['pr', 'view', String(action.number), '--repo', action.ownerRepo,
        '--json', 'number,state,isDraft,headRefOid,baseRefName,mergeCommit,url']));
      await observeClosure(core,claimed.state,action,observed);
      if (observed.number === action.number && observed.state === 'OPEN' && observed.headRefOid !== action.head)
        await observeHead(core,repository,action.ownerRepo,action.number,action.head);
      requireThat(observed.number === action.number && observed.headRefOid === action.head && observed.baseRefName === action.baseBranch,
        'Recovered PR identity differs from the claimed merge');
      if (observed.state === 'MERGED') {
        await configuredGit(core)(repository.path, ['fetch', repository.remote ?? 'origin', action.baseBranch]);
        return await observeIntegration(core, { repository: action.repository, branch: action.baseBranch, hosted: observed }, operation, claimed.state, action.releasePolicy);
      }
      // Compensation belongs to the same claimed action. A second resumption
      // cannot write while this owner is observing or restoring presentation.
      const current = (await core.state()).state;
      requireThat(!current.paused && current.eventCount === claimed.state.eventCount, 'Feature state or authority changed during recovery');
      // An open PR stays as it is (draft status is no precondition, so none
      // is restored). Closed-PR delivery is retired (#209).
      expected = await renewPolicyClaim(core, current, claim, input);
    }
    return await merge(core, input, operation, expected);
  }
  finally {
    for (;;) {
      state = (await core.state()).state;
      if (state.runId !== claimed.state.runId || state.actions[key]?.owner !== owner) break;
      try {
        await core.append(state, 'ACTION_RELEASED', { id: key, owner },
          { id: `release_${owner}`, hash: identity({ key, owner }) }); break;
      } catch (error) { if (!error.message.startsWith('Concurrent update;')) throw error; }
    }
  }
}

export async function resumeDelivery(core, input, operation) {
  requireThat(Object.keys(input).every(key => ['merge', 'grant'].includes(key)), 'Unsupported delivery resume field');
  const request = (name, args = {}) => core.execute({ operation: name, input: args,
    operationId: `advance_${identity({ operation, name, args }).slice(7)}` });
  await core.reconcileCompletedJobs();
  let { state } = await core.state();
  if (state.paused) return status('needs-attention', 'Feature is explicitly paused.', 'run.continue');
  if (state.closure) return status('complete', closureText(state.closure));
  if (state.phase === 'COMPLETE') return status('complete', 'Feature completion is recorded.');
  const pending = Object.values(state.jobs).filter(job => !job.finished && !job.abandoned);
  if (pending.length) return status('running', 'Reconnect to existing work; no replacement launched.', 'observe', { jobs: pending.map(job => job.jobId) });
  if (!state.candidate) return status('needs-attention', 'Prepare a candidate and choose its validation.', 'candidate.prepare');
  const pinned = await core.store.json(state.candidate);
  if (state.sliceDelivery === 'local' && pinned.scope === 'SLICE') {
    if (input.merge || input.grant) return status('needs-attention', 'Local slices use a checkpoint, not hosted merge or standing PR authorization.', 'slice.integrate');
    const existing = state.localSlices.find(row => row.candidate.hash === state.candidate.hash);
    if (existing) {
      try { await request('slice.read', { checkpoint: existing.id }); }
      catch (error) { return status('needs-attention', `Local slice checkpoint evidence is unavailable: ${error.message}`, 'slice.read', { checkpoint: existing.id }); }
      return status('waiting', 'Local slice integrated; prepare the next slice or final feature.', 'candidate.prepare', { checkpoint: existing.id });
    }
    try {
      await request('slice.integrate', { candidate: state.candidate.hash });
      return status('waiting', 'Local slice integrated; prepare the next slice or final feature.', 'candidate.prepare');
    } catch (error) { return status('needs-attention', error.message, 'slice.integrate'); }
  }
  if (input.merge && !state.integrations[input.merge.repository]
    && state.actions[mergeClaimKey(state, input.merge)]) {
    const recovered = await request('merge.execute', input.merge);
    return recovered.status ? recovered : status('waiting', 'Existing merge reconciled; continue delivery.', 'delivery.resume');
  }
  if (state.phase === 'INTEGRATED') {
    const completion = await core.check('completion');
    if (!completion.allowed) return status('needs-attention', 'Required completion evidence or authority is missing.', 'evaluate', { missing: completion.missing });
    await request('milestone.pass', { name: 'completion' });
    return status('complete', 'Required feature completion recorded.');
  }
  const check = await core.check('acceptance');
  if (!check.allowed) return status('needs-attention', 'Required acceptance proof needs model work.', 'evaluate', { missing: check.missing });
  if (state.phase === 'IMPLEMENTING') await request('milestone.pass', { name: 'acceptance' });
  const action = input.merge ? await prepareMerge(core, input.merge) : null;
  state = (await core.state()).state;
  const candidate = await core.store.json(state.candidate);
  const authorized = (await qualifyingDecisions(core, state, action ? 'authorize-merge' : 'accept', state.candidate.hash, candidate))
    .some(item => !action || identity(item.action) === identity(action));
  // Delegated autonomy covers a SLICE PR into the integration branch (AC5).
  if (!authorized && action && !input.grant && unattendedValue(state.dials.autonomy.value) && action.deliveryTarget === 'integration') {
    await request('delegation.apply', { action });
  } else if (!authorized && action?.deliveryTarget === 'release' && autonomousValue(state.dials.autonomy.value)) {
    const { requirePublishedReview } = await import('./publication.js');
    await requirePublishedReview(core, action);
    return status('ready-for-human', 'The final PR has current review evidence and published risks. Its release merge needs the per-PR human instruction.', 'human.authorize-merge',
      { action, candidate: state.candidate, review: check.outcomes.find(outcome => outcome.id === 'review') });
  } else if (!authorized) {
    let grant = input.grant;
    if (!grant) for (const item of [...state.decisions].reverse()) {
      if (item.kind === 'authorize-standing' && (await standingValidity(core, state, item, candidate, action)).allowed) { grant = item.event; break; }
    }
    if (!grant) return status('needs-attention', 'Scoped human acceptance or merge authorization is needed.', 'authorization.apply');
    await request('authorization.apply', { grant, ...(action ? { action } : {}) });
  }
  if (action) {
    const merged = await request('merge.execute', input.merge);
    if (merged.status) return merged;
    return status('waiting', 'Integration recorded; release and completion obligations remain.', 'delivery.resume');
  }
  return status('waiting', 'Acceptance recorded. Merge and deployment retain separate authority.', 'merge.prepare');
}
