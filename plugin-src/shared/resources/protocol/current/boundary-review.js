import { pairGrant, checkPairEvidence } from './one-pair.js';
import { identity, requireThat, autonomousValue } from './contracts.js';
import { prepareReviewer } from './reviewer-runtime.js';
import { reviewerSelection, modelProvider } from './reviewer-selection.js';
import { executeGates, preflightReview, consumedProof, changedPaths, findingSeverity, severityRank } from './execution.js';
import { contentIdentity, checkCandidate } from './evidence.js';
import { findingObligations, retainedReviewScope } from './review-findings.js';
import { assessmentRound, boundaryScope, scheduledRound, currentRevision, assertSlot, scopeEpoch, scheduledBlocking, roundHandBack, roundDecision, NARROW_FROM, ROUND_POLICY, ROUND_CHARGE } from './round-policy.js';
import { isGoal } from './delegation.js';
import { assessmentRevisions, openEvidence } from './round-replay.js';
import { checkAdmission } from './round-admission.js';
import { evaluateContinuation } from './round-continuation.js';
import { codeHealthQualification, consumedReceipts } from './review-proof.js';
import { checkClaims, scopeSweepRecords, sweptClassRegression } from './sweep-records.js';

// The schedule for the current revision of its scope (spec AC6). Regressions
// of the previous fix are new findings on paths that fix changed.
// Paths each counted revision changed relative to the revision of the round
// before it, keyed by that revision's candidate hash. A finding is a
// regression of the previous fix when it is on such a path in the round it was
// raised, and it keeps that status in later rounds until it is resolved.
async function regressionPathsByCandidate(core, revisions) {
  const paths = new Map();
  for (const [index, row] of revisions.entries()) {
    const before = revisions[index - 1];
    if (!row.candidate || !before?.candidate) continue;
    try { paths.set(row.candidate.hash, new Set(changedPaths(await core.store.json(before.candidate), await core.store.json(row.candidate)))); }
    catch { /* An unreadable revision gives no regression evidence; such findings read as non-regressions. */ }
  }
  return paths;
}
async function roundSchedule(core, state, candidate) {
  // Only the scope's latest revision keeps its counted round. Any other
  // revision, never counted or restored from an earlier round, is reviewed as
  // the next round, so retained proof of an earlier revision cannot qualify
  // past the round 6 hand-back. Null only with no round under this policy.
  const scope = boundaryScope(candidate), round = scheduledRound(state, scope, contentIdentity(candidate));
  const assessed = assessmentRound(state, scope, round);
  const revisions = assessmentRevisions(state, scope, round);
  const byCandidate = assessed !== null && assessed >= NARROW_FROM ? await regressionPathsByCandidate(core, revisions) : new Map();
  const current = currentRevision(state, scope, contentIdentity(candidate)) ? revisions.at(-1)?.candidate?.hash : null;
  let regressionPaths = byCandidate.get(current) ?? new Set();
  // An uncounted revision's regressions are measured against the last counted one.
  if (!current && round !== null && round >= NARROW_FROM && revisions.at(-1)?.candidate) {
    try { regressionPaths = new Set(changedPaths(await core.store.json(revisions.at(-1).candidate), candidate)); } catch { /* no regression evidence */ }
  }
  // A finding of a class a fixed claim swept is a missed site, so a
  // regression of the previous fix, new or still present (issue #144).
  const sweeps = round !== null && round >= NARROW_FROM ? await scopeSweepRecords(core, state, scope, revisions) : [];
  return { scope, round, revision: contentIdentity(candidate), assessed, regressionPaths, handBack: roundHandBack(state, scope, round, isGoal(state), contentIdentity(candidate)),
    // `origin` is the candidate hash of the review that raised a prior finding.
    blocks: (finding, prior, origin) => scheduledBlocking(finding, { round: assessed,
      regression: sweptClassRegression(sweeps, finding, round)
        || (prior ? Boolean(origin && byCandidate.get(origin)?.has(finding.path)) : regressionPaths.has(finding.path)) }) };
}
async function initialPeerReport(core, ref, selected, candidate) {
  const report = await core.store.json(ref);
  if (report.gate !== 'review') return false;
  const scope = await retainedReviewScope(core, report);
  if (!scope || scope.reviewerSelection === selected.event) return true;
  return selected.selection.reviewers.some(row => row.provider === scope.provider && row.model === scope.model)
    && scope.contentIdentity === contentIdentity(candidate);
}

async function initialRound(core, state, selected, memo, scope) {
  const key = `initial-round:${scope}:${state.runId}:${state.eventCount}:${selected.event}`;
  if (!memo.has(key)) memo.set(key, (async () => {
    for (const round of openEvidence(state, scope, 'boundaryReviewHistory')) {
      if (round.selection !== selected.event || !round.round || round.outcomes.length !== 2) continue;
      const started = state.reviewRounds.find(event => event.event === round.round);
      if (!started || started.selection !== selected.event) continue;
      const members = [];
      for (const reviewer of selected.selection.reviewers) {
        const outcome = round.outcomes.find(row => row.provider === reviewer.provider);
        const ref = outcome?.results?.[0];
        if (outcome?.status !== 'completed' || !ref) break;
        try {
          await core.store.closure(ref);
          const { result, receipt } = await core.recordedResult(ref, state);
          const input = await core.store.json(result.input);
          if (result.gate !== 'review' || !['PASS', 'FAIL'].includes(result.outcome) || result.unvalidatedVerdict
            || input.reviewRound !== round.round || input.candidate.hash !== started.candidate.hash
            || input.configuration.reviewerSelection !== selected.event || input.configuration.provider !== reviewer.provider
            || input.configuration.model !== reviewer.model || receipt.evaluator?.reasoningEffort !== reviewer.reasoningEffort
            || receipt.evaluator?.freshContext !== true || receipt.evaluator.inheritedTurns !== 0
            || state.implementers.includes(receipt.evaluator.contextId)
            || modelProvider(receipt.evaluator.provider) !== reviewer.modelProvider) break;
          const candidate = await core.store.json(input.candidate);
          let exposed = false;
          for (const previous of input.history ?? []) if (await initialPeerReport(core, previous, selected, candidate)) { exposed = true; break; }
          if (exposed) break;
          members.push({ input, receipt, ref });
        } catch { break; }
      }
      if (members.length === 2 && members[0].receipt.evaluator.contextId !== members[1].receipt.evaluator.contextId
        && identity(members[0].input.consumed) === identity(members[1].input.consumed)
        && identity(members[0].input.history) === identity(members[1].input.history)) {
        try { await core.store.closure(started.baseline); }
        catch { continue; } // Lost context is no proof; a fresh round may replace it.
        return { event: round.round, baseline: started.baseline, reviews: members.map(member => member.ref) };
      }
    }
    return null;
  })());
  return memo.get(key);
}


// When the paired reviewers rate the same finding class differently, the
// higher rating is the qualifying one (AC3, D8). Keyed by classId.
export function pairedSeverities(members) {
  const classes = new Map();
  for (const member of members) for (const finding of member.result?.findings ?? []) {
    if (typeof finding?.classId !== 'string') continue;
    const severity = findingSeverity(finding);
    const row = classes.get(finding.classId) ?? { classId: finding.classId, severity, ratings: [] };
    row.ratings.push({ provider: member.reviewer.provider, findingId: finding.id, severity });
    if (severityRank(severity) > severityRank(row.severity)) row.severity = severity;
    classes.set(finding.classId, row);
  }
  return [...classes.values()].map(row => ({ ...row, disagreement: new Set(row.ratings.map(item => item.severity)).size > 1 }));
}

export async function selectReviewers(core, input, operation) {
  const { state, events } = await core.state();
  requireThat(!state.paused && ['IMPLEMENTING', 'ACCEPTING'].includes(state.phase), 'Select reviewers within the authorized implementation phase');
  requireThat((await core.check('implementation')).allowed, 'Current implementation authorization is required');
  const selection = reviewerSelection(input, core.context.repository?.reviewerPreferences);
  if (state.reviewerSelection) {
    const prior = state.reviewerSelection;
    const { previous: _old, ...original } = prior.selection;
    const { previous, ...current } = selection;
    if ((!previous || previous === prior.event) && identity(original) === identity(current))
      return { state, event: events.find(row => row.hash === prior.event), reused: true };
    requireThat(input.previous === state.reviewerSelection.event, 'Replacing reviewers must identify the current selection');
    requireThat(autonomousValue(state.dials.autonomy.value) || !state.reviewerSelection.selection.instruction || input.instruction,
      'Replacing user-pinned reviewers needs explicit developer direction outside autonomous mode');
  } else requireThat(!input.previous, 'No previous reviewer selection exists');
  return core.append(state, 'REVIEWERS_SELECTED', { selection }, operation);
}

// Each perspective is an ordinary independently qualified result. A pair is
// derived from both perspectives, never from an implementer-authored PASS.
export async function boundaryReviews(core, state, candidate, memo = new Map(), { allowIncomplete = false } = {}) {
  const selected = state.reviewerSelection;
  requireThat(selected?.selection?.reviewers?.length === 2, 'Two boundary reviewers must be selected (review.select)');
  const schedule = await roundSchedule(core, state, candidate);
  const results = openEvidence(state, schedule.scope, 'results');
  const members = [];
  for (const reviewer of selected.selection.reviewers) {
    let found = null;
    for (const ref of [...results].reverse()) {
      let report, inputs;
      try {
        report = await core.store.json(ref);
        if (report.gate !== 'review') continue;
        inputs = await core.store.json(report.input);
      } catch { continue; }
      if (inputs.configuration.reviewerSelection !== selected.event
        || inputs.configuration.provider !== reviewer.provider || inputs.configuration.model !== reviewer.model
        || (inputs.configuration.reasoningEffort ?? 'high') !== reviewer.reasoningEffort) continue;
      // Do not reach behind a current failure or unavailable assessment for
      // this perspective. A stale candidate may have older applicable proof.
      try {
        let result, qualification = null;
        try { result = await core.currentResult(ref, candidate, state, new Set(), memo); }
        catch (error) {
          if (!error.message.startsWith('Newer blocking review requires')) throw error;
          result = await core.currentResult(ref, candidate, state, new Set(), memo, true, true);
          qualification = error.message;
        }
        const receipt = await core.store.json(result.receipt);
        requireThat(result.outcome === 'UNAVAILABLE' || modelProvider(receipt.evaluator?.provider) === reviewer.modelProvider,
          'Reviewer model provider differs from the selected perspective');
        const obligations = await findingObligations(core, state, candidate, inputs, result, schedule.blocks);
        if (result.outcome === 'PASS' && obligations.unreconciledFindings.length) qualification ??= 'Prior withheld findings require follow-up reconciliation';
        // Rounds 4-5: a FAIL explained only by demoted findings stops blocking;
        // demoted findings stay visible on the member.
        const raised = [...(result.findings ?? []).filter(finding => finding.blocking),
          ...(result.dispositions ?? []).filter(row => row.status === 'present').map(row => obligations.knownFindings.get(row.id)).filter(finding => finding?.blocking)];
        const demoted = raised.filter(finding => !obligations.materialFindings.some(row => row.id === finding.id)).map(finding => finding.id);
        // Reviewers receive the round and band (packet.roundPolicy) and apply
        // it themselves. The mechanical demotion only corrects a blocking flag
        // the band no longer allows: it applies when the FAIL rests on demoted
        // findings alone, with every criterion, responsibility and coverage
        // decision passing. Any failed row keeps the reviewer's FAIL, so an
        // unrelated finding never excuses an independent failure.
        const demotedRows = raised.filter(finding => demoted.includes(finding.id));
        const explained = demotedRows.length > 0
          && ['criteria', 'dimensions', 'coverageDecisions'].every(key => (result[key] ?? []).every(row => row.outcome === 'PASS'));
        const outcome = result.outcome === 'FAIL' && schedule.assessed >= NARROW_FROM && explained && !obligations.materialFindings.length
          && !obligations.unreconciledFindings.length && result.coverage?.complete === true && !result.coverage.limitations?.length
          && (!result.mandateAssessment || result.mandateAssessment.outcome === 'PASS') ? 'PASS' : result.outcome;
        if (result.outcome !== 'UNAVAILABLE' && !await consumedReceipts(core, inputs)) qualification ??= 'The consumed Verification has no runner receipt on the candidate tree';
        if (result.outcome !== 'UNAVAILABLE') qualification ??= await codeHealthQualification(core, state, candidate, inputs);
        if (schedule.handBack) qualification ??= schedule.handBack;
        const changes = result.mode === 'delta' ? changedPaths(await core.store.json(result.priorCandidate), candidate) : null;
        const incompleteDelta = Boolean(changes && (!changes.every(path => result.coverage.paths.includes(path)) || !result.coverage.interactions.length));
        found = { ref, result, receipt, reviewer, consumed: inputs.consumed, qualification, ...obligations, incompleteDelta, outcome, demotedFindings: [...new Set(demoted)] };
        break;
      } catch (error) {
        // Matching exact candidate results that fail qualification are a proof
        // gap, not permission to publish an earlier clean assessment.
        if (inputs.candidate.hash === state.candidate?.hash) throw error;
      }
    }
    if (!found && allowIncomplete) found = { ref: null, result: { gate: 'review', outcome: 'UNAVAILABLE', summary: 'No current native review receipt is available.', findings: [] }, receipt: {}, reviewer, qualification: 'missing' };
    requireThat(found, `Missing current boundary review from ${reviewer.modelProvider}`);
    members.push(found);
  }
  requireThat(new Set(members.map(member => member.reviewer.modelProvider)).size === 2, 'Boundary review needs distinct model providers');
  // Rounds 4-5: a concurrent peer FAIL that the schedule demotes to PASS is not
  // newer blocking evidence against this member's PASS. Only that exact peer
  // is excused: any other later review result keeps the qualification.
  if (schedule.round !== null && schedule.assessed >= NARROW_FROM) for (const member of members) {
    if (!member.ref || !member.qualification?.startsWith('Newer blocking review requires')) continue;
    const peer = members.find(other => other !== member && other.ref);
    if (!peer || peer.result.outcome !== 'FAIL' || peer.outcome !== 'PASS' || peer.qualification) continue;
    const position = ref => state.results.findIndex(item => item.hash === ref.hash);
    const later = state.results.slice(position(member.ref) + 1);
    let others = false;
    for (const ref of later) {
      if (ref.hash === peer.ref.hash) continue;
      try { if ((await core.store.json(ref)).gate === 'review') { others = true; break; } } catch { others = true; break; }
    }
    if (!others) member.qualification = null;
  }
  const contexts = members.map(member => member.receipt.evaluator?.contextId).filter(Boolean);
  requireThat(new Set(contexts).size === contexts.length, 'Boundary reviewers must use separate fresh contexts');
  const initial = await initialRound(core, state, selected, memo, schedule.scope);
  requireThat(initial || allowIncomplete || openEvidence(state, schedule.scope, 'boundaryReviewHistory').some(round => round.selection === selected.event && round.round),
    'A coordinated independent initial review round is required (review.execute); serial individual reviews cannot establish it');
  if (!initial) for (const member of members) member.qualification ??= 'Coordinated initial independence is not established';
  checkPairEvidence(state, schedule, members);
  const effective = member => member.outcome ?? member.result.outcome;
  const outcome = members.some(member => effective(member) === 'FAIL') ? 'FAIL'
    : members.every(member => effective(member) === 'PASS' && !member.qualification) ? 'PASS' : 'UNAVAILABLE';
  const severities = pairedSeverities(members);
  return { selection: selected, members, outcome, severities, initialEstablished: Boolean(initial), initialProof: initial,
    round: { scope: schedule.scope, round: schedule.round, handBack: schedule.handBack, decision: roundDecision(state, schedule.scope, schedule.round, contentIdentity(candidate)) },
    identity: identity({ selection: selected.event, results: members.map(member => member.ref?.hash ?? null) }),
    summary: members.map(member => `${member.reviewer.modelProvider}: ${member.result.outcome}${effective(member) !== member.result.outcome ? ` (${effective(member)} under the round ${schedule.round} schedule; demoted: ${member.demotedFindings.join(', ')})` : ''}: ${member.result.summary}${member.unreconciledFindings?.length ? ` Unreconciled prior findings: ${member.unreconciledFindings.join(', ')}.` : ''}${member.incompleteDelta ? ' Changed-path or interaction coverage is incomplete.' : ''}`).join('\n') };
}

// The findings a findings-scoped `review` waiver is matched against (#214):
// every current material blocking finding of each member, newly raised or
// retained by a `present` disposition, under its stable identity. A waiver
// must name each of them, and a pair with a member lacking a completed
// assessment is never findings-waivable.
export function pairWaiverReport(pair) {
  // A pair FAILs when either member FAILs, even beside an UNAVAILABLE peer.
  // A finding-specific exception never covers a missing or incomplete
  // perspective, so such a pair is reported as UNAVAILABLE here.
  const complete = pair.members.every(member => member.ref && ['PASS', 'FAIL'].includes(member.result?.outcome));
  if (!complete) return { outcome: 'UNAVAILABLE', summary: pair.summary, findings: [] };
  const findings = new Map();
  for (const member of pair.members) for (const finding of member.materialFindings ?? []) findings.set(finding.id, { ...finding, blocking: true });
  return { outcome: pair.outcome, summary: pair.summary, findings: [...findings.values()] };
}

// Provider outcome statuses of a paired round (issue #140). Events recorded
// before these statuses keep their original `completed`/`unavailable` values.
export const OUTCOME_STATUSES = Object.freeze(['completed', 'refused', 'provider-failed', 'verdict-rejected', 'could-not-assess']);
// A transient service failure (rate limit, 5xx, temporary) is retried once.
const TRANSIENT = 'transient-service-failure';
const transientFailure = result => result.outcome === 'UNAVAILABLE' && result.providerFailure?.category === TRANSIENT;

// Classify one reviewer's settled execution. This execution launched no
// reviewer, and so is refused, when it was rejected before job admission, when
// its result records that no reviewer was launched, or when it returned no
// result because an earlier execution of the job is uncertain or claimed.
export function outcomeStatus(settled, result) {
  if (settled.status === 'rejected') return settled.reason?.beforeAdmission || settled.reason?.reviewerLaunched === false ? 'refused' : 'provider-failed';
  if (!result) return 'refused';
  // A reused retained result: this execution launched no reviewer.
  if (settled.value?.reused) return 'refused';
  if (result.outcome !== 'UNAVAILABLE') return 'completed';
  if (result.reviewerLaunched === false) return 'refused';
  if (['contract', 'malformed-json'].includes(result.unavailableReason)) return 'verdict-rejected';
  if (result.unavailableReason === 'missing-evidence') return 'could-not-assess';
  return 'provider-failed';
}
// One attempt's record on its outcome row (issue #142): kind, status, the
// results it produced, and the provider usage and duration of the execution
// that ran it. An attempt that launched nothing, or reused a retained result,
// has unknown (null) usage and duration of its own.
async function attemptRecord(core, provider, settled) {
  const row = await attemptRow(core, provider, settled);
  let tokens = null, durationMs = null;
  if (row.status !== 'refused' && row.results?.[0]) {
    try {
      const receipt = await core.store.json((await core.store.json(row.results[0])).receipt);
      tokens = receipt.metrics?.tokens ?? null;
      const started = Date.parse(receipt.startedAt), completed = Date.parse(receipt.completedAt);
      if (Number.isFinite(started) && Number.isFinite(completed) && completed >= started) durationMs = completed - started;
    } catch { /* An unreadable receipt leaves usage unknown. */ }
  }
  return { kind: settled.kind ?? 'initial', status: row.status, results: row.results ?? [], tokens, durationMs };
}
async function attemptRow(core, provider, settled) {
  if (settled.status === 'rejected') {
    const reason = settled.reason?.message ?? String(settled.reason);
    return { provider, status: outcomeStatus(settled), reason };
  }
  const value = settled.value;
  const results = value.event?.payload.results ?? value.results ?? [];
  let result = null;
  if (results[0]) { try { result = await core.store.json(results[0]); } catch { /* An unreadable result is classified without it. */ } }
  // A retained but unreadable result came from an execution that ran.
  const status = results[0] && !result ? 'provider-failed' : outcomeStatus(settled, result);
  const reason = status === 'completed' ? null
    : value.reused ? `No reviewer was launched: the retained ${result?.outcome ?? ''} result ${results[0]?.hash ?? ''} for these unchanged inputs was reused`.replace(/  +/gu, ' ')
      : result?.summary ?? value.reason ?? 'No reviewer result was retained';
  return { provider, status, results,
    ...(result?.spawnFailure && result.reviewerLaunched === false && result.outcome === 'UNAVAILABLE' ? { spawnFailure: result.spawnFailure } : {}),
    ...(value.reused ? { reused: true } : {}), ...(reason ? { reason } : {}) };
}
// One row per reviewer: `refused` only when no attempt launched a reviewer;
// otherwise the latest attempt that did, so a later attempt refused before
// launch never hides an earlier launched one.
export async function outcomeRow(core, provider, tried) {
  const rows = await Promise.all(tried.map(settled => attemptRow(core, provider, settled)));
  const attempts = await Promise.all(tried.map(settled => attemptRecord(core, provider, settled)));
  return { ...(rows.findLast(row => row.status !== 'refused') ?? rows.at(-1)), attempts };
}

export async function executeBoundaryReviews(core, input, operation, reconnectOnly = false) {
  requireThat(input && Object.keys(input).every(key => ['consumed', 'history', 'claims', 'coverageClaims', 'prior', 'configuration'].includes(key)), 'Unsupported boundary review input');
  checkClaims(input.claims ?? []); // Refused before either reviewer starts (issue #144).
  // A goal run evaluates the continuation policy before round 6 or later starts (issue #230).
  const pending = (await core.state()).state.candidate;
  if (pending) { const reviewed = await core.store.json(pending); await evaluateContinuation(core, boundaryScope(reviewed), contentIdentity(reviewed)); }
  const currentView = await core.state();
  const { state } = currentView;
  const selected = state.reviewerSelection;
  requireThat(selected?.selection?.reviewers?.length === 2, 'Select two available reviewers with review.select first');
  const priors = input.prior ?? {};
  requireThat(Object.keys(priors).every(provider => selected.selection.reviewers.some(row => row.provider === provider)), 'Delta prior names an unselected provider');
  const configuration = input.configuration ?? {};
  requireThat(!['provider', 'model', 'reasoningEffort', 'reviewerSelection'].some(key => Object.hasOwn(configuration, key)), 'Review identities come from the recorded selection');
  const begin = { id: `round_${identity(operation.id).slice(7)}`, hash: identity({ operation }) };
  // Past round 6 a new revision is not reviewed until the human decides (AC6).
  requireThat(state.candidate, 'Prepare a candidate first');
  const reviewed = await core.store.json(state.candidate);
  const roundPolicy = { policy: ROUND_POLICY, scope: boundaryScope(reviewed), revision: contentIdentity(reviewed) };
  roundPolicy.epoch = scopeEpoch(state, roundPolicy.scope);
  roundPolicy.round = scheduledRound(state, roundPolicy.scope, roundPolicy.revision) ?? 1;
  let round = currentView.events.find(event => event.operation.id === begin.id);
  // An interrupted publication may already have both results. Reconnect
  // existing jobs even at the ceiling. New jobs still need live admission.
  const grant = pairGrant(state, roundPolicy);
  const reconnect = Boolean(round?.payload.pairGrant);
  requireThat(!reconnectOnly || reconnect, 'Automatic reconnection needs the saved reservation.');
  let proof;
  if (!round) proof = await checkAdmission(core, currentView, roundPolicy, { begin: true });
  else requireThat(round.payload.pairGrant === grant?.event, 'Interrupted review belongs to another authorization.');
  // Fail fast (issue #140): the verification precondition applies to every
  // reviewer equally, so check it once before the round starts. A refusal
  // appends nothing and charges no round.
  const consumed = await consumedProof(core, state, await checkCandidate(core.store, core.context, state.candidate, { live: state.phase !== 'INTEGRATED' }),
    { gates: ['review'], consumed: input.consumed });
  if (proof) {
    const reports = await Promise.all(consumed.map(ref => core.store.json(ref)));
    const verifications = consumed.filter((_, i) => reports[i].gate === 'verification');
    requireThat(verifications.length === 1 && verifications[0].hash === proof.verification.hash,
      'Use the current approved verification for this pair. Omit stale explicit consumed proof.');
  }
  const initialEstablished = Boolean(await initialRound(core, state, selected, new Map(), roundPolicy.scope));
  // Check both before reserving the pair. On reconnect, let each job
  // reconcile its retained outcome before probing for any new launch.
  const adapters = round ? [] : await Promise.all(selected.selection.reviewers.map(row => prepareReviewer(core.runtime, row)));
  const requests = selected.selection.reviewers.map(reviewer => {
    const { modelProvider: _family, reason: _reason, ...execution } = reviewer;
    return { gates: ['review'], configuration: { ...configuration, ...execution, reviewerSelection: selected.event },
      ...Object.fromEntries(['consumed', 'history', 'claims', 'coverageClaims'].filter(key => input[key] !== undefined).map(key => [key, input[key]])),
      ...(priors[reviewer.provider] ? { prior: priors[reviewer.provider] } : {}) };
  });
  if (!round) {
    let historyState = state;
    const withheld = [];
    if (!initialEstablished) {
      const candidate = await core.store.json(state.candidate), results = [];
      for (const ref of state.results) {
        let peer = false;
        try { peer = await initialPeerReport(core, ref, selected, candidate); } catch { /* Historical losses stay visible through normal history-gap handling. */ }
        (peer ? withheld : results).push(ref);
      }
      for (const ref of input.history ?? []) requireThat(!withheld.some(row => row.hash === ref.hash), 'Initial independence requires withholding peer reports, including explicit history');
      const peerFindings = new Set();
      for (const ref of withheld) for (const finding of (await core.store.json(ref)).findings ?? []) peerFindings.add(finding.id);
      requireThat(!(input.claims ?? []).some(claim => peerFindings.has(claim.findingId)) && !Object.keys(priors).length,
        'Peer-finding claims and per-provider deltas follow the independent initial round');
      historyState = { ...state, results };
    }
    // Both peers must fit before either reservation is spent. Use the same
    // withheld history, capability and provider-specific prior as dispatch.
    await Promise.all(requests.map((request,slot) => preflightReview(core,request,begin,{
      state:historyState, events:currentView.events, initialEstablished, onePair:Boolean(grant),
      adapter:adapters[slot]
    })));
    // Context can contain historical losses. Retain its exact bytes without
    // promoting every old reference into a new mandatory proof dependency.
    const baseline = await core.store.put(JSON.stringify({ kind: 'boundary-review-baseline', state: historyState, ...(grant ? { originalInput: input } : {}) }));
    // Discovery and sizing may outlive a receipt or a local decision edit.
    // Recheck the entire grant against the same journal tip the append uses.
    if (proof) requireThat(identity(await checkAdmission(core, currentView, roundPolicy, { begin: true })) === identity(proof),
      'Verification changed while preparing the pair. Check the current approval.');
    round = (await core.append(state, 'REVIEW_ROUND_STARTED', { baseline, withheld,
      ...(grant ? { pairGrant: grant.event, request: operation.id } : {}), ...(proof?.refresh ? { refresh: proof.refresh } : {}), candidate: state.candidate, selection: selected.event }, begin)).event;
  }
  requireThat(round.operation.hash === begin.hash && round.payload.candidate.hash === state.candidate?.hash
    && round.payload.selection === selected.event, 'The interrupted review round belongs to different inputs; select a new operation');
  const retained = await core.store.json(round.payload.baseline);
  requireThat(retained.kind === 'boundary-review-baseline' && retained.state.runId === state.runId, 'Invalid retained review baseline');
  assertSlot(retained.state, roundPolicy);
  const baseline = { state: retained.state, events: currentView.events, round: round.hash,
    initialEstablished, onePair: Boolean(grant) };
  // Each reviewer's attempts in this round, in order: the first execution, at
  // most one transient retry and at most one repair turn. A rejected attempt
  // ends the sequence. The row is classified across all of them (issue #140).
  const attempts = await Promise.all(selected.selection.reviewers.map(async (reviewer, slot) => {
    const request = requests[slot];
    const tried = [];
    // Run one attempt; returns its first result, or null when it produced none.
    // `kind` names the attempt on its receipt and outcome row (issue #142).
    const attempt = async (kind, body, identityOf, events) => {
      try {
        const value = await executeGates(core, body, identityOf, { ...baseline, adapter: adapters[slot], ...(events ? { events } : {}), attempt: kind });
        tried.push({ status: 'fulfilled', value, kind });
        const reference = (value.event?.payload.results ?? value.results)?.[0];
        return reference ? { reference, verdict: await core.store.json(reference) } : null;
      } catch (reason) { tried.push({ status: 'rejected', reason, kind }); return null; }
    };
    const initial = { id: `review_${identity([operation.id, slot]).slice(7)}`, hash: identity({ operation, request }) };
    if (reconnect) {
      const event = currentView.events.find(row => row.type === 'JOB_FINISHED' && row.operation.id === initial.id);
      requireThat(event && event.operation.hash === initial.hash && event.payload.jobId === identity({ run: state.runId, operation: initial }).slice(7),
        'One pair spent. A retained result is missing. Do not relaunch either reviewer.');
      requireThat(event.payload.results.length === 1, 'Missing retained reviewer result.');
      const ref = event.payload.results[0];
      await core.store.closure(ref, new Set());
      const { result, receipt } = await core.recordedResult(ref, state);
      const saved = await core.store.json(result.input);
      requireThat(receipt.jobId === event.payload.jobId && result.gate === 'review' && saved.reviewRound === round.hash
        && saved.configuration.provider === reviewer.provider, 'Review publication does not match the reserved job.');
      return [{ status: 'fulfilled', value: { event }, kind: 'initial' }];
    }
    let last = await attempt('initial', request, initial);
    if (grant) return tried;
    // One automatic retry of a transient provider failure (issue #140). Like
    // the repair turn it shares the round's baseline, so it is not a round.
    if (last && transientFailure(last.verdict)) {
      last = await attempt('transient-retry', request, { id: `review_transient_${identity([operation.id, slot]).slice(7)}`, hash: identity({ operation, request, retry: TRANSIENT }) },
        (await core.state()).events);
    }
    // Exactly one automatic repair turn per reviewer, either provider (AC5).
    // It reuses the round's baseline, so it is not a further round.
    if (last?.verdict.invalidVerdictContract) {
      const correction = last.verdict.unvalidatedVerdict ? { ...request, repair: last.reference } : request;
      await attempt('repair', correction, { id: `review_retry_${identity([operation.id, slot]).slice(7)}`, hash: identity({ operation, correction }) }, (await core.state()).events);
    }
    return tried;
  }));
  const current = (await core.state()).state;
  requireThat(current.candidate?.hash === state.candidate?.hash && current.reviewerSelection?.event === selected.event,
    'Candidate or reviewer selection changed during boundary execution; results remain retained');
  assertSlot(current, roundPolicy);
  const rows = await Promise.all(attempts.map((tried, slot) => outcomeRow(core, selected.selection.reviewers[slot].provider, tried)));
  return core.append(current, 'BOUNDARY_REVIEWED', { reserved: true, candidate: state.candidate, selection: selected.event, round: round.hash, roundPolicy,
    roundCharge: ROUND_CHARGE, outcomes: rows }, operation);
}
