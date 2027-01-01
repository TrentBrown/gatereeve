// An approval is evidence for a counted round. Only the reservation writer
// can spend it, and publication (even of a FAIL) ends the wait for both reports.
import { identity, requireThat } from './contracts.js';
import { contentIdentity } from './evidence.js';
import { boundaryScope, ROUND_CHOICES } from './round-policy.js';
import { pairVerification, pairEvidence, planningTip, planningChange, REFRESH_POLICY } from './review-proof.js';
import { agentDecisions } from './goal.js';
import { needsBoundedGrant, PAIR_VERSION } from './goal-continuation-rule.js';

export async function decisionDigest(core, state) {
  return identity(await agentDecisions(core.context.featureHome, state));
}

export function pairPins(state, scope, nextRevision, nextRound, decisions) {
  if (!nextRound || !nextRevision || !needsBoundedGrant(state, scope)) return null;
  return { version: PAIR_VERSION, candidate: state.candidate?.hash ?? null, selection: state.reviewerSelection?.event ?? null,
    autonomy: state.dials.autonomy.event, park: state.lastPark ?? null, evidence: identity(state.results), decisions };
}

export function matchesPairRevision(candidate, scope, revision) {
  return boundaryScope(candidate) === scope && contentIdentity(candidate) === revision;
}

function withhold(row, prompt, reason) {
  row.handBack = reason;
  return { subject: identity({ stale: prompt.subject }), nextRound: null, nextRevision: null,
    choices: ROUND_CHOICES.slice(1), question: reason };
}

export async function currentPairPrompt(core, view, row, prompt, replaces) {
  if (!prompt?.pair) return prompt;
  const { state, events } = view;
  try {
    const candidate = await core.store.json(state.candidate);
    if (!matchesPairRevision(candidate, row.scope, prompt.nextRevision))
      return withhold(row, prompt, row.reserved ? 'Restore the reserved revision before requesting approval, or split or redesign.'
        : 'Request a fresh proposal for the current revision with review.execute before granting a pair, or split or redesign.');
    requireThat(state.reviewerSelection, 'Select reviewers before requesting a pair.');
    const { verification } = await pairVerification(core, state, events);
    // Pin the digest, not an additional mandatory closure edge from every
    // future implementation check to this historical runner object.
    const pair = { ...prompt.pair, verification: { hash: verification.hash }, planning: planningTip(events), refreshPolicy: REFRESH_POLICY, ...(replaces ? { replaces } : {}) };
    const action = replaces ? 'Withdraw the unused approval and replace it with one pair' : 'Authorize one pair';
    const question = action + ' for ' + row.scope + ' round ' + prompt.nextRound + ' without retries? Equivalent clean local verification reruns retain this approval, including opted-in structured timing changes. This permanently upgrades the store. Older clients cannot use it.';
    if (replaces) row.handBack = question;
    const subject = identity({ proposal: prompt.subject, pair });
    const startupOptions = state.reviewerSelection.selection.reviewers.map(({ provider }) => ({
      provider, subject: identity({ subject, startupRecovery: provider, timeoutSeconds: 1800 }),
      question: action + ' for ' + row.scope + ' round ' + prompt.nextRound +
        ' plus one recovery of ' + provider + ' only for a proven native spawn failure (30 minutes)? Equivalent clean reruns including opted-in timing retain consent. This permanently excludes older clients.'
    }));
    return { ...prompt, pair, question, subject, startupOptions };
  } catch (error) {
    return withhold(row, prompt, 'Cannot approve this pair. ' + error.message + ' Check the candidate and rerun verification before answering.');
  }
}

export function pairGrant(state, { scope, round }) {
  // Old permissions expire, but a recorded reservation still owns its
  // original jobs and publication even after the operator takes control.
  return state.reviewScopes[scope]?.decisions.findLast(row => row.pair && row.nextRound === round
    && (row.pair.version === PAIR_VERSION || pairStart(state, row)));
}

function pairStart(state, grant) {
  return grant && state.reviewRounds.find(row => row.pairGrant === grant.event);
}

function publication(state, start) {
  return start && state.boundaryReviewHistory.find(result => result.round === start.event);
}

function complete(pair) {
  return pair?.outcomes.length === 2 && pair.outcomes.every(o => o.status === 'completed' && !o.reused && o.results?.length === 1)
    && pair.outcomes[0].provider !== pair.outcomes[1].provider;
}

// Look across this open scope, not just the round scheduled for today's tree.
// Restoring an earlier passing revision must not hide an unpublished pair.
export function outstandingPair(state, scope) {
  const entry = state.reviewScopes?.[scope];
  if (!entry) return null;
  let waiting = null;
  for (const grant of entry.decisions ?? []) {
    if (!grant.pair) continue;
    const start = pairStart(state, grant);
    if (!start) {
      if (grant.pair.version === PAIR_VERSION && grant.nextRound > entry.round) waiting = { grant };
      continue;
    }
    const pair = publication(state, start);
    if (complete(pair)) continue;
    const recovery = pair ? 'The results are incomplete.' : `Reconnect review.execute with operation ID ${start.request} to read retained results.`;
    return { grant, start, hold: `One pair spent. ${recovery} No relaunch. Stop, split or redesign.` };
  }
  return waiting;
}

export async function pairStatus(core, view, scope, decisions) {
  const { state } = view;
  const pending = outstandingPair(state, scope);
  if (!pending || pending.hold) return { hold: pending?.hold };
  const { grant } = pending;
  const live = pairPins(state, scope, grant.nextRevision, grant.nextRound, decisions);
  const { verification: _proof, planning: _planning, refreshPolicy: _policy, replaces: _prior, startupRecovery: _startup, ...original } = grant.pair;
  if (!live || identity({ ...live, evidence: original.evidence }) !== identity(original))
    return { hold: 'The approved candidate or authority changed. Stop, split or redesign.' };
  try {
    return await pairEvidence(core, view, grant);
  } catch (error) {
    return { hold: 'Unused pair on hold. ' + error.message + ' Check the candidate and rerun verification.' };
  }
}

function awaitingPublication(state, scope) {
  const start = outstandingPair(state, scope)?.start;
  return start && !publication(state, start);
}

export function assertPairSlot(state, slot, launch) {
  if (slot.scope.startsWith('planning:'))
    requireThat(!Object.keys(state.reviewScopes).some(scope => awaitingPublication(state, scope)),
      'Finish the reserved pair before starting another planning review.');
  const pending = outstandingPair(state, slot.scope);
  if (!pending) return;
  requireThat(pending.grant.nextRound === slot.round && pending.grant.nextRevision === slot.revision,
    pending.hold ?? 'One pair is reserved for a different revision.');
  if (pending.start && launch?.begin) requireThat(false, pending.hold);
}

function checkInputs(state, events, grant, start, launch) {
  requireThat(start.event === launch.round && (launch.attempt === 'initial' || launch.attempt === 'recovery' && launch.recovery),
    'Only reserved jobs or an explicitly approved provider recovery may launch.');
  // A faster peer may finish before the second job is admitted. Only its
  // progress belongs to the frozen pair. No unrelated result may slip in.
  requireThat(!Object.values(state.jobs).some(job => !job.finished && !job.abandoned && job.pairGrant !== grant.event),
    'Finish outstanding jobs before launching a reserved reviewer.');
  const verification = start.refresh?.verification ?? grant.pair.verification;
  requireThat(!verification || launch.consumed.some(ref => ref.hash === verification.hash), 'Reserved verification changed before launch.');
  const index = events.findIndex(row => row.hash === start.event);
  requireThat(index >= 0 && !events.slice(index + 1).some(row => planningChange(row) || row.type === 'JOB_FINISHED'
    && state.jobs[row.payload.jobId]?.pairGrant !== grant.event), 'Verification or review evidence changed after reservation.');
  requireThat(grant.pair.decisions === launch.decisions, 'The prepared reviewer inputs contain different agent decisions.');
}

export async function admitPair(core, { state, events }, slot, launch) {
  const grant = pairGrant(state, slot);
  if (!grant) return;
  const start = pairStart(state, grant);
  requireThat(launch, 'This decision permits one pair through review.execute only, never an individual gate.');
  requireThat(grant.nextRevision === slot.revision && grant.pair.candidate === state.candidate?.hash
    && grant.pair.selection === state.reviewerSelection?.event && grant.pair.autonomy === state.dials.autonomy.event
    && grant.pair.version === PAIR_VERSION && (launch.recovery || grant.pair.park === (state.lastPark ?? null)) && !state.park && !state.paused,
    'One pair requires the approved candidate, selection and active goal. Inspect the current scope.');
  requireThat(launch.begin ? !start : Boolean(start), 'One pair already spent or missing its reservation.');
  requireThat(grant.pair.decisions === await decisionDigest(core, state), 'Agent decisions changed after approval.');
  if (start) return checkInputs(state, events, grant, start, launch);
  const proof = await pairEvidence(core, { state, events }, grant);
  requireThat(!proof.replaces, 'Verification evidence changed after approval. Check status for a fresh replacement decision.');
  return proof;
}

export function spentRevision(state, row) {
  const grant = pairGrant(state, row);
  if (grant && complete(publication(state, pairStart(state, grant)))) return grant.nextRevision;
  return null;
}

function approvedMember(pair, verification, { reviewer, ref, consumed }) {
  return (!verification || consumed?.some(item => item.hash === verification.hash))
    && pair.outcomes.some(row => row.provider === reviewer.provider && row.results[0].hash === ref?.hash);
}

function matchesPublication(state, schedule, grant, members) {
  const start = pairStart(state, grant);
  const pair = publication(state, start);
  const verification = start?.refresh?.verification ?? grant.pair.verification;
  return complete(pair) && schedule.revision === grant.nextRevision && pair.selection === grant.pair.selection
    && pair.candidate.hash === grant.pair.candidate && pair.roundPolicy.revision === grant.nextRevision
    && members.every(member => approvedMember(pair, verification, member));
}

export function checkPairEvidence(state, schedule, members) {
  const pending = outstandingPair(state, schedule.scope);
  if (pending?.hold) {
    for (const member of members) member.qualification ??= pending.hold;
    return;
  }
  const grant = pairGrant(state, schedule);
  if (!grant || matchesPublication(state, schedule, grant, members)) return;
  for (const member of members) member.qualification ??= 'Missing complete results from the authorized pair.';
}
